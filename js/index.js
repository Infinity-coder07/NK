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
