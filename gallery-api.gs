const FOLDER_ID = "1xGJn5wRRav9QlntkRgnUDxDvbFkQaKmS";
const MAX_BYTES = 300 * 1024 * 1024;
const CHUNK_BYTES = 8 * 1024 * 1024;
const PAGE_SIZE = 32;
const DRIVE_API = "https://www.googleapis.com/drive/v3";
const UPLOAD_API = "https://www.googleapis.com/upload/drive/v3/files";

function output(value) {
  return ContentService.createTextOutput(JSON.stringify(value))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  const p = (e && e.parameter) || {};
  try {
    if (p.action === "gallery") return output(getGalleryPage_(p.pageToken || ""));
    if (p.action === "thumbs") return output(getThumbs_(p.ids || ""));
    if (p.action === "test") {
      return HtmlService.createHtmlOutputFromFile("MediaTest");
    }
    return output({ success: true, message: "Media Upload API is running!" });
  } catch (err) {
    return output({ success: false, error: err.message });
  }
}

function doPost(e) {
  try {
    const data = JSON.parse(e.postData.contents);
    if (data.action === "begin") return output(beginUpload_(data));
    if (data.action === "chunk") return output(uploadChunk_(data));
    if (data.action === "status") return output(uploadStatus_(data.uploadId));
    // Compatibility with the earlier, small-file client and MediaTest page.
    return uploadLegacy_(data);
  } catch (err) {
    return output({ success: false, error: err.message, retryable: !!err.retryable });
  }
}

function driveFetch_(url, options) {
  options = options || {};
  options.headers = Object.assign({}, options.headers, {
    Authorization: "Bearer " + ScriptApp.getOAuthToken()
  });
  options.muteHttpExceptions = true;
  options.followRedirects = false;
  return UrlFetchApp.fetch(url, options);
}

function header_(response, name) {
  const headers = response.getAllHeaders();
  const key = Object.keys(headers).find(k => k.toLowerCase() === name.toLowerCase());
  return key ? String(headers[key]) : "";
}

function checkDrive_(response) {
  const code = response.getResponseCode();
  if (code >= 200 && code < 300) return;
  const err = new Error("Drive request failed (HTTP " + code + ").");
  err.retryable = code === 429 || code >= 500;
  throw err;
}

function getGalleryPage_(token) {
  const q = "'" + FOLDER_ID + "' in parents and trashed = false and " +
    "(mimeType contains 'image/' or mimeType contains 'video/')";
  const params = {
    q: q,
    pageSize: String(PAGE_SIZE),
    orderBy: "createdTime desc",
    fields: "nextPageToken,files(id,name,mimeType,createdTime,resourceKey,webViewLink,webContentLink)"
  };
  if (token) params.pageToken = token;
  const query = Object.keys(params).map(k =>
    encodeURIComponent(k) + "=" + encodeURIComponent(params[k])).join("&");
  const response = driveFetch_(DRIVE_API + "/files?" + query);
  checkDrive_(response);
  const data = JSON.parse(response.getContentText());
  const files = (data.files || []).map(f => ({
    id: f.id,
    name: f.name,
    mimeType: f.mimeType,
    created: f.createdTime,
    resourceKey: f.resourceKey || "",
    url: f.webViewLink || "",
    downloadUrl: f.webContentLink || ""
  }));
  return {
    success: true, files: files, total: files.length,
    nextPageToken: data.nextPageToken || ""
  };
}

function getGallery() {
  return output(getGalleryPage_(""));
}

