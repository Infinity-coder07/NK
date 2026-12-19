// Keep the existing media.html IDs and stylesheet.
const API_URL = "https://script.google.com/macros/s/AKfycbxMpOL6fJh_pkPxlMWQ8FVi3p14al89-SyORprCVnACDLMZLlXHFgbBGZIjECUDoI23/exec";
const MAX_BYTES = 300 * 1024 * 1024;
const PARALLEL_UPLOADS = 2;
const $ = id => document.getElementById(id);
const input = $("mediaFile");
const uploadButton = $("uploadButton");
const status = $("uploadStatus");
const gallery = $("gallery");
const galleryMessage = document.createElement("p");
gallery.before(galleryMessage);
const queue = [];
let uploading = false;

input.multiple = true;
const queueList = document.createElement("ul");
input.after(queueList);
const overall = document.createElement("progress");
overall.max = 1;
overall.value = 0;
overall.setAttribute("aria-label", "Overall upload progress");
status.before(overall);
const more = document.createElement("button");
more.textContent = "Load more";
more.hidden = true;
gallery.after(more);
let nextToken = "";
let galleryStarted = false;
let galleryBusy = false;

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const mib = bytes => (bytes / 1048576).toFixed(1) + " MiB";

async function apiGet(params) {
  const url = new URL(API_URL);
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
  const response = await fetch(url);
  if (!response.ok) throw new Error("HTTP " + response.status);
  const data = await response.json();
  if (!data.success) throw new Error(data.error || "Request failed");
  return data;
}

async function apiPost(data) {
  const response = await fetch(API_URL, {
    method: "POST", body: JSON.stringify(data)
  });
  if (!response.ok) throw new Error("HTTP " + response.status);
  const result = await response.json();
  if (!result.success) {
    const error = new Error(result.error || "Request failed");
    error.retryable = result.retryable;
    throw error;
  }
  return result;
}

function showTab(watch) {
  $("uploadSection").hidden = watch;
  $("watchSection").hidden = !watch;
  if (watch && !galleryStarted) loadPage(true);
}
$("uploadTab").addEventListener("click", () => showTab(false));
$("watchTab").addEventListener("click", () => showTab(true));
more.addEventListener("click", () => loadPage(false));

// Request small thumbnails near the viewport; load the Drive player only on open.
const pendingThumbs = new Map();
let thumbBusy = false;
const observer = "IntersectionObserver" in window ? new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    const img = entry.target.querySelector("img");
    const id = img.dataset.fileId;
    observer.unobserve(entry.target);
    pendingThumbs.set(id, img);
  }
  pumpThumbs();
}, {rootMargin: "300px"}) : null;

async function pumpThumbs() {
  if (thumbBusy) return;
  thumbBusy = true;
  try {
    while (pendingThumbs.size) {
      const batch = Array.from(pendingThumbs.entries()).slice(0, 6);
      batch.forEach(([id]) => pendingThumbs.delete(id));
      try {
        const data = await apiGet({action: "thumbs", ids: batch.map(([id]) => id).join(",")});
        for (const [id, img] of batch) {
          if (data.thumbs[id]) img.src = data.thumbs[id];
        }
      } catch (error) {
        // The labeled card remains usable if a thumbnail is unavailable.
      }
    }
  } finally { thumbBusy = false; }
}

