export const ALLOWED_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be"]);

export function normalizeYouTubeUrl(input) {
  let url;
  try { url = new URL(input); } catch { throw new Error("Malformed URL"); }
  if (url.username || url.password || url.port || url.protocol !== "https:" || !ALLOWED_HOSTS.has(url.hostname.toLowerCase())) throw new Error("Unsupported YouTube page");
  if (url.hostname === "youtu.be") {
    const id = url.pathname.split("/").filter(Boolean)[0];
    if (!id) throw new Error("Missing video ID");
    const next = new URL("https://www.youtube.com/watch");
    next.searchParams.set("v", id);
    for (const key of ["list", "index", "t"]) if (url.searchParams.has(key)) next.searchParams.set(key, url.searchParams.get(key));
    url = next;
  }
  const supported = url.pathname === "/watch" || url.pathname === "/playlist" || url.pathname.startsWith("/shorts/") || url.pathname.startsWith("/live/");
  if (!supported) throw new Error("Unsupported YouTube page");
  for (const key of ["v", "list"]) {
    if (url.searchParams.getAll(key).length > 1 || (url.searchParams.has(key) && !/^[a-zA-Z0-9_-]{1,160}$/.test(url.searchParams.get(key)))) throw new Error("Invalid ID");
  }
  if (/^\/(shorts|live)\//.test(url.pathname) && !/^\/(shorts|live)\/[a-zA-Z0-9_-]{1,160}\/?$/.test(url.pathname)) throw new Error("Invalid video path");
  const clean = new URL(url.origin + url.pathname.replace(/\/$/, ""));
  for (const key of ["v", "list", "index", "t", "start"]) if (url.searchParams.has(key)) clean.searchParams.set(key, url.searchParams.get(key));
  if (clean.pathname === "/watch" && !clean.searchParams.has("v") && !clean.searchParams.has("list")) throw new Error("Missing video ID");
  if (clean.pathname === "/playlist" && !clean.searchParams.has("list")) throw new Error("Missing playlist ID");
  return clean.toString();
}

export function pageType(url) {
  const parsed = new URL(url);
  if (parsed.pathname.startsWith("/shorts/")) return "Short";
  if (parsed.pathname.startsWith("/live/")) return "Livestream";
  if (parsed.hostname === "music.youtube.com") return "YouTube Music";
  if (parsed.pathname === "/playlist") return "Playlist";
  return "Video";
}
