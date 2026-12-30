import test from "node:test";import assert from "node:assert/strict";import {DEFAULT_SETTINGS,getSettings,saveSettings} from "../src/shared/settings.js";
test("stored settings merge with defaults",async()=>{let value={settings:{mp3Bitrate:320}};globalThis.browser={storage:{local:{get:async()=>value,set:async next=>{value=next}}}};const settings=await getSettings();assert.equal(settings.mp3Bitrate,320);assert.equal(settings.mp4Mode,DEFAULT_SETTINGS.mp4Mode);await saveSettings({...settings,unknown:"ignored"});assert.equal(value.settings.unknown,undefined)});

test("partial saves preserve disabled methods and migrate typed values", async()=>{
  let settings={thumbnailButtons:false,clipboardDetection:false,mp3Bitrate:"192",defaultQuality:720,mp4Mode:"invalid",useBrowserCookies:"yes"};
  globalThis.browser={storage:{local:{get:async()=>({settings}),set:async value=>{settings=value.settings;}}}};
  await saveSettings({notifications:false});
  assert.equal(settings.notifications,false);
  assert.equal(settings.thumbnailButtons,false);
  assert.equal(settings.clipboardDetection,false);
  assert.equal(settings.mp3Bitrate,192);
  assert.equal(settings.mp4Mode,"best");
  assert.equal(settings.useBrowserCookies,false);
  assert.equal(globalThis.yqdPolicy.options(settings).height,720);
  globalThis.browser.storage.local.set=async()=>{throw new Error("storage");};
  await assert.rejects(saveSettings({notifications:true}),/storage/);
});

test("maximum quality, unknown, live, large and playlist estimates",()=>{
  const {summary,options}=globalThis.yqdPolicy;
  const request=options({defaultQuality:"720",prefer60fps:true,mp4Mode:"compatible"});
  const data={audioBytes:10,qualities:[{height:720,fps:30,codec:"avc1",estimatedSize:20},
    {height:720,fps:60,codec:"vp9",hdr:true,estimatedSize:40},{height:1080,estimatedSize:2**31}]};
  assert.deepEqual(summary(data,request),{bytes:50,warn:false});
  assert.equal(request.prefer60fps,true);
  assert.equal(request.mp4Mode,"compatible");
  assert.ok(summary(data,options({})).warn);
  assert.ok(summary({...data,isLive:true},request).warn);
  assert.ok(summary(data,{...request,playlist:true}).warn);
  assert.ok(summary(null,request).warn);
});
