(() => {
  const api = globalThis.browser || globalThis.chrome;
  let lastUrl = "";
  let extensionEnabled = true, buttonEnabled = true;
  function supported() { return /^(www\.|music\.)?youtube\.com$/.test(location.hostname) && (/^\/(watch|shorts\/|live\/|playlist)/.test(location.pathname)); }
  function inject() {
    if (!extensionEnabled || !buttonEnabled || !supported() || document.getElementById("yqd-download-button")) return;
    const target = document.querySelector("#top-level-buttons-computed") || document.querySelector("#actions") || document.querySelector("ytd-menu-renderer");
    if (!target) return;
    const button = document.createElement("button");
    button.id = "yqd-download-button"; button.type = "button"; button.title = "Open YouTube Quick Downloader";
    button.innerHTML = '<span aria-hidden="true">&#8681;</span><span>Download</span>';
    button.addEventListener("click", event => {
      event.preventDefault(); event.stopPropagation();
      api.runtime.sendMessage({ type: "CONTENT_DOWNLOAD", url: location.href, quick: event.ctrlKey && event.shiftKey });
    });
    target.prepend(button);
  }
  function tick() { if (lastUrl !== location.href) { lastUrl = location.href; document.getElementById("yqd-download-button")?.remove(); } inject(); }
  new MutationObserver(tick).observe(document.documentElement, { childList: true, subtree: true });
  api.storage.local.get("settings").then(result => { const settings=/** @type {any} */(result.settings||{}); extensionEnabled=settings.extensionEnabled!==false; buttonEnabled=settings.downloadButton!==false; tick(); });
  api.storage.onChanged.addListener(changes => { if (!changes.settings) return; const settings=changes.settings.newValue||{}; extensionEnabled=settings.extensionEnabled!==false; buttonEnabled=settings.downloadButton!==false; if (!extensionEnabled||!buttonEnabled) document.getElementById("yqd-download-button")?.remove(); else tick(); });
  addEventListener("yt-navigate-finish", tick); tick();
})();
