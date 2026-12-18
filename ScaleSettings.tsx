import React, { useState } from "react";
import { Card, Select } from "@fluentui/react-components";
import { ZoomIn24Regular } from "@fluentui/react-icons";
import { invoke } from "@tauri-apps/api/core";
import { tr } from "./language";

const levels = [80, 90, 100, 110, 125, 150];
const key = "uiScale";
let current = 100;

async function apply(percent: number) {
  if (!levels.includes(percent)) throw new Error("Invalid scale");
  if ("__TAURI_INTERNALS__" in window)
    await invoke("set_ui_scale", { percent });
  else document.documentElement.style.zoom = String(percent / 100);
  current = percent;
}

export async function restoreScale() {
  const saved = Number(localStorage.getItem(key));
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
      localStorage.setItem(key, String(percent));
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card className="scalePanel">
      <h2>
        <ZoomIn24Regular />
        <label htmlFor="ui-scale">{tr("Масштаб интерфейса")}</label>
      </h2>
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
    </Card>
  );
}
