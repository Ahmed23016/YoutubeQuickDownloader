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
  let resolveSlow;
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
      if (requestType==="START_DOWNLOAD") { starts.push(payload); return {job:{}}; }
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
  await field("download").onclick();
  assert.deepEqual(starts,[{url:single, options:globalThis.yqdPolicy.options(settings)}]);
});
