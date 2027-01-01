import { normalizeYouTubeUrl, pageType } from "../shared/urls.js";
import { getSettings } from "../shared/settings.js";

const api = globalThis.browser || globalThis.chrome;
let url, metadata, settings, copiedUrl;
let outputType = "mp4";
let loadVersion = 0;
let submitting = false;
let submittedVersion = -1;
let sourceEditorOpen = false;
let sourceName;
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
    return {input: query, source: "YouTube action"};
  }
  const session = await api.storage.session?.get("selectedUrl");
  if (session?.selectedUrl) {
    await api.storage.session.remove("selectedUrl");
    if (Date.now() - session.selectedUrl.time < 10000) return {input: session.selectedUrl.url, source: "YouTube action"};
  }
  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  return {input: tab?.url, source: "Current tab"};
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
  applyMethodVisibility();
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

async function loadMedia(input, source, manual = false, initiated = manual) {
  const version = ++loadVersion;
  showLoading();
  if (initiated) $("loading").focus();
  try { url = normalizeYouTubeUrl(input); }
  catch {
    url = undefined;
    if (!companionKnown) $("native").lastElementChild.textContent = "Companion status available in Settings";
    sourceProblem("Choose a YouTube video", settings.urlInput ? "Open a video on YouTube or enter its link." : "Open a video on YouTube. You can enable link entry in Settings.");
    if (manual) {
      $("urlInput").setAttribute?.("aria-invalid", "true");
      $("sourceError").textContent = "Enter a valid YouTube video or playlist link.";
      $("urlInput").focus?.();
    }
    return;
  }
  sourceName = source;
  $("urlInput").value = url;
  try {
    const pong = await send("PING");
    if (version !== loadVersion) return;
    if (!pong?.versions) throw new Error("Missing companion response");
    nativeStatus(true, "Companion connected");
  } catch {
    if (version !== loadVersion) return;
    const ownsFocus = document.activeElement === $("loading");
    nativeStatus(false, "Companion unavailable");
    sourceProblem("Check companion setup", "The browser could not confirm a connection to the companion.", true, true);
    if (ownsFocus) $("emptyTitle").focus();
    return;
  }
  try {
    const response = await send("GET_METADATA", { url, useBrowserCookies: settings.useBrowserCookies, cookieBrowser: settings.cookieBrowser });
    if (version === loadVersion) {
      if (!response?.data) throw new Error("Video details were unavailable.");
      const ownsFocus = document.activeElement === $("loading");
      render(response.data);
      if (ownsFocus) $("title").focus();
    }
  } catch (error) {
    if (version !== loadVersion) return;
    const ownsFocus = document.activeElement === $("loading");
    sourceProblem("Could not load video details", error.message || "Try again or choose another link.", true);
    if (ownsFocus) $("emptyTitle").focus();
  }
}

async function load() {
  // A toolbar panel sizes to its document. A standalone extension tab sizes to its viewport.
  api.tabs.getCurrent?.().then(tab => {
    if (tab) document.documentElement.classList.add("extension-tab");
  }).catch(() => {});
  settings = await getSettings();
  $("mp4Mode").value = settings.mp4Mode;
  $("bitrate").value = String(settings.mp3Bitrate);
  $("thumbnailCover").checked = settings.embedThumbnail;
  $("originalTab").hidden = !settings.originalAudio;
  setType(globalThis.yqdPolicy.options(settings).outputType);
  applyMethodVisibility();
  api.storage.onChanged?.addListener((changes, area) => {
    if (area === "local" && changes.settings) applySettings(globalThis.yqdPolicy.normalize(changes.settings.newValue));
  });
  detectClipboard();
  const {input, source} = await activeUrl();
  if (!loadVersion) await loadMedia(input, source);
}