const viewer = document.createElement("dialog");
viewer.className = "media-viewer";
const viewerActions = document.createElement("div");
viewerActions.className = "viewer-actions";
const downloadViewer = document.createElement("button");
downloadViewer.type = "button";
downloadViewer.className = "viewer-download";
downloadViewer.textContent = "Download";
const closeViewer = document.createElement("button");
closeViewer.type = "button";
closeViewer.className = "viewer-close";
closeViewer.textContent = "X";
closeViewer.setAttribute("aria-label", "Close viewer");
const player = document.createElement("div");
player.className = "viewer-stage";
const viewerNotice = document.createElement("p");
viewerNotice.className = "viewer-notice";
viewerNotice.setAttribute("role", "status");
viewerNotice.hidden = true;
viewerActions.append(downloadViewer, closeViewer);
viewer.append(viewerActions, player, viewerNotice);
document.body.append(viewer);
closeViewer.onclick = () => viewer.close();
let zoomed = false;
let currentFile = null;
let downloadController = null;
let pendingImage = null;
function showViewerNotice(message) {
  viewerNotice.textContent = message;
  viewerNotice.hidden = !message;
}
function mediaSource(file) {
  return file.downloadUrl ||
    "https://drive.google.com/uc?export=download&id=" + encodeURIComponent(file.id);
}
function setViewerZoom(enabled) {
  const image = player.querySelector("img");
  if (!image || !image.naturalWidth) return;
  zoomed = enabled;
  player.classList.toggle("is-zoomed", enabled);
  if (enabled) {
    image.style.width = Math.max(image.naturalWidth, player.clientWidth * 2) + "px";
    requestAnimationFrame(() => {
      player.scrollLeft = (player.scrollWidth - player.clientWidth) / 2;
      player.scrollTop = (player.scrollHeight - player.clientHeight) / 2;
    });
  } else {
    image.style.width = "";
    player.scrollTo(0, 0);
  }
}
// Download only file content returned to the browser. Never navigate to a
// sign-in page or save an HTML response as if it were a photo or video.
downloadViewer.onclick = async () => {
  if (!currentFile || downloadController) return;
  const file = currentFile;
  downloadController = new AbortController();
  downloadViewer.disabled = true;
  showViewerNotice("Downloading...");
  try {
    const response = await fetch(mediaSource(file), {
      credentials: "omit", signal: downloadController.signal
    });
    const type = (response.headers.get("content-type") || "").toLowerCase();
    const isMedia = type.startsWith("image/") || type.startsWith("video/") ||
      type.startsWith("application/octet-stream");
    if (!response.ok || !isMedia) {
      throw new Error("File content is unavailable");
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = file.name || "media";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    showViewerNotice("Download started.");
  } catch (error) {
    if (error.name !== "AbortError") {
      showViewerNotice("Download unavailable from this browser.");
    }
  } finally {
    downloadController = null;
    downloadViewer.disabled = false;
  }
};
viewer.addEventListener("close", () => {
  if (downloadController) downloadController.abort();
  if (pendingImage) {
    pendingImage.onload = null;
    pendingImage.onerror = null;
    pendingImage.src = "";
    pendingImage = null;
  }
  const video = player.querySelector("video");
  if (video) { video.pause(); video.removeAttribute("src"); video.load(); }
  player.replaceChildren();
  player.classList.remove("is-zoomed");
  document.body.classList.remove("viewer-open");
  zoomed = false;
  currentFile = null;
  showViewerNotice("");
});
function openMedia(file, thumbnail) {
  viewer.setAttribute("aria-label", "Media viewer");
  currentFile = file;
  const source = mediaSource(file);
  showViewerNotice("");
  const isVideo = file.mimeType.startsWith("video/");
  zoomed = false;
  player.classList.remove("is-zoomed");
  const media = document.createElement(isVideo ? "video" : "img");
  media.className = "viewer-media";
  if (isVideo) {
    media.controls = true;
    media.playsInline = true;
    media.preload = "metadata";
    if (thumbnail) media.poster = thumbnail;
    media.onerror = () => showViewerNotice("Video preview unavailable.");
    media.src = source;
  } else {
    media.alt = "Opened photo";
    media.tabIndex = 0;
    media.setAttribute("role", "button");
    media.setAttribute("aria-label", "Toggle photo size");
    media.onclick = () => setViewerZoom(!zoomed);
    media.onkeydown = event => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        setViewerZoom(!zoomed);
      }
    };
    if (thumbnail) media.src = thumbnail;
    const full = new Image();
    pendingImage = full;
    full.onload = () => {
      if (!player.contains(media)) return;
      media.src = source;
      showViewerNotice("");
    };
    full.onerror = async () => {
      if (!player.contains(media)) return;
      if (!media.getAttribute("src")) {
        try {
          const data = await apiGet({action: "thumbs", ids: file.id});
          if (player.contains(media) && data.thumbs[file.id]) media.src = data.thumbs[file.id];
        } catch (error) { /* The thumbnail may be unavailable too. */ }
      }
      if (player.contains(media)) {
        showViewerNotice(media.getAttribute("src")
          ? "Showing a thumbnail. Full-resolution preview is unavailable."
          : "Photo preview unavailable.");
      }
    };
    full.src = source;
  }
  player.replaceChildren(media);
  document.body.classList.add("viewer-open");
  viewer.showModal();
}

function addCard(file) {
  const card = document.createElement("article");
  const open = document.createElement("button");
  open.type = "button";
  open.setAttribute("aria-label", file.mimeType.startsWith("video/") ? "Open video" : "Open photo");
  const img = document.createElement("img");
  img.alt = "";
  img.dataset.fileId = file.id;
  img.style.width = "100%";
  img.style.aspectRatio = "4 / 3";
  img.style.objectFit = "cover";
  img.hidden = true;
  img.onload = () => { img.hidden = false; };
  const label = document.createElement("span");
  label.textContent = file.mimeType.startsWith("video/") ? "Video" : "Photo";
  open.append(img, label);
  open.onclick = () => openMedia(file, img.getAttribute("src") || "");
  card.append(open);
  gallery.append(card);
  if (observer) observer.observe(open);
  else { pendingThumbs.set(file.id, img); pumpThumbs(); }
}

// Observe the visible button, since the image starts hidden.
// The observer uses its first image child as the thumbnail target.
async function loadPage(reset) {
  if (galleryBusy) return;
  galleryBusy = true;
  more.disabled = true;
  if (reset) {
    gallery.replaceChildren();
    nextToken = "";
    galleryStarted = false;
  }
  const message = galleryMessage;
  message.textContent = "Loading gallery...";
  try {
    const params = {action: "gallery"};
    if (nextToken) params.pageToken = nextToken;
    const data = await apiGet(params);
    data.files.forEach(addCard);
    nextToken = data.nextPageToken || "";
    galleryStarted = true;
    more.hidden = !nextToken;
    message.textContent = gallery.children.length ? "" : "No media yet.";
  } catch (error) {
    message.textContent = "Gallery failed: " + error.message;
    more.hidden = false;
    more.textContent = "Retry";
  } finally {
    galleryBusy = false;
    more.disabled = false;
    if (galleryStarted) more.textContent = "Load more";
  }
}

