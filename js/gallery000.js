const API_URL = "https://script.google.com/macros/s/AKfycbxMpOL6fJh_pkPxlMWQ8FVi3p14al89-SyORprCVnACDLMZLlXHFgbBGZIjECUDoI23/exec";

const uploadTab = document.getElementById("uploadTab");
const watchTab = document.getElementById("watchTab");

const uploadSection = document.getElementById("uploadSection");
const watchSection = document.getElementById("watchSection");

const gallery = document.getElementById("gallery");

uploadTab.addEventListener("click", () => {
  uploadSection.hidden = false;
  watchSection.hidden = true;
});

watchTab.addEventListener("click", () => {
  uploadSection.hidden = true;
  watchSection.hidden = false;
  loadGallery();
});

// async function loadGallery() {
//   gallery.textContent = "Loading media...";

//   try {
//     const response = await fetch(API_URL + "?action=gallery");
//     const data = await response.json();

//     if (!data.success) {
//       throw new Error(data.error || "Gallery failed to load");
//     }

//     gallery.replaceChildren();

//     if (data.files.length === 0) {
//       gallery.textContent = "No media uploaded yet.";
//       return;
//     }

//     data.files.forEach(file => {
//       const card = document.createElement("article");

//       const preview = document.createElement("iframe");
//       preview.src =
//         "https://drive.google.com/file/d/" +
//         file.id + "/preview";

//       preview.title = file.name;
//       preview.loading = "lazy";
//       preview.allowFullscreen = true;
//       preview.style.width = "100%";
//       preview.style.height = "220px";
//       preview.style.border = "0";
//       preview.style.borderRadius = "12px";

//       const title = document.createElement("p");
//       title.textContent = file.name;

//       card.append(preview, title);
//       gallery.appendChild(card);
//     });

//   } catch (error) {
//     gallery.textContent = "Could not load gallery: " + error.message;
//   }
// }

// temporary placeholder for gallery loading

async function loadGallery() {
  gallery.replaceChildren();

  const card = document.createElement("article");

  const image = document.createElement("img");
  image.src = "sample.jpg";
  image.alt = "Sample photo";

  const title = document.createElement("p");
  title.textContent = "Sample Photo";

  card.append(image, title);
  gallery.appendChild(card);
}


const fileInput = document.getElementById("mediaFile");
const uploadButton = document.getElementById("uploadButton");
const uploadStatus = document.getElementById("uploadStatus");

uploadButton.addEventListener("click", async () => {
  const file = fileInput.files[0];

  if (!file) {
    uploadStatus.textContent = "Please select a photo or video.";
    return;
  }

  if (!file.type.startsWith("image/") &&
      !file.type.startsWith("video/")) {
    uploadStatus.textContent = "Only photos and videos are supported.";
    return;
  }

  if (file.size > 8 * 1024 * 1024) {
    uploadStatus.textContent = "Please select a file under 8 MB.";
    return;
  }

  uploadButton.disabled = true;
  uploadStatus.textContent = "Uploading...";

  try {
    const base64 = await readFileAsBase64(file);

    const response = await fetch(API_URL, {
      method: "POST",
      body: JSON.stringify({
        name: file.name,
        mimeType: file.type,
        base64: base64
      })
    });

    const data = await response.json();

    if (!data.success) {
      throw new Error(data.error || "Upload failed");
    }

    uploadStatus.textContent = "Upload successful!";
    fileInput.value = "";

  } catch (error) {
    uploadStatus.textContent = "Upload failed: " + error.message;

  } finally {
    uploadButton.disabled = false;
  }
});

function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => {
      resolve(reader.result.split(",")[1]);
    };

    reader.onerror = () => reject(new Error("Could not read file"));

    reader.readAsDataURL(file);
  });
}