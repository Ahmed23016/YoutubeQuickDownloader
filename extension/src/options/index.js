import {DEFAULT_SETTINGS,getSettings,saveSettings} from "../shared/settings.js";
/** @type {HTMLFormElement} */
const form=/** @type {HTMLFormElement} */(document.getElementById("form"));const numeric=new Set(["mp3Bitrate","maxConcurrentJobs","retryCount"]);
async function load(){const settings=await getSettings();for(const [key,value] of Object.entries(settings)){const field=form.elements[key];if(!field)continue;if(field.type==="checkbox")field.checked=Boolean(value);else field.value=String(value)}}
form.onsubmit=async event=>{event.preventDefault();const current={...DEFAULT_SETTINGS};for(const key of Object.keys(current)){const field=form.elements[key];if(!field)continue;current[key]=field.type==="checkbox"?field.checked:numeric.has(key)?Number(field.value):field.value}await saveSettings(current);document.getElementById("saved").textContent="Saved";setTimeout(()=>document.getElementById("saved").textContent="",1800)};load();
