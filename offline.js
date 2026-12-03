"use strict";

async function prepareOfflineMode() {
  const status = document.querySelector("#offline-status");
  if (location.protocol === "file:") {
    status.textContent = "本机离线版";
    return;
  }
  if (!navigator.serviceWorker) {
    status.textContent = "如需离线使用，请在手机系统浏览器中打开";
    return;
  }

  status.textContent = "正在保存离线版…";
  const retryMessage = "离线版尚未保存，请联网后刷新";
  try {
    const script = new URL("./sw.js", document.baseURI).href;
    // On an offline restart, an existing registration can already serve the app.
    const saved = await navigator.serviceWorker.getRegistration();
    const registration = saved?.active?.scriptURL === script
      ? saved
      : await navigator.serviceWorker.register(script);
    const worker = registration.active || registration.waiting || registration.installing;
    if (!worker) {
      status.textContent = retryMessage;
      return;
    }
    function showState() {
      if (worker.state === "activated") status.textContent = "可离线使用";
      if (worker.state === "redundant") status.textContent = retryMessage;
    }
    worker.addEventListener("statechange", showState);
    showState();
  } catch {
    status.textContent = retryMessage;
  }
}

prepareOfflineMode();
