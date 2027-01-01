(() => {
  const api = globalThis.browser || globalThis.chrome;
  const LINK_SELECTOR = 'a#thumbnail[href],a.yt-lockup-view-model__content-image[href],a.reel-item-endpoint[href],a.ytLockupViewModelContentImage[href]';
  let lastUrl = "";
  let settings = {extensionEnabled:false};
  let hoveredUrl = null;
  let selecting = false;
  let submitting = false;
  const selected = new Map();
  const decorated = new Map();
  let selectionVersion = 0;
  let selectionMessage = "";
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
    button.id = "yqd-download-button"; button.type = "button"; button.title = "Open YouTube Quick Downloader. Quick download uses saved defaults when enabled.";
    button.setAttribute("aria-label", "Download from this YouTube page");
    button.innerHTML = '<span aria-hidden="true">⇩</span><span>Download</span>';
    button.addEventListener("click", event => {
      event.preventDefault(); event.stopPropagation();
      sendDownload(location.href, event.ctrlKey && event.shiftKey);
    });
    target.prepend(button);
  }

  function removeDecoration(anchor, entry) {
    entry.download?.remove();
    entry.pick?.remove();
    decorated.delete(anchor);
    if (![...decorated.values()].some(other => other.holder === entry.holder)) entry.holder.classList.remove("yqd-thumbnail-holder");
  }

  function syncPicks() {
    for (const [anchor, {pick}] of decorated) {
      if (!pick) continue;
      const chosen = selected.has(videoUrl(anchor.href));
      pick.hidden = !selecting;
      pick.setAttribute("aria-pressed", String(chosen));
      if (chosen) pick.classList.add("selected");
      else pick.classList.remove("selected");
    }
  }

  function decorateThumbnails() {
    for (const [anchor, entry] of decorated) {
      if (anchor.isConnected === false || anchor.parentElement !== entry.holder || !videoUrl(anchor.href)) removeDecoration(anchor, entry);
    }
    if (!enabled("extensionEnabled") || (!enabled("thumbnailButtons") && !enabled("selectionMode"))) return;
    document.querySelectorAll(LINK_SELECTOR).forEach(node => {
      const anchor = /** @type {HTMLAnchorElement} */(node);
      const holder = anchor.parentElement;
      if (!holder || !videoUrl(anchor.href)) return;
      let entry = decorated.get(anchor);
      if (!entry) {
        entry = {holder, download: null, pick: null};
        decorated.set(anchor, entry);
      }
      holder.classList.add("yqd-thumbnail-holder");
      if (enabled("thumbnailButtons") && !entry.download) {
        const button = document.createElement("button");
        button.className = "yqd-thumbnail-download";
        button.type = "button";
        button.title = "Download video. Quick download uses saved defaults when enabled.";
        button.setAttribute("aria-label", "Download video");
        button.textContent = "↓";
        button.onclick = event => {
          event.preventDefault();
          event.stopPropagation();
          const current = videoUrl(anchor.href);
          if (current) sendDownload(current, event.ctrlKey && event.shiftKey);
        };
        entry.download = button;
      }
      if (enabled("selectionMode") && !entry.pick) {
        const pick = document.createElement("button");
        pick.className = "yqd-thumbnail-select";
        pick.type = "button";
        pick.title = "Select video";
        pick.setAttribute("aria-label", "Select video");
        pick.textContent = "✓";
        pick.onclick = event => {
          event.preventDefault();
          event.stopPropagation();
          const url = videoUrl(anchor.href);
          if (!selecting || !url) return;
          if (selected.has(url)) selected.delete(url);
          else selected.set(url, Symbol());
          selectionMessage = submitting ? "Queueing…" : "";
          updateToolbar();
        };
        entry.pick = pick;
      }
      if (entry.download && entry.download.parentElement !== holder) holder.append(entry.download);
      if (entry.pick && entry.pick.parentElement !== holder) holder.append(entry.pick);
    });
    syncPicks();
  }

  function ensureSelectionLauncher() {
    let launcher = /** @type {HTMLButtonElement|null} */(document.getElementById("yqd-selection-launcher"));
    if (!enabled("extensionEnabled") || !enabled("selectionMode")) { launcher?.remove(); stopSelecting(); return; }
    if (launcher) return;
    launcher = document.createElement("button");
    launcher.id = "yqd-selection-launcher"; launcher.type = "button"; launcher.textContent = "Select videos";
    launcher.setAttribute("aria-expanded", "false");
    launcher.setAttribute("aria-controls", "yqd-selection-toolbar");
    launcher.onclick = () => {
      selecting = true;
      if (!submitting) selectionMessage = "";
      launcher.hidden = true;
      launcher.setAttribute("aria-expanded", "true");
      updateToolbar();
      document.getElementById("yqd-selection-toolbar")?.querySelector("[data-action=close]")?.["focus"]?.();
    };
    document.body.append(launcher);
  }

  function updateToolbar() {
    syncPicks();
    let toolbar = document.getElementById("yqd-selection-toolbar");
    if (!selecting) { toolbar?.remove(); return; }
    if (!toolbar) {
      toolbar = document.createElement("div");
      toolbar.id = "yqd-selection-toolbar";
      toolbar.setAttribute("role", "group");
      toolbar.setAttribute("aria-label", "Video selection");
      toolbar.innerHTML = '<div class="yqd-selection-copy"><span role="status"></span><small>Uses saved defaults</small></div><div class="yqd-selection-actions"><button type="button" data-action="download">Download selected</button><button type="button" data-action="close">Done</button></div>';
      /** @type {HTMLButtonElement} */(toolbar.querySelector('[data-action="close"]')).onclick = () => {
        stopSelecting();
        document.getElementById("yqd-selection-launcher")?.focus?.();
      };
      /** @type {HTMLButtonElement} */(toolbar.querySelector('[data-action="download"]')).onclick = submitSelection;
      document.body.append(toolbar);
    }
    const label = toolbar.querySelector("span");
    const text = selectionMessage || (submitting ? "Queueing…" :
      selected.size > 50 ? selected.size + " selected · select at most 50 per batch" : selected.size + " selected");
    if (label.textContent !== text) label.textContent = text;
    /** @type {HTMLButtonElement} */(toolbar.querySelector('[data-action="download"]')).disabled = submitting || selected.size === 0;
  }

  async function submitSelection() {
    if (submitting || !selecting || !selected.size) return;
    if (selected.size > 50) {
      selectionMessage = "Select at most 50 per batch. All selections retained.";
      updateToolbar();
      return;
    }
    if (enabled("warnLarge") && !confirm("Queue " + selected.size + " current videos? Sizes unknown. Live streams may run indefinitely.")) return;
    const submitted = new Map(selected);
    const version = selectionVersion;
    submitting = true;
    selectionMessage = "Queueing…";
    updateToolbar();
    try {
      const response = await api.runtime.sendMessage({ type: "BATCH_DOWNLOAD", urls: [...submitted.keys()] });
      if (response?.requestError || !Array.isArray(response?.results)) throw new Error(response?.requestError);
      const outcomes = response.results.filter(item => submitted.has(item.url));
      const accepted = outcomes.filter(item => item.queued);
      if (version === selectionVersion) {
        for (const item of accepted) if (selected.get(item.url) === submitted.get(item.url)) selected.delete(item.url);
      }
      const failures = outcomes.filter(item => !item.queued)
        .map(item => item.url + " · " + (item.error || "Could not queue"));
      selectionMessage = [accepted.length + " queued, " + selected.size + " still selected", ...failures].join(" · ");
    } catch (error) {
      selectionMessage = error.message || "Batch unconfirmed. Check Downloads before trying again.";
    } finally {
      submitting = false;
      updateToolbar();
    }
  }

  function stopSelecting() {
    if (!selecting) return;
    selecting = false;
    selectionVersion++;
    selectionMessage = "";
    selected.clear();
    document.getElementById("yqd-selection-toolbar")?.remove();
    const launcher = document.getElementById("yqd-selection-launcher");
    if (launcher) {
      launcher.hidden = false;
      launcher.setAttribute("aria-expanded", "false");
    }
    syncPicks();
  }

  function cleanupDecorations() {
    for (const [anchor, entry] of decorated) removeDecoration(anchor, entry);
  }

  function tick() {
    if (lastUrl !== location.href) {
      lastUrl = location.href;
      hoveredUrl = null;
      document.getElementById("yqd-download-button")?.remove();
      stopSelecting();
    }
    injectWatchButton();
    decorateThumbnails();
    ensureSelectionLauncher();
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
  }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["href"] });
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
