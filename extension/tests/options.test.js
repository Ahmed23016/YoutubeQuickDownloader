import test from "node:test";
import assert from "node:assert/strict";

test("Settings submits deliberate patches, preserves an outdated draft on failure, and discards to latest values", async () => {
  const elements = new Map();
  function field(id) {
    if (!elements.has(id)) elements.set(id, {dataset: {}, focus(){globalThis.document.activeElement=this;}});
    return elements.get(id);
  }
  const form = field("form");
  form.elements = {
    defaultOutputType: {type:"select"},
    originalAudio: {type:"checkbox"},
    defaultQuality: {type: "text"},
    mp3Bitrate: {type: "select"},
    thumbnailButtons: {type: "checkbox"},
    urlInput: {type: "checkbox"},
    clipboardDetection: {type: "checkbox"}
  };
  form.querySelectorAll = () => [];
  let valid = true;
  form.reportValidity = () => valid;
  globalThis.document = {getElementById: field, body: field("body")};
  let stored = {clipboardDetection: true, defaultOutputType:"original-audio", originalAudio:false};
  let receive;
  const patches = [];
  let fail = true;
  globalThis.browser = {
    storage: {
      local: {get: async () => ({settings: stored})},
      onChanged: {addListener(handler) { receive = handler; }}
    },
    runtime: {sendMessage: async message => {
      if (message.requestType === "PING") return {versions: {ffmpeg: "7.1", ffprobe: "7.1"}};
      patches.push(message.changes);
      if (fail) return {requestError: "Storage unavailable"};
      stored = globalThis.yqdPolicy.normalize({...stored, ...message.changes, clipboardConsentVersion: 1});
      return {settings: stored};
    }}
  };
  const emit = settings => {
    stored = {...stored, ...settings};
    receive({settings: {newValue: stored}}, "local");
  };
  const submit = () => form.onsubmit({preventDefault() {}});
  await import("../src/options/index.js");
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(form.elements.clipboardDetection.checked, false);
  assert.match(field("companion").textContent, /FFmpeg 7.1/);
  assert.equal(form.elements.defaultOutputType.value,"original-audio");
  assert.match(field("effectiveFormat").textContent,/Effective default.*MP4/);
  form.elements.originalAudio.checked = true;
  form.oninput();
  assert.equal(field("effectiveFormat").hidden,true);
  field("discard").onclick();
  assert.equal(field("effectiveFormat").hidden,false);
  form.elements.defaultQuality.value = "bad";
  form.oninput();
  valid = false;
  await submit();
  assert.equal(patches.length, 0);
  valid = true;
  form.elements.defaultQuality.value = "720";
  form.elements.clipboardDetection.checked = true;
  form.oninput();
  emit({thumbnailButtons: false, mp3Bitrate: 128});
  assert.equal(form.elements.thumbnailButtons.checked, false);
  assert.equal(form.elements.mp3Bitrate.value, "128");
  assert.equal(form.elements.defaultQuality.value, "720");
  await submit();
  assert.match(field("saved").textContent, /Could not save/);
  assert.equal(form.elements.defaultQuality.value, "720");
  assert.equal(form.elements.clipboardDetection.checked, true);
  field("discard").focus();
  field("discard").onclick();
  assert.equal(globalThis.document.activeElement,field("saved"));
  assert.equal(form.elements.defaultQuality.value, "best");
  assert.equal(form.elements.clipboardDetection.checked, false);
  assert.equal(form.elements.thumbnailButtons.checked, false);
  assert.equal(field("save").disabled, true);
  fail = false;
  form.elements.urlInput.checked = false;
  form.elements.clipboardDetection.checked = true;
  form.oninput();
  field("save").focus();
  await submit();
  assert.equal(globalThis.document.activeElement,field("saved"));
  assert.deepEqual(patches, [{defaultQuality: "720", clipboardDetection: true},
    {urlInput: false, clipboardDetection: true}]);
  assert.equal(stored.clipboardConsentVersion, 1);
  assert.equal(stored.thumbnailButtons, false);
  assert.equal(stored.mp3Bitrate, 128);
  assert.equal(field("save").disabled, true);
  assert.match(field("saved").textContent, /Settings saved/);
});
