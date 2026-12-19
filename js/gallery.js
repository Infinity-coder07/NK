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
queueList.className = "upload-queue";
queueList.setAttribute("aria-label", "Selected files");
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
const megabytes = bytes => (bytes / 1000000).toFixed(1) + " MB";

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

// Load the first four thumbnails independently so each can appear immediately.
const pendingThumbs = new Map();
const thumbRequests = new Map();
const thumbMemory = new Map();
let thumbBusy = false;
function cachedThumb(id) {
  if (thumbMemory.has(id)) return thumbMemory.get(id);
  try {
    const item = JSON.parse(sessionStorage.getItem("nk-thumb:" + id) || "null");
    if (item && Date.now() - item.time < 21600000) {
      thumbMemory.set(id, item.src);
      return item.src;
    }
  } catch (error) { /* Storage can be unavailable. */ }
  return "";
}
function rememberThumb(id, src) {
  thumbMemory.set(id, src);
  if (src.length > 150000) return;
  try {
    sessionStorage.setItem("nk-thumb:" + id, JSON.stringify({time: Date.now(), src}));
  } catch (error) { /* Continue with the in-memory cache. */ }
}
function requestThumbs(batch) {
  const task = apiGet({action: "thumbs", ids: batch.map(([id]) => id).join(",")})
    .then(data => {
      for (const [id, img] of batch) {
        if (data.thumbs[id]) {
          rememberThumb(id, data.thumbs[id]);
          img.src = data.thumbs[id];
        }
      }
    }).catch(() => {}).finally(() => {
      batch.forEach(([id]) => thumbRequests.delete(id));
    });
  batch.forEach(([id]) => thumbRequests.set(id, task));
  return task;
}
function queueThumb(id, img, priority = false) {
  const cached = cachedThumb(id);
  if (cached) { img.src = cached; return; }
  if (thumbRequests.has(id)) return;
  if (priority) {
    pendingThumbs.delete(id);
    requestThumbs([[id, img]]);
  } else {
    pendingThumbs.set(id, img);
  }
}
const observer = "IntersectionObserver" in window ? new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    const img = entry.target.querySelector("img");
    const id = img.dataset.fileId;
    observer.unobserve(entry.target);
    queueThumb(id, img);
  }
  pumpThumbs();
}, {rootMargin: "500px"}) : null;

async function pumpThumbs() {
  if (thumbBusy) return;
  thumbBusy = true;
  try {
    while (pendingThumbs.size) {
      const batch = Array.from(pendingThumbs.entries()).slice(0, 6);
      batch.forEach(([id]) => pendingThumbs.delete(id));
      const available = batch.filter(([id]) => !thumbRequests.has(id));
      if (available.length) await requestThumbs(available);
    }
  } finally { thumbBusy = false; }
}

const viewer = document.createElement("dialog");
viewer.className = "media-viewer";
viewer.setAttribute("aria-label", "Media viewer");
const viewerActions = document.createElement("div");
viewerActions.className = "viewer-actions";
const driveViewer = document.createElement("a");
driveViewer.className = "viewer-download";
driveViewer.textContent = "Open in Drive";
driveViewer.target = "_blank";
driveViewer.rel = "noopener";
const closeViewer = document.createElement("button");
closeViewer.type = "button";
closeViewer.className = "viewer-close";

closeViewer.setAttribute("aria-label", "Close viewer");
const player = document.createElement("div");
player.className = "viewer-stage";
const viewerNotice = document.createElement("p");
viewerNotice.className = "viewer-notice";
viewerNotice.setAttribute("role", "status");
viewerNotice.hidden = true;
const mediaEntries = [];
const viewerNav = document.createElement("div");
viewerNav.className = "viewer-navigation";
function navigationButton(label, symbol, direction) {
  const button = document.createElement("button");
  button.type = "button";
  button.setAttribute("aria-label", label);
  button.className = direction < 0 ? "viewer-previous" : "viewer-next";
  let revealOnly = false;
  button.addEventListener("pointerdown", event => {
    revealOnly = event.pointerType !== "mouse" && !viewer.classList.contains("controls-visible");
  });
  button.onclick = () => {
    if (revealOnly) { revealOnly = false; showViewerControls(); return; }
    navigateMedia(direction);
  };
  return button;
}
const previousMedia = navigationButton("Previous media", "‹", -1);
const nextMedia = navigationButton("Next media", "›", 1);
viewerNav.append(previousMedia, nextMedia);
viewerActions.append(driveViewer, closeViewer);
viewer.append(player, viewerNav, viewerActions, viewerNotice);
document.body.append(viewer);
closeViewer.autofocus = true;
closeViewer.onclick = () => viewer.close();

