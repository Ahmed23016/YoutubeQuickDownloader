import { normalizeYouTubeUrl, pageType } from "../shared/urls.js";
import { getSettings } from "../shared/settings.js";

const api = globalThis.browser || globalThis.chrome;
let url, metadata, settings;
let outputType = "mp4";
/** @type {(id: string) => any} */
const $ = id => document.getElementById(id);
const send = (requestType, payload = {}) => api.runtime.sendMessage({ type: "NATIVE_REQUEST", requestType, payload });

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

async function load() {
  settings = await getSettings();
  $("mp4Mode").value = settings.mp4Mode;
  $("bitrate").value = String(settings.mp3Bitrate);
  $("thumbnailCover").checked = settings.embedThumbnail;
  $("originalTab").hidden = !settings.originalAudio;
  setType(settings.defaultOutputType === "original-audio" && !settings.originalAudio ? "mp4" : settings.defaultOutputType);
  try { url = normalizeYouTubeUrl(await activeUrl()); }
  catch { $("loading").hidden = true; $("unsupported").hidden = false; nativeStatus(false, "Unsupported YouTube page"); return; }
  try {
    const pong = await send("PING");
    nativeStatus(true, `Downloader connected · yt-dlp ${pong.versions.ytDlp}`);
    const response = await send("GET_METADATA", { url, useBrowserCookies: settings.useBrowserCookies, cookieBrowser: settings.cookieBrowser });
    render(response.data);
  } catch (error) {
    $("loading").hidden = true; $("unsupported").hidden = false;
    nativeStatus(false, error.message.includes("host") ? "Downloader not installed" : error.message);
  }
}

function render(data) {
  metadata = data; $("loading").hidden = true; $("media").hidden = false;
  $("thumbnail").src = data.thumbnail || "../icons/icon-96.svg";
  $("title").textContent = data.title || "Untitled"; $("byline").textContent = data.channel || "Unknown channel";
  $("facts").innerHTML = [duration(data.duration), pageType(url), data.id && `ID ${data.id}`, data.isLive && "Live", data.playlist && `${data.playlistCount ?? "?"} items`]
    .filter(Boolean).map(value => `<span>${escapeHtml(value)}</span>`).join("");
  const quality = $("quality");
  quality.innerHTML = '<option value="">Best available</option>' + data.qualities.map(item => `<option value="${item.height}">${item.height}p${item.fps >= 50 ? ` ${item.fps} FPS` : ""} · ${item.codec || "unknown"}${item.hdr ? " · HDR" : ""}</option>`).join("");
  if (settings.defaultQuality !== "best" && data.qualities.some(item => String(item.height) === String(settings.defaultQuality))) quality.value = String(settings.defaultQuality);
  $("playlistOptions").hidden = !data.playlist;
  if (data.playlist) $("playlist").value = settings.playlistDefault === "all" ? "true" : "false";
  $("liveWarning").hidden = !data.isLive; $("message").textContent = "Ready to download";
}

function escapeHtml(value) { const node = document.createElement("div"); node.textContent = String(value); return node.innerHTML; }
function setType(type) {
  outputType = type;
  document.querySelectorAll("button[data-type]").forEach(button => button.classList.toggle("active", /** @type {HTMLElement} */(button).dataset.type === type));
  $("videoOptions").hidden = type !== "mp4"; $("audioOptions").hidden = type !== "mp3"; $("originalOptions").hidden = type !== "original-audio";
}

document.querySelectorAll("button[data-type]").forEach(button => /** @type {HTMLButtonElement} */(button).onclick = () => setType(/** @type {HTMLElement} */(button).dataset.type));
$("download").onclick = async () => {
  if (metadata?.isLive && settings.warnLarge && !confirm("Active livestream downloads may run indefinitely and create a very large file. Continue?")) return;
  $("download").disabled = true; $("message").textContent = "Creating download job…";
  try {
    const response = await send("START_DOWNLOAD", { url, options: {
      outputType, height: $("quality").value || null, mp4Mode: $("mp4Mode").value, prefer60fps: settings.prefer60fps,
      bitrate: Number($("bitrate").value), embedThumbnail: $("thumbnailCover").checked, embedMetadata: settings.embedMetadata,
      playlist: $("playlist").value === "true", useBrowserCookies: settings.useBrowserCookies, cookieBrowser: settings.cookieBrowser,
    }});
    $("message").textContent = `Download queued: ${response.job.title || metadata.title}`;
    setTimeout(() => api.runtime.sendMessage({ type: "OPEN_PROGRESS" }), 400);
  } catch (error) { $("message").textContent = error.message; $("download").disabled = false; }
};
$("progress").onclick = () => api.runtime.sendMessage({ type: "OPEN_PROGRESS" });
$("settings").onclick = () => api.runtime.sendMessage({ type: "OPEN_OPTIONS" });
$("setup").onclick = () => api.tabs.create({ url: api.runtime.getURL("docs/installation.html") });
load();
