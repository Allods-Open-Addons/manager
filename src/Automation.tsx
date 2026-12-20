import React, { useEffect, useState } from "react";
import { Switch } from "@fluentui/react-components";
import { invoke } from "@tauri-apps/api/core";
import { tr } from "./language";

type Setting = "startup" | "addons" | "tray";
export function automation(setting: Setting, enabled?: boolean) {
  return invoke<boolean>("automation", { setting, enabled: enabled ?? null });
}
export function Automation({ refresh }: { refresh: () => void }) {
  return (
    <div className="automation">
      <Preference
        setting="startup"
        title={tr("Запускать при входе в Windows")}
      />
      <Preference
        setting="tray"
        title={tr("Сворачивать в трей при закрытии окна")}
      />
      <Preference
        setting="addons"
        title={tr("Автоматически обновлять аддоны")}
        onEnable={refresh}
      />
    </div>
  );
}
function Preference({
  setting,
  title,
  onEnable,
}: {
  setting: Setting;
  title: string;
  onEnable?: () => void;
}) {
  const [value, setValue] = useState(false);
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    automation(setting)
      .then((v) => {
        if (live) setValue(v);
      })
      .catch(() => {
        if (live) setFailed(true);
      })
      .finally(() => {
        if (live) setBusy(false);
      });
    return () => {
      live = false;
    };
  }, [setting]);
  async function change(enabled: boolean) {
    setBusy(true);
    setFailed(false);
    try {
      const actual = await automation(setting, enabled);
      setValue(actual);
      if (actual) onEnable?.();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  const id = "auto-" + setting;
  return (
    <div className="automationRow">
      <div>
        <label htmlFor={id}>{title}</label>
        <small role="status" className={failed ? "folderError" : ""}>
          {failed
            ? tr("Не удалось изменить настройку.")
            : setting === "tray"
              ? tr("Если выключено, закрытие окна завершает работу Manager.")
              : setting === "addons"
                ? tr(
                    "Только при закрытой игре. Перед обновлением сохраняется копия.",
                  )
                : tr("Запускать Manager для текущего пользователя.")}
        </small>
      </div>
      <Switch
        id={id}
        aria-label={title}
        checked={value}
        disabled={busy}
        onChange={(_, d) => void change(d.checked)}
      />
    </div>
  );
}