// Fetch thumbnails only for requested cards. Drive can return no thumbnail
// while a video is processing. Cache small results to reduce repeat calls.
function getThumbs_(csv) {
  const ids = [...new Set(csv.split(",").filter(id => /^[A-Za-z0-9_-]+$/.test(id)))].slice(0, 6);
  const cache = CacheService.getScriptCache();
  const thumbs = {};
  const prefix = "gallery-thumb-v2:";
  const manifests = cache.getAll(ids.map(id => prefix + id));
  const chunkKeys = [];
  ids.forEach(id => {
    const count = Number(manifests[prefix + id] || 0);
    if (count > 0 && count <= 16) {
      for (let i = 0; i < count; i++) chunkKeys.push(prefix + id + ":" + i);
    }
  });
  const chunks = chunkKeys.length ? cache.getAll(chunkKeys) : {};
  ids.forEach(id => {
    const key = prefix + id;
    const count = Number(manifests[key] || 0);
    if (count > 0 && count <= 16) {
      const parts = Array.from({length: count}, (_, i) => chunks[key + ":" + i]);
      if (parts.every(Boolean)) { thumbs[id] = parts.join(""); return; }
    }
    try {
      const file = DriveApp.getFileById(id);
      const parents = file.getParents();
      let inFolder = false;
      while (parents.hasNext()) {
        if (parents.next().getId() === FOLDER_ID) inFolder = true;
      }
      if (!inFolder || !/^(image|video)\//.test(file.getMimeType())) return;
      const blob = file.getThumbnail();
      if (!blob) return;
      const value = "data:" + blob.getContentType() + ";base64," +
        Utilities.base64Encode(blob.getBytes());
      thumbs[id] = value;
      const countParts = Math.ceil(value.length / 90000);
      if (countParts <= 16) {
        const entries = {};
        for (let i = 0; i < countParts; i++) entries[key + ":" + i] = value.slice(i * 90000, (i + 1) * 90000);
        try {
          cache.putAll(entries, 21600);
          cache.put(key, String(countParts), 21600);
        } catch (err) { /* A cache miss can be fetched again from Drive. */ }
      }
    } catch (err) {
      // Leave this card's placeholder visible if a thumbnail is unavailable.
    }
  });
  return { success: true, thumbs: thumbs };
}

function validateFile_(data) {
  if (typeof data.name !== "string" || !data.name.trim() ||
    typeof data.mimeType !== "string" || !/^(image|video)\//.test(data.mimeType) ||
    !Number.isSafeInteger(data.size) || data.size < 1 || data.size > MAX_BYTES) {
    throw new Error("Choose an image or video up to 300 MiB.");
  }
}

function beginUpload_(data) {
  validateFile_(data);
  // Referencing DriveApp also lets Apps Script infer the Drive service scope.
  DriveApp.getFolderById(FOLDER_ID).getName();
  const response = driveFetch_(UPLOAD_API +
    "?uploadType=resumable&fields=id,name,mimeType,createdTime,webViewLink", {
    method: "post", contentType: "application/json",
    headers: {
      "X-Upload-Content-Type": data.mimeType,
      "X-Upload-Content-Length": String(data.size)
    },
    payload: JSON.stringify({
      name: data.name.trim(), mimeType: data.mimeType, parents: [FOLDER_ID]
    })
  });
  checkDrive_(response);
  const url = header_(response, "Location");
  if (!url) throw new Error("Drive did not return an upload session.");
  const id = Utilities.getUuid();
  const state = { url: url, size: data.size, mimeType: data.mimeType, time: Date.now() };
  const props = PropertiesService.getScriptProperties();
  props.setProperty("upload:" + id, JSON.stringify(state));
  cleanupUploads_(props);
  return { success: true, uploadId: id, offset: 0, chunkBytes: CHUNK_BYTES };
}

function cleanupUploads_(props) {
  const now = Date.now();
  const last = Number(props.getProperty("uploadCleanup") || 0);
  if (now - last < 3600000) return;
  const all = props.getProperties();
  Object.keys(all).forEach(key => {
    if (!key.startsWith("upload:")) return;
    try {
      if (now - JSON.parse(all[key]).time > 24 * 3600000) props.deleteProperty(key);
    } catch (err) { props.deleteProperty(key); }
  });
  props.setProperty("uploadCleanup", String(now));
}

function state_(id) {
  if (typeof id !== "string" || !/^[a-f0-9-]{36}$/i.test(id)) {
    throw new Error("Invalid upload ID.");
  }
  const raw = PropertiesService.getScriptProperties().getProperty("upload:" + id);
  if (!raw) throw new Error("Upload session expired. Start this file again.");
  return JSON.parse(raw);
}

function interpretUpload_(id, state, response) {
  const code = response.getResponseCode();
  if (code === 308) {
    const range = header_(response, "Range").match(/bytes=0-(\d+)/i);
    return { success: true, done: false, offset: range ? Number(range[1]) + 1 : 0 };
  }
  checkDrive_(response);
  const file = JSON.parse(response.getContentText());
  state.result = file;
  state.time = Date.now();
  PropertiesService.getScriptProperties().setProperty("upload:" + id, JSON.stringify(state));
  return { success: true, done: true, offset: state.size, file: file };
}

function uploadChunk_(data) {
  const state = state_(data.uploadId);
  if (state.result) return { success: true, done: true, offset: state.size, file: state.result };
  if (!Number.isSafeInteger(data.offset) || data.offset < 0 || data.offset >= state.size ||
    typeof data.base64 !== "string" || data.base64.length > Math.ceil(CHUNK_BYTES / 3) * 4) {
    throw new Error("Invalid chunk.");
  }
  const bytes = Utilities.base64Decode(data.base64);
  const end = data.offset + bytes.length;
  if (!bytes.length || bytes.length > CHUNK_BYTES || end > state.size ||
    (end < state.size && bytes.length % (256 * 1024) !== 0)) {
    throw new Error("Invalid chunk size.");
  }
  const response = driveFetch_(state.url, {
    method: "put", contentType: state.mimeType,
    headers: { "Content-Range": "bytes " + data.offset + "-" + (end - 1) + "/" + state.size },
    payload: bytes
  });
  return interpretUpload_(data.uploadId, state, response);
}

function uploadStatus_(id) {
  const state = state_(id);
  if (state.result) return { success: true, done: true, offset: state.size, file: state.result };
  const response = driveFetch_(state.url, {
    method: "put", headers: { "Content-Range": "bytes */" + state.size }, payload: ""
  });
  return interpretUpload_(id, state, response);
}

function uploadLegacy_(data) {
  if (!data.name || !data.mimeType || !data.base64 ||
    !/^(image|video)\//.test(data.mimeType)) throw new Error("Missing media information.");
  const bytes = Utilities.base64Decode(data.base64);
  if (bytes.length > 8 * 1024 * 1024) throw new Error("Use chunked upload for larger files.");
  const file = DriveApp.getFolderById(FOLDER_ID)
    .createFile(Utilities.newBlob(bytes, data.mimeType, data.name));
  return output({ success: true, id: file.getId(), name: file.getName(), url: file.getUrl() });
}

// Compatibility with the existing Apps Script test page.
function getGalleryForPage() { return getGalleryPage_(""); }
function uploadForPage(data) {
  return JSON.parse(uploadLegacy_(data).getContent());
}
