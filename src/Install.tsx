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
  async function run(request: Request) {
    const { addon: a, from } = request;
    if (blocked || active || !window.manager.install) return;
    ask(null);
    start(a.i);
    notify("");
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
    } catch (e) {
      const reason = tr(
        errors[String(e)] ??
          "Установка не выполнена. Проверьте папку игры и подключение.",
      );
      notify(a.name + " · " + reason);
      record(action(request), description + " · " + reason, true);
    } finally {
      start(null);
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
  const prompt = confirmation && (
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
  );
  return { button, prompt, status, active };
}
