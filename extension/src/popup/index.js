import { normalizeYouTubeUrl, pageType } from "../shared/urls.js";
import { getSettings, saveSettings } from "../shared/settings.js";

const api = globalThis.browser || globalThis.chrome;
let url, metadata, settings, copiedUrl;
let outputType = "mp4";
let loadVersion = 0;
let submitting = false;
let submittedVersion = -1;
let sourceEditorOpen = false;
let companionKnown = false;
/** @type {(id: string) => any} */
const $ = id => document.getElementById(id);
async function send(requestType, payload = {}) {
  const response = await api.runtime.sendMessage({ type: "NATIVE_REQUEST", requestType, payload });
  if (response?.requestError) throw new Error(response.requestError);
  return response;
}

function duration(seconds) {
  if (!seconds) return "Unknown duration";
  const h = Math.floor(seconds / 3600), m = Math.floor(seconds % 3600 / 60), s = Math.floor(seconds % 60);
  return [h, m, s].filter((_, index) => h || index).map(number => String(number).padStart(2, "0")).join(":");
}

function nativeStatus(ok, text) {
  companionKnown = true;
  $("native").className = `status ${ok ? "ok" : "error"}`;
  $("native").lastElementChild.textContent = text;
}

async function activeUrl() {
  const query = new URLSearchParams(location.search).get("url");
  if (query) {
    globalThis.history.replaceState(null, "", location.pathname);
    return query;
  }
  const session = await api.storage.session?.get("selectedUrl");
  if (session?.selectedUrl) {
    await api.storage.session.remove("selectedUrl");
    if (Date.now() - session.selectedUrl.time < 10000) return session.selectedUrl.url;
  }
  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  return tab?.url;
}

function configureMethods() {
  document.querySelectorAll("input[data-method]").forEach(input => {
    const field = /** @type {HTMLInputElement} */(input);
    field.checked = Boolean(settings[field.dataset.method]);
    field.onchange = async () => {
      try {
        applySettings(await saveSettings({ [field.dataset.method]: field.checked }));
      } catch {
        field.checked = !field.checked;
        $("methodSaved").textContent = "Could not save this preference";
        return;
      }
      applyMethodVisibility();
      $("methodSaved").textContent = "Saved";
      setTimeout(() => { $("methodSaved").textContent = ""; }, 1200);
    };
  });
  applyMethodVisibility();
}

function applyMethodVisibility() {
  $("urlForm").hidden = !settings.urlInput;
  $("clipboard").hidden = !settings.urlInput || !settings.clipboardDetection || !copiedUrl;
  $("change").hidden = !settings.urlInput || !metadata;
  $("change").setAttribute?.("aria-expanded", String(sourceEditorOpen));
  $("linkTools").hidden = !settings.urlInput || (Boolean(metadata) && !sourceEditorOpen);
}

function applySettings(next) {
  const changed = settings.clipboardDetection !== next.clipboardDetection || settings.urlInput !== next.urlInput;
  settings = next;
  $("originalTab").hidden = !settings.originalAudio;
  if (!settings.originalAudio && outputType === "original-audio") setType("mp4");
  configureMethods();
  if (changed) detectClipboard();
  refreshSummary();
}

let clipboardVersion = 0;
async function detectClipboard() {
  const version = ++clipboardVersion;
  copiedUrl = undefined;
  applyMethodVisibility();
  if (!settings.clipboardDetection || !settings.urlInput) return;
  try {
    const text = await globalThis.navigator.clipboard.readText();
    if (version !== clipboardVersion) return;
    copiedUrl = normalizeYouTubeUrl(text.trim());
    $("clipboard").textContent = "Use copied YouTube link";
  } catch { if (version !== clipboardVersion) return; }
  applyMethodVisibility();
}

function showLoading() {
  metadata = undefined;
  $("playlist").value = "false";
  $("playlist").disabled = false;
  $("download").disabled = true;
  $("unsupported").hidden = true;
  $("media").hidden = true;
  $("loading").hidden = false;
  $("retrySource").hidden = true;
  $("sourceError").textContent = "";
  $("urlInput").removeAttribute?.("aria-invalid");
  if (!submitting) $("message").textContent = "";
  applyMethodVisibility();
}

function sourceProblem(title, text, retry = false, setup = false) {
  $("loading").hidden = true;
  $("unsupported").hidden = false;
  $("emptyTitle").textContent = title;
  $("emptyText").textContent = text;
  $("retrySource").hidden = !retry;
  $("setup").hidden = !setup;
}

