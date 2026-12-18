import { tr, language } from "./language";
import { invoke } from "@tauri-apps/api/core";
import React, { useState, useEffect, useCallback } from "react";
import { Button } from "@fluentui/react-components";
import { ArrowDownload20Regular } from "@fluentui/react-icons";
const key = "allods-open-addons.journal.1";
const max = 500;
function event(action: string, message: string, error = false) {
  return { at: new Date().toISOString(), action, message, error };
}
function load(): ReturnType<typeof event>[] {
  try {
    const stored = JSON.parse(localStorage.getItem(key) || "[]");
    if (Array.isArray(stored))
      return stored
        .filter(
          (r) =>
            r &&
            typeof r.action === "string" &&
            typeof r.message === "string" &&
            typeof r.at === "string" &&
            Number.isFinite(Date.parse(r.at)),
        )
        .slice(0, max - 1);
  } catch {
    // Ignore unreadable journal data and start a new log.
    return [];
  }
  return [];
}
export function useJournal() {
  const [rows, write] = useState(() => [
    event(tr("Запуск"), "Allods Open Addons " + APP_VERSION),
    ...load(),
  ]);
  const [volatile, setVolatile] = useState(false);
  const record = useCallback(
    (action: string, message: string, error = false) => {
      const row = event(action, message, error);
      write((prev) => [row, ...prev].slice(0, max));
    },
    [],
  );
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(rows));
      setVolatile(false);
    } catch {
      setVolatile(true);
    }
  }, [rows]);
  useEffect(() => {
    const error = () =>
      record(tr("Приложение"), tr("Непредвиденная ошибка интерфейса"), true);
    window.addEventListener("error", error);
    window.addEventListener("unhandledrejection", error);
    return () => {
      window.removeEventListener("error", error);
      window.removeEventListener("unhandledrejection", error);
    };
  }, [record]);
  return { rows, record, volatile };
}
function download(rows: ReturnType<typeof event>[]) {
  const lines = rows
    .slice()
    .reverse()
    .map((r) =>
      [r.at, r.error ? tr("ОШИБКА") : tr("ИНФО"), r.action, r.message]
        .map((x) => x.replace(/[\r\n\t]+/g, " "))
        .join("\t"),
    );
  return invoke("export_log", {
    language,
    content: "\uFEFFAllods Open Addons (UTC)\r\n" + lines.join("\r\n"),
  });
}
export function ExportLogs({
  journal: { rows, record, volatile },
}: {
  journal: ReturnType<typeof useJournal>;
}) {
  const [failed, fail] = useState(false);
  const [saving, setSaving] = useState(false);
  async function exportAll() {
    setSaving(true);
    try {
      await download(rows);
      fail(false);
    } catch {
      fail(true);
      record(tr("Выгрузка"), tr("Не удалось создать файл логов"), true);
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="exportLogs">
      <Button
        icon={<ArrowDownload20Regular />}
        disabled={saving}
        onClick={exportAll}
      >
        {tr("Выгрузить логи приложения")}
      </Button>
      {failed ? (
        <small className="folderError" role="alert">
          {tr("Не удалось сохранить файл.")}
        </small>
      ) : (
        volatile && (
          <small role="status">
            {tr("Логи доступны только до закрытия приложения.")}
          </small>
        )
      )}
    </div>
  );
}
