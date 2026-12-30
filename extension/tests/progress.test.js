import test from "node:test";
import assert from "node:assert/strict";

test("Downloads ignores late acknowledgement, list and progress snapshots", async () => {
  const element = () => ({
    children:[], style:{}, dataset:{},
    append(child){ this.children.push(child); },
    replaceChildren(){ this.children=[]; }
  });
  const jobs = element();
  globalThis.document = {createElement:element, getElementById:id=>id==="jobs"?jobs:element()};
  let receive, resolveList;
  globalThis.browser = {runtime:{
    sendMessage:()=>new Promise(resolve=>{resolveList=resolve;}),
    onMessage:{addListener(fn){receive=fn;}}
  }};
  await import("../src/progress/index.js");
  const event = (type,status,revision) => receive({type:"NATIVE_EVENT",message:{type,job:{id:"a",status,revision}}});
  const state = () => jobs.children[0].children[0].children[1].textContent;
  event("JOB_UPDATE","finalizing",3);
  event("JOB_CREATED","queued",0);
  event("JOB_UPDATE","loading-metadata",1);
  assert.equal(state(),"finalizing");
  event("JOB_UPDATE","completed",4);
  event("JOB_COMPLETED","completed",4);
  event("JOB_CREATED","queued",0);
  resolveList({jobs:[{id:"a",status:"queued",revision:0}]});
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(state(),"completed");
});
