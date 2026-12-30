import "../src/shared/policy.js";
import test from "node:test";
import assert from "node:assert/strict";

test("account for each submitted item and reject oversized batches intact", async () => {
  let listener, receive, count = 0, lastOptions;
  const noop = {addListener(){}};
  globalThis.browser = {
    runtime: {onMessage:{addListener(fn){listener=fn;}},onInstalled:noop,sendMessage:async()=>{},
      connectNative:()=>({onMessage:{addListener(fn){receive=fn;}},onDisconnect:noop,postMessage(m){
        if(m.type==="START_DOWNLOAD") { count++; lastOptions = m.options; }
        const type = m.url?.endsWith("=2") ? "ERROR" : m.type==="PING"?"PONG":"JOB_CREATED";
        Promise.resolve().then(()=>receive({requestId:m.requestId,type,message:"Rejected"}));
      }})},
    storage:{local:{get:async()=>({})},onChanged:noop}
  };
  await import("../src/background/index.js");
  const batch = n => listener({type:"BATCH_DOWNLOAD",urls:Array.from({length:n},(_,i)=>"https://www.youtube.com/watch?v="+i)});
  for(const n of [4,50]){
    const pending = batch(n);
    await assert.rejects(batch(n),/already/);
    const {results}=await pending;
    assert.equal(results.length,n);
    assert.equal(results.filter(r=>!r.queued).length,1);
    assert.equal(results[2].queued,false);
    assert.equal(results[2].error,"Rejected");
  }
  await assert.rejects(batch(51),/50/);
  assert.equal(count,54);
  assert.deepEqual(lastOptions,globalThis.yqdPolicy.options({}));
});
