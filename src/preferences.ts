import { invoke } from "@tauri-apps/api/core";
import { language, switchLanguage, type Locale } from "./language";
export const scales = [80, 90, 100, 110, 125, 150];
type Preferences = { language: Locale; theme: "light" | "dark"; scale: number };
const oldScale = Number(localStorage.getItem("uiScale"));
export let preferences: Preferences = {
  language,
  theme: localStorage.getItem("theme") === "dark" ? "dark" : "light",
  scale: scales.includes(oldScale) ? oldScale : 100,
};
export let settingsError = false;
export async function restorePreferences() {
  if (!("__TAURI_INTERNALS__" in window)) return;
  try {
    preferences = await invoke<Preferences>("interface_settings", {
      defaults: preferences,
      save: false,
    });
    switchLanguage(preferences.language);
  } catch {
    settingsError = true;
  }
}
let pending = Promise.resolve();
export function savePreferences(patch: Partial<Preferences>) {
  preferences = { ...preferences, ...patch };
  const snapshot = preferences;
  pending = pending
    .then(async () => {
      if ("__TAURI_INTERNALS__" in window)
        await invoke("interface_settings", { defaults: snapshot, save: true });
      settingsError = false;
    })
    .catch(() => {
      settingsError = true;
    })
    .then(() => {
      window.dispatchEvent(new Event("settings-written"));
    });
}
