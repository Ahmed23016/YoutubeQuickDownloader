import "./policy.js";

export const DEFAULT_SETTINGS = globalThis.yqdPolicy.defaults;

export async function getSettings() {
  const api = globalThis.browser || globalThis.chrome;
  const stored = await api.storage.local.get("settings");
  return globalThis.yqdPolicy.normalize(stored.settings);
}

export async function saveSettings(changes) {
  const api = globalThis.browser || globalThis.chrome;
  const response = await api.runtime.sendMessage({type:"SAVE_SETTINGS", changes});
  if (!response?.settings) throw new Error(response?.requestError || "Could not save settings");
  return response.settings;
}
