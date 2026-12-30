(() => {
  const api = globalThis.browser || globalThis.chrome;
  const LINK_SELECTOR = 'a#thumbnail[href],a.yt-lockup-view-model__content-image[href],a.reel-item-endpoint[href],a.ytLockupViewModelContentImage[href]';
  let lastUrl = "";
  let settings = {extensionEnabled:false};
  let hoveredUrl = null;
  let selecting = false;
  let submitting = false;
  const selected = new Set();
  const enabled = key => settings[key] !== false;

  function supportedPage() {
    return /^(www\.|music\.)?youtube\.com$/.test(location.hostname) && (/^\/(watch|shorts\/|live\/|playlist)/.test(location.pathname));
  }

  function videoUrl(value) {
    try {
      const parsed = new URL(value, location.origin);
      if (!/^(www\.|music\.)?youtube\.com$/.test(parsed.hostname)) return null;
      if (parsed.pathname === "/watch" && parsed.searchParams.get("v")) return parsed.href;
      if (/^\/(shorts|live)\/[^/]+/.test(parsed.pathname)) return parsed.href;
      if (parsed.pathname === "/playlist" && parsed.searchParams.get("list")) return parsed.href;
    } catch { /* Ignore malformed page links. */ }
    return null;
  }

  function sendDownload(url, quick = false) {
    if (quick && !settings.quickDownload) quick = false;
    if (quick && enabled("warnLarge") && !confirm("Size unknown. This may be a large or live download. Queue current video?")) return;
    return api.runtime.sendMessage({ type: "CONTENT_DOWNLOAD", url, quick }).then(reply=>{
      if (reply?.requestError || reply?.reason) globalThis.alert(reply.requestError || reply.reason);
    }).catch(error=>globalThis.alert(error.message));
  }

  function injectWatchButton() {
    if (!enabled("extensionEnabled") || !enabled("downloadButton") || !supportedPage() || document.getElementById("yqd-download-button")) return;
    const target = document.querySelector("#top-level-buttons-computed") || document.querySelector("#actions") || document.querySelector("ytd-menu-renderer");
    if (!target) return;
    const button = document.createElement("button");
    button.id = "yqd-download-button"; button.type = "button"; button.title = "Open YouTube Quick Downloader";
    button.innerHTML = '<span aria-hidden="true">⇩</span><span>Download</span>';
    button.addEventListener("click", event => {
      event.preventDefault(); event.stopPropagation();
      sendDownload(location.href, event.ctrlKey && event.shiftKey);
    });
    target.prepend(button);
  }

  function decorateThumbnails() {
    if (!enabled("extensionEnabled") || (!enabled("thumbnailButtons") && !enabled("selectionMode"))) return;
    document.querySelectorAll(LINK_SELECTOR).forEach(node => {
      const anchor = /** @type {HTMLAnchorElement} */(node);
      if (anchor.dataset.yqdDecorated) return;
      const url = videoUrl(anchor.href);
      if (!url) return;
      anchor.dataset.yqdDecorated = "true";
      const holder = anchor.parentElement;
      if (!holder) return;
      holder.classList.add("yqd-thumbnail-holder");
      if (enabled("thumbnailButtons")) {
        const button = document.createElement("button");
        button.className = "yqd-thumbnail-download"; button.type = "button";
        button.title = "Download without opening this video"; button.setAttribute("aria-label", "Download video"); button.textContent = "⇩";
        button.onclick = event => {
          event.preventDefault(); event.stopPropagation();
          const current = videoUrl(anchor.href);
          if (current) sendDownload(current, event.ctrlKey && event.shiftKey);
        };
        holder.append(button);
      }
      if (enabled("selectionMode")) {
        const pick = document.createElement("button");
        pick.dataset.url = url; pick.className = "yqd-thumbnail-select"; pick.type = "button"; pick.hidden = !selecting;
        pick.title = "Select video"; pick.setAttribute("aria-label", "Select video"); pick.textContent = "✓";
        pick.onclick = event => {
          event.preventDefault(); event.stopPropagation();
          const url = videoUrl(anchor.href);
          if (!url) return;
          pick.dataset.url = url;
          if (selected.has(url)) { selected.delete(url); pick.classList.remove("selected"); }
          else { selected.add(url); pick.classList.add("selected"); }
          updateToolbar();
        };
        holder.append(pick);
      }
    });
  }

  function ensureSelectionLauncher() {
    let launcher = /** @type {HTMLButtonElement|null} */(document.getElementById("yqd-selection-launcher"));
    if (!enabled("extensionEnabled") || !enabled("selectionMode")) { launcher?.remove(); stopSelecting(); return; }
    if (launcher) return;
    launcher = document.createElement("button");
    launcher.id = "yqd-selection-launcher"; launcher.type = "button"; launcher.textContent = "Select videos";
    launcher.onclick = () => { selecting = true; launcher.hidden = true; document.querySelectorAll(".yqd-thumbnail-select").forEach(item => { /** @type {HTMLElement} */(item).hidden = false; }); updateToolbar(); };
    document.body.append(launcher);
  }

  function updateToolbar(message) {
    let toolbar = document.getElementById("yqd-selection-toolbar");
    if (!selecting) { toolbar?.remove(); return; }
    if (!toolbar) {
      toolbar = document.createElement("div"); toolbar.id = "yqd-selection-toolbar";
      toolbar.innerHTML = '<span></span><button type="button" data-action="download">Download selected</button><button type="button" data-action="close">Done</button>';
      /** @type {HTMLButtonElement} */(toolbar.querySelector('[data-action="close"]')).onclick = stopSelecting;
      /** @type {HTMLButtonElement} */(toolbar.querySelector('[data-action="download"]')).onclick = async event => {
        const button = /** @type {HTMLButtonElement} */(event.currentTarget);
        if (submitting || !selected.size) return;
        if (selected.size > 50) { updateToolbar("Select at most 50 per batch. All selections retained."); return; }
        if (enabled("warnLarge") && !confirm("Queue " + selected.size + " current videos? Sizes unknown. Live streams may run indefinitely.")) return;
        submitting = true;
        updateToolbar("Queueing…"); button.disabled = true;
        try {
          const response = await api.runtime.sendMessage({ type: "BATCH_DOWNLOAD", urls: [...selected] });
          if (response.requestError) throw new Error(response.requestError);
          const accepted = response.results.filter(item => item.queued);
          for (const item of accepted) selected.delete(item.url);
          document.querySelectorAll(".yqd-thumbnail-select.selected").forEach(item => {
            if (!selected.has(/** @type {HTMLElement} */(item).dataset.url)) item.classList.remove("selected");
          });
          const failures = response.results.filter(item => !item.queued)
            .map(item => item.url + " — " + (item.error || "Could not queue"));
          updateToolbar([accepted.length + " queued, " + selected.size + " still selected", ...failures].join(" · "));
        } catch (error) { updateToolbar(error.message || "Could not queue downloads"); }
        finally {
          submitting = false;
          button.disabled = selected.size === 0;
        }
      };
      document.body.append(toolbar);
    }
    toolbar.querySelector("span").textContent = message || `${selected.size} selected`;
    /** @type {HTMLButtonElement} */(toolbar.querySelector('[data-action="download"]')).disabled = submitting || selected.size === 0;
  }

  function stopSelecting() {
    selecting = false; selected.clear();
    document.getElementById("yqd-selection-toolbar")?.remove();
    const launcher = document.getElementById("yqd-selection-launcher"); if (launcher) launcher.hidden = false;
    document.querySelectorAll(".yqd-thumbnail-select").forEach(item => { /** @type {HTMLElement} */(item).hidden = true; item.classList.remove("selected"); });
  }

  function cleanupDecorations() {
    document.querySelectorAll(".yqd-thumbnail-download,.yqd-thumbnail-select").forEach(item => item.remove());
    document.querySelectorAll("[data-yqd-decorated]").forEach(item => { delete /** @type {HTMLElement} */(item).dataset.yqdDecorated; });
    document.querySelectorAll(".yqd-thumbnail-holder").forEach(item => item.classList.remove("yqd-thumbnail-holder"));
  }

  function tick() {
    if (lastUrl !== location.href) { lastUrl = location.href; document.getElementById("yqd-download-button")?.remove(); }
    injectWatchButton(); decorateThumbnails(); ensureSelectionLauncher();
  }

  document.addEventListener("mouseover", event => {
    const anchor = /** @type {HTMLElement} */(event.target)?.closest?.("a[href]");
    hoveredUrl = anchor ? videoUrl(/** @type {HTMLAnchorElement} */(anchor).href) : null;
  }, true);
  document.addEventListener("keydown", event => {
    if (!enabled("extensionEnabled") || !enabled("keyboardShortcut") || event.key.toLowerCase() !== "d" || !event.altKey || !event.shiftKey || !hoveredUrl) return;
    event.preventDefault(); event.stopPropagation(); sendDownload(hoveredUrl);
  }, true);

  let scheduled = false;
  new MutationObserver(() => {
    if (!scheduled) {
      scheduled = true;
      globalThis.requestAnimationFrame(() => { scheduled = false; tick(); });
    }
  }).observe(document.documentElement, { childList: true, subtree: true });
  api.storage.local.get("settings").then(result => { settings = result.settings || {}; tick(); });
  api.storage.onChanged.addListener(changes => {
    if (!changes.settings) return;
    settings = changes.settings.newValue || {};
    cleanupDecorations();
    if (!enabled("extensionEnabled") || !enabled("downloadButton")) document.getElementById("yqd-download-button")?.remove();
    tick();
  });
  addEventListener("yt-navigate-finish", tick);
})();
