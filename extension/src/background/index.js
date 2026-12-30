const api = globalThis.browser || globalThis.chrome;
const HOST = "com.youtube_quick_downloader";
let port = null;
let connected = false;
let reconnectTimer = null;
const pending = new Map();
let jobs = {};
const quickClicks = new Map();
const CONTEXT_MENU_ID = "yqd-download-link";

function broadcast(message) { api.runtime.sendMessage(message).catch?.(() => {}); }

function connect() {
  if (port) return;
  try {
    port = api.runtime.connectNative(HOST);
    port.onMessage.addListener(onNativeMessage);
    port.onDisconnect.addListener(() => {
      port = null; connected = false;
      const error = api.runtime.lastError?.message || "Native companion disconnected";
      for (const { reject } of pending.values()) reject(new Error(error));
      pending.clear(); broadcast({ type: "NATIVE_STATUS", connected: false, error });
      clearTimeout(reconnectTimer); reconnectTimer = setTimeout(connect, 5000);
    });
    request("PING", {}).then(response => { connected = true; broadcast({ type: "NATIVE_STATUS", connected: true, versions: response.versions }); }).catch(() => {});
  } catch (error) { port = null; connected = false; broadcast({ type: "NATIVE_STATUS", connected: false, error: String(error) }); }
}

function onNativeMessage(message) {
  if (message.job) { jobs[message.job.id] = message.job; api.storage.local.set({ jobs }); }
  if (message.requestId && pending.has(message.requestId)) {
    const item = pending.get(message.requestId); pending.delete(message.requestId);
    message.type === "ERROR" ? item.reject(new Error(message.message)) : item.resolve(message);
  }
  broadcast({ type: "NATIVE_EVENT", message });
  if (message.type === "JOB_COMPLETED") api.storage.local.get("settings").then(result => {
    const settings = /** @type {any} */(result.settings || {});
    if (settings.notifications !== false) api.notifications?.create(`job-${message.job.id}`, { type: "basic", iconUrl: "icons/icon-96.svg", title: "Download completed", message: message.job.title || "Your file is ready" });
  });
}

function request(type, payload) {
  if (!port) connect();
  return new Promise((resolve, reject) => {
    if (!port) return reject(new Error("Native companion not installed"));
    const requestId = crypto.randomUUID();
    const timeout = setTimeout(() => { pending.delete(requestId); reject(new Error("Native companion timed out")); }, type === "GET_METADATA" ? 120000 : 15000);
    pending.set(requestId, { resolve: value => { clearTimeout(timeout); resolve(value); }, reject: error => { clearTimeout(timeout); reject(error); } });
    try { port.postMessage({ type, requestId, ...payload }); } catch (error) { pending.delete(requestId); clearTimeout(timeout); reject(error); }
  });
}

function defaultOptions(settings) {
  return {
    outputType: settings.defaultOutputType || "mp4", height: settings.defaultQuality === "best" ? null : settings.defaultQuality,
    mp4Mode: settings.mp4Mode || "best", prefer60fps: Boolean(settings.prefer60fps), bitrate: settings.mp3Bitrate || 320,
    embedThumbnail: settings.embedThumbnail !== false, embedMetadata: settings.embedMetadata !== false,
    useBrowserCookies: Boolean(settings.useBrowserCookies), cookieBrowser: settings.cookieBrowser || "firefox",
  };
}

function openDownloadUi(url) {
  api.storage.session?.set({ selectedUrl: url });
  const action = api.action || api.browserAction;
  if (action?.openPopup) action.openPopup().catch?.(() => api.tabs.create({ url: api.runtime.getURL(`popup/index.html?url=${encodeURIComponent(url)}`) }));
  else api.tabs.create({ url: api.runtime.getURL(`popup/index.html?url=${encodeURIComponent(url)}`) });
}

async function resetContextMenu() {
  if (!api.contextMenus) return;
  const create = async () => {
    const result = await api.storage.local.get("settings");
    const settings = result.settings || {};
    if (settings.extensionEnabled === false || settings.contextMenu === false) return;
    api.contextMenus.create({ id: CONTEXT_MENU_ID, title: "Download with YouTube Quick Downloader", contexts: ["link"], targetUrlPatterns: ["https://www.youtube.com/*", "https://music.youtube.com/*", "https://youtu.be/*"] });
  };
  if (globalThis.browser) await api.contextMenus.removeAll().then(create);
  else api.contextMenus.removeAll(create);
}

api.runtime.onMessage.addListener((message, _sender) => {
  if (message.type === "GET_STATUS") return Promise.resolve({ connected, jobs, error: connected ? null : "Downloader not installed" });
  if (message.type === "NATIVE_REQUEST") return request(message.requestType, message.payload || {});
  if (message.type === "OPEN_PROGRESS") { api.tabs.create({ url: api.runtime.getURL("progress/index.html") }); return Promise.resolve({ ok: true }); }
  if (message.type === "OPEN_OPTIONS") { api.runtime.openOptionsPage(); return Promise.resolve({ ok: true }); }
  if (message.type === "CONTENT_DOWNLOAD") {
    if (message.quick) {
      return api.storage.local.get("settings").then(result => {
        const settings = /** @type {any} */(result.settings || {});
        if (!settings.quickDownload) return { ok: false, reason: "Quick download is disabled" };
        const now = Date.now(), previous = quickClicks.get(message.url) || 0;
        if (now - previous < 2000) return { ok: false, reason: "Duplicate click ignored" };
        quickClicks.set(message.url, now);
        return request("START_DOWNLOAD", { url: message.url, options: defaultOptions(settings) });
      });
    }
    openDownloadUi(message.url);
    return Promise.resolve({ ok: true });
  }
  if (message.type === "BATCH_DOWNLOAD") {
    const urls = [...new Set(Array.isArray(message.urls) ? message.urls : [])];
    if (urls.length > 50) return Promise.reject(new Error("Select at most 50 videos per batch"));
    return api.storage.local.get("settings").then(async result => {
      const options = defaultOptions(result.settings || {});
      const results = [];
      for (const url of urls) {
        try { await request("START_DOWNLOAD", { url, options }); results.push({ url, queued: true }); }
        catch (error) { results.push({ url, queued: false, error: error.message }); }
      }
      return { results };
    });
  }
  return false;
});

api.contextMenus?.onClicked.addListener(info => { if (info.menuItemId === CONTEXT_MENU_ID && info.linkUrl) openDownloadUi(info.linkUrl); });
api.storage.onChanged.addListener(changes => { if (changes.settings) resetContextMenu(); });
api.runtime.onInstalled.addListener(() => { connect(); resetContextMenu(); });
resetContextMenu();
connect();
