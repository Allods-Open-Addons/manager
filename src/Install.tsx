import React, { useState } from "react";
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Spinner,
} from "@fluentui/react-components";
import { Delete20Regular } from "@fluentui/react-icons";
import { tr } from "./language";
import type { AddonData, LibraryData } from "./bridge";

const errors: Record<string, string> = {
  BACKUP: "Не удалось сохранить копию. Установка отменена.",
  CONFLICT: "Путь занят. Проверьте папку аддонов.",
  ROLLBACK: "Не удалось вернуть файлы. Проверьте сохранённую копию.",
  RUNNING: "Закройте игру и повторите попытку.",
  UNKNOWN: "Не удалось проверить, запущена ли игра.",
};
type Request = { addon: AddonData; from: string | null; replace?: boolean };
export function useInstall(
  library: LibraryData,
  blocked: string,
  choose: () => void,
  save: (fn: (data: LibraryData) => LibraryData) => void,
  record: (action: string, message: string, error?: boolean) => void,
) {
  const [active, start] = useState<string | null>(null);
  const [confirmation, ask] = useState<Request | null>(null);
  const [status, notify] = useState("");
  React.useEffect(() => {
    if (!status) return;
    const id = setTimeout(() => notify(""), 6000);
    return () => clearTimeout(id);
  }, [status]);
  const action = ({ addon, from, replace }: Request) =>
    replace
      ? tr("Заменить")
      : tr(
          !from
            ? "Установить"
            : from === addon.v
              ? "Переустановить"
              : "Обновить",
        );
  const [batch, setBatch] = useState<{ label: string; rows: Request[] } | null>(
    null,
  );
  const [progress, setProgress] = useState("");
  const lock = React.useRef(false);
  async function run(request: Request) {
    return execute([request]);
  }
  async function execute(rows: Request[]) {
    if (blocked || lock.current || !window.manager.install) return;
    lock.current = true;
    setBatch(null);
    ask(null);
    notify("");
    try {
      for (const [index, row] of rows.entries()) {
        setProgress(row.addon.name + " · " + (index + 1) + " / " + rows.length);
        start(row.addon.i);
        if (!(await apply(row))) return;
      }
      if (rows.length > 1) notify(tr("Установлено") + " · " + rows.length);
    } finally {
      lock.current = false;
      start(null);
      setProgress("");
    }
  }
  async function apply(request: Request) {
    const { addon: a, from } = request;
    if (!window.manager.install) return false;
    const description =
      a.name + " " + (from && from !== a.v ? from + " → " : "") + a.v;
    try {
      const result = request.replace
        ? await window.manager.install(a.i, a.v, null, true)
        : await window.manager.install(a.i, a.v, from);
      if (result.error) throw result.code;
      save((old) => ({
        ...old,
        conflicts: old.conflicts?.filter((x) => x !== a.i),
        items: [
          ...old.items.filter((x) => x.id !== a.i),
          { id: a.i, name: a.installName, version: a.v },
        ].sort((x, y) => x.name.localeCompare(y.name)),
      }));
      record(action(request), description);
      notify(tr("Установлено") + " · " + description);
      return true;
    } catch (e) {
      const reason = tr(
        errors[String(e)] ??
          "Установка не выполнена. Проверьте папку игры и подключение.",
      );
      notify(a.name + " · " + reason);
      record(action(request), description + " · " + reason, true);
      return false;
    }
  }
  function button(addon: AddonData) {
    if (!window.manager.install) return null;
    const conflict = library.conflicts?.includes(addon.i);
    const from = library.items.find((x) => x.id === addon.i)?.version ?? null;
    const collision =
      library.collisions?.includes(addon.i) || (conflict && !!from);
    const label = collision
      ? tr("Путь занят")
      : !library.folder
        ? tr("Выбрать папку")
        : action({ addon, from, replace: conflict });
    const reason = blocked || (collision ? tr(errors.CONFLICT) : "");
    return (
      <span className="installSlot" title={reason || label}>
        <Button
          size="small"
          appearance={from ? "secondary" : "primary"}
          aria-label={label + " · " + addon.name}
          disabled={!!reason || !!active}
          onClick={() => {
            if (!library.folder) choose();
            else if (from || conflict) ask({ addon, from, replace: conflict });
            else void run({ addon, from });
          }}
        >
          {active === addon.i ? (
            <Spinner size="tiny" aria-label={tr("Установка")} />
          ) : (
            label
          )}
        </Button>
      </span>
    );
  }
  function toolbar(items: AddonData[]) {
    const rows: Request[] = library.items.flatMap((row) => {
      const addon = items.find((x) => x.i === row.id);
      return addon && !library.conflicts?.includes(row.id)
        ? [{ addon, from: row.version }]
        : [];
    });
    const updates = rows.filter((r) => r.from !== r.addon.v);
    return (
      <>
        <Button
          disabled={!!blocked || !!active || !rows.length}
          onClick={() => setBatch({ label: tr("Переустановить все"), rows })}
        >
          {tr("Переустановить все")}
        </Button>
        <Button
          appearance="primary"
          disabled={!!blocked || !!active || !updates.length}
          onClick={() => setBatch({ label: tr("Обновить все"), rows: updates })}
        >
          {tr("Обновить все")} ({updates.length})
        </Button>
      </>
    );
  }
  const [removal, setRemoval] = useState<{
    addon: AddonData;
    version: string;
    keep: boolean;
  } | null>(null);
  async function remove() {
    if (!removal || !window.manager.remove || blocked || lock.current) return;
    const { addon, version, keep } = removal;
    const label = addon.name + " · " + version;
    lock.current = true;
    start(addon.i);
    notify("");
    setRemoval(null);
    try {
      const result = await window.manager.remove(addon.i, version, keep);
      if (result.error) throw result.code;
      save((old) => ({
        ...old,
        items: old.items.filter((row) => row.id !== addon.i),
      }));
      record(tr("Удалить"), label);
      notify(tr("Аддон удалён") + " · " + label);
    } catch (e) {
      const reason = tr(
        e === "BACKUP"
          ? "Не удалось сохранить копию. Удаление отменено."
          : (errors[String(e)] ?? "Не удалось удалить аддон."),
      );
      record(tr("Удалить"), label + " · " + reason, true);
      notify(label + " · " + reason);
    } finally {
      lock.current = false;
      start(null);
    }
  }
  const prompt = removal ? (
    <Dialog
      open
      onOpenChange={(_, d) => {
        if (!d.open) setRemoval(null);
      }}
    >
      <DialogSurface>
        <DialogBody>
          <DialogTitle>{tr("Удалить аддон?")}</DialogTitle>
          <DialogContent>
            <strong>
              {removal.addon.name} · {removal.version}
            </strong>
            <p>{tr("Перед удалением сохраним копию аддона и его настроек.")}</p>
            <label>
              <input
                type="checkbox"
                checked={removal.keep}
                onChange={(e) =>
                  setRemoval({ ...removal, keep: e.target.checked })
                }
              />{" "}
              {tr("Оставить настройки в игре")}
            </label>
            {blocked}
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setRemoval(null)}>{tr("Отмена")}</Button>
            <Button
              appearance="primary"
              disabled={!!blocked || !!active}
              onClick={() => void remove()}
            >
              {tr("Удалить")}
            </Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  ) : batch ? (
    <Dialog
      open
      onOpenChange={(_, d) => {
        if (!d.open) setBatch(null);
      }}
    >
      <DialogSurface>
        <DialogBody>
          <DialogTitle>
            {batch.label} ({batch.rows.length})
          </DialogTitle>
          <DialogContent>
            <p>
              {tr(
                "Будут установлены версии из каталога. Перед каждой установкой сохраним копию. При ошибке очередь остановится.",
              )}
            </p>
            {batch.rows.map(({ addon, from }) => (
              <div key={addon.i}>
                {addon.name} · {from}
                {from !== addon.v ? " → " + addon.v : ""}
              </div>
            ))}
            {blocked}
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setBatch(null)}>{tr("Отмена")}</Button>
            <Button
              appearance="primary"
              disabled={!!blocked || !!active}
              onClick={() => void execute(batch.rows)}
            >
              {batch.label}
            </Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  ) : (
    confirmation && (
      <Dialog
        open
        onOpenChange={(_, d) => {
          if (!d.open) ask(null);
        }}
      >
        <DialogSurface>
          <DialogBody>
            <DialogTitle>
              {confirmation.replace
                ? tr("Заменить файлы аддона?")
                : confirmation.from === confirmation.addon.v
                  ? tr("Переустановить аддон?")
                  : tr("Обновить аддон?")}
            </DialogTitle>
            <DialogContent>
              <strong>
                {confirmation.addon.name} ·{" "}
                {confirmation.replace
                  ? tr("Неизвестная версия")
                  : confirmation.from}
                {confirmation.from !== confirmation.addon.v
                  ? " → " + confirmation.addon.v
                  : ""}
              </strong>
              <p>
                {confirmation.replace &&
                  tr(
                    "Подлинность текущих файлов не подтверждена. Они будут заменены версией из каталога.",
                  )}{" "}
                {blocked ||
                  tr("Перед установкой сохраним копию аддона и его настроек.")}
              </p>
            </DialogContent>
            <DialogActions>
              <Button onClick={() => ask(null)}>{tr("Отмена")}</Button>
              <Button
                appearance="primary"
                disabled={!!blocked || !!active}
                onClick={() => void run(confirmation)}
              >
                {action(confirmation)}
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>
    )
  );
  return {
    button,
    prompt,
    status,
    active,
    progress,
    toolbar,
    deleteButton(addon: AddonData, version: string) {
      const label = tr("Удалить") + " · " + addon.name;
      return (
        window.manager.remove && (
          <Button
            title={label}
            aria-label={label}
            appearance="subtle"
            icon={<Delete20Regular />}
            disabled={
              !!blocked || !!active || library.conflicts?.includes(addon.i)
            }
            onClick={() => setRemoval({ addon, version, keep: true })}
          />
        )
      );
    },
    individual(addon: AddonData, version: string) {
      const label = action({ addon, from: version }) + " · " + addon.name;
      return (
        <Button
          size="small"
          title={label}
          aria-label={label}
          disabled={
            !!blocked || !!active || library.conflicts?.includes(addon.i)
          }
          appearance={version !== addon.v ? "primary" : "subtle"}
          onClick={() => ask({ addon, from: version })}
        >
          {active === addon.i ? (
            <Spinner size="tiny" />
          ) : (
            action({ addon, from: version })
          )}
        </Button>
      );
    },
  };
}
