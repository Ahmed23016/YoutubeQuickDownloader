const api = globalThis.browser || globalThis.chrome;
const terminal = new Set(["completed", "failed", "cancelled", "partial"]);
const retryable = new Set(["failed", "cancelled", "partial"]);
const labels = {
  queued: "Queued", "loading-metadata": "Loading media details", downloading: "Transferring",
  retrying: "Waiting to retry", merging: "Merging video and audio", remuxing: "Repackaging media",
  converting: "Converting audio", "embedding-metadata": "Adding metadata", verifying: "Verifying output",
  finalizing: "Finalizing and verifying", cancelling: "Cancelling", completed: "Completed",
  partial: "Partially completed", cancelled: "Cancelled", failed: "Failed"
};
const formats = {mp4: "MP4 video", mp3: "MP3 audio", "original-audio": "Original audio"};
const actions = {CANCEL_JOB: "Cancel", RETRY_JOB: "Retry", OPEN_OUTPUT_FOLDER: "Open folder"};
const $ = id => document.getElementById(id);
const jobs = new Map();
const cards = new Map();
const removed = new Set();
const pending = new Set();
let generation = 0;
let session = 0;
let connection = "loading";
let clearing = false;

async function send(requestType, payload = {}) {
  const result = await api.runtime.sendMessage({type: "NATIVE_REQUEST", requestType, payload});
  if (result?.requestError) throw new Error(result.requestError);
  return result;
}

function accept(job, acknowledgement = false) {
  const prior = jobs.get(job.id);
  if (removed.has(job.id) || (prior && (acknowledgement || terminal.has(prior.status) ||
      (job.revision ?? 0) < (prior.revision ?? 0)))) return;
  jobs.set(job.id, job);
}

function add(parent, tag, className = "", text = "") {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  parent.append(element);
  return element;
}

function setText(element, text) {
  if (element.textContent !== text) element.textContent = text;
  element.hidden = !text;
}

function units(value) {
  return (value / 1048576).toFixed(2) + " MiB";
}

function stream(job) {
  const {downloadedBytes, totalBytes, estimated, progress, speed, eta} = job;
  const bytes = [];
  if (Number.isFinite(downloadedBytes)) bytes.push(units(downloadedBytes) + " transferred");
  if (Number.isFinite(totalBytes)) bytes.push((estimated ? "estimated " : "") + units(totalBytes) + " total");
  return ["Current stream", bytes.join(" / "), Number.isFinite(progress) ? progress + "%" : "Progress unknown",
    Number.isFinite(speed) && units(speed) + "/s", Number.isFinite(eta) && "ETA " + eta + "s"].filter(Boolean).join(" · ");
}

function playlist(counts) {
  if (!counts) return "";
  const parts = [];
  if (Number.isFinite(counts.completed)) parts.push(counts.completed +
    (Number.isFinite(counts.total) ? " of " + counts.total : "") + " verified");
  else if (Number.isFinite(counts.total)) parts.push(counts.total + " items");
  for (const key of ["skipped", "failed", "cancelled"]) {
    if (Number.isFinite(counts[key])) parts.push(counts[key] + " " + key);
  }
  return parts.length ? "Playlist · " + parts.join(" · ") : "";
}

function verified(media, path) {
  const details = media && [media.container, media.video, media.audio, media.height && media.height + "p",
    media.fps && media.fps + " fps", Number(media.bitrate) > 0 && Math.round(Number(media.bitrate) / 1000) + " kbps audio"]
    .filter(Boolean).join(" · ");
  if (!details && !path) return "";
  const file = path?.split(/[\\/]/).at(-1);
  return ["Verified output", details, file].filter(Boolean).join(" · ");
}

function createCard(list, id) {
  const card = add(list, "article", "job surface");
  card.dataset.id = id;
  const top = add(card, "div", "top");
  const title = add(top, "h3", "title");
  const state = add(top, "span", "state");
  const bar = /** @type {HTMLProgressElement} */(add(card, "progress"));
  bar.max = 100;
  bar.setAttribute("aria-label", "Current stream progress");
  const request = add(card, "p", "muted");
  const metrics = add(card, "p", "muted");
  const counts = add(card, "p");
  const result = add(card, "p");
  const error = add(card, "p");
  const controls = add(card, "div", "actions");
  const buttons = new Map();
  for (const [type, text] of Object.entries(actions)) {
    const button = add(controls, "button", "", text);
    button.onclick = () => jobAction(id, type);
    buttons.set(type, button);
  }
  return {card, title, state, bar, request, metrics, counts, result, error, buttons};
}

function eligible(job, type) {
  if (type === "CANCEL_JOB") return !terminal.has(job.status) && job.status !== "cancelling";
  if (type === "RETRY_JOB") return retryable.has(job.status);
  return Boolean(job.outputPath);
}

