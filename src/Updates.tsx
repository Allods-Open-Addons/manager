import React, { useState } from "react";
import {
  Button,
  Spinner,
  Dialog,
  DialogSurface,
  DialogBody,
  DialogTitle,
  DialogContent,
  DialogActions,
} from "@fluentui/react-components";
import {
  ArrowClockwise20Regular,
  ArrowDownload20Regular,
} from "@fluentui/react-icons";
import { invoke } from "@tauri-apps/api/core";
import { tr } from "./language";

declare global {
  const APP_VERSION: string;
}
const messages = {
  idle: "",
  checking: "Проверяем обновления…",
  current: "Обновлений нет",
  available: "Доступна версия",
  installing: "Загружаем и проверяем обновление…",
  installed: "Обновление установлено. Перезапустите приложение.",
  simulated: "Демонстрация завершена. Файлы не изменены.",
  unavailable: "Выпуски пока недоступны.",
  unconfigured: "Обновление недоступно в этой сборке.",
  invalid: "Не удалось проверить подпись обновления.",
  network: "Не удалось проверить обновления.",
  download: "Не удалось скачать обновление.",
  failed: "Не удалось установить обновление.",
};
type Phase = keyof typeof messages;
export function useUpdates(
  record: (action: string, message: string, error?: boolean) => void,
) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [version, setVersion] = useState("");
  const install = phase === "available" || phase === "installing";
  const busy = phase === "checking" || phase === "installing";
  const [open, show] = useState(false);
  const pending = React.useRef(false);
  React.useEffect(() => {
    if ("__TAURI_INTERNALS__" in window) void run(true);
  }, []);
  React.useEffect(() => {
    if (
      !("__TAURI_INTERNALS__" in window) ||
      open ||
      busy ||
      install ||
      phase === "installed" ||
      phase === "simulated"
    )
      return;
    const timer = setInterval(() => void run(true), 60 * 60 * 1000);
    return () => clearInterval(timer);
  }, [phase, open]);
  async function run(startup = false) {
    if (busy || pending.current || (startup && install)) return;
    pending.current = true;
    setPhase(install ? "installing" : "checking");
    try {
      const result = await invoke<{
        status: "skipped" | "available" | "current" | "installed" | "simulated";
        version: string;
      }>("manager_update", { install, version, startup });
      if (result.status === "skipped") {
        setPhase("idle");
        return;
      }
      if (result.status === "available") show(true);
      setPhase(result.status);
      setVersion(result.version);
      record(
        tr("Обновление приложения"),
        tr(messages[result.status]) + " " + result.version,
      );
    } catch (e) {
      const reason =
        typeof e === "string" && Object.hasOwn(messages, e)
          ? (e as Phase)
          : install
            ? "failed"
            : "network";
      setPhase(startup ? "idle" : reason);
      record(tr("Обновление приложения"), tr(messages[reason]), true);
    } finally {
      pending.current = false;
    }
  }
  const error = [
    "unavailable",
    "unconfigured",
    "invalid",
    "network",
    "download",
    "failed",
  ].includes(phase);
  const prompt = open && (
    <Dialog
      open
      onOpenChange={(_, data) => {
        if (!data.open && !busy) show(false);
      }}
    >
      <DialogSurface className="managerUpdate">
        <DialogBody>
          <DialogTitle>
            {tr(
              install ? "Доступно обновление Manager" : "Обновление приложения",
            )}
          </DialogTitle>
          <DialogContent>
            <strong>
              Allods Open Addons · {APP_VERSION} → {version}
            </strong>
            <p role="status">
              {phase === "available"
                ? tr("Обновить приложение сейчас?")
                : tr(messages[phase])}
            </p>
          </DialogContent>
          <DialogActions>
            <Button disabled={busy} onClick={() => show(false)}>
              {tr(install ? "Позже" : "Закрыть")}
            </Button>
            {install && (
              <Button
                appearance="primary"
                disabled={busy}
                onClick={() => void run()}
              >
                {tr("Обновить")}
              </Button>
            )}
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
  const settings = (
    <div className="updateRow">
      <span>
        <strong>
          {tr("Версия")} {APP_VERSION}
        </strong>
        <small role="status" className={error ? "folderError" : ""}>
          {tr(messages[phase])}
          {phase === "available" ? " " + version : ""}
        </small>
      </span>
      <Button
        appearance={install ? "primary" : "secondary"}
        icon={
          busy ? (
            <Spinner size="extra-tiny" />
          ) : install ? (
            <ArrowDownload20Regular />
          ) : (
            <ArrowClockwise20Regular />
          )
        }
        disabled={busy || phase === "installed"}
        onClick={() => (install ? show(true) : void run())}
      >
        {tr(install ? "Обновить приложение" : "Проверить наличие обновлений")}
      </Button>
    </div>
  );
  return { settings, prompt };
}
