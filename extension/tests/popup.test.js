import test from "node:test";
import assert from "node:assert/strict";

test("popup discards late playlist metadata, resets scope and sends the selected ceiling", async () => {
  const elements = new Map();
  function element() {
    return {
      lastElementChild:{}, children:[], focus(){ globalThis.document.activeElement=this; },
      replaceChildren(first){ this.children=[first]; this.firstChild=first; },
      append(child){ this.children.push(child); }
    };
  }
  function field(id) {
    if (!elements.has(id)) elements.set(id,element());
    return elements.get(id);
  }
  const documentClasses = new Set();
  const radios = ["mp4","mp3","original-audio"].map(type=>({dataset:{type}}));
  globalThis.document={getElementById:field,createElement:element,querySelectorAll:()=>radios,
    documentElement:{classList:documentClasses}, body:element()};
  globalThis.location={search:""};
  const playlist = "https://www.youtube.com/playlist?list=PLabc";
  const single = "https://www.youtube.com/watch?v=fixture";
  const choices = [{height:720,fps:30,codec:"avc1"},{height:720,fps:60,codec:"vp9",hdr:true}];
  const starts=[];
  let resolveSlow, resolveStart;
  const settings={defaultQuality:"720",mp4Mode:"compatible",prefer60fps:true,playlistDefault:"all"};
  globalThis.browser={
    storage:{local:{get:async()=>({settings})}},
    tabs:{getCurrent:async()=>({id:1}),query:async()=>[{url:playlist}]},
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
  assert.equal(documentClasses.has("extension-tab"),true);
  assert.equal(field("playlist").value,"true");
  assert.equal(field("playlist").disabled,true);
  globalThis.confirm=()=>false;
  await field("download").onclick();
  assert.equal(starts.length,0);
  async function change(url) {
    field("urlInput").focus();
    field("urlInput").value=url;
    field("urlForm").onsubmit({preventDefault(){}});
    await settle();
  }
  await change(playlist+"slow");
  await change(single);
  resolveSlow({data:{playlist:true,playlistOnly:true,title:"Stale",qualities:[]}});
  await settle();
  assert.equal(field("title").textContent,"Item");
  assert.equal(globalThis.document.activeElement,field("title"),"focus follows successful manual reload");
  assert.equal(field("playlistOptions").hidden,true);
  assert.equal(field("playlist").value,"false");
  assert.equal(field("quality").children.length,2);
  await field("download").onclick();
  assert.equal(starts.length,0,"unknown size must warn");
  globalThis.confirm=()=>true;
  const pending = field("download").onclick();
  assert.match(field("message").textContent,/MP4.*720p.*Compatible/i);
  radios[1].checked = true;
  radios[1].onchange();
  assert.match(field("optionSummary").textContent,/kbps/);
  assert.match(field("message").textContent,/MP4.*720p.*Compatible/i);
  field("quality").onchange();
  assert.equal(field("download").disabled,true);
  await change("https://www.youtube.com/watch?v=other");
  assert.equal(field("download").disabled,true);
  assert.match(field("message").textContent,/MP4.*720p.*Compatible/i,"pending feedback retains the submitted snapshot after a source change");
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
  let reads=0, finish, receiveSettings;

  const fields = {};
  globalThis.document = {
    querySelectorAll:()=>[],
    getElementById:id=>fields[id]??={lastElementChild:{}}
  };
  Object.defineProperty(globalThis.navigator,"clipboard",{value:{readText(){
    reads++;
    return reads===1 ? Promise.resolve("https://youtu.be/fixture") : new Promise(resolve=>{finish=resolve;});
  }}, configurable:true});
  globalThis.browser = {
    storage:{
      local:{get:async()=>({settings:{clipboardDetection:true}})},
      onChanged:{addListener(listener){ receiveSettings=listener; }}
    },
    tabs:{query:async()=>[{url:"about:blank"}]},
    runtime:{sendMessage:async()=>{}}
  };
  await import("../src/popup/index.js?clipboard");
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(reads,0);
  assert.equal(fields.clipboard.hidden,true);
  async function change(value, urlInput = true) {
    receiveSettings({settings:{newValue:{clipboardDetection:value, clipboardConsentVersion:Number(value), urlInput}}}, "local");
    await Promise.resolve();
  }
  await change(true, false);
  assert.equal(reads,0,"link entry must permit the suggestion");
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