// Keep navigation available during interaction, then let it fade away.
let controlsTimer;
function showViewerControls() {
  if (!viewer.open) return;
  viewer.classList.add("controls-visible");
  clearTimeout(controlsTimer);
  controlsTimer = setTimeout(() => viewer.classList.remove("controls-visible"), 1700);
}
viewer.addEventListener("pointermove", event => {
  if (event.pointerType === "mouse") showViewerControls();
});
viewer.addEventListener("pointerenter", event => {
  if (event.pointerType === "mouse") showViewerControls();
});
viewer.addEventListener("pointerdown", showViewerControls);
viewer.addEventListener("focusin", showViewerControls);

let currentFile = null;
let currentIndex = -1;
let pendingImage = null;
let photo = null;
let scale = 1;
let fitWidth = 0;
let fitHeight = 0;
let lastTap = null;
const pointers = new Map();
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function showViewerNotice(message) {
  viewerNotice.textContent = message;
  viewerNotice.hidden = !message;
}
function mediaSource(file) {
  return file.downloadUrl ||
    "https://drive.google.com/uc?export=download&id=" + encodeURIComponent(file.id);
}

// Fit the whole photo inside the viewport, then center it on the canvas.
function fitPhoto() {
  if (!photo || !photo.naturalWidth || !player.clientWidth || !player.clientHeight) return;
  const ratio = Math.min(player.clientWidth / photo.naturalWidth,
    player.clientHeight / photo.naturalHeight);
  fitWidth = photo.naturalWidth * ratio;
  fitHeight = photo.naturalHeight * ratio;
  scale = 1;
  photo.style.width = fitWidth + "px";
  photo.style.height = fitHeight + "px";
  player.scrollTo(0, 0);
}
function scalePhoto(next, x, y) {
  if (!photo || !fitWidth) return;
  const before = photo.getBoundingClientRect();
  const fx = clamp((x - before.left) / before.width, 0, 1);
  const fy = clamp((y - before.top) / before.height, 0, 1);
  scale = clamp(next, 1, 5);
  photo.style.width = fitWidth * scale + "px";
  photo.style.height = fitHeight * scale + "px";
  const after = photo.getBoundingClientRect();
  player.scrollLeft += after.left + fx * after.width - x;
  player.scrollTop += after.top + fy * after.height - y;
}
function pointerPair() {
  const [a, b] = Array.from(pointers.values());
  if (!a || !b) return null;
  return {x: (a.x + b.x) / 2, y: (a.y + b.y) / 2,
    distance: Math.hypot(a.x - b.x, a.y - b.y)};
}
player.addEventListener("pointerdown", event => {
  if (!photo || (event.pointerType === "mouse" && event.button !== 0)) return;
  event.preventDefault();
  pointers.set(event.pointerId, {x: event.clientX, y: event.clientY,
    startX: event.clientX, startY: event.clientY, moved: false});
  if (pointers.size > 1) pointers.forEach(p => { p.moved = true; p.multi = true; });
  player.setPointerCapture(event.pointerId);
});
player.addEventListener("pointermove", event => {
  const point = pointers.get(event.pointerId);
  if (!point || !photo) return;
  event.preventDefault();
  const before = pointerPair();
  const dx = event.clientX - point.x;
  const dy = event.clientY - point.y;
  point.x = event.clientX;
  point.y = event.clientY;
  if (Math.hypot(point.x - point.startX, point.y - point.startY) > 6) point.moved = true;
  const after = pointerPair();
  if (before && after && before.distance > 0) {
    scalePhoto(scale * after.distance / before.distance, before.x, before.y);
    player.scrollLeft -= after.x - before.x;
    player.scrollTop -= after.y - before.y;
  } else if (scale > 1) {
    player.scrollLeft -= dx;
    player.scrollTop -= dy;
  }
});
function endPointer(event, cancelled) {
  const point = pointers.get(event.pointerId);
  if (!point) return;
  pointers.delete(event.pointerId);
  const dx = event.clientX - point.startX;
  const dy = event.clientY - point.startY;
  if (!cancelled && !point.multi && !pointers.size && scale === 1 &&
      Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.4) {
    lastTap = null;
    navigateMedia(dx < 0 ? 1 : -1);
    return;
  }
  if (cancelled || point.moved || pointers.size) { lastTap = null; return; }
  const now = Date.now();
  if (lastTap && now - lastTap.time < 320 &&
      Math.hypot(event.clientX - lastTap.x, event.clientY - lastTap.y) < 30) {
    scalePhoto(scale > 1 ? 1 : 2.5, event.clientX, event.clientY);
    lastTap = null;
  } else {
    lastTap = {time: now, x: event.clientX, y: event.clientY};
  }
}
player.addEventListener("pointerup", e => endPointer(e, false));
player.addEventListener("pointercancel", e => endPointer(e, true));
player.addEventListener("wheel", event => {
  if (photo && event.ctrlKey) {
    event.preventDefault();
    scalePhoto(scale * Math.exp(-event.deltaY * .01), event.clientX, event.clientY);
  }
}, {passive: false});
window.addEventListener("resize", () => { if (viewer.open && photo) fitPhoto(); });

