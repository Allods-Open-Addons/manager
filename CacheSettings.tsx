import { invoke } from "@tauri-apps/api/core";
import { Button, Card, Input, Select } from "@fluentui/react-components";
import { Database20Regular } from "@fluentui/react-icons";
import { useEffect, useState } from "react";
type Unit = "MB" | "GB";
type Limit = { amount: number; unit: Unit };
type Status = { limit: Limit; used: number };
const labels = { MB: "МБ", GB: "ГБ" };
const format = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });
function size(bytes: number) {
  if (!bytes) return "0 МБ";
  if (bytes < 104858) return "менее 0,1 МБ";
  return bytes >= 2 ** 30
    ? format.format(bytes / 2 ** 30) + " ГБ"
    : format.format(bytes / 2 ** 20) + " МБ";
}
function request(limit: Limit | null = null, clear = false) {
  return invoke<Status>("cache_settings", { limit, clear });
}
export function CacheSettings({ loading }: { loading: boolean }) {
  const [status, update] = useState<Status | null>(null);
  const [value, edit] = useState("");
  const [unit, change] = useState<Unit>("MB");
  const [busy, setBusy] = useState(true);
  const [message, notify] = useState("");
  const [error, fail] = useState(false);
  const amount = Number(value);
  const valid =
    /^[1-9]\d*$/.test(value) &&
    Number.isSafeInteger(amount) &&
    amount * (unit === "MB" ? 2 ** 20 : 2 ** 30) < 2 ** 63;
  const dirty =
    status && (status.limit.amount !== amount || status.limit.unit !== unit);
  function reset(s: Status) {
    update(s);
    edit(String(s.limit.amount));
    change(s.limit.unit);
  }
  useEffect(() => {
    let active = true;
    request()
      .then((s) => {
        if (active) reset(s);
      })
      .catch(() => {
        if (active) {
          fail(true);
          notify("Не удалось прочитать настройки кеша.");
        }
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (loading || busy || !status) return;
    let active = true;
    request()
      .then((s) => {
        if (active) update((old) => (old ? { ...old, used: s.used } : old));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [loading, busy]);
  async function apply(action: "save" | "clear" | "retry") {
    if (busy) return;
    setBusy(true);
    notify("");
    fail(false);
    try {
      const s = await request(
        action === "save" ? { amount, unit } : null,
        action === "clear",
      );
      if (action === "clear") update(s);
      else reset(s);
      notify(
        action === "clear"
          ? "Кеш очищен"
          : action === "save"
            ? "Лимит сохранён"
            : "",
      );
    } catch {
      fail(true);
      notify(
        action === "clear"
          ? "Не удалось очистить кеш."
          : "Не удалось сохранить настройки.",
      );
    } finally {
      setBusy(false);
    }
  }
  function changed() {
    notify("");
    fail(false);
  }
  return (
    <Card className="cachePanel">
      <div className="cacheTitle">
        <h2>
          <Database20Regular />
          Кеш
        </h2>
        <span>
          {status
            ? "Занято " +
              size(status.used) +
              " из " +
              format.format(status.limit.amount) +
              " " +
              labels[status.limit.unit]
            : ""}
        </span>
      </div>
      <form
        className="cacheControls"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid && dirty) void apply("save");
        }}
      >
        <label htmlFor="cache-limit">Лимит кеша</label>
        <Input
          id="cache-limit"
          type="text"
          inputMode="numeric"
          value={value}
          disabled={busy || !status}
          aria-invalid={!!status && !valid}
          onChange={(_, d) => {
            edit(d.value);
            changed();
          }}
        />
        <Select
          aria-label="Единица объёма кеша"
          value={unit}
          disabled={busy || !status}
          onChange={(e) => {
            change(e.target.value as Unit);
            changed();
          }}
        >
          <option value="MB">МБ</option>
          <option value="GB">ГБ</option>
        </Select>
        <Button
          type="submit"
          appearance="primary"
          disabled={busy || !valid || !dirty}
        >
          Сохранить
        </Button>
        <Button
          type="button"
          disabled={busy || status?.used === 0}
          onClick={() => apply(status ? "clear" : "retry")}
        >
          {!status && !busy ? "Повторить" : "Очистить кеш"}
        </Button>
      </form>
      <small
        role="status"
        className={error || (status && !valid) ? "folderError" : ""}
      >
        {status && !valid
          ? "Введите целое число больше нуля."
          : message || "Изображения и описания аддонов можно загрузить заново."}
      </small>
    </Card>
  );
}
