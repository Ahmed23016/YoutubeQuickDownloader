const api = globalThis.browser || globalThis.chrome;
const terminal = ["completed","failed","cancelled","partial"];
const empty = document.getElementById("empty");
const list = document.getElementById("jobs");
const jobs = new Map();
function accept(job, acknowledgement = false) {
  const prior = jobs.get(job.id);
  if (prior && (acknowledgement || terminal.includes(prior.status) ||
      (job.revision ?? 0) < (prior.revision ?? 0))) return;
  jobs.set(job.id, job);
}
let generation = 0;

async function send(requestType, payload = {}) {
  const result = await api.runtime.sendMessage({type:"NATIVE_REQUEST", requestType, payload});
  if (result?.requestError) throw new Error(result.requestError);
  return result;
}

function notice(message) {
  empty.hidden = false;
  empty.textContent = message;
}
function units(n) {
  return (n/1048576).toFixed(2) + " MiB";
}
function add(parent, tag, className, text="") {
  const el = document.createElement(tag);
  el.className = className;
  el.textContent = text;
  parent.append(el);
  return el;
}
function render() {
  list.replaceChildren();
  empty.hidden = jobs.size > 0;
  if (!jobs.size) notice("No downloads yet.");
  for (const j of [...jobs.values()].reverse()) {
    const card = add(list,"article","job");
    card.dataset.id = j.id;
    const top = add(card,"div","top");
    add(top,"span","title",j.title || j.url);
    add(top,"span","state",j.status.replaceAll("-"," "));
    const uncertain = j.progress == null && !terminal.includes(j.status);
    const bar = add(card,"div",uncertain?"bar indeterminate":"bar");
    add(bar,"i","").style.width = (j.progress ?? 0) + "%";
    if (j.status === "downloading") {
      const total = j.totalBytes ? " / " + (j.estimated?"~":"") + units(j.totalBytes) : " / unknown";
      add(card,"p","meta","Current stream " + units(j.downloadedBytes) + total +
        (j.progress == null ? "" : " ("+j.progress+"%)") + (j.speed?" · "+units(j.speed)+"/s":"") +
        (j.eta == null?"":" · ETA "+j.eta+"s"));
    }
    if (j.status === "cancelling") add(card,"p","","Waiting for the current network or processing step to stop.");
    const c = j.counts;
    if (c) add(card,"p","",c.completed+"/"+c.total+" verified · "+c.skipped+" skipped · "+c.failed+" failed · "+c.cancelled+" cancelled");
    if (j.media) {
      const m = j.media;
      add(card,"p","",[m.container,m.video,m.audio,m.requestedHeight && "limit "+m.requestedHeight+"p",m.height && m.height+"p",m.fps && m.fps+" fps"].filter(Boolean).join(" · "));
    }
    if (j.error) add(card,"p","",j.error);
    const actions = add(card,"div","actions");
    function action(text, type) {
      const button = add(actions,"button","",text);
      button.onclick = async () => {
        button.disabled = true;
        try { await send(type,{jobId:j.id}); }
        catch (e) { notice(e.message); }
        finally { button.disabled = false; }
      };
    }
    if (!terminal.includes(j.status) && j.status !== "cancelling") action("Cancel","CANCEL_JOB");
    if (["failed","cancelled","partial"].includes(j.status)) action("Retry","RETRY_JOB");
    if (j.outputPath) action("Open folder","OPEN_OUTPUT_FOLDER");
  }
}
async function load() {
  const current = ++generation;
  const before = new Map(jobs);
  try {
    const result = await send("GET_JOBS");
    if (current !== generation) return;
    const listed = new Set(result.jobs.map(job => job.id));
    for (const [id, prior] of before) {
      if (!listed.has(id) && jobs.get(id) === prior) jobs.delete(id);
    }
    for (const job of result.jobs) accept(job);
    render();
  } catch(e) { if (current === generation) notice(e.message); }
}
api.runtime.onMessage.addListener(e=>{
  if (e.type === "NATIVE_STATUS") {
    if (e.connected) load();
    else {
      ++generation;
      jobs.clear();
      render();
      notice("Companion disconnected. Jobs may have stopped. Check your destination before retrying.");
    }
  } else if (e.type === "NATIVE_EVENT" && e.message.job) {
    accept(e.message.job, e.message.type === "JOB_CREATED");
    render();
  }
});
document.getElementById("clear").onclick = async () => {
  try { await send("REMOVE_COMPLETED"); await load(); }
  catch(e) { notice(e.message); }
};
load();