// Drive opens in its own tab and handles access and downloads there.
function clearMedia() {
  if (pendingImage) {
    pendingImage.onload = pendingImage.onerror = null;
    pendingImage.src = "";
    pendingImage = null;
  }
  photo = null;
  pointers.clear();
  lastTap = null;
  scale = 1;
  fitWidth = fitHeight = 0;
  player.replaceChildren();
  player.className = "viewer-stage";
  showViewerNotice("");
}
viewer.addEventListener("close", () => {
  clearTimeout(controlsTimer);
  viewer.classList.remove("controls-visible");
  clearMedia();
  document.body.classList.remove("viewer-open");
  currentFile = null;
  currentIndex = -1;
});
function navigateMedia(direction) {
  const entry = mediaEntries[currentIndex + direction];
  if (!entry) return;
  openMedia(entry.file, entry.image.getAttribute("src") || "");
}
function openMedia(file, thumbnail) {
  clearMedia();
  currentFile = file;
  currentIndex = mediaEntries.findIndex(entry => entry.file.id === file.id);
  previousMedia.hidden = currentIndex <= 0;
  nextMedia.hidden = currentIndex < 0 || currentIndex >= mediaEntries.length - 1;
  driveViewer.href = "https://drive.google.com/file/d/" + encodeURIComponent(file.id) + "/view";
  if (!viewer.open) viewer.showModal();
  showViewerControls();
  document.body.classList.add("viewer-open");
  if (file.mimeType.startsWith("video/")) {
    player.className = "viewer-stage has-video";
    const preview = document.createElement("iframe");
    preview.className = "drive-preview";
    preview.title = "Video preview";
    preview.allow = "autoplay; fullscreen";
    preview.allowFullscreen = true;
    preview.src = "https://drive.google.com/file/d/" + encodeURIComponent(file.id) + "/preview";
    player.append(preview);
    return;
  }
  player.className = "viewer-stage has-photo";
  const canvas = document.createElement("div");
  canvas.className = "viewer-canvas";
  photo = document.createElement("img");
  photo.className = "viewer-media";
  photo.alt = "Opened photo";
  photo.draggable = false;
  photo.onload = () => requestAnimationFrame(fitPhoto);
  canvas.append(photo);
  player.append(canvas);
  if (thumbnail) photo.src = thumbnail;
  const full = new Image();
  pendingImage = full;
  const openedPhoto = photo;
  full.onload = () => {
    if (photo === openedPhoto) openedPhoto.src = full.src;
  };
  full.onerror = async () => {
    if (photo !== openedPhoto || openedPhoto.getAttribute("src")) return;
    try {
      const data = await apiGet({action: "thumbs", ids: file.id});
      if (photo === openedPhoto && data.thumbs[file.id]) openedPhoto.src = data.thumbs[file.id];
    } catch (error) { /* Keep the viewer available. */ }
    if (photo === openedPhoto && !openedPhoto.getAttribute("src")) showViewerNotice("Photo unavailable. Open in Drive to view it.");
  };
  full.src = mediaSource(file);
}

function addCard(file) {
  const priority = gallery.children.length < 4;
  const card = document.createElement("article");
  const open = document.createElement("button");
  open.type = "button";
  open.setAttribute("aria-label", file.mimeType.startsWith("video/") ? "Open video" : "Open photo");
  const img = document.createElement("img");
  img.alt = "";
  img.dataset.fileId = file.id;
  img.style.width = "100%";
  img.style.aspectRatio = "1 / 1";
  img.style.objectFit = "cover";
  img.hidden = true;
  img.onload = () => { img.hidden = false; };
  open.append(img);
  if (file.mimeType.startsWith("video/")) {
    const label = document.createElement("span");
    label.textContent = "Video";
    open.append(label);
  }
  mediaEntries.push({file, image: img});
  open.onclick = () => openMedia(file, img.getAttribute("src") || "");
  card.append(open);
  gallery.append(card);
  if (priority || !observer) {
    queueThumb(file.id, img, priority);
    if (!priority) pumpThumbs();
  }
  if (observer) observer.observe(open);
}

// Observe the visible button, since the image starts hidden.
// The observer uses its first image child as the thumbnail target.
async function loadPage(reset) {
  if (galleryBusy) return;
  galleryBusy = true;
  more.disabled = true;
  if (reset) {
    gallery.replaceChildren();
    mediaEntries.length = 0;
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
      status.textContent = "Skipped " + file.name + " (media files up to 314.6 MB only).";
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
    text.textContent = item.file.name + " · " + megabytes(item.file.size) + " · " + item.state;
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
    item.state = megabytes(rate) + "/s · ~" + eta + "s left";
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
