import test from "node:test";
import assert from "node:assert/strict";

test("selection during submission cannot resubmit and rejections retain their reasons", async () => {
  const elements=new Map(), picks=[];
  function elt(tag='div'){
   return {tag,dataset:{},hidden:false,classList:{add(){},remove(){}},setAttribute(){},
    append(item){if(item.className==='yqd-thumbnail-select')picks.push(item);if(item.id)elements.set(item.id,item);},
    querySelector(sel){return sel==='span'?this.label??=elt('span'):sel.includes('download')?this.download??=elt('button'):sel.includes('close')?this.close??=elt('button'):null;}};
  }
  const anchors=Array.from({length:3},(_,i)=>({dataset:{},href:'https://www.youtube.com/watch?v=fixture'+i,parentElement:elt()}));
  globalThis.document={body:elt(),documentElement:{},createElement:elt,getElementById:id=>elements.get(id),addEventListener(){},
   querySelector:()=>null,querySelectorAll:s=>s.startsWith('a#')?anchors:s==='.yqd-thumbnail-select'?picks:[]};
  globalThis.MutationObserver=class{observe(){}};
  globalThis.addEventListener=()=>{};
  globalThis.location={hostname:'www.youtube.com',pathname:'/',origin:'https://www.youtube.com',href:'https://www.youtube.com/'};
  const submissions=[];
  globalThis.browser={runtime:{sendMessage:message=>new Promise(resolve=>submissions.push({message,resolve}))},
   storage:{local:{get:async()=>({settings:{warnLarge:false}})},onChanged:{addListener(){}}}};
  await import('../src/content/youtube.js');
  await new Promise(r=>setTimeout(r,0));
  elements.get('yqd-selection-launcher').onclick();
  const event={preventDefault(){},stopPropagation(){}};
  picks[0].onclick(event);
  picks[1].onclick(event);
  const toolbar=elements.get('yqd-selection-toolbar');
  const first=toolbar.download.onclick({currentTarget:toolbar.download});
  picks[2].onclick(event);
  assert.equal(toolbar.download.disabled,true);
  const second=toolbar.download.onclick({currentTarget:toolbar.download});
  assert.deepEqual(submissions.map(s=>s.message.urls.length),[2]);
  for(const s of submissions)s.resolve({results:s.message.urls.map((url,n)=>({url,queued:n!==1,error:n===1?'job limit reached':null}))});
  await Promise.all([first,second]);
  assert.match(toolbar.label.textContent,/fixture1.*job limit reached/);
  assert.match(toolbar.label.textContent,/1 queued, 2 still selected/);
  assert.equal(toolbar.download.disabled,false);
});