async function loadMedia(input, manual = false) {
  const version = ++loadVersion;
  showLoading();
  try { url = normalizeYouTubeUrl(input); }
  catch {
    url = undefined;
    if (!companionKnown) $("native").lastElementChild.textContent = "Companion status available in Settings";
    if (manual) {
      $("urlInput").setAttribute?.("aria-invalid", "true");
      $("sourceError").textContent = "Enter a valid YouTube video or playlist link.";
      $("urlInput").focus?.();
    }
    sourceProblem("Choose a YouTube video", settings.urlInput ? "Open a video on YouTube or enter its link." : "Open a video on YouTube. You can enable link entry in Settings.");
    return;
  }
  $("urlInput").value = url;
  try {
    const pong = await send("PING");
    if (version !== loadVersion) return;
    if (!pong?.versions) throw new Error("Missing companion response");
    nativeStatus(true, "Companion connected");
  } catch {
    if (version !== loadVersion) return;
    nativeStatus(false, "Companion unavailable");
    sourceProblem("Check companion setup", "The browser could not confirm a connection to the companion.", true, true);
    return;
  }
  try {
    const response = await send("GET_METADATA", { url, useBrowserCookies: settings.useBrowserCookies, cookieBrowser: settings.cookieBrowser });
    if (version === loadVersion) {
      if (!response?.data) throw new Error("Video details were unavailable.");
      render(response.data);
    }
  } catch (error) {
    if (version !== loadVersion) return;
    sourceProblem("Could not load video details", error.message || "Try again or choose another link.", true);
  }
}

async function load() {
  settings = await getSettings();
  $("mp4Mode").value = settings.mp4Mode;
  $("bitrate").value = String(settings.mp3Bitrate);
  $("thumbnailCover").checked = settings.embedThumbnail;
  $("originalTab").hidden = !settings.originalAudio;
  setType(globalThis.yqdPolicy.options(settings).outputType);
  configureMethods();
  api.storage.onChanged?.addListener((changes, area) => {
    if (area === "local" && changes.settings) applySettings(globalThis.yqdPolicy.normalize(changes.settings.newValue));
  });
  detectClipboard();
  const initialUrl = await activeUrl();
  if (!loadVersion) await loadMedia(initialUrl);
}

function render(data) {
  metadata = data; $("loading").hidden = true; $("unsupported").hidden = true; $("media").hidden = false;
  $("thumbnail").hidden = !data.thumbnail;
  $("thumbnail").onerror = () => { $("thumbnail").hidden = true; };
  if (data.thumbnail) $("thumbnail").src = data.thumbnail;
  sourceEditorOpen = false;
  applyMethodVisibility();
  $("title").textContent = data.title || "Untitled"; $("byline").textContent = data.channel || "Unknown channel";
  $("facts").textContent = [data.duration && duration(data.duration), data.isLive ? "Live" : pageType(url),
    data.playlist && data.playlistCount != null && `${data.playlistCount} items`].filter(Boolean).join(" · ");
  const quality = $("quality");
  const heights = new Set(data.qualities.map(item => Number(item.height)));
  if (settings.defaultQuality !== "best") heights.add(Number(settings.defaultQuality));
  quality.replaceChildren(document.createElement("option"));
  quality.firstChild.value = "";
  quality.firstChild.textContent = "Best available";
  for (const height of [...heights].sort((a,b)=>b-a)) {
    const option = document.createElement("option");
    option.value = String(height);
    option.textContent = "Up to " + height + "p" + (data.qualities.some(q=>q.height===height) ? "" : " (saved limit)");
    quality.append(option);
  }
  quality.value = settings.defaultQuality === "best" ? "" : settings.defaultQuality;
  $("playlistOptions").hidden = !data.playlist;
  $("playlist").disabled = Boolean(data.playlistOnly);
  $("playlist").value = data.playlist && (data.playlistOnly || settings.playlistDefault === "all") ? "true" : "false";
  $("liveWarning").hidden = !data.isLive;
  refreshSummary();
}

function selectedOptions() {
  return {...globalThis.yqdPolicy.options(settings), outputType, height:Number($("quality").value)||null,
    mp4Mode:$("mp4Mode").value, bitrate:Number($("bitrate").value), embedThumbnail:$("thumbnailCover").checked,
    playlist:Boolean(metadata?.playlist && $("playlist").value === "true")};
}

