import React, { useState } from "react";
import { Select } from "@fluentui/react-components";

import { invoke } from "@tauri-apps/api/core";
import { tr } from "./language";

import { preferences, savePreferences, scales as levels } from "./preferences";
let current = 100;

async function apply(percent: number) {
  if (!levels.includes(percent)) throw new Error("Invalid scale");
  if ("__TAURI_INTERNALS__" in window)
    await invoke("set_ui_scale", { percent });
  else document.documentElement.style.zoom = String(percent / 100);
  current = percent;
}

export async function restoreScale() {
  const saved = preferences.scale;
  try {
    await apply(levels.includes(saved) ? saved : 100);
  } catch {
    current = 100;
  }
}

export function ScaleSettings() {
  const [value, setValue] = useState(current);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function change(percent: number) {
    setBusy(true);
    setFailed(false);
    try {
      await apply(percent);
      setValue(percent);
      savePreferences({ scale: percent });
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="settingRow">
      <label htmlFor="ui-scale">{tr("Масштаб")}</label>

      <Select
        id="ui-scale"
        value={String(value)}
        disabled={busy}
        onChange={(_, data) => void change(Number(data.value))}
      >
        {levels.map((percent) => (
          <option key={percent} value={percent}>
            {percent}%
          </option>
        ))}
      </Select>
      {failed && (
        <small role="alert" className="folderError">
          {tr("Не удалось изменить масштаб.")}
        </small>
      )}
    </div>
  );
}
