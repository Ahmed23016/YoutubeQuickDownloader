export const DEFAULT_SETTINGS = Object.freeze({
  extensionEnabled: true, downloadButton: true, quickDownload: false, notifications: true, theme: "system",
  defaultOutputType: "mp4", defaultQuality: "best", mp4Mode: "best", prefer60fps: false,
  preferHdr: false, allowTranscoding: true, warnLarge: true, mp3Bitrate: 320, embedThumbnail: true,
  embedMetadata: true, originalAudio: true, playlistDefault: "current", createPlaylistFolder: true,
  addPlaylistIndex: true, skipUnavailable: true, useBrowserCookies: false, cookieBrowser: "firefox",
  maxConcurrentJobs: 2, keepPartials: true, retryCount: 2, logging: false, updateChecks: true,
  thumbnailButtons: true, contextMenu: true, urlInput: true, clipboardDetection: true,
  keyboardShortcut: true, selectionMode: true,
});

export async function getSettings() {
  const api = globalThis.browser || globalThis.chrome;
  const stored = await api.storage.local.get("settings");
  return { ...DEFAULT_SETTINGS, ...(stored.settings || {}) };
}

export async function saveSettings(settings) {
  const api = globalThis.browser || globalThis.chrome;
  const allowed = Object.fromEntries(Object.keys(DEFAULT_SETTINGS).map(key => [key, settings[key] ?? DEFAULT_SETTINGS[key]]));
  await api.storage.local.set({ settings: allowed });
  return allowed;
}
