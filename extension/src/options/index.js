import {getSettings, saveSettings} from "../shared/settings.js";

const form = /** @type {HTMLFormElement} */(document.getElementById("form"));
const status = document.getElementById("saved");
async function load() {
  const settings = await getSettings();
  for (const [name,value] of Object.entries(settings)) {
    const field = form.elements[name];
    if (!field) continue;
    if (field.type === "checkbox") field.checked = value;
    else field.value = String(value);
  }
  form.onsubmit = async event => {
    event.preventDefault();
    const changes = {};
    for (const name of Object.keys(settings)) {
      const field = form.elements[name];
      if (field) changes[name] = field.type === "checkbox" ? field.checked : field.value;
    }
    try {
      await saveSettings(changes);
      status.textContent = "Saved";
    } catch { status.textContent = "Could not save settings. Try again."; }
  };
  form.querySelector("button").disabled = false;
}
load().catch(()=>{status.textContent = "Could not load settings. Reopen this page.";});
