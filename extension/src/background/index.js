if (!globalThis.yqdPolicy) globalThis.importScripts("../shared/policy.js");
const api = globalThis.browser || globalThis.chrome;
const HOST = "com.youtube_quick_downloader";
let port = null;
let connected = false;
let reconnectTimer = null;
const pending = new Map();
api.storage.local.remove?.("jobs");
const quickClicks = new Map();
const CONTEXT_MENU_ID = "yqd-download-link";

function broadcast(message) { api.runtime.sendMessage(message).catch?.(() => {}); }

function connect() {
  if (port) return;
  try {
    port = api.runtime.connectNative(HOST);
    port.onMessage.addListener(onNativeMessage);
    port.onDisconnect.addListener(() => {
      port = null; connected = false; quickClicks.clear();
      const error = api.runtime.lastError?.message || "Native companion disconnected";
      for (const { reject } of pending.values()) reject(new Error(error));
      pending.clear(); broadcast({ type: "NATIVE_STATUS", connected: false, error });
      clearTimeout(reconnectTimer); reconnectTimer = setTimeout(connect, 5000);
    });
    request("PING", {}).then(response => { connected = true; broadcast({ type: "NATIVE_STATUS", connected: true, versions: response.versions }); }).catch(() => {});
  } catch (error) { port = null; connected = false; broadcast({ type: "NATIVE_STATUS", connected: false, error: String(error) }); }
}

function onNativeMessage(message) {
  if (message.requestId && pending.has(message.requestId)) {
    const item = pending.get(message.requestId); pending.delete(message.requestId);
    message.type === "ERROR" ? item.reject(Object.assign(new Error(message.message), { rejected:true })) : item.resolve(message);
  }
  if (message.job) broadcast({ type: "NATIVE_EVENT", message });
  if (message.type === "JOB_COMPLETED") api.storage.local.get("settings").then(result => {
    const settings = /** @type {any} */(result.settings || {});
    if (settings.notifications !== false) api.notifications?.create(`job-${message.job.id}`, { type: "basic", iconUrl: "icons/icon-96.svg", title: "Download completed", message: message.job.title || "Your file is ready" });
  });
}

async function request(type, payload) {
  const requestId = crypto.randomUUID();
  const original = port;
  try {
    return await exchange(type, payload, requestId);
  } catch (error) {
    if (!["START_DOWNLOAD","RETRY_JOB"].includes(type) || error.rejected) throw error;
    if (original && original === port) {
      // FIFO control dispatch makes this a barrier after the original start.
      const reply = await exchange("GET_JOBS", {}, crypto.randomUUID()).catch(() => null);
      const job = reply?.jobs.find(item => item.startId === requestId);
      if (job) return { type: "JOB_CREATED", job };
      if (reply) throw new Error("No matching job. Check Downloads before retrying");
    }
    throw new Error("Start unconfirmed. Check Downloads and the destination before retrying");
  }
}

function exchange(type, payload, requestId) {
  if (!port) connect();
  return new Promise((resolve, reject) => {
    if (!port) return reject(new Error("Native companion not installed"));

    const timeout = setTimeout(() => { pending.delete(requestId); reject(new Error("Native companion timed out")); }, type === "GET_METADATA" ? 120000 : 15000);
    pending.set(requestId, { resolve: value => { clearTimeout(timeout); resolve(value); }, reject: error => { clearTimeout(timeout); reject(error); } });
    try { port.postMessage({ ...payload, type, requestId }); } catch (error) { pending.delete(requestId); clearTimeout(timeout); reject(error); }
  });
}

const defaultOptions = globalThis.yqdPolicy.options;

