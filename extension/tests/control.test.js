import "../src/shared/policy.js";
import test from "node:test";
import assert from "node:assert/strict";

test("lost start reply reconciles through a jobs barrier without a second start", async t => {
  let handle, receive, timeout, original, menu;
  const calls = [];
  const noop = {addListener(){}};
  const removed = [];
  const opened = [];
  const port = {
    onMessage:{addListener(fn){receive=fn;}}, onDisconnect:noop,
    postMessage(m) {
      calls.push(m.type);
      if (m.type==="START_DOWNLOAD") { original=m.requestId; return; }
      const jobs = [{id:"job",startId:original}];
      Promise.resolve().then(()=>receive({requestId:m.requestId,type:m.type==="PING"?"PONG":"JOBS",jobs}));
    }
  };
  globalThis.browser={
    runtime:{onMessage:{addListener(fn){handle=fn;}},sendMessage:async()=>{},getURL:x=>"moz-extension://local/"+x,onInstalled:noop,connectNative:()=>port},
    storage:{local:{get:async()=>({}),remove:async key=>removed.push(key)},onChanged:noop},
    tabs:{create:async ({url})=>opened.push(url)},
    contextMenus:{onClicked:{addListener(fn){menu=fn;}},removeAll:async()=>{},create(){}}
  };
  await import("../src/background/index.js");
  t.mock.method(globalThis,"setTimeout",fn=>{timeout=fn; return 0;});
  const url="https://youtu.be/fixture";
  const request = {type:"NATIVE_REQUEST",requestType:"START_DOWNLOAD",payload:{url,options:{outputType:"mp4"}}};
  assert.equal(handle(request,{url:"https://www.youtube.com/"}),false);
  const started=handle(request);
  timeout();
  const reply=await started;
  assert.equal(reply.job.id,"job");
  assert.deepEqual(calls,["PING","START_DOWNLOAD","GET_JOBS"]);
  assert.deepEqual(removed,["jobs"]);
  menu({menuItemId:"yqd-download-link",linkUrl:url});
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(new URL(opened[0]).searchParams.get("url"),url);
});
