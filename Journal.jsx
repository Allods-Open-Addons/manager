import React, { useState, useEffect, useCallback } from "react";
import {
  Button,
  Input,
  Select,
  MessageBar,
  MessageBarBody,
} from "@fluentui/react-components";
import { ArrowDownload20Regular, Search20Regular } from "@fluentui/react-icons";
const key = "allods-open-addons.journal.1";
const max = 500;
function event(action, message, error = false) {
  return { at: new Date().toISOString(), action, message, error };
}
function load() {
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
  } catch {}
  return [];
}
export function useJournal() {
  const [rows, write] = useState(() => [
    event("Запуск", "Allods Open Addons 0.1.0"),
    ...load(),
  ]);
  const [volatile, setVolatile] = useState(false);
  const record = useCallback((action, message, error = false) => {
    const row = event(action, message, error);
    write((prev) => [row, ...prev].slice(0, max));
  }, []);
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
      record("Приложение", "Непредвиденная ошибка интерфейса", true);
    window.addEventListener("error", error);
    window.addEventListener("unhandledrejection", error);
    return () => {
      window.removeEventListener("error", error);
      window.removeEventListener("unhandledrejection", error);
    };
  }, [record]);
  return { rows, record, volatile };
}
function download(rows) {
  const lines = rows
    .slice()
    .reverse()
    .map((r) =>
      [r.at, r.error ? "ОШИБКА" : "ИНФО", r.action, r.message]
        .map((x) => x.replace(/[\r\n\t]+/g, " "))
        .join("\t"),
    );
  const file = new Blob(
    ["\uFEFFAllods Open Addons — журнал (UTC)\r\n", lines.join("\r\n")],
    { type: "text/plain;charset=utf-8" },
  );
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download =
    "Allods-Open-Addons-" +
    new Date().toISOString().replace(/[:.]/g, "-") +
    ".txt";
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
export function Journal({ journal: { rows, record, volatile } }) {
  const [query, search] = useState(""),
    [mode, filter] = useState("all"),
    [failed, fail] = useState(false);
  const shown = rows.filter(
    (r) =>
      (mode === "all" || r.error) &&
      (r.action + " " + r.message)
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  function exportAll() {
    try {
      download(rows);
      fail(false);
    } catch {
      fail(true);
      record("Выгрузка", "Не удалось создать файл журнала", true);
    }
  }
  return (
    <div className="stack">
      <div className="line">
        <Input
          className="grow"
          aria-label="Поиск по журналу"
          placeholder="Поиск по журналу"
          contentBefore={<Search20Regular />}
          value={query}
          onChange={(_, d) => search(d.value)}
        />
        <Select
          aria-label="Тип события"
          value={mode}
          onChange={(e) => filter(e.target.value)}
        >
          <option value="all">Все события</option>
          <option value="error">Только ошибки</option>
        </Select>
        <Button
          appearance="primary"
          icon={<ArrowDownload20Regular />}
          onClick={exportAll}
        >
          Скачать весь журнал
        </Button>
      </div>
      <small>
        Последние 500 событий. Файл TXT не содержит путей к папкам и содержимого
        настроек.
      </small>
      {volatile && (
        <MessageBar intent="warning">
          <MessageBarBody>
            История доступна до перезагрузки страницы. Скачайте её, чтобы
            сохранить.
          </MessageBarBody>
        </MessageBar>
      )}
      {failed && (
        <MessageBar intent="error">
          <MessageBarBody>Не удалось создать файл журнала.</MessageBarBody>
        </MessageBar>
      )}
      <div className="journal">
        {shown.map((r, i) => (
          <div className="journalRow" key={i}>
            <time dateTime={r.at}>
              {new Date(r.at).toLocaleString("ru-RU")}
            </time>
            <b>
              {r.error ? "Ошибка · " : ""}
              {r.action}
            </b>
            <span title={r.message}>{r.message}</span>
          </div>
        ))}
        {!shown.length && <div className="empty">Нет подходящих событий</div>}
      </div>
    </div>
  );
}
