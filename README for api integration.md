# Media Hub upload and gallery update

This update keeps the existing media.html and media.css. It replaces media.js
and the Apps Script backend. The supplied IDs and URL are from your conversation.
Confirm they still match your project before publishing.

## What changes

- Select several files at once and upload up to two at a time.
- Maximum file size is 300 MiB per file. Change MAX_BYTES in BOTH files if needed.
- Each file is sent in 8 MiB chunks through Apps Script to a Drive resumable
  upload session. Progress and speed reflect bytes acknowledged by Drive.
- Failed chunk requests query the session before retrying. Retry a failed file
  with the Upload button while the page is still open. Sessions are held in
  memory in the browser, so refreshing loses the local queue.
- Gallery metadata is paged, newest first, 24 files at a time. Small thumbnails
  are requested near the viewport and cached in Apps Script. A Drive preview
  opens only when a card is selected. A placeholder appears when Drive has
  not generated a thumbnail.

## Install

1. Save copies of your current Code.gs and media.js.
2. Replace Code.gs in the Media Upload API Apps Script project with the
   supplied Code.gs. Keep MediaTest.html if you use the test page.
3. In Apps Script, add Drive API under Services if it is not already available.
   The associated Google Cloud project also needs the Google Drive API enabled.
   The code calls the Drive REST API using UrlFetchApp.
4. Save. Run getGallery in the editor and complete any Google authorization
   prompts for your own project. Check that execution completes.
5. For a test release, use Deploy > Manage deployments > Edit > New version >
   Deploy. Keep the existing deployment URL if editing the same deployment.
   Updating a live deployment affects the live endpoint immediately.
6. Replace media.js in your GitHub repository. Check API_URL against the
   deployed /exec URL. Commit and push with GitHub Desktop.
7. Open media.html on GitHub Pages. Select a small photo and short video,
   upload, then open Watch. Check Drive for both files.
8. Test a 10 MiB file, then a larger file below 300 MiB. Check that a file
   above the limit is rejected. Test an interrupted upload and retry it
   without refreshing the page.

## Limits and expectations

The existing 8 MiB legacy upload path is retained for the Apps Script test page.
The new GitHub client uses chunked uploads. The 300 MiB limit is a target
implemented in the client and backend, not a guarantee that every upload will
finish within Google service quotas or network limits.

The proxy sends data through Apps Script and base64 adds overhead. This is
unlikely to match a direct resumable upload's speed. Two parallel files can
help with a batch, but may be slower on a limited connection. Cold thumbnail
requests can also be slow. Measure with your own files and connection.

Drive video processing can delay playback and thumbnails. New files inherit
the destination folder's sharing behavior. Verify viewing with your intended
audience before launch. Public uploads consume your Drive storage and Apps
Script quotas. This update does not implement abuse controls or a storage
budget, so it is not a production-ready public launch.

## References

- https://developers.google.com/workspace/drive/api/guides/manage-uploads
- https://developers.google.com/apps-script/guides/services/quotas
- https://developers.google.com/apps-script/reference/drive/file#getThumbnail()
