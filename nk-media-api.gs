// Replace the gallery connector with this file and deploy a new version.
const FOLDER_IDS = [
  '1QcrhhD2Bo6L13guZkpo6oPQsi84NbPIv',
  '1EdsRgdlvhQpQlydK_I-B_2SJ4KZIYAWe',
  '1cf0MnVQr_d6rXx0FbDPkebB6WBZQVug3',
  '1QssN4b-g2VhvpUsLmEgwvrIl_Q0F5Hcf',
  '1xGJn5wRRav9QlntkRgnUDxDvbFkQaKmS'
];
const PAGE_SIZE = 32;

function json_(value) {
  return ContentService.createTextOutput(JSON.stringify(value))
    .setMimeType(ContentService.MimeType.JSON);
}

function mediaInfo_(file, kind) {
  let id = file.getId();
  let mime = file.getMimeType();
  let name = file.getName();
  let key = '';
  if (mime === 'application/vnd.google-apps.shortcut') {
    mime = file.getTargetMimeType() || '';
    if (!mime.startsWith(kind + '/')) return null;
    id = file.getTargetId();
    key = file.getTargetResourceKey() || '';
  } else {
    if (!mime.startsWith(kind + '/')) {
      const pattern = kind === 'video'
        ? /\.(mp4|mov|m4v|webm|avi|mkv|3gp)$/i
        : /\.(jpe?g|png|gif|webp|heic|avif|bmp|tiff?)$/i;
      if (mime !== 'application/octet-stream' || !pattern.test(name)) return null;
    }
    try { key = file.getResourceKey() || ''; } catch (ignored) {}
  }
  return id ? { id: id, name: name, resourceKey: key, mimeType: mime } : null;
}

function doGet(e) {
  try {
    const p = (e && e.parameter) || {};
    const folder = Number(p.folder);
    const offset = Number(p.offset || 0);
    const kind = p.kind;
    if (p.folder == null || !Number.isInteger(folder) || folder < 0 ||
        folder >= FOLDER_IDS.length || !Number.isSafeInteger(offset) ||
        offset < 0 || (kind !== 'image' && kind !== 'video')) {
      return json_({ success: false, error: 'Invalid request' });
    }
    const query = "trashed = false and (mimeType contains '" + kind +
      "/' or mimeType = 'application/vnd.google-apps.shortcut' or mimeType = 'application/octet-stream')";
    const folders = [DriveApp.getFolderById(FOLDER_IDS[folder])];
    const visited = {};
    const files = [];
    const seenFiles = {};
    let position = 0;
    while (folders.length) {
      const current = folders.shift();
      const folderId = current.getId();
      if (visited[folderId]) continue;
      visited[folderId] = true;
      const matches = current.searchFiles(query);
      while (matches.hasNext()) {
        const info = mediaInfo_(matches.next(), kind);
        if (!info || seenFiles[info.id]) continue;
        seenFiles[info.id] = true;
        if (position++ < offset) continue;
        if (files.length === PAGE_SIZE) {
          return json_({ success: true, version: 3, files: files, nextOffset: offset + PAGE_SIZE });
        }
        files.push(info);
      }
      const children = current.getFolders();
      while (children.hasNext()) {
        const child = children.next();
        if (!child.isTrashed()) folders.push(child);
      }
    }
    return json_({ success: true, version: 3, files: files, nextOffset: null });
  } catch (error) {
    return json_({ success: false, error: 'Could not read the requested folder.' });
  }
}
