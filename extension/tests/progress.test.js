import test from "node:test";
import assert from "node:assert/strict";

test("Downloads ignores late acknowledgement, list and progress snapshots and preserves focused controls", async () => {
  const elements = new Map();
  function element() {
    return {
      children: [], dataset: {}, attributes: {},
      append(child) { child.remove(); child.parentElement = this; this.children.push(child); },
      remove() {
        if (this.parentElement) this.parentElement.children = this.parentElement.children.filter(child => child !== this);
        this.parentElement = null;
      },
      contains(child) { return this === child || this.children.some(n => n.contains(child)); },
      focus() { globalThis.document.activeElement = this; },
      setAttribute(key, value) { this.attributes[key] = value; },
      removeAttribute(key) { delete this.attributes[key]; if (key === "value") delete this.value; }
    };
  }
  function field(id) {
    if (!elements.has(id)) elements.set(id, element());
    return elements.get(id);
  }
  globalThis.document = {createElement: element, getElementById: field};
  let receive;
  const calls = [];
  globalThis.browser = {runtime: {
    sendMessage: request => new Promise(resolve => calls.push({request, resolve})),
    onMessage: {addListener(fn) { receive = fn; }}
  }};
  await import("../src/progress/index.js");
  const jobs = field("jobs");
  const finished = field("finishedJobs");
  const settle = () => new Promise(resolve => setTimeout(resolve, 0));
  const event = (type, status, revision, fields = {}) => receive({
    type: "NATIVE_EVENT", message: {type, job: {id: "a", status, revision, ...fields}}
  });
  const state = list => list.children[0].children[0].children[1].textContent;
  event("JOB_UPDATE", "finalizing", 3);
  event("JOB_CREATED", "queued", 0);
  event("JOB_UPDATE", "loading-metadata", 1);
  assert.match(state(jobs), /Finalizing/);
  const a = jobs.children[0];
  const cancel = a.children.at(-1).children[0];
  cancel.focus();
  event("JOB_UPDATE", "downloading", 2, {id: "b", downloadedBytes: 200});
  assert.equal(globalThis.document.activeElement, cancel);
  assert.equal(jobs.children[0], a);
  const b = jobs.children[1];
  assert.match(b.children[3].textContent, /Progress unknown/);
  assert.doesNotMatch(b.children[3].textContent, /ETA|NaN/);
  event("JOB_UPDATE", "downloading", 3, {id: "b", progress: 10, totalBytes: 2000, estimated: true, eta: 0});
  assert.equal(b.children[1].value, 10);
  assert.match(b.children[3].textContent, /estimated.*ETA 0s/);
  const spoken = [];
  Object.defineProperty(field("jobAnnouncement"), "textContent", {
    get: () => spoken.at(-1), set: value => { spoken.push(value); }
  });
  event("JOB_UPDATE", "completed", 4);
  event("JOB_COMPLETED", "completed", 4);
  event("JOB_CREATED", "queued", 0);
  calls[0].resolve({jobs: [{id: "a", status: "queued", revision: 0}, {id: "b", status: "queued", revision: 0}]});
  await settle();
  assert.equal(state(finished), "Completed");
  assert.equal(globalThis.document.activeElement,a.children[0].children[0]);
  assert.match(field("jobAnnouncement").textContent,/Completed/);

  event("JOB_UPDATE", "partial", 5, {id: "c", outputPath: "C:/fixture/result.mp4",
    counts: {completed: 1, total: 3, skipped: 1, failed: 1}, media:{fps:"30000/1001"}});
  const partial = finished.children[1];
  assert.equal(partial.children[0].children[1].textContent, "Partially completed");
  assert.match(partial.children[4].textContent, /1 of 3 verified · 1 skipped · 1 failed/);
  assert.match(partial.children[5].textContent, /Verified output · 29\.97 fps \(30000\/1001\) · result.mp4/);
  const [cancelPartial, retry, folder] = partial.children.at(-1).children;
  assert.equal(cancelPartial.hidden, true);
  assert.equal(folder.hidden, false);
  const retryRequest = retry.onclick();
  await folder.onclick();
  assert.deepEqual(calls[1].request.payload, {jobId: "c"});
  assert.equal(calls[1].request.requestType, "RETRY_JOB");
  assert.equal(calls.length, 2);
  calls[1].resolve({requestError: "Start unconfirmed"});
  await retryRequest;
  assert.match(field("notice").textContent, /Check Downloads and the destination/);

  const clear = field("clear").onclick();
  assert.equal(calls[2].request.requestType, "REMOVE_COMPLETED");
  calls[2].resolve({type: "OK"});
  await settle();
  calls[3].resolve({jobs: [{id: "b", status: "downloading", revision: 3}]});
  await clear;
  event("JOB_UPDATE", "completed", 5);
  assert.equal(finished.children.length, 0);
  assert.equal(jobs.children[0], b);

  field("clear").focus();
  receive({type: "NATIVE_STATUS", connected: false});
  assert.equal(globalThis.document.activeElement,field("reconnect"));
  assert.equal(jobs.children.length, 0);
  assert.match(field("connectionText").textContent, /unavailable/);
  event("JOB_UPDATE", "downloading", 4, {id: "b"});
  assert.equal(jobs.children.length, 0);
  receive({type: "NATIVE_STATUS", connected: true});
  calls[4].resolve({jobs: []});
  await settle();
  assert.equal(globalThis.document.activeElement,field("connectionText"));
  assert.equal(field("activeEmpty").hidden, false);
});
