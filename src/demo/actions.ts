import { useRef, useState } from "react";
import type { AddonData, LibraryData } from "../bridge";
import { tr } from "../language";

// Keep simulated installations across scans and page changes for this session.
export function useDemoActions(
  enabled: boolean,
  library: LibraryData,
  items: AddonData[],
  record: (category: string, message: string) => void,
) {
  const [installed, setInstalled] = useState(new Map<string, string>());
  const [message, setMessage] = useState("");
  const [running, setRunning] = useState(false);
  const lock = useRef(false);
  if (!enabled) return null;
  const versions = new Map(items.map((a) => [a.i, a.v]));
  const rows = library.items.map((row) => ({
    ...row,
    version:
      row.version === versions.get(row.id)
        ? row.version
        : (installed.get(row.id) ?? row.version),
  }));
  const pending = rows.filter(
    (row) => versions.has(row.id) && versions.get(row.id) !== row.version,
  );
  async function run(action: "update" | "reinstall", id?: string) {
    const reinstall = action === "reinstall";
    const selected = reinstall
      ? rows
      : pending.filter((row) => id === undefined || row.id === id);
    if (lock.current || !selected.length) return;
    lock.current = true;
    setRunning(true);
    try {
      for (const phase of [
        "Сохраняем копии настроек…",
        "Проверяем файлы…",
        reinstall ? "Переустанавливаем аддоны…" : "Обновляем аддоны…",
      ]) {
        setMessage(tr(phase));
        await new Promise((resolve) => setTimeout(resolve, 400));
      }
      const next = new Map(installed);
      for (const row of selected)
        next.set(row.id, reinstall ? row.version : versions.get(row.id)!);
      setInstalled(next);
      const first = selected[0];
      const summary =
        id !== undefined
          ? first.name + " · " + first.version + " → " + next.get(first.id)
          : tr(
              reinstall ? "Переустановлено аддонов · " : "Обновлено аддонов · ",
            ) + selected.length;
      setMessage(summary);
      record(tr("Демонстрация"), summary);
    } finally {
      lock.current = false;
      setRunning(false);
    }
  }
  return { rows, pending, running, message, run };
}
