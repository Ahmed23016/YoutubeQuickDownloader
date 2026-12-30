import { normalizeYouTubeUrl, pageType } from "../shared/urls.js";
import { getSettings, saveSettings } from "../shared/settings.js";

const api = globalThis.browser || globalThis.chrome;
let url, metadata, settings, copiedUrl;
let outputType = "mp4";
let loadVersion = 0;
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
  $("clipboard").hidden = !settings.clipboardDetection || !copiedUrl;
  $("linkTools").hidden = !settings.urlInput && (!settings.clipboardDetection || !copiedUrl);
}

function applySettings(next) {
  const changed = settings.clipboardDetection !== next.clipboardDetection;
  settings = next;
  configureMethods();
  if (changed) detectClipboard();
}

let clipboardVersion = 0;
async function detectClipboard() {
  const version = ++clipboardVersion;
  copiedUrl = undefined;
  applyMethodVisibility();
  if (!settings.clipboardDetection) return;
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
}

async function loadMedia(input) {
  const version = ++loadVersion;
  showLoading();
  try { url = normalizeYouTubeUrl(input); }
  catch {
    if (version !== loadVersion) return;
    $("loading").hidden = true; $("unsupported").hidden = false;
    nativeStatus(false, "Unsupported YouTube link");
    return;
  }
  $("urlInput").value = url;
  try {
    const pong = await send("PING");
    if (version !== loadVersion) return;
    nativeStatus(true, `Downloader connected · yt-dlp ${pong.versions.ytDlp}`);
    const response = await send("GET_METADATA", { url, useBrowserCookies: settings.useBrowserCookies, cookieBrowser: settings.cookieBrowser });
    if (version === loadVersion) render(response.data);
  } catch (error) {
    if (version !== loadVersion) return;
    $("loading").hidden = true; $("unsupported").hidden = false;
    nativeStatus(false, error.message || "Request failed. Run the installation checker.");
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
  $("thumbnail").src = data.thumbnail || "../icons/icon-96.svg";
  $("title").textContent = data.title || "Untitled"; $("byline").textContent = data.channel || "Unknown channel";
  $("facts").innerHTML = [duration(data.duration), pageType(url), data.id && `ID ${data.id}`, data.isLive && "Live", data.playlist && `${data.playlistCount ?? "?"} items`]
    .filter(Boolean).map(value => `<span>${escapeHtml(value)}</span>`).join("");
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
  $("liveWarning").hidden = !data.isLive; $("message").textContent = "Ready to download";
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
  const scope = opts.playlist ? "Entire playlist · per-item limits" : "One item";
  const size = bytes ? "Approx. " + Math.ceil(bytes/1048576) + " MiB (estimate)" : "Size unknown";
  $("estimate").textContent = scope + " · " + size;
  $("download").disabled = false;
  $("download").textContent = opts.playlist ? "Download entire playlist" : "Download one item";
}
for (const id of ["quality","mp4Mode","playlist","bitrate"]) $(id).onchange = refreshSummary;

function escapeHtml(value) { const node = document.createElement("div"); node.textContent = String(value); return node.innerHTML; }
function setType(type) {
  outputType = type;
  refreshSummary();
  document.querySelectorAll("button[data-type]").forEach(button => button.classList.toggle("active", /** @type {HTMLElement} */(button).dataset.type === type));
  $("videoOptions").hidden = type !== "mp4"; $("audioOptions").hidden = type !== "mp3"; $("originalOptions").hidden = type !== "original-audio";
}

document.querySelectorAll("button[data-type]").forEach(button => /** @type {HTMLButtonElement} */(button).onclick = () => setType(/** @type {HTMLElement} */(button).dataset.type));
$("urlForm").onsubmit = event => { event.preventDefault(); loadMedia($("urlInput").value.trim()); };
$("clipboard").onclick = () => copiedUrl && loadMedia(copiedUrl);
$("download").onclick = async () => {
  if (!metadata) return;
  const options = selectedOptions();
  const version = loadVersion;
  if (options.playlist && !confirm("Download the entire playlist (up to 500 items)? May include large files or indefinite live streams. Unavailable entries count as skipped or failed.")) return;
  if (!options.playlist && settings.warnLarge && globalThis.yqdPolicy.summary(metadata, options).warn &&
      !confirm(metadata.isLive ? "Active livestreams may run indefinitely. Continue?" : "Large or unknown size. Allow extra space for processing. Continue?")) return;
  $("download").disabled = true; $("message").textContent = "Creating download job…";
  try {
    const response = await send("START_DOWNLOAD", { url, options });
    if (version !== loadVersion) return;
    $("message").textContent = `Download queued: ${response.job.title || metadata.title}`;
    setTimeout(() => api.runtime.sendMessage({ type: "OPEN_PROGRESS" }), 400);
  } catch (error) { if (version !== loadVersion) return; $("message").textContent = error.message; $("download").disabled = false; }
};
$("progress").onclick = () => api.runtime.sendMessage({ type: "OPEN_PROGRESS" });
$("settings").onclick = () => api.runtime.sendMessage({ type: "OPEN_OPTIONS" });
$("setup").onclick = () => api.tabs.create({ url: api.runtime.getURL("docs/installation.html") });
load().catch(()=>{ $("loading").hidden = true; nativeStatus(false,"Could not load preferences or active tab"); });
