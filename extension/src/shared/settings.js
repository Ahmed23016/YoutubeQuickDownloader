import "./policy.js";

export const DEFAULT_SETTINGS = globalThis.yqdPolicy.defaults;

export async function getSettings() {
  const api = globalThis.browser || globalThis.chrome;
  const stored = await api.storage.local.get("settings");
  return globalThis.yqdPolicy.normalize(stored.settings);
}

export async function saveSettings(changes) {
  const api = globalThis.browser || globalThis.chrome;
  const next = globalThis.yqdPolicy.normalize({ ...await getSettings(), ...changes });
  await api.storage.local.set({settings: next});
  return next;
}