function render() {
  let active = 0;
  let finished = 0;
  for (const [id, view] of cards) {
    if (!jobs.has(id)) { view.card.remove(); cards.delete(id); }
  }
  for (const [id, job] of jobs) {
    const done = terminal.has(job.status);
    const list = $(done ? "finishedJobs" : "jobs");
    if (done) finished++;
    else active++;
    let view = cards.get(id);
    if (!view) {
      view = createCard(list, id);
      cards.set(id, view);
    } else if (view.card.parentElement !== list) {
      const focused = /** @type {HTMLElement} */(document.activeElement);
      const restore = view.card.contains(focused);
      list.append(view.card);
      if (restore) focused.focus();
    }
    view.card.dataset.state = job.status;
    setText(view.title, job.title || job.url || "YouTube media");
    setText(view.state, labels[job.status] || "Working");
    const transferring = job.status === "downloading";
    view.bar.hidden = !transferring;
    if (transferring && Number.isFinite(job.progress)) view.bar.value = job.progress;
    else view.bar.removeAttribute("value");
    setText(view.request, formats[job.outputType] ? "Requested · " + formats[job.outputType] +
      (job.media?.requestedHeight ? " · Up to " + job.media.requestedHeight + "p" : "") : "");
    setText(view.metrics, transferring ? stream(job) :
      job.status === "cancelling" ? "Waiting for the current network or processing step to stop." : "");
    setText(view.counts, playlist(job.counts));
    setText(view.result, verified(job.media, job.outputPath));
    setText(view.error, job.error || "");
    for (const [type, button] of view.buttons) {
      button.hidden = !eligible(job, type);
      button.setAttribute("aria-disabled", String(connection === "disconnected" || pending.has(id) ||
        (clearing && type === "RETRY_JOB")));
    }
  }
  $("activeEmpty").hidden = connection !== "connected" || active > 0;
  $("finishedEmpty").hidden = connection !== "connected" || finished > 0;
  const clear = /** @type {HTMLButtonElement} */($("clear"));
  clear.disabled = connection !== "connected" || !finished || clearing || pending.size > 0;
}

function showConnection(state) {
  connection = state;
  $("connection").dataset.state = state;
  $("connectionText").textContent = {
    loading: "Connecting to the companion…",
    connected: "Companion connected",
    disconnected: "Companion unavailable. Check your destination before retrying an unconfirmed download."
  }[state];
  $("reconnect").hidden = state !== "disconnected";
}

async function jobAction(id, type) {
  const job = jobs.get(id);
  if (!job || !eligible(job, type) || pending.has(id) || connection === "disconnected" ||
      (clearing && type === "RETRY_JOB")) return;
  const currentSession = session;
  pending.add(id);
  $("notice").textContent = "";
  render();
  try {
    const reply = await send(type, {jobId: id});
    if (currentSession !== session) return;
    if (reply?.job) accept(reply.job, true);
    if (type === "CANCEL_JOB") $("notice").textContent = "Cancel request acknowledged. See the job for its outcome.";
  } catch {
    if (currentSession === session) $("notice").textContent =
      type === "RETRY_JOB" ? "Retry was not confirmed. Check Downloads and the destination before trying again." :
        type === "CANCEL_JOB" ? "Cancel was not confirmed. Check the job before trying again." :
          "Could not open the verified output folder. Check the configured destination.";
  } finally {
    if (currentSession === session) {
      pending.delete(id);
      render();
    }
  }
}

function disconnect() {
  ++generation;
  ++session;
  jobs.clear();
  pending.clear();
  removed.clear();
  clearing = false;
  $("notice").textContent = "";
  showConnection("disconnected");
  render();
}

async function load() {
  const current = ++generation;
  const before = new Map(jobs);
  try {
    const result = await send("GET_JOBS");
    if (current !== generation) return;
    const listed = new Set(result.jobs.map(job => job.id));
    for (const [id, prior] of before) {
      if (!listed.has(id) && jobs.get(id) === prior) {
        jobs.delete(id);
        removed.add(id);
      }
    }
    for (const job of result.jobs) accept(job);
    showConnection("connected");
    render();
  } catch {
    if (current === generation) disconnect();
  }
}

api.runtime.onMessage.addListener(event => {
  if (event.type === "NATIVE_STATUS") {
    if (!event.connected) disconnect();
    else {
      if (connection === "disconnected") showConnection("loading");
      load();
    }
  } else if (event.type === "NATIVE_EVENT" && event.message.job && connection !== "disconnected") {
    accept(event.message.job, event.message.type === "JOB_CREATED");
    render();
  }
});
$("reconnect").onclick = () => { showConnection("loading"); load(); };
$("clear").onclick = async () => {
  if (clearing || pending.size || connection !== "connected") return;
  const finished = [...jobs.values()].filter(job => terminal.has(job.status));
  if (!finished.length) return;
  const currentSession = session;
  clearing = true;
  $("notice").textContent = "";
  render();
  try {
    await send("REMOVE_COMPLETED");
    if (currentSession !== session) return;
    for (const job of finished) {
      removed.add(job.id);
      jobs.delete(job.id);
    }
    await load();
  } catch {
    if (currentSession === session) $("notice").textContent = "Could not confirm records were cleared. Reconnect to check.";
  } finally {
    if (currentSession === session) {
      clearing = false;
      render();
    }
  }
};
load();