async function openDownloadUi(url) {
  await api.storage.session?.set({ selectedUrl: {url, time:Date.now()} });
  const action = api.action || api.browserAction;
  if (action?.openPopup && api.storage.session) {
    try { await action.openPopup(); return; } catch { /* Firefox may require a direct gesture. */ }
  }
  await api.storage.session?.remove("selectedUrl");
  await api.tabs.create({url:api.runtime.getURL("popup/index.html?url="+encodeURIComponent(url))});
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

// All extension pages submit patches here so independent saves share one writer.
let pendingSave = Promise.resolve();
function save(changes) {
  const write = pendingSave.then(async () => {
    const stored = await api.storage.local.get("settings");
    const current = globalThis.yqdPolicy.normalize(stored.settings);
    const clipboardConsentVersion = changes.clipboardDetection === true ? 1 : current.clipboardConsentVersion;
    const settings = globalThis.yqdPolicy.normalize({...current, ...changes, clipboardConsentVersion});
    await api.storage.local.set({settings});
    return {settings};
  });
  pendingSave = write.then(() => {}, () => {});
  return write;
}

let batchActive = false;
function handle(message) {
  if (message.type === "SAVE_SETTINGS") return save(message.changes);
  if (message.type === "GET_STATUS") return Promise.resolve({ connected, error: connected ? null : "Downloader not installed" });
  if (message.type === "NATIVE_REQUEST") return request(message.requestType, message.payload || {});
  if (message.type === "OPEN_PROGRESS") { api.tabs.create({ url: api.runtime.getURL("progress/index.html") }); return Promise.resolve({ ok: true }); }
  if (message.type === "OPEN_OPTIONS") { api.runtime.openOptionsPage(); return Promise.resolve({ ok: true }); }
  if (message.type === "CONTENT_DOWNLOAD") {
    if (message.quick) {
      return api.storage.local.get("settings").then(result => {
        const settings = /** @type {any} */(result.settings || {});
        if (!globalThis.yqdPolicy.normalize(settings).quickDownload || settings.extensionEnabled === false) return { ok: false, reason: "Quick download is disabled" };
        const now = Date.now(), previous = quickClicks.get(message.url) || 0;
        if (now - previous < 2000) return { ok: false, reason: "Duplicate click ignored" };
        for (const [url, when] of quickClicks) if (now - when >= 2000) quickClicks.delete(url);
        quickClicks.set(message.url, now);
        return request("START_DOWNLOAD", { url: message.url, options: defaultOptions(settings) });
      });
    }
    return openDownloadUi(message.url).then(()=>({ok:true}));
  }
  if (message.type === "BATCH_DOWNLOAD") {
    const urls = [...new Set(Array.isArray(message.urls) ? message.urls : [])];
    if (urls.length > 50) return Promise.reject(new Error("Select at most 50 videos per batch"));
    if (batchActive) return Promise.reject(new Error("A batch is already being queued"));
    batchActive = true;
    return api.storage.local.get("settings").then(async result => {
      if (result.settings?.extensionEnabled === false) throw new Error("Page actions disabled");
      const options = defaultOptions(result.settings || {});
      const results = [];
      for (const url of urls) {
        try { await request("START_DOWNLOAD", { url, options }); results.push({ url, queued: true }); }
        catch (error) { results.push({ url, queued: false, error: error.message }); }
      }
      return { results };
    }).finally(() => { batchActive = false; });
  }
  return false;
}

api.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender?.url && !sender.url.startsWith(api.runtime.getURL("")) &&
      !["CONTENT_DOWNLOAD","BATCH_DOWNLOAD"].includes(message.type)) return false;
  const reply = handle(message);
  if (!reply || globalThis.browser) return reply;
  reply.then(respond, error => respond({ requestError: error.message }));
  return true;
});

api.contextMenus?.onClicked.addListener(info => { if (info.menuItemId === CONTEXT_MENU_ID && info.linkUrl) openDownloadUi(info.linkUrl); });
api.storage.onChanged.addListener(changes => { if (changes.settings) resetContextMenu(); });
api.runtime.onInstalled.addListener(() => { connect(); resetContextMenu(); });
resetContextMenu();
connect();
