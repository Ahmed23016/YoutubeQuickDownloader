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
  if (query) return query;
  const session = await api.storage.session?.get("selectedUrl");
  if (session?.selectedUrl) { api.storage.session.remove("selectedUrl"); return session.selectedUrl; }
  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  return tab?.url;
}

function configureMethods() {
  document.querySelectorAll("input[data-method]").forEach(input => {
    const field = /** @type {HTMLInputElement} */(input);
    field.checked = Boolean(settings[field.dataset.method]);
    field.onchange = async () => {
      settings = await saveSettings({ ...settings, [field.dataset.method]: field.checked });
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

async function detectClipboard() {
  if (!settings.clipboardDetection) return;
  try {
    const text = await globalThis.navigator.clipboard.readText();
    copiedUrl = normalizeYouTubeUrl(text.trim());
    $("clipboard").textContent = "Use copied YouTube link";
  } catch { copiedUrl = undefined; }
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
    nativeStatus(false, error.message.includes("host") ? "Downloader not installed" : error.message);
  }
}

async function load() {
  settings = await getSettings();
  $("mp4Mode").value = settings.mp4Mode;
  $("bitrate").value = String(settings.mp3Bitrate);
  $("thumbnailCover").checked = settings.embedThumbnail;
  $("originalTab").hidden = !settings.originalAudio;
  setType(settings.defaultOutputType === "original-audio" && !settings.originalAudio ? "mp4" : settings.defaultOutputType);
  configureMethods();
  await detectClipboard();
  await loadMedia(await activeUrl());
}

function render(data) {
  metadata = data; $("loading").hidden = true; $("unsupported").hidden = true; $("media").hidden = false;
  $("thumbnail").src = data.thumbnail || "../icons/icon-96.svg";
  $("title").textContent = data.title || "Untitled"; $("byline").textContent = data.channel || "Unknown channel";
  $("facts").innerHTML = [duration(data.duration), pageType(url), data.id && `ID ${data.id}`, data.isLive && "Live", data.playlist && `${data.playlistCount ?? "?"} items`]
    .filter(Boolean).map(value => `<span>${escapeHtml(value)}</span>`).join("");
  const quality = $("quality");
  quality.innerHTML = '<option value="">Best available</option>' + data.qualities.map(item => `<option value="${item.height}">${item.height}p${item.fps >= 50 ? ` ${item.fps} FPS` : ""} · ${item.codec || "unknown"}${item.hdr ? " · HDR" : ""}</option>`).join("");
  if (settings.defaultQuality !== "best" && data.qualities.some(item => String(item.height) === String(settings.defaultQuality))) quality.value = String(settings.defaultQuality);
  $("playlistOptions").hidden = !data.playlist;
  $("playlist").disabled = Boolean(data.playlistOnly);
  $("playlist").value = data.playlist && (data.playlistOnly || settings.playlistDefault === "all") ? "true" : "false";
  $("liveWarning").hidden = !data.isLive; $("message").textContent = "Ready to download";
  $("download").disabled = false;
}

function escapeHtml(value) { const node = document.createElement("div"); node.textContent = String(value); return node.innerHTML; }
function setType(type) {
  outputType = type;
  document.querySelectorAll("button[data-type]").forEach(button => button.classList.toggle("active", /** @type {HTMLElement} */(button).dataset.type === type));
  $("videoOptions").hidden = type !== "mp4"; $("audioOptions").hidden = type !== "mp3"; $("originalOptions").hidden = type !== "original-audio";
}

document.querySelectorAll("button[data-type]").forEach(button => /** @type {HTMLButtonElement} */(button).onclick = () => setType(/** @type {HTMLElement} */(button).dataset.type));
$("urlForm").onsubmit = event => { event.preventDefault(); loadMedia($("urlInput").value.trim()); };
$("clipboard").onclick = () => copiedUrl && loadMedia(copiedUrl);
$("download").onclick = async () => {
  if (!metadata) return;
  if (metadata.playlist && $("playlist").value === "true" && !confirm("Download the entire playlist (up to 500 items)? Unavailable entries will be counted and skipped.")) return;
  if (metadata?.isLive && settings.warnLarge && !confirm("Active livestream downloads may run indefinitely and create a very large file. Continue?")) return;
  $("download").disabled = true; $("message").textContent = "Creating download job…";
  try {
    const response = await send("START_DOWNLOAD", { url, options: {
      outputType, height: $("quality").value || null, mp4Mode: $("mp4Mode").value, prefer60fps: settings.prefer60fps,
      bitrate: Number($("bitrate").value), embedThumbnail: $("thumbnailCover").checked, embedMetadata: settings.embedMetadata,
      playlist: metadata.playlist && $("playlist").value === "true", useBrowserCookies: settings.useBrowserCookies, cookieBrowser: settings.cookieBrowser,
    }});
    $("message").textContent = `Download queued: ${response.job.title || metadata.title}`;
    setTimeout(() => api.runtime.sendMessage({ type: "OPEN_PROGRESS" }), 400);
  } catch (error) { $("message").textContent = error.message; $("download").disabled = false; }
};
$("progress").onclick = () => api.runtime.sendMessage({ type: "OPEN_PROGRESS" });
$("settings").onclick = () => api.runtime.sendMessage({ type: "OPEN_OPTIONS" });
$("setup").onclick = () => api.tabs.create({ url: api.runtime.getURL("docs/installation.html") });
load();
