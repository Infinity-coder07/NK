function hideLoadingScreen() {
  setTimeout(function () {
    document.getElementById("loading").style.display = "none";
  }, 1000);
}

if (document.readyState === "complete") {
  hideLoadingScreen();
} else {
  window.addEventListener("load", hideLoadingScreen, { once: true });
}

const carouselImages = [
  { src: "img/homepage/Image001.jpg", alt: "Nandankana event photo" },
  { src: "img/homepage/Image002.jpg", alt: "Nandankana event photo" },
  { src: "img/homepage/Image003.jpg", alt: "Nandankana event photo" },
  { src: "img/homepage/Image004.jpg", alt: "Nandankana event photo" },
  { src: "img/homepage/Image006.jpg", alt: "Nandankana event photo" },
  { src: "img/homepage/Image007.jpg", alt: "Nandankana event photo" },
  { src: "img/homepage/Image008.jpg", alt: "Nandankana event photo" },
  { src: "img/homepage/Image009.jpg", alt: "Nandankana event photo" },
  { src: "img/homepage/Image010.jpg", alt: "Nandankana event photo" },
  { src: "img/homepage/Image011.jpg", alt: "Nandankana event photo" },
  { src: "img/homepage/Image012.jpg", alt: "Nandankana event photo" },
  { src: "img/homepage/Image013.jpg", alt: "Nandankana event photo" },
  { src: "img/homepage/Image014.jpg", alt: "Nandankana event photo" },
  { src: "img/homepage/Image015.jpg", alt: "Nandankana event photo" },
  { src: "img/homepage/Image016.jpg", alt: "Nandankana event photo" },
  { src: "img/homepage/Image017.jpg", alt: "Nandankana event photo" },
  { src: "img/homepage/Image018.jpg", alt: "Nandankana event photo" },
  { src: "img/homepage/Image019.jpg", alt: "Nandankana event photo" },
  { src: "img/homepage/Image020.jpg", alt: "Nandankana event photo" },
  { src: "img/homepage/Image021.jpg", alt: "Nandankana event photo" },
  { src: "img/homepage/Image022.jpg", alt: "Nandankana event photo" },
  { src: "img/homepage/Image023.jpg", alt: "Nandankana event photo" },
  { src: "img/homepage/Image024.jpg", alt: "Nandankana event photo" },
  { src: "img/homepage/Image025.jpg", alt: "Nandankana event photo" },
  { src: "img/homepage/Image026.jpg", alt: "Nandankana event photo" },
  { src: "img/homepage/Image027.jpg", alt: "Nandankana event photo" },
  { src: "img/homepage/Image028.jpg", alt: "Nandankana event photo" },
  { src: "img/homepage/Image029.jpg", alt: "Nandankana event photo" },
  { src: "img/homepage/Image030.jpg", alt: "Nandankana event photo" },
  { src: "img/homepage/Image031.jpg", alt: "Nandankana event photo" },
  { src: "img/homepage/Image032.jpg", alt: "Nandankana event photo" },
  { src: "img/homepage/Image033.jpg", alt: "Nandankana event photo" },



  
];

function shuffleImages(images) {
  const shuffled = [...images];

  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const randomIndex = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[randomIndex]] = [
      shuffled[randomIndex],
      shuffled[index],
    ];
  }

  return shuffled;
}

let previousRowImages;

document.querySelectorAll(".carousel").forEach((carousel, rowIndex) => {
  const images = shuffleImages(carouselImages);
  if (
    previousRowImages &&
    images.every((image, index) => image.src === previousRowImages[index].src)
  ) {
    images.push(images.shift());
  }
  previousRowImages = images;

  const imageCount = images.length;
  let resumeTimer;
  let previousFrameTime;
  let pointerIsDown = false;
  let scrollRemainder = 0;

  function createImage({ src, alt }, isClone) {
    const item = document.createElement("div");
    item.className = "img";

    const image = document.createElement("img");
    image.alt = isClone ? "" : alt;
    image.loading = "lazy";
    image.draggable = false;
    image.addEventListener(
      "load",
      () => {
        item.classList.toggle(
          "is-portrait",
          image.naturalHeight > image.naturalWidth,
        );
      },
      { once: true },
    );
    image.src = src;
    item.appendChild(image);

    if (isClone) {
      item.setAttribute("aria-hidden", "true");
    }

    carousel.appendChild(item);
  }

  images.forEach((image) => createImage(image, false));
  images.forEach((image) => createImage(image, true));

  if (rowIndex === 1) {
    const gap = parseFloat(window.getComputedStyle(carousel).columnGap) || 0;
    carousel.scrollLeft = (carousel.children[0].offsetWidth + gap) / 2;
  }

  function pauseAndResume() {
    window.clearTimeout(resumeTimer);
    previousFrameTime = undefined;
    resumeTimer = window.setTimeout(() => {
      resumeTimer = undefined;
      previousFrameTime = undefined;
    }, 2500);
  }

  carousel.addEventListener("pointerdown", () => {
    pointerIsDown = true;
    pauseAndResume();
  });
  carousel.addEventListener("touchstart", pauseAndResume, { passive: true });
  carousel.addEventListener("touchend", pauseAndResume, { passive: true });
  window.addEventListener("pointerup", () => {
    if (pointerIsDown) {
      pointerIsDown = false;
      pauseAndResume();
    }
  });
  window.addEventListener("pointercancel", () => {
    if (pointerIsDown) {
      pointerIsDown = false;
      pauseAndResume();
    }
  });
  carousel.addEventListener(
    "wheel",
    (event) => {
      if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
        event.preventDefault();
        carousel.scrollLeft += event.deltaY;
      }
      pauseAndResume();
    },
    { passive: false },
  );

  function animate(time) {
    if (previousFrameTime !== undefined && !resumeTimer) {
      const elapsed = Math.min(time - previousFrameTime, 50);
      scrollRemainder += (28 * elapsed) / 1000;
      const pixelsToScroll = Math.floor(scrollRemainder);
      if (pixelsToScroll > 0) {
        carousel.scrollLeft += pixelsToScroll;
        scrollRemainder -= pixelsToScroll;
      }
    }
    previousFrameTime = time;

    const loopWidth =
      carousel.children[imageCount].offsetLeft -
      carousel.children[0].offsetLeft;
    if (loopWidth > 0 && carousel.scrollLeft >= loopWidth) {
      carousel.scrollLeft -= loopWidth;
    }

    window.requestAnimationFrame(animate);
  }

  window.requestAnimationFrame(animate);
});