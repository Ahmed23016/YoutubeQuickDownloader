import test from "node:test";
import assert from "node:assert/strict";

test("popup discards late playlist metadata, resets scope and sends the selected ceiling", async () => {
  const elements = new Map();
  function element() {
    return {
      lastElementChild:{}, children:[],
      replaceChildren(first){ this.children=[first]; this.firstChild=first; },
      append(child){ this.children.push(child); }
    };
  }
  function field(id) {
    if (!elements.has(id)) elements.set(id,element());
    return elements.get(id);
  }
  globalThis.document={getElementById:field,createElement:element,querySelectorAll:()=>[]};
  globalThis.location={search:""};
  const playlist = "https://www.youtube.com/playlist?list=PLabc";
  const single = "https://www.youtube.com/watch?v=fixture";
  const choices = [{height:720,fps:30,codec:"avc1"},{height:720,fps:60,codec:"vp9",hdr:true}];
  const starts=[];
  let resolveSlow, resolveStart;
  const settings={defaultQuality:"720",mp4Mode:"compatible",prefer60fps:true,playlistDefault:"all"};
  globalThis.browser={
    storage:{local:{get:async()=>({settings})}},
    tabs:{query:async()=>[{url:playlist}]},
    runtime:{sendMessage:async ({requestType,payload})=>{
      if (requestType==="PING") return {versions:{ytDlp:"fixture"}};
      if (requestType==="GET_METADATA") {
        if (payload.url.includes("slow")) return new Promise(resolve=>{resolveSlow=resolve;});
        const list=payload.url===playlist;
        return {data:{playlist:list,playlistOnly:list,title:list?"List":"Item",qualities:list?[]:choices}};
      }
      if (requestType==="START_DOWNLOAD") { starts.push(payload); return new Promise(resolve=>{resolveStart=resolve;}); }
    }}
  };
  const settle = ()=>new Promise(resolve=>setTimeout(resolve,0));
  await import("../src/popup/index.js");
  await settle();
  assert.equal(field("playlist").value,"true");
  assert.equal(field("playlist").disabled,true);
  globalThis.confirm=()=>false;
  await field("download").onclick();
  assert.equal(starts.length,0);
  async function change(url) {
    field("urlInput").value=url;
    field("urlForm").onsubmit({preventDefault(){}});
    await settle();
  }
  await change(playlist+"slow");
  await change(single);
  resolveSlow({data:{playlist:true,playlistOnly:true,title:"Stale",qualities:[]}});
  await settle();
  assert.equal(field("title").textContent,"Item");
  assert.equal(field("playlistOptions").hidden,true);
  assert.equal(field("playlist").value,"false");
  assert.equal(field("quality").children.length,2);
  await field("download").onclick();
  assert.equal(starts.length,0,"unknown size must warn");
  globalThis.confirm=()=>true;
  const pending = field("download").onclick();
  field("quality").onchange();
  assert.equal(field("download").disabled,true);
  await change("https://www.youtube.com/watch?v=other");
  assert.equal(field("download").disabled,true);
  await field("download").onclick();
  resolveStart({job:{}});
  await pending;
  assert.equal(field("download").disabled,false);
  assert.match(field("message").textContent,/accepted/i);
  await change("https://example.invalid/");
  assert.doesNotMatch(field("native").className,/error/);
  assert.deepEqual(starts,[{url:single, options:globalThis.yqdPolicy.options(settings)}]);
});

test("open popup requires consent, enables immediately and ignores reads after disable", async()=>{
  let reads=0, finish;
  const toggle = {dataset:{method:"clipboardDetection"}};
  const fields = {};
  globalThis.document = {
    querySelectorAll:s=>s==="input[data-method]"?[toggle]:[],
    getElementById:id=>fields[id]??={lastElementChild:{}}
  };
  Object.defineProperty(globalThis.navigator,"clipboard",{value:{readText(){
    reads++;
    return reads===1 ? Promise.resolve("https://youtu.be/fixture") : new Promise(resolve=>{finish=resolve;});
  }}, configurable:true});
  globalThis.browser = {
    storage:{local:{get:async()=>({settings:{clipboardDetection:true}})}},
    tabs:{query:async()=>[{url:"about:blank"}]},
    runtime:{sendMessage:async({changes})=>({settings:globalThis.yqdPolicy.normalize({...changes,clipboardConsentVersion:1})})}
  };
  await import("../src/popup/index.js?clipboard");
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(reads,0);
  assert.equal(toggle.checked,false);
  async function change(value) { toggle.checked=value; await toggle.onchange(); }
  await change(true);
  assert.equal(reads,1);
  assert.equal(fields.clipboard.hidden,false);
  await change(false);
  assert.equal(fields.clipboard.hidden,true);
  await change(true);
  await change(false);
  finish("https://youtu.be/fixture");
  await Promise.resolve();
  assert.equal(fields.clipboard.hidden,true);
  assert.equal(reads,2);
});
