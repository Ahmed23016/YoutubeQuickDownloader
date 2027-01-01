import { getSettings, saveSettings } from "../shared/settings.js";

const api = globalThis.browser || globalThis.chrome;
const $ = id => document.getElementById(id);
const form = /** @type {HTMLFormElement} */($("form"));
const save = /** @type {HTMLButtonElement} */($("save"));
const discard = /** @type {HTMLButtonElement} */($("discard"));
const status = $("saved");
const fieldsets = form.querySelectorAll("fieldset");
let committed;
let saving = false;
let deferred;
let checkVersion = 0;

function patch() {
  const changes = {};
  for (const [name, value] of Object.entries(committed)) {
    const field = form.elements[name];
    if (!field) continue;
    const input = field.type === "checkbox" ? field.checked : field.value;
    if (String(input) !== String(value)) changes[name] = input;
  }
  return changes;
}

function apply(settings, draft = {}) {
  committed = settings;
  for (const [name, value] of Object.entries({...settings, ...draft})) {
    const field = form.elements[name];
    if (!field) continue;
    if (field.type === "checkbox") field.checked = value;
    else field.value = String(value);
  }
}

function update(message) {
  const changes = committed ? patch() : {};
  const dirty = Object.keys(changes).length > 0;
  const draft = {...committed, ...changes};
  const fallback = draft.defaultOutputType === "original-audio" &&
    globalThis.yqdPolicy.options(draft).outputType === "mp4";
  const effective = $("effectiveFormat");
  effective.hidden = !fallback;
  effective.textContent = fallback
    ? (dirty ? "Effective default after saving" : "Effective default") +
      " · MP4 video while Original audio is unavailable. The Original audio preference is kept."
    : "";
  $("form").dataset.dirty = String(dirty);
  save.disabled = discard.disabled = saving || !dirty;
  fieldsets.forEach(fieldset => { fieldset.disabled = saving || !committed; });
  const text = message || (dirty ? "Unsaved changes" : "Preferences up to date");
  if (status.textContent !== text) status.textContent = text;
}

form.oninput = () => update();
discard.onclick = () => {
  if (!committed || saving) return;
  const focused = document.activeElement === discard || document.activeElement === save;
  apply(committed);
  update("Changes discarded");
  if (focused) status.focus();
};
form.onsubmit = async event => {
  event.preventDefault();
  if (!committed || saving || !form.reportValidity()) return;
  const changes = patch();
  if (!Object.keys(changes).length) return;
  const focused = form.contains?.(document.activeElement) || document.activeElement === save;
  saving = true;
  deferred = undefined;
  update("Saving settings…");
  if (focused) status.focus();
  let message;
  try {
    const saved = await saveSettings(changes);
    const latest = await getSettings().catch(() => deferred || saved);
    apply(latest);
    message = "Settings saved";
  } catch {
    if (deferred) apply(deferred, changes);
    message = "Could not save settings. Your changes are still here.";
  } finally {
    saving = false;
    update(message);
    if (document.activeElement === status) status.scrollIntoView?.({block: "nearest"});
  }
};

function onSettingsChanged(changes, area) {
  if (area !== "local" || !changes.settings) return;
  const next = globalThis.yqdPolicy.normalize(changes.settings.newValue);
  if (saving || !committed) deferred = next;
  else {
    apply(next, patch());
    update();
  }
}

function showCompanion(versions) {
  const companion = $("companion");
  companion.dataset.state = versions ? "connected" : "unavailable";
  if (!versions) {
    companion.textContent = "Connection or media tools unavailable. Open setup and run the installation checker.";
    return;
  }
  const details = [["Companion", versions.companion], ["yt-dlp", versions.ytDlp],
    ["FFmpeg", versions.ffmpeg], ["FFprobe", versions.ffprobe]]
    .filter(([, value]) => value).map(([label, value]) => label + " " + value);
  companion.textContent = ["Companion connected", ...details].join(" · ");
}

async function checkCompanion() {
  const current = ++checkVersion;
  $("companion").textContent = "Checking companion…";
  try {
    const pong = await api.runtime.sendMessage({type: "NATIVE_REQUEST", requestType: "PING", payload: {}});
    if (current === checkVersion) showCompanion(pong?.versions);
  } catch {
    if (current === checkVersion) showCompanion(null);
  }
}

$("check").onclick = checkCompanion;
api.runtime.onMessage?.addListener(event => {
  if (event.type !== "NATIVE_STATUS") return;
  ++checkVersion;
  showCompanion(event.connected ? event.versions : null);
});
api.storage.onChanged?.addListener(onSettingsChanged);
getSettings().then(settings => {
  apply(deferred || settings);
  update();
}).catch(() => update("Could not load preferences. Reopen Settings to try again."));
checkCompanion();
