// Classic script shared by the MV2 background page, MV3 worker and extension pages.
globalThis.yqdPolicy = (() => {
  const defaults = {
    extensionEnabled:true, downloadButton:true, quickDownload:false, notifications:true,
    defaultOutputType:"mp4", defaultQuality:"best", mp4Mode:"best", prefer60fps:false,
    warnLarge:true, mp3Bitrate:320, embedThumbnail:true, embedMetadata:true,
    originalAudio:true, playlistDefault:"current", useBrowserCookies:false, cookieBrowser:"firefox",
    thumbnailButtons:true, contextMenu:true, urlInput:true, clipboardDetection:false,
    keyboardShortcut:true, selectionMode:true
  };
  Object.freeze(defaults);
  const choices = {
    defaultOutputType:["mp4","mp3","original-audio"], mp4Mode:["compatible","best"],
    playlistDefault:["current","all"], cookieBrowser:["firefox","chrome","edge","brave"],
    mp3Bitrate:[128,192,256,320]
  };
  function normalize(raw) {
    const settings = { ...defaults };
    for (const [key, fallback] of Object.entries(defaults)) {
      let value = raw?.[key];
      if (key === "defaultQuality") {
        if (/^[1-9]\d{1,3}$/.test(String(value))) settings[key] = String(value);
      } else if (typeof fallback === "boolean") {
        if (typeof value === "boolean") settings[key] = value;
      } else {
        if (key === "mp3Bitrate" && typeof value === "string") value = Number(value);
        if (choices[key]?.includes(value)) settings[key] = value;
      }
    }
    if (!choices.cookieBrowser.includes(raw?.cookieBrowser)) settings.useBrowserCookies = false;
    // Earlier releases saved true by default, even on unrelated settings edits.
    settings.clipboardDetection = settings.clipboardDetection && raw?.clipboardConsentVersion === 1;
    return {...settings, clipboardConsentVersion: settings.clipboardDetection ? 1 : 0};
  }
  function options(raw) {
    const s = normalize(raw);
    return {
      outputType: !s.originalAudio && s.defaultOutputType === "original-audio" ? "mp4" : s.defaultOutputType,
      height:s.defaultQuality === "best" ? null : Number(s.defaultQuality),
      mp4Mode:s.mp4Mode, prefer60fps:s.prefer60fps, bitrate:s.mp3Bitrate,
      embedThumbnail:s.embedThumbnail, embedMetadata:s.embedMetadata,
      useBrowserCookies:s.useBrowserCookies, cookieBrowser:s.cookieBrowser, playlist:false
    };
  }
  function summary(data, options) {
    const unknown = {bytes:null, warn:true};
    if (!data || options.playlist || data.isLive) return unknown;
    let bytes = data.audioBytes;
    if (options.outputType === "mp3") bytes = data.duration * options.bitrate * 125;
    if (options.outputType === "mp4") {
      const formats = data.qualities.filter(q => !options.height || q.height <= options.height);
      if (!formats.length || !bytes || formats.some(q => !q.estimatedSize)) return unknown;
      bytes += Math.max(...formats.map(q=>q.estimatedSize));
    }
    return bytes ? {bytes, warn:bytes >= 1024**3} : unknown;
  }
  return {defaults, normalize, options, summary};
})();