function refreshSummary() {
  if (!metadata) return;
  const opts = selectedOptions();
  const {bytes} = globalThis.yqdPolicy.summary(metadata, opts);
  const scope = opts.playlist ? "Entire playlist · per-item limits" : "One video";
  const size = bytes ? "Estimated " + Math.ceil(bytes/1048576) + " MiB" : "Size unknown";
  $("estimate").textContent = scope + " · " + size;
  $("optionSummary").textContent = {
    mp4: (opts.height ? "Up to " + opts.height + "p" : "Best available height") + (opts.mp4Mode === "compatible" ? " · Compatible" : " · Best quality"),
    mp3: opts.bitrate + " kbps · " + (opts.embedThumbnail ? "Cover art on" : "Cover art off"),
    "original-audio": "Source audio"
  }[opts.outputType];
  $("inherited").textContent = {
    mp4: opts.prefer60fps ? "Saved frame rate preference: favor 50+ FPS, even at lower resolution." : "Saved frame rate preference: no 50+ FPS preference.",
    mp3: opts.embedMetadata ? "Saved preference: embed metadata." : "Saved preference: omit metadata.",
    "original-audio": ""
  }[opts.outputType];
  $("inherited").hidden = !$("inherited").textContent;
  $("destination").textContent = opts.outputType === "mp4" ? "Saves to your configured video folder" : "Saves to your configured audio folder";
  $("download").disabled = submitting || submittedVersion === loadVersion;
  const format = {mp4:"MP4", mp3:"MP3", "original-audio":"original audio"}[opts.outputType];
  $("download").textContent = submitting ? "Starting download…" : opts.playlist ? "Download playlist · " + format : "Download " + format;
}
for (const id of ["quality","mp4Mode","playlist","bitrate","thumbnailCover"]) $(id).onchange = refreshSummary;

function setType(type) {
  outputType = type;
  document.querySelectorAll("input[data-type]").forEach(input => {
    const field = /** @type {HTMLInputElement} */(input);
    field.checked = field.dataset.type === type;
  });
  $("videoOptions").hidden = type !== "mp4";
  $("audioOptions").hidden = type !== "mp3";
  $("originalOptions").hidden = type !== "original-audio";
  refreshSummary();
}

document.querySelectorAll("input[data-type]").forEach(input => {
  const field = /** @type {HTMLInputElement} */(input);
  field.onchange = () => { if (field.checked) setType(field.dataset.type); };
});
$("change").onclick = () => {
  sourceEditorOpen = !sourceEditorOpen;
  applyMethodVisibility();
  if (sourceEditorOpen) $("urlInput").focus();
};
$("urlForm").onsubmit = event => {
  event.preventDefault();
  if (settings?.urlInput) loadMedia($("urlInput").value.trim(), true);
};
$("clipboard").onclick = () => {
  if (settings.urlInput && settings.clipboardDetection && copiedUrl) loadMedia(copiedUrl);
};
$("retrySource").onclick = () => { if (url) loadMedia(url); };
$("download").onclick = async () => {
  if (!metadata || submitting || submittedVersion === loadVersion) return;
  const options = selectedOptions();
  const version = loadVersion;
  const title = metadata.title;
  if (options.playlist && !confirm("Download the entire playlist (up to 500 items)? May include large files or indefinite live streams. Unavailable entries count as skipped or failed.")) return;
  if (!options.playlist && settings.warnLarge && globalThis.yqdPolicy.summary(metadata, options).warn &&
      !confirm(metadata.isLive ? "Active livestreams may run indefinitely. Continue?" : "Large or unknown size. Allow extra space for processing. Continue?")) return;
  submitting = true;
  refreshSummary();
  $("message").textContent = "Creating download job…";
  try {
    const response = await send("START_DOWNLOAD", { url, options });
    if (!response?.job) throw new Error("Start unconfirmed. Check Downloads and the destination before retrying.");
    submittedVersion = version;
    $("message").textContent = `Download accepted: ${response.job.title || title || "YouTube media"}`;
    if (version === loadVersion) setTimeout(() => {
      if (version === loadVersion) api.runtime.sendMessage({ type: "OPEN_PROGRESS" }).catch(() => {});
    }, 400);
  } catch (error) {
    $("message").textContent = error.message || "Start unconfirmed. Check Downloads and the destination before retrying.";
  } finally {
    submitting = false;
    refreshSummary();
  }
};
$("progress").onclick = () => api.runtime.sendMessage({ type: "OPEN_PROGRESS" });
$("settings").onclick = () => api.runtime.sendMessage({ type: "OPEN_OPTIONS" });
$("setup").onclick = () => api.tabs.create({ url: api.runtime.getURL("docs/installation.html") });
load().catch(()=>{ $("loading").hidden = true; sourceProblem("Could not open downloader", "Reopen the popup to load preferences and the active tab."); });