function render(data) {
  metadata = data; $("loading").hidden = true; $("unsupported").hidden = true; $("media").hidden = false;
  $("thumbnail").hidden = !data.thumbnail;
  $("thumbnail").onerror = () => { $("thumbnail").hidden = true; };
  if (data.thumbnail) $("thumbnail").src = data.thumbnail;
  sourceEditorOpen = false;
  applyMethodVisibility();
  $("title").textContent = data.title || "Untitled"; $("byline").textContent = data.channel || "Unknown channel";
  $("facts").textContent = [sourceName, data.duration && duration(data.duration), data.isLive ? "Live" : pageType(url),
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

const formatNames = {mp4: "MP4", mp3: "MP3", "original-audio": "Original audio"};

function optionSummary(opts) {
  if (opts.outputType === "mp4") return (opts.height ? "Up to " + opts.height + "p" : "Best available height") +
    (opts.mp4Mode === "compatible" ? " · Compatible" : " · Best quality");
  if (opts.outputType === "mp3") return opts.bitrate + " kbps · " + (opts.embedThumbnail ? "Cover art on" : "Cover art off");
  return "Source audio";
}

function inheritedOption(opts) {
  if (opts.outputType === "mp4") return opts.prefer60fps ? "Favor 50+ FPS" : "No 50+ FPS preference";
  if (opts.outputType === "mp3") return opts.embedMetadata ? "Embed metadata" : "Omit metadata";
  return "";
}

function refreshSummary() {
  if (!metadata) return;
  const opts = selectedOptions();
  const {bytes} = globalThis.yqdPolicy.summary(metadata, opts);
  const scope = opts.playlist ? "Entire playlist · per-item limits" : "One video";
  const size = bytes ? "Estimated " + Math.ceil(bytes/1048576) + " MiB" : "Size unknown";
  $("estimate").textContent = scope + " · " + size;
  $("optionSummary").textContent = optionSummary(opts);
  const inherited = inheritedOption(opts);
  $("inherited").textContent = inherited ? "Saved preference · " + inherited +
    (opts.prefer60fps && opts.outputType === "mp4" ? ", even at lower resolution" : "") : "";
  $("inherited").hidden = !$("inherited").textContent;
  $("destination").textContent = opts.outputType === "mp4" ? "Saves to your configured video folder" : "Saves to your configured audio folder";
  $("download").disabled = submitting || submittedVersion === loadVersion;
  const format = formatNames[opts.outputType];
  $("download").textContent = submitting ? "Waiting for acknowledgement…" : opts.playlist ? "Download playlist · " + format : "Download " + format;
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
  if (settings?.urlInput) loadMedia($("urlInput").value.trim(), "Entered link", true);
};
$("clipboard").onclick = () => {
  if (settings.urlInput && settings.clipboardDetection && copiedUrl) loadMedia(copiedUrl, "Copied link", false, true);
};
$("retrySource").onclick = () => { if (url) loadMedia(url, sourceName, false, true); };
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
  const submitted = [formatNames[options.outputType], optionSummary(options), inheritedOption(options),
    options.playlist ? "Entire playlist" : "One video"].filter(Boolean).join(" · ");
  $("message").textContent = "Starting " + submitted + " for “" + (title || "YouTube media") +
    "”. Changes below apply to the next request.";
  try {
    const response = await send("START_DOWNLOAD", { url, options });
    if (!response?.job) throw new Error("Start unconfirmed. Check Downloads and the destination before retrying.");
    submittedVersion = version;
    $("message").textContent = `Download accepted: ${response.job.title || title || "YouTube media"}`;
    if (version === loadVersion) setTimeout(() => {
      if (version === loadVersion) api.runtime.sendMessage({ type: "OPEN_PROGRESS" }).catch(() => {});
    }, 400);
  } catch (error) {
    const message = error.message;
    $("message").textContent = !message || /receiving end|port closed|message channel|extension context/i.test(message)
      ? "Start unconfirmed. Check Downloads and the destination before retrying."
      : message;
  } finally {
    submitting = false;
    refreshSummary();
  }
};
$("progress").onclick = () => api.runtime.sendMessage({ type: "OPEN_PROGRESS" });
$("settings").onclick = () => api.runtime.sendMessage({ type: "OPEN_OPTIONS" });
$("setup").onclick = () => api.tabs.create({ url: api.runtime.getURL("docs/installation.html") });
load().catch(()=>{ $("loading").hidden = true; sourceProblem("Could not open downloader", "Reopen the popup to load preferences and the active tab."); });
