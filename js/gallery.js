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

async function loadGallery() {
  gallery.textContent = "Loading gallery...";

  try {
    const response = await fetch(API_URL + "?action=gallery");
    const data = await response.json();

    if (!data.success) {
      throw new Error(data.error || "Gallery failed");
    }

    gallery.replaceChildren();

    if (!data.files.length) {
      gallery.textContent = "No media yet.";
      return;
    }

    for (const file of data.files) {
      const card = document.createElement("article");
      const preview = document.createElement("iframe");
      const title = document.createElement("p");

      preview.src =
        `https://drive.google.com/file/d/${file.id}/preview`;

      preview.title = file.name;
      preview.allowFullscreen = true;
      preview.loading = "lazy";
      preview.style.width = "100%";
      preview.style.height = "220px";
      preview.style.border = "0";

      title.textContent = file.name;
      card.append(preview, title);
      gallery.appendChild(card);
    }
  } catch (error) {
    gallery.textContent = "Could not load gallery: " + error.message;
  }
}

document.getElementById("uploadButton").disabled = true;
document.getElementById("uploadStatus").textContent =
  "Upload connection pending gallery test.";