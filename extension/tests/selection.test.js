import test from "node:test";
import assert from "node:assert/strict";

test("selection during submission cannot resubmit and rejections retain their reasons", async () => {
  const elements=new Map(), picks=[];
  function elt(tag='div'){
   return {tag,dataset:{},hidden:false,classList:{add(){},remove(){}},setAttribute(){},
    remove(){elements.delete(this.id);},
    append(item){if(item.className==='yqd-thumbnail-select')picks.push(item);if(item.id)elements.set(item.id,item);},
    querySelector(sel){return sel==='span'?this.label??=elt('span'):sel.includes('download')?this.download??=elt('button'):sel.includes('close')?this.close??=elt('button'):null;}};
  }
  const anchors=Array.from({length:51},(_,i)=>({dataset:{},href:'https://www.youtube.com/watch?v=fixture'+i,parentElement:elt()}));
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
  const toolbar = elements.get("yqd-selection-toolbar");
  assert.equal(toolbar.download.disabled,true);
  await toolbar.download.onclick();
  assert.equal(submissions.length,0);
  for (const pick of picks) pick.onclick(event);
  await toolbar.download.onclick();
  assert.equal(submissions.length,0);
  assert.match(toolbar.label.textContent,/All selections retained/);
  picks[50].onclick(event);
  const boundary = toolbar.download.onclick();
  assert.equal(submissions[0].message.urls.length,50);
  submissions.shift().resolve({results:[]});
  await boundary;
  for (const pick of picks.slice(0,50)) pick.onclick(event);
  picks[0].onclick(event);
  picks[1].onclick(event);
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
test("reopening selection during submission enables the current toolbar when it settles", async () => {
  const elements = new Map(), picks = [];
  function element() {
    return {
      dataset:{}, classList:{add(){},remove(){}}, setAttribute(){},
      remove(){ elements.delete(this.id); },
      append(item){
        if (item.className === "yqd-thumbnail-select") picks.push(item);
        if (item.id) elements.set(item.id,item);
      },
      querySelector(selector){
        if (selector === "span") return this.label ??= element();
        return selector.includes("download") ? this.download ??= element() : this.close ??= element();
      }
    };
  }
  const anchors = Array.from({length:3}, (_,i)=>({
    dataset:{}, href:"https://www.youtube.com/watch?v=fixture"+i, parentElement:element()
  }));
  globalThis.document = {
    body:element(), documentElement:{}, createElement:element, getElementById:id=>elements.get(id),
    addEventListener(){}, querySelector:()=>null,
    querySelectorAll:selector=>selector.startsWith("a#")?anchors:selector===".yqd-thumbnail-select"?picks:[]
  };
  let reply, calls = 0;
  globalThis.browser.runtime.sendMessage = ()=>{ calls++; return new Promise(resolve=>{reply=resolve;}); };
  await import("../src/content/youtube.js?reopen");
  await new Promise(resolve=>setTimeout(resolve,0));
  const launcher = elements.get("yqd-selection-launcher");
  const click = {preventDefault(){},stopPropagation(){}};
  launcher.onclick();
  picks[0].onclick(click);
  picks[1].onclick(click);
  const old = elements.get("yqd-selection-toolbar");
  const pending = old.download.onclick({currentTarget:old.download});
  old.close.onclick();
  launcher.onclick();
  picks[0].onclick(click);
  const current = elements.get("yqd-selection-toolbar");
  assert.notEqual(current,old);
  assert.equal(current.download.disabled,true);
  await current.download.onclick({currentTarget:current.download});
  assert.equal(calls,1);
  reply({results:anchors.slice(0,2).map(anchor=>({url:anchor.href,queued:true}))});
  await pending;
  assert.equal(current.label.textContent,"2 queued, 1 still selected");
  assert.equal(current.download.disabled,false);
});

test("rebuilds removed thumbnail controls on the same anchor and keeps selection", async () => {
  const elements = new Map(), children = [];
  let tick;
  function element() {
    return {
      attributes:{}, classList:{add(){},remove(){}},
      setAttribute(key,value){this.attributes[key]=value;},
      remove(){
        const index=children.indexOf(this);
        if(index!==-1) children.splice(index,1);
        this.parentElement=null;
        if(this.id) elements.delete(this.id);
      },
      querySelector(selector){
        if(selector==="span") return this.label??=element();
        return selector.includes("close") ? this.close??=element() : this.download??=element();
      }
    };
  }
  const holder = {...element(),append(child){child.parentElement=this; children.push(child);}};
  const anchor = {href:"https://www.youtube.com/watch?v=fixture",parentElement:holder};
  globalThis.document = {
    body:{append(child){elements.set(child.id,child);}}, documentElement:{},
    getElementById:id=>elements.get(id), createElement:element, addEventListener(){},
    querySelector:()=>null, querySelectorAll:()=>[anchor]
  };
  globalThis.addEventListener = (_, callback) => { tick = callback; };
  await import("../src/content/youtube.js?replaced-children");
  await new Promise(resolve=>setTimeout(resolve,0));
  elements.get("yqd-selection-launcher").onclick();
  children[1].onclick({preventDefault(){},stopPropagation(){}});
  const original = [...children];
  original[1].remove();
  tick();
  assert.deepEqual(children,original,"repair keeps the surviving control in place");
  for (const control of [...children]) control.remove();
  tick();
  tick();
  assert.equal(children.length,2);
  assert.equal(children.find(control=>control.className==="yqd-thumbnail-select").attributes["aria-pressed"],"true");
});
