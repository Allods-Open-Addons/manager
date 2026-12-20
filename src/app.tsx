import { useDemoActions } from "./demo/actions";
import { Automation, automation } from "./Automation";
import {
  preferences,
  savePreferences,
  restorePreferences,
  settingsError,
} from "./preferences";
import { switchLanguage, type Locale } from "./language";
import { ScaleSettings, restoreScale } from "./ScaleSettings";
import { useInstall } from "./Install";
import { useUpdates } from "./Updates";
import { LocalLanguage24Regular } from "@fluentui/react-icons";
import { tr, language } from "./language";
import { CacheSettings } from "./CacheSettings";
import {
  ready,
  type AddonData,
  type Catalog,
  type LibraryData,
} from "./bridge";
import type { FiltersState } from "./model";
import type { ButtonProps } from "@fluentui/react-components";
import { ExportLogs, useJournal } from "./Journal";
import Readme from "./Readme";
import React, { useState, useEffect, useContext } from "react";
import { createRoot } from "react-dom/client";
import {
  Spinner,
  FluentProvider,
  createLightTheme,
  createDarkTheme,
  Button,
  ToggleButton,
  Input,
  Select,
  Badge,
  Dialog,
  DialogSurface,
  DialogBody,
  DialogActions,
  DialogTitle,
  DialogContent,
  Popover,
  PopoverTrigger,
  PopoverSurface,
  Tooltip,
  Card,
  Tab,
  TabList,
} from "@fluentui/react-components";
import {
  Box24Regular,
  Grid24Regular,
  Settings24Regular,
  Search20Regular,
  Tag20Regular,
  ArrowDownload16Regular,
  ArrowClockwise20Regular,
  Dismiss20Regular,
  ChevronLeft20Regular,
  ChevronRight20Regular,
  WeatherMoon20Regular,
  WeatherSunny20Regular,
  AppsList20Regular,
  Grid20Regular,
  Folder20Regular,
} from "@fluentui/react-icons";
import { pages, stamp, defaults, filterItems, frames, fmt } from "./model";
const brand = {
  10: "#1c0523",
  20: "#300d3a",
  30: "#441352",
  40: "#551762",
  50: "#681e79",
  60: "#79228e",
  70: "#89249e",
  80: "#9828aa",
  90: "#b13bc2",
  100: "#c256d0",
  110: "#d272dd",
  120: "#dd8de7",
  130: "#e8a8f0",
  140: "#f0c3f5",
  150: "#f7dafa",
  160: "#fcf0fd",
};
const webLightTheme = createLightTheme(brand),
  webDarkTheme = createDarkTheme(brand);
type Modal = { a: AddonData } | null;
type AppContext = {
  install: ReturnType<typeof useInstall> | null;
  f: FiltersState;
  set: (patch: Partial<FiltersState>) => void;
  go: (n: number) => void;
  modal: Modal;
  setModal: (m: Modal) => void;
  tags: string[];
  authors: string[];
};
const Context = React.createContext<AppContext | null>(null);
const useApp = () => useContext(Context)!;
const icons = [Box24Regular, Grid24Regular, Settings24Regular];
const date = (s: string) =>
  language === "en" ? s : s.split("-").reverse().join(".");