input.addEventListener("change", () => {
  for (const file of input.files) {
    if (!/^(image|video)\//.test(file.type) || !file.size || file.size > MAX_BYTES) {
      status.textContent = "Skipped " + file.name + " (media files up to 300 MiB only).";
      continue;
    }
    queue.push({file, state: "Ready", offset: 0, started: 0});
  }
  input.value = "";
  renderQueue();
});

function renderQueue() {
  queueList.replaceChildren();
  const total = queue.reduce((sum, item) => sum + item.file.size, 0);
  overall.max = total || 1;
  overall.value = queue.reduce((sum, item) => sum + item.offset, 0);
  for (const item of queue) {
    const row = document.createElement("li");
    const text = document.createElement("span");
    text.textContent = item.file.name + " · " + mib(item.file.size) + " · " + item.state;
    const progress = document.createElement("progress");
    progress.max = item.file.size;
    progress.value = item.offset;
    const remove = document.createElement("button");
    remove.textContent = "Remove";
    remove.disabled = uploading;
    remove.onclick = () => { queue.splice(queue.indexOf(item), 1); renderQueue(); };
    row.append(text, " ", progress, " ", remove);
    queueList.append(row);
  }
  input.disabled = uploading;
  uploadButton.disabled = uploading || !queue.some(x => x.state !== "Done");
}

function toBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(",")[1]);
    reader.onerror = () => reject(new Error("Could not read file"));
    reader.readAsDataURL(blob);
  });
}

async function uploadOne(item) {
  const file = item.file;
  item.state = "Starting";
  renderQueue();
  let session = item.session;
  if (session) {
    const current = await apiPost({action: "status", uploadId: session.uploadId});
    item.offset = current.offset;
    if (current.done) { item.state = "Done"; return; }
  } else {
    session = await apiPost({
      action: "begin", name: file.name, mimeType: file.type, size: file.size
    });
    item.session = session;
    item.offset = 0;
  }
  const initialOffset = item.offset;
  item.started = Date.now();
  while (item.offset < file.size) {
    const start = item.offset;
    const blob = file.slice(start, Math.min(start + session.chunkBytes, file.size));
    const base64 = await toBase64(blob);
    let result;
    try {
      result = await apiPost({action: "chunk", uploadId: session.uploadId, offset: start, base64});
    } catch (error) {
      if (error.retryable === false) throw error;
      // Ask Drive what it received before resending after a connection failure.
      let lastError = error;
      for (let attempt = 0; attempt < 3; attempt++) {
        await delay(1000 * Math.pow(2, attempt));
        try {
          result = await apiPost({action: "status", uploadId: session.uploadId});
          break;
        } catch (e) { lastError = e; }
      }
      if (!result) throw lastError;
      if (result.offset === start && (item.retries || 0) >= 3) throw error;
      if (result.offset === start) item.retries = (item.retries || 0) + 1;
    }
    if (result.offset < start || result.offset > file.size) throw new Error("Unexpected upload offset");
    if (result.offset > start) item.retries = 0;
    else {
      item.retries = (item.retries || 0) + 1;
      if (item.retries > 3) throw new Error("Upload made no progress. Try again.");
      await delay(1000 * item.retries);
    }
    item.offset = result.offset;
    const seconds = Math.max(1, (Date.now() - item.started) / 1000);
    const rate = (item.offset - initialOffset) / seconds;
    const eta = rate ? Math.ceil((file.size - item.offset) / rate) : 0;
    item.state = mib(rate) + "/s · ~" + eta + "s left";
    renderQueue();
    if (result.done) { item.state = "Done"; item.offset = file.size; return; }
    if (item.offset === file.size) throw new Error("Drive has not confirmed completion");
  }
}

uploadButton.addEventListener("click", async () => {
  if (uploading) return;
  const jobs = queue.filter(x => x.state !== "Done");
  if (!jobs.length) return;
  uploading = true;
  let index = 0;
  let finished = 0;
  renderQueue();
  async function worker() {
    while (index < jobs.length) {
      const item = jobs[index++];
      try { await uploadOne(item); }
      catch (error) { item.state = "Failed: " + error.message; }
      finished++;
      status.textContent = finished + " of " + jobs.length + " finished";
      renderQueue();
    }
  }
  status.textContent = "Uploading...";
  await Promise.all(Array.from({length: Math.min(PARALLEL_UPLOADS, jobs.length)}, worker));
  uploading = false;
  const succeeded = jobs.filter(x => x.state === "Done").length;
  status.textContent = succeeded + " uploaded, " + (jobs.length - succeeded) + " failed.";
  if (succeeded) galleryStarted = false;
  renderQueue();
});
renderQueue();