function Artwork({
  src,
  alt,
  className = "",
  lazy = false,
}: {
  src: string;
  alt: string;
  className?: string;
  lazy?: boolean;
}) {
  const ref = React.useRef<HTMLImageElement>(null);
  const [visible, show] = useState(!lazy || !window.IntersectionObserver);
  const [status, setStatus] = useState("pending");
  useEffect(() => {
    if (!lazy || !window.IntersectionObserver) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        show(entry.isIntersecting);
        if (!entry.isIntersecting) setStatus("pending");
      },
      { rootMargin: "450px 0px" },
    );
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, [lazy]);
  return (
    <img
      ref={ref}
      draggable={false}
      className={className + " artwork " + (visible ? status : "idle")}
      decoding="async"
      src={visible && status !== "failed" ? src : undefined}
      alt={visible && status === "loaded" ? alt : ""}
      aria-label={status === "failed" ? tr("Изображение недоступно") : alt}
      onLoad={() => setStatus("loaded")}
      onError={() => {
        if (ref.current?.hasAttribute("src")) setStatus("failed");
      }}
    />
  );
}
function NextPage({ next }: { next: () => void }) {
  const ref = React.useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!window.IntersectionObserver) return;
    const observer = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) next();
      },
      { rootMargin: "500px 0px" },
    );
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, [next]);
  return (
    <div ref={ref} className="empty">
      <Button onClick={next}>{tr("Показать ещё")}</Button>
    </div>
  );
}
function Icon({
  a,
  large = false,
}: {
  a: Partial<AddonData>;
  large?: boolean;
}) {
  const I = Box24Regular;
  if (a.icon256x256 && !large)
    return (
      <Artwork
        key={a.icon256x256}
        lazy
        alt=""
        className="art"
        src={a.icon256x256}
      />
    );
  return (
    <span
      className={large ? "poster" : "art"}
      style={{ background: "linear-gradient(132deg," + a.color + ")" }}
    >
      <I />
      {large && <span>{a.name}</span>}
    </span>
  );
}
function Mark({ a }: { a: AddonData }) {
  const label = stamp(a);
  return label ? (
    <Badge
      size="large"
      color={label === "Новинка" ? "success" : "informative"}
      appearance="filled"
    >
      {tr(label)}
    </Badge>
  ) : null;
}
function Tool({ label, ...props }: ButtonProps & { label: string }) {
  return (
    <Tooltip content={label} relationship="label">
      <Button aria-label={label} appearance="subtle" {...props} />
    </Tooltip>
  );
}
function Tag({ t, detail = false }: { t: string; detail?: boolean }) {
  const { f, set, go, setModal } = useApp();
  const active = f.selected.includes(t);
  function toggle() {
    if (detail) {
      setModal(null);
      go(1);
      set({ ...defaults, sort: f.sort, selected: [t] });
    } else
      set({
        selected: active
          ? f.selected.filter((x) => x !== t)
          : [...f.selected, t],
      });
  }
  return (
    <ToggleButton
      size="small"
      className="tag"
      appearance="subtle"
      checked={active}
      onClick={toggle}
    >
      <span className="tagText" title={t}>
        {t}
      </span>
    </ToggleButton>
  );
}
function Filters() {
  const { f, set, tags, authors } = useApp();
  const [open, show] = useState(false),
    [search, find] = useState("");
  const active = f.author || f.selected.length || f.query;
  const possible = tags.filter(
    (t) => !f.selected.includes(t) && t.includes(search.trim().toLowerCase()),
  );
  return (
    <>
      <div className="tools">
        <Input
          className="grow"
          contentBefore={<Search20Regular />}
          aria-label={tr("Поиск аддонов")}
          placeholder={tr("Найти аддон")}
          value={f.query}
          onChange={(_, d) => set({ query: d.value })}
        />
        <ToggleButton
          icon={<Tag20Regular />}
          checked={open}
          aria-expanded={open}
          onClick={() => show(!open)}
        >
          {tr("Теги")}
          {f.selected.length ? " (" + f.selected.length + ")" : ""}
        </ToggleButton>
        <Select
          aria-label={tr("Автор")}
          value={f.author}
          onChange={(e) => set({ author: e.target.value })}
        >
          <option value="">{tr("Все авторы")}</option>
          {authors.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </Select>
        <Select
          aria-label={tr("Сортировка")}
          value={f.sort}
          onChange={(e) => set({ sort: e.target.value })}
        >
          <option value="downloads">{tr("По популярности")}</option>
          <option value="updatedAt">{tr("Последние обновления")}</option>
          <option value="addedAt">{tr("Новинки")}</option>
        </Select>
      </div>
      {open && (
        <Card className="picker">
          <div className="row">
            <Input
              className="grow"
              autoFocus
              placeholder={tr("Поиск по тегам")}
              aria-label={tr("Поиск по тегам")}
              value={search}
              onChange={(_, d) => find(d.value)}
            />
            <Button
              appearance="primary"
              onClick={() => {
                show(false);
                find("");
              }}
            >
              {tr("Готово")}
            </Button>
          </div>
          <div className="line choices">
            {possible.slice(0, search ? 200 : 60).map((t) => (
              <Tag t={t} key={t} />
            ))}
            {!possible.length && tr("Тег не найден")}
            {possible.length > (search ? 200 : 60) && (
              <small>{tr("Уточните поиск, чтобы увидеть другие теги")}</small>
            )}
          </div>
        </Card>
      )}
      <div className="line tags">
        {f.selected.length > 1 && (
          <Select
            aria-label={tr("Сочетание тегов")}
            size="small"
            value={f.any ? "any" : "all"}
            onChange={(e) => set({ any: e.target.value === "any" })}
          >
            <option value="all">{tr("Все выбранные")}</option>
            <option value="any">{tr("Любой из выбранных")}</option>
          </Select>
        )}
        {tags.length > 0 && !active && !open && (
          <small>{tr("Популярные теги")}</small>
        )}
        {(active || open ? f.selected : tags.slice(0, 5)).map((t) => (
          <Tag t={t} key={t} />
        ))}
        {!!active && (
          <Button
            size="small"
            appearance="transparent"
            onClick={() => {
              set({ ...defaults, sort: f.sort });
              find("");
            }}
          >
            {tr("Сбросить фильтры")}
          </Button>
        )}
      </div>
    </>
  );
}
function Addon({ a, tile = false }: { a: AddonData; tile?: boolean }) {
  const { setModal, set, f, install } = useApp();

  const detail = () => setModal({ a });

  return (
    <Card
      className={tile ? "tile" : "entry catalogRow"}
      appearance={tile ? "filled" : "filled-alternative"}
    >
      {tile && (
        <button
          className="cover"
          aria-label={tr("Подробнее о ") + a.name}
          onClick={detail}
        >
          {a.preview ? (
            <Artwork key={a.preview} lazy src={a.preview} alt="" />
          ) : (
            <Icon a={a} large />
          )}
          <span className="flag">
            <Mark a={a} />
          </span>
        </button>
      )}
      <div className="row info">
        <button className="identity" onClick={detail}>
          <Icon a={a} />
          <span>
            <strong title={a.name}>{a.name}</strong>
          </span>
        </button>
        {!tile && (
          <span className="markSlot">
            <Mark a={a} />
          </span>
        )}
        <button className="author" onClick={() => set({ author: a.author })}>
          {a.author}
        </button>
      </div>
      <div className="summary">
        <div className="desc" title={a.desc}>
          {a.desc}
        </div>
        <div className="line tagSlots">
          {a.tags.slice(0, 3).map((t) => (
            <Tag key={t} t={t} />
          ))}
          {a.tags.length > 3 && (
            <Popover positioning="below-end">
              <PopoverTrigger disableButtonEnhancement>
                <Button
                  className="extra"
                  size="small"
                  appearance="subtle"
                  aria-label={tr("Все теги ") + a.name}
                >
                  +{a.tags.length - 3}
                </Button>
              </PopoverTrigger>
              <PopoverSurface className="allTags" aria-label={tr("Все теги")}>
                <div className="line">
                  {a.tags.map((t) => (
                    <Tag key={t} t={t} />
                  ))}
                </div>
              </PopoverSurface>
            </Popover>
          )}
        </div>
      </div>
      <div className="row actions">
        <span className="downloads" title={tr("Скачивания")}>
          <ArrowDownload16Regular />
          {fmt(a.downloads)}
        </span>
        {tile && (
          <div className="updateSlot">
            <small
              title={f.sort === "addedAt" ? tr("Добавлен") : tr("Обновлён")}
            >
              {date(f.sort === "addedAt" ? a.addedAt : a.updatedAt)}
            </small>
          </div>
        )}
        <Button size="small" appearance="transparent" onClick={detail}>
          {tr("Подробнее")}
        </Button>
      </div>
      {install?.button(a)}
    </Card>
  );
}
function Gallery({ a }: { a: AddonData }) {
  const [i, select] = useState(0),
    pics = frames(a);
  const move = (d: number) =>
    select((x) => (x + d + pics.length) % pics.length);
  useEffect(() => {
    if (pics.length < 2) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") move(1);
      if (e.key === "ArrowLeft") move(-1);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [a]);
  if (!pics.length)
    return (
      <div className="hero">
        <Icon a={a} large />
      </div>
    );
  return (
    <>
      <Artwork
        key={pics[i]}
        className="hero"
        src={pics[i]}
        alt={a.name + " " + (i + 1)}
      />
      {pics.length > 1 && (
        <div className="row film">
          <Tool
            label={tr("Назад")}
            icon={<ChevronLeft20Regular />}
            onClick={() => move(-1)}
          />
          {pics.map((p, j) => (
            <button key={p} aria-pressed={i === j} onClick={() => select(j)}>
              <Artwork src={p} alt={tr("Кадр ") + (j + 1)} />
            </button>
          ))}
          <Tool
            label={tr("Вперёд")}
            icon={<ChevronRight20Regular />}
            onClick={() => move(1)}
          />
        </div>
      )}
    </>
  );
}
function Description({ a }: { a: AddonData }) {
  const [doc, setDoc] = useState<string | null>(
    window.manager.description ? null : a.readme,
  );
  useEffect(() => {
    let live = true;
    window.manager
      .description?.(a.i)
      .then((value) => {
        if (live) setDoc(value[language]);
      })
      .catch(() => {
        if (live) setDoc(a.desc);
      });
    return () => {
      live = false;
    };
  }, [a]);
  return doc === null ? (
    <Spinner size="small" label={tr("Загружаем описание…")} />
  ) : (
    <Readme a={{ readme: doc }} />
  );
}
function Details({ a, close }: { a: AddonData; close: () => void }) {
  const { install } = useApp();
  return (
    <Dialog
      open
      onOpenChange={(_, d) => {
        if (!d.open) close();
      }}
    >
      <DialogSurface className="wide">
        <DialogBody>
          <DialogTitle
            action={
              <Button
                aria-label={tr("Закрыть")}
                appearance="subtle"
                icon={<Dismiss20Regular />}
                onClick={close}
              />
            }
          >
            <span className="row">
              <Icon a={a} />
              {a.name}
            </span>
          </DialogTitle>
          <DialogContent>
            <div className="stack detailLayout">
              <div className="stack detailMedia">
                <div className="row">
                  <small>
                    {a.author} · v{a.v}
                  </small>
                  <Mark a={a} />
                </div>
                <Gallery a={a} />
                <div className="line">
                  {a.tags.map((t) => (
                    <Tag key={t} t={t} detail />
                  ))}
                </div>
              </div>
              <div className="detailText">
                <Description key={a.i} a={a} />
              </div>
            </div>
          </DialogContent>
          {install && (
            <DialogActions>
              <span role="status">{install.status}</span>
              {install.button(a)}
            </DialogActions>
          )}
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}
function Library({
  demo,
  blocked,
  library,
  items,
  choose,
  search,
  query,
}: {
  blocked: boolean;
  demo: ReturnType<typeof useDemoActions>;
  library: LibraryData;
  items: AddonData[];
  choose: () => void;
  search: (q: string) => void;
  query: string;
}) {
  const { setModal, install } = useApp();
  const local = (demo?.rows ?? library.items).filter((a) =>
    a.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <>
      <div
        className={
          demo || install
            ? "tools libraryTools demoTools"
            : "tools libraryTools"
        }
      >
        <Input
          className="grow"
          contentBefore={<Search20Regular />}
          placeholder={tr("Поиск в моих аддонах")}
          value={query}
          onChange={(_, d) => search(d.value)}
        />
        {install?.toolbar(items)}
        {demo && (
          <>
            <Button
              disabled={blocked || demo.running || !demo.rows.length}
              title={tr("Переустановить текущие версии всех аддонов")}
              onClick={() => demo.run("reinstall")}
            >
              {tr("Переустановить все")}
            </Button>
            <Button
              appearance="primary"
              disabled={blocked || demo.running || !demo.pending.length}
              onClick={() => demo.run("update")}
            >
              {tr("Обновить все")} ({demo.pending.length})
            </Button>
          </>
        )}
      </div>
      {install && (
        <div className="demoStatus" role="status">
          <span>
            {install.progress ||
              tr("Действия применяются ко всем аддонам независимо от поиска.")}
          </span>
        </div>
      )}
      {demo && (
        <div className="demoStatus" role="status">
          {demo.running && <Spinner size="tiny" />}
          <span title={demo.message}>
            {demo.message ||
              tr("Действия применяются ко всем аддонам независимо от поиска.")}
          </span>
        </div>
      )}
      {!library.folder ? (
        <Empty
          title={tr("Выберите папку игры")}
          body={tr("Укажите папку Аллодов Онлайн, в которой находится data.")}
          action={
            <Button
              appearance="primary"
              disabled={blocked}
              onClick={choose}
              icon={<Folder20Regular />}
            >
              {tr("Выбрать папку")}
            </Button>
          }
        />
      ) : !local.length ? (
        <Empty
          title={
            query ? tr("Аддоны не найдены") : tr("Нет проверенных аддонов")
          }
          body={query ? tr("Измените запрос.") : null}
        />
      ) : (
        <div className={install ? "libraryTable managed" : "libraryTable"}>
          <div className="libraryHead">
            <span>{tr("Аддон")}</span>
            <span>{tr("Версия")}</span>
            <span>{tr("Автор")}</span>
            <span>{tr("Скачивания")}</span>
            <span>{tr("В каталоге")}</span>
            <span />
          </div>
          {local.map((row) => {
            const a = items.find((item) => item.i === row.id);
            const canUpdate = demo?.pending.some((item) => item.id === row.id);
            return (
              <div key={row.id} className="entry library">
                {a && (
                  <button
                    className="openAddon"
                    aria-label={row.name}
                    aria-haspopup="dialog"
                    onClick={() => setModal({ a })}
                  />
                )}
                <div className="identity">
                  <Icon a={a || { color: "#9963d6,#6442a6" }} />
                  <span>
                    <strong title={row.name}>{row.name}</strong>
                    <span className="desc" title={a?.desc}>
                      {a?.desc || tr("Локальный аддон")}
                    </span>
                  </span>
                </div>
                <small className="version" title={row.version}>
                  {row.version || "—"}
                </small>
                <small className="author" title={a?.author}>
                  {a?.author || "—"}
                </small>
                <span className="downloads">
                  <ArrowDownload16Regular />
                  {fmt(a?.downloads)}
                </span>
                <small className="updateSlot">{a?.v || "—"}</small>
                <span className="menuSlot">
                  {a && install?.individual(a, row.version)}
                  {a && install?.deleteButton(a, row.version)}
                  {demo && (
                    <Tool
                      label={
                        canUpdate
                          ? tr("Обновить") +
                            " " +
                            row.name +
                            " · " +
                            row.version +
                            " → " +
                            a?.v
                          : row.name +
                            " · " +
                            tr("Установлена последняя версия")
                      }
                      appearance={canUpdate ? "primary" : "subtle"}
                      disabled={blocked || demo.running || !canUpdate}
                      icon={<ArrowClockwise20Regular />}
                      onClick={() => demo.run("update", row.id)}
                    />
                  )}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
function Empty({
  title,
  body,
  action,
}: {
  title: string;
  body?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <section className="blankState">
      <Grid24Regular />
      <h2>{title}</h2>
      {body && <p>{body}</p>}
      {action && <div>{action}</div>}
    </section>
  );
}
// The snapshot is for display only. Installation always uses the live scan.
function readSnapshot(): LibraryData | null {
  try {
    const data = JSON.parse(localStorage.getItem("lastLibrary") ?? "null");
    if (
      typeof data?.folder === "string" &&
      Array.isArray(data.items) &&
      data.items.every(
        (row: LibraryData["items"][number]) =>
          typeof row?.id === "string" &&
          typeof row.name === "string" &&
          typeof row.version === "string",
      )
    )
      return data;
  } catch {
    // Storage can be unavailable or contain an incomplete previous snapshot.
  }
  return null;
}

function App() {
  const [storageError, setStorageError] = useState(settingsError);
  useEffect(() => {
    const refresh = () => setStorageError(settingsError);
    window.addEventListener("settings-written", refresh);
    return () => window.removeEventListener("settings-written", refresh);
  }, []);
  const [locale, chooseLocale] = useState<Locale>(language);
  const journal = useJournal(),
    { record } = journal;
  const [page, navigate] = useState(1),
    [dark, theme] = useState(preferences.theme === "dark"),
    [tiles, layout] = useState(true);
  const [f, filter] = useState(defaults),
    [query, search] = useState(""),
    [limit, more] = useState(24),
    [modal, setModal] = useState<Modal>(null);
  const [catalog, show] = useState<(Catalog & { manual?: boolean }) | null>(
      null,
    ),
    [busy, pending] = useState(true),
    [library, save] = useState<LibraryData>({ items: [] }),
    [game, setGame] = useState("checking"),
    [warnings, warn] = useState<Record<number, string>>({});
  const [snapshot, setSnapshot] = useState(readSnapshot);
  useEffect(() => {
    if (!library.folder || catalog?.demo || catalog?.error || !catalog) return;
    const data = { folder: library.folder, items: library.items };
    setSnapshot(data);
    try {
      localStorage.setItem("lastLibrary", JSON.stringify(data));
    } catch {
      // Keep the in-memory snapshot even if storage is unavailable.
    }
  }, [library]);
  const [downloads, setDownloads] = useState<Record<string, number>>({});
  useEffect(() => {
    const read = window.manager.statistics;
    if (!read || catalog?.demo || !catalog?.items?.length) return;
    let active = true;
    const versions = Object.fromEntries(
      catalog.items.map(({ i, v }) => [i, v]),
    );
    const refresh = (force = false) =>
      read(versions, force)
        .then((values) => {
          if (active) setDownloads(values);
        })
        .catch(() => {
          /* Statistics are optional. */
        });
    void refresh(catalog.manual);
    const timer = setInterval(() => refresh(), 60 * 60 * 1000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [catalog]);
  const items = React.useMemo(
    () =>
      (catalog?.items || []).map((a) => {
        const localized =
          locale === "en" && a.english ? { ...a, ...a.english } : a;
        return catalog?.demo
          ? localized
          : { ...localized, downloads: downloads[a.i] ?? null };
      }),
    [catalog, locale, downloads],
  );
  const demo = useDemoActions(!!catalog?.demo, library, items, record);
  const authors = [...new Set(items.map((a) => a.author))].sort();
  const counts = new Map();
  for (const a of items)
    for (const t of a.tags) counts.set(t, (counts.get(t) || 0) + 1);
  const tags = [...counts.keys()].sort(
    (a, b) => counts.get(b) - counts.get(a) || a.localeCompare(b, locale),
  );
  const data = filterItems(items, f);
  const set = (patch: Partial<FiltersState>) => {
    filter((x) => ({ ...x, ...patch }));
    more(24);
  };
  function go(n: number) {
    navigate(n);
    more(24);
    search("");
    window.scrollTo(0, 0);
  }
  const updates = useUpdates(record);
  const [stage, setStage] = useState("fetch");
  const stages: Record<string, string> = {
    fetch: "Получаем актуальный каталог…",
    verify: "Проверяем подлинность каталога…",
    index: "Загружаем список аддонов…",
    demo: "Готовим демонстрационный каталог…",
  };
  async function automatic() {
    if (!("__TAURI_INTERNALS__" in window)) return false;
    return automation("addons").catch(() => false);
  }
  async function loadCatalog(manual = false) {
    setStage("fetch");
    pending(true);
    const result = await window.manager
      .catalog(setStage)
      .catch(() => ({ error: true as const }));
    show({ ...result, manual });
    pending(false);
    if (!result.error) await loadGame(false, 0);
    if (!initialized.current) {
      initialized.current = true;
      ready(!result.error);
    }
    record(
      tr("Каталог"),
      result.error
        ? tr("Не удалось получить и проверить каталог")
        : result.demo
          ? tr("Демонстрационный каталог") + " · " + result.items.length
          : tr("Проверен каталог №") +
            result.serial +
            tr(" · Подписи проверены · Аддонов ") +
            result.items.length,
      !!result.error,
    );
  }
  async function loadGame(choose = false, origin = page) {
    const result = await (
      choose ? window.manager.select() : window.manager.library()
    ).catch(() => ({ error: true as const, code: "" }));
    if (!result) return;
    if (["RUNNING", "UNKNOWN"].includes(result.code ?? "")) {
      setGame(result.code === "RUNNING" ? "running" : "unknown");
      return;
    }
    const msg = result.error
      ? result.code === "ENOENT"
        ? tr("Папка аддонов не найдена. Выберите папку игры.")
        : result.code === "EACCES" || result.code === "EPERM"
          ? tr("Нет доступа к папке. Проверьте разрешения.")
          : tr("Не удалось открыть папку игры. Выберите другую.")
      : "";
    warn((old) => (msg ? { ...old, [origin]: msg } : {}));
    if (!result.error) {
      save(result);
      if (result.updated)
        record(
          tr("Автообновление аддонов"),
          tr("Обновлено аддонов · ") + result.updated,
        );
      if (result.failed)
        record(
          tr("Автообновление аддонов"),
          tr("Не удалось обновить · ") + result.failed,
          true,
        );
      if (choose && (await automatic())) void loadCatalog();
    }
    if (result.error || result.folder)
      record(
        tr("Папка игры"),
        result.error ? msg : tr("Найдено аддонов · ") + result.items.length,
        !!msg,
      );
  }
  const initialized = React.useRef(false);
  const pauseRefresh = React.useRef(false);
  useEffect(() => {
    loadCatalog();
    let alive = true,
      timer: ReturnType<typeof setTimeout> | undefined,
      last: string | undefined;
    async function poll() {
      const state = await window.manager.gameState().catch(() => "unknown");
      if (!alive) return;
      setGame(state);
      if (last && last !== "closed" && state === "closed") {
        await loadCatalog();
      }
      last = state;
      if (alive) timer = setTimeout(poll, 3000);
    }
    poll();
    const interval = setInterval(
      () => {
        if (alive && !pauseRefresh.current) void loadCatalog();
      },
      15 * 60 * 1000,
    );
    return () => {
      clearInterval(interval);
      alive = false;
      clearTimeout(timer);
    };
  }, []);
  const choose = () => loadGame(true);
  const blocked = game !== "closed";
  const gameMessage =
    game === "running"
      ? tr("Закройте игру, чтобы обновить список аддонов.")
      : game === "checking"
        ? tr("Проверяем, запущена ли игра…")
        : game === "unknown"
          ? tr("Не удалось проверить, запущена ли игра.")
          : "";
  const controls = useInstall(
    library,
    gameMessage || (busy || catalog?.error ? tr("Каталог недоступен") : ""),
    choose,
    save,
    record,
  );
  const install = catalog?.demo || !window.manager.install ? null : controls;
  pauseRefresh.current = busy || !!install?.active || !!demo;
  const lastLibrary = blocked && !catalog?.demo ? snapshot : null;
  const themeButton = (
    <Tool
      label={dark ? tr("Светлая тема") : tr("Тёмная тема")}
      icon={dark ? <WeatherSunny20Regular /> : <WeatherMoon20Regular />}
      onClick={() => {
        savePreferences({ theme: dark ? "light" : "dark" });
        theme(!dark);
      }}
    />
  );
  const info = busy ? (
    <span className="loadingLine">
      <Spinner size="extra-tiny" />
      {tr(stages[stage])}
    </span>
  ) : catalog?.error ? (
    tr("Каталог недоступен")
  ) : null;
  return (
    <FluentProvider
      theme={dark ? webDarkTheme : webLightTheme}
      className={"app " + (dark ? "dark" : "")}
    >
      <Context.Provider
        value={{ f, set, go, modal, setModal, authors, tags, install }}
      >
        <aside>
          <div className="brand">
            <svg width="36" height="40" viewBox="0 0 42 46">
              <path fill="#bb1abd" d="M21 0 41 34 31 40 21 21 11 40 1 34Z" />
              <path fill="#8338aa" d="M21 0 21 21 11 40 1 34Z" />
              <path fill="#db73e2" d="M21 28 28 40 21 45 14 40Z" />
            </svg>
            <div>
              Allods<span>Open Addons</span>
            </div>
          </div>

          <nav>
            {pages.map((label, i) => {
              const I = icons[i];
              return (
                <Button
                  key={label}
                  appearance="subtle"
                  className={page === i ? "current" : ""}
                  icon={<I />}
                  onClick={() => go(i)}
                >
                  {tr(label)}
                </Button>
              );
            })}
          </nav>
          <div className="foot">
            <small>
              {catalog?.demo
                ? tr("Демонстрация")
                : tr("Версия") + " " + APP_VERSION}
            </small>
            {themeButton}
          </div>
        </aside>
        <main
          data-catalog={
            busy
              ? "loading"
              : catalog?.error
                ? "error"
                : "catalog-" + catalog?.serial
          }
        >
          <header>
            <div>
              <h1>{tr(pages[page])}</h1>
              <small
                className={
                  "statusLine" +
                  (page === 0 && warnings[0] ? " folderError" : "")
                }
                role="status"
              >
                {page === 1
                  ? info
                  : page === 0
                    ? (lastLibrary && game === "running"
                        ? tr(
                            "Игра запущена. Показан последний сохранённый список.",
                          )
                        : gameMessage) ||
                      warnings[0] ||
                      library.folder ||
                      tr("Папка игры не выбрана")
                    : tr("Параметры приложения")}
              </small>
            </div>
            <div className="line">
              {page === 1 && (
                <>
                  <small>
                    {data.length}
                    {tr(" из ")}
                    {items.length}
                  </small>
                  <Tool
                    label={tr("Обновить каталог")}
                    icon={<ArrowClockwise20Regular />}
                    disabled={busy || !!install?.active}
                    onClick={() => void loadCatalog(true)}
                  />
                  <TabList
                    selectedValue={tiles ? "tiles" : "list"}
                    onTabSelect={(_, d) => layout(d.value === "tiles")}
                  >
                    <Tab
                      value="tiles"
                      aria-label={tr("Плитки")}
                      icon={<Grid20Regular />}
                    />
                    <Tab
                      value="list"
                      aria-label={tr("Список")}
                      icon={<AppsList20Regular />}
                    />
                  </TabList>
                </>
              )}
              {page === 0 && library.folder && (
                <Tool
                  label={tr("Обновить список")}
                  disabled={blocked || demo?.running}
                  icon={<ArrowClockwise20Regular />}
                  onClick={() => loadGame()}
                />
              )}
            </div>
          </header>

          {page === 1 && (
            <>
              <Filters />
              {busy && !data.length ? (
                <section className="blankState" aria-busy="true">
                  <Spinner size="large" />
                  <h2>{tr("Загрузка каталога")}</h2>
                  <span className="progressTrack" />
                </section>
              ) : !data.length ? (
                <Empty
                  title={
                    catalog?.error
                      ? tr("Каталог не прошёл проверку")
                      : items.length
                        ? tr("Ничего не найдено")
                        : tr("В каталоге пока нет аддонов")
                  }
                  body={
                    catalog?.error
                      ? tr("Проверьте подключение и обновите каталог.")
                      : items.length
                        ? tr("Попробуйте изменить запрос или сбросить фильтры.")
                        : null
                  }
                  action={
                    items.length ? (
                      <Button
                        onClick={() => set({ ...defaults, sort: f.sort })}
                      >
                        {tr("Сбросить фильтры")}
                      </Button>
                    ) : null
                  }
                />
              ) : (
                <div className={tiles ? "grid" : "stack catalogList"}>
                  {data.slice(0, limit).map((a) => (
                    <Addon key={a.i} a={a} tile={tiles} />
                  ))}
                </div>
              )}
              {limit < data.length && (
                <NextPage next={() => more(limit + 24)} />
              )}
            </>
          )}
          {page === 0 &&
            (lastLibrary ? (
              <Library
                {...{ demo, items, choose, query, search, blocked }}
                library={lastLibrary}
              />
            ) : blocked || busy || catalog?.error ? (
              <Empty
                title={
                  blocked
                    ? game === "running"
                      ? tr("Игра запущена")
                      : tr("Проверка состояния игры")
                    : busy
                      ? tr("Проверяем каталог…")
                      : tr("Каталог недоступен")
                }
                body={
                  blocked
                    ? tr(
                        "Список обновится автоматически, когда игра будет закрыта.",
                      )
                    : catalog?.error
                      ? tr("Обновите каталог, чтобы проверить аддоны.")
                      : null
                }
              />
            ) : (
              <Library
                {...{ demo, library, items, choose, query, search, blocked }}
              />
            ))}
          {page === 2 && (
            <section className="settings stack">
              <Card className="interfacePanel">
                <h2>
                  <LocalLanguage24Regular />
                  {tr("Интерфейс")}
                </h2>
                <div className="settingRow">
                  <label htmlFor="locale">{tr("Язык")}</label>
                  <Select
                    id="locale"
                    value={locale}
                    onChange={(_, data) => {
                      const next = data.value === "en" ? "en" : "ru";
                      switchLanguage(next);
                      savePreferences({ language: next });
                      chooseLocale(next);
                      filter((prev) => ({ ...prev, selected: [] }));
                      warn({});
                    }}
                  >
                    <option value="ru">Русский</option>
                    <option value="en">English</option>
                  </Select>
                </div>
                <ScaleSettings />
                {storageError && (
                  <small className="folderError" role="alert">
                    {tr("Настройки недоступны. Проверьте файл settings.json.")}
                  </small>
                )}
              </Card>
              <CacheSettings loading={busy} />
              <Card className="systemPanel">
                <h2>
                  <Settings24Regular />
                  {tr("Системное")}
                </h2>
                {!catalog?.demo && (
                  <div className="folderPanel">
                    <Folder20Regular />
                    <div className="folderText">
                      <strong>{tr("Папка игры")}</strong>
                      <p title={library.folder}>
                        {library.folder || tr("Папка не выбрана")}
                      </p>
                      <small
                        role="status"
                        className={warnings[2] ? "folderError" : ""}
                      >
                        {gameMessage ||
                          warnings[2] ||
                          tr(
                            "Выберите папку, в которой установлены Аллоды Онлайн.",
                          )}
                      </small>
                    </div>
                    <Button
                      disabled={blocked || !!install?.active}
                      onClick={choose}
                    >
                      {tr("Выбрать папку")}
                    </Button>
                  </div>
                )}
                <Automation refresh={() => void loadCatalog()} />
                <ExportLogs journal={journal} />
                {updates.settings}
              </Card>
            </section>
          )}
        </main>
        {install?.status && !modal && (
          <div role="status" className="notice">
            {install.status}
          </div>
        )}
        {!modal && !install?.prompt && !install?.active && updates.prompt}
        {install?.prompt}
        {modal?.a && <Details a={modal.a} close={() => setModal(null)} />}
      </Context.Provider>
    </FluentProvider>
  );
}
void restorePreferences()
  .then(restoreScale)
  .then(() => createRoot(document.getElementById("root")!).render(<App />));
