import {
  ready,
  type AddonData,
  type Catalog,
  type LibraryData,
} from "./bridge";
import type { FiltersState } from "./model";
import type { ButtonProps } from "@fluentui/react-components";
import { Journal, useJournal } from "./Journal";
import Readme from "./Readme";
import React, { useState, useEffect, useContext } from "react";
import { createRoot } from "react-dom/client";
import {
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
  History24Regular,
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
  Person24Regular,
  Alert24Regular,
  DataHistogram24Regular,
  Beaker24Regular,
  Star24Regular,
  Shield24Regular,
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
const date = (s: string) => s.split("-").reverse().join(".");
function Icon({
  a,
  large = false,
}: {
  a: Partial<AddonData>;
  large?: boolean;
}) {
  const I = Box24Regular;
  if (a.icon256x256 && !large)
    return <img alt="" className="art" src={a.icon256x256} />;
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
      {label}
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
      set({ ...defaults, selected: [t] });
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
          aria-label="Поиск аддонов"
          placeholder="Найти аддон"
          value={f.query}
          onChange={(_, d) => set({ query: d.value })}
        />
        <ToggleButton
          icon={<Tag20Regular />}
          checked={open}
          aria-expanded={open}
          onClick={() => show(!open)}
        >
          Теги{f.selected.length ? " (" + f.selected.length + ")" : ""}
        </ToggleButton>
        <Select
          aria-label="Автор"
          value={f.author}
          onChange={(e) => set({ author: e.target.value })}
        >
          <option value="">Все авторы</option>
          {authors.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </Select>
        <Select
          aria-label="Сортировка"
          value={f.sort}
          onChange={(e) => set({ sort: e.target.value })}
        >
          <option value="downloads">По популярности</option>
          <option value="updatedAt">Последние обновления</option>
          <option value="addedAt">Новинки</option>
        </Select>
      </div>
      {open && (
        <Card className="picker">
          <div className="row">
            <Input
              className="grow"
              autoFocus
              placeholder="Поиск по тегам"
              aria-label="Поиск по тегам"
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
              Готово
            </Button>
          </div>
          <div className="line choices">
            {possible.slice(0, search ? 200 : 60).map((t) => (
              <Tag t={t} key={t} />
            ))}
            {!possible.length && "Тег не найден"}
            {possible.length > (search ? 200 : 60) && (
              <small>Уточните поиск, чтобы увидеть другие теги</small>
            )}
          </div>
        </Card>
      )}
      <div className="line tags">
        {f.selected.length > 1 && (
          <Select
            aria-label="Сочетание тегов"
            size="small"
            value={f.any ? "any" : "all"}
            onChange={(e) => set({ any: e.target.value === "any" })}
          >
            <option value="all">Все выбранные</option>
            <option value="any">Любой из выбранных</option>
          </Select>
        )}
        {tags.length > 0 && !active && !open && <small>Популярные теги</small>}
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
            Сбросить фильтры
          </Button>
        )}
      </div>
    </>
  );
}
function Addon({ a, tile = false }: { a: AddonData; tile?: boolean }) {
  const { setModal, set, f } = useApp();

  const detail = () => setModal({ a });

  return (
    <Card
      className={tile ? "tile" : "entry catalogRow"}
      appearance={tile ? "filled" : "filled-alternative"}
    >
      {tile && (
        <button
          className="cover"
          aria-label={"Подробнее о " + a.name}
          onClick={detail}
        >
          {a.preview ? (
            <img loading="lazy" src={a.preview} alt="" />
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
                  aria-label={"Все теги " + a.name}
                >
                  +{a.tags.length - 3}
                </Button>
              </PopoverTrigger>
              <PopoverSurface className="allTags" aria-label="Все теги">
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
        <span className="downloads" title="Скачивания">
          <ArrowDownload16Regular />
          {fmt(a.downloads)}
        </span>
        <div className="updateSlot">
          {tile && (
            <small title={f.sort === "addedAt" ? "Добавлен" : "Обновлён"}>
              {date(f.sort === "addedAt" ? a.addedAt : a.updatedAt)}
            </small>
          )}
        </div>
        <Button size="small" appearance="transparent" onClick={detail}>
          Подробнее
        </Button>
      </div>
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
      <img className="hero" src={pics[i]} alt={a.name + " " + (i + 1)} />
      {pics.length > 1 && (
        <div className="row film">
          <Tool
            label="Назад"
            icon={<ChevronLeft20Regular />}
            onClick={() => move(-1)}
          />
          {pics.map((p, j) => (
            <button key={p} aria-pressed={i === j} onClick={() => select(j)}>
              <img src={p} alt={"Кадр " + (j + 1)} />
            </button>
          ))}
          <Tool
            label="Вперёд"
            icon={<ChevronRight20Regular />}
            onClick={() => move(1)}
          />
        </div>
      )}
    </>
  );
}
function Details({ a, close }: { a: AddonData; close: () => void }) {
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
                aria-label="Закрыть"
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
            <div className="stack">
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
              <Readme a={a} />
            </div>
          </DialogContent>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}
function Library({
  blocked,
  library,
  items,
  choose,
  search,
  query,
}: {
  blocked: boolean;
  library: LibraryData;
  items: AddonData[];
  choose: () => void;
  search: (q: string) => void;
  query: string;
}) {
  const local = library.items.filter((a) =>
    a.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <>
      <div className="tools libraryTools">
        <Input
          className="grow"
          contentBefore={<Search20Regular />}
          placeholder="Поиск в моих аддонах"
          value={query}
          onChange={(_, d) => search(d.value)}
        />
      </div>
      {!library.folder ? (
        <Empty
          title="Выберите папку игры"
          body="Укажите папку Аллодов Онлайн, в которой находится data."
          action={
            <Button
              appearance="primary"
              disabled={blocked}
              onClick={choose}
              icon={<Folder20Regular />}
            >
              Выбрать папку
            </Button>
          }
        />
      ) : !local.length ? (
        <Empty
          title={query ? "Аддоны не найдены" : "Нет проверенных аддонов"}
          body={query ? "Измените запрос." : null}
        />
      ) : (
        <div className="libraryTable">
          <div className="libraryHead">
            <span>Аддон</span>
            <span>Версия</span>
            <span>Автор</span>
            <span>Скачивания</span>
            <span>В каталоге</span>
            <span />
          </div>
          {local.map((row) => {
            const a = items.find((item) => item.i === row.id);
            return (
              <div key={row.id} className="entry library">
                <div className="identity">
                  <Icon a={a || { color: "#9963d6,#6442a6" }} />
                  <span>
                    <strong title={row.name}>{row.name}</strong>
                    <span className="desc" title={a?.desc}>
                      {a?.desc || "Локальный аддон"}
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
                <span />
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
      <p>{body}</p>
      <div>{action}</div>
    </section>
  );
}
function App() {
  const journal = useJournal(),
    { record } = journal;
  const [page, navigate] = useState(1),
    [dark, theme] = useState(localStorage.getItem("theme") === "dark"),
    [tiles, layout] = useState(true);
  const [f, filter] = useState(defaults),
    [query, search] = useState(""),
    [limit, more] = useState(24),
    [modal, setModal] = useState<Modal>(null);
  const [catalog, show] = useState<Catalog | null>(null),
    [busy, pending] = useState(true),
    [library, save] = useState<LibraryData>({ items: [] }),
    [game, setGame] = useState("checking"),
    [warnings, warn] = useState<Record<number, string>>({});
  const items = catalog?.items || [];
  const authors = [...new Set(items.map((a) => a.author))].sort();
  const counts = new Map();
  for (const a of items)
    for (const t of a.tags) counts.set(t, (counts.get(t) || 0) + 1);
  const tags = [...counts.keys()].sort(
    (a, b) => counts.get(b) - counts.get(a) || a.localeCompare(b, "ru"),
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
  async function loadCatalog() {
    pending(true);
    const result = await window.manager
      .catalog()
      .catch(() => ({ error: true as const }));
    show(result);
    await loadGame(false, 0);
    pending(false);
    ready(!result.error);
    record(
      "Каталог",
      result.error
        ? "Не удалось получить и проверить каталог"
        : "Проверен каталог №" +
            result.serial +
            " · Аддонов " +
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
        ? "Папка аддонов не найдена. Выберите папку игры."
        : result.code === "EACCES" || result.code === "EPERM"
          ? "Нет доступа к папке. Проверьте разрешения."
          : "Не удалось открыть папку игры. Выберите другую."
      : "";
    warn((old) => (msg ? { ...old, [origin]: msg } : {}));
    if (!result.error) save(result);
    if (result.error || result.folder)
      record(
        "Папка игры",
        result.error ? msg : "Найдено аддонов · " + result.items.length,
        !!msg,
      );
  }
  useEffect(() => {
    loadCatalog();
    let alive = true,
      timer: ReturnType<typeof setTimeout> | undefined,
      last: string | undefined;
    async function poll() {
      const state = await window.manager.gameState().catch(() => "unknown");
      if (!alive) return;
      setGame(state);
      if (last && last !== "closed" && state === "closed")
        await loadGame(false, 0);
      last = state;
      if (alive) timer = setTimeout(poll, 3000);
    }
    poll();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, []);
  const choose = () => loadGame(true);
  const blocked = game !== "closed";
  const gameMessage =
    game === "running"
      ? "Закройте игру, чтобы обновить список аддонов."
      : game === "checking"
        ? "Проверяем, запущена ли игра…"
        : game === "unknown"
          ? "Не удалось проверить, запущена ли игра."
          : "";
  const themeButton = (
    <Tool
      label={dark ? "Светлая тема" : "Тёмная тема"}
      icon={dark ? <WeatherSunny20Regular /> : <WeatherMoon20Regular />}
      onClick={() => {
        localStorage.setItem("theme", dark ? "light" : "dark");
        theme(!dark);
      }}
    />
  );
  const info = busy
    ? "Проверяем подписи…"
    : catalog?.error
      ? "Каталог недоступен"
      : "Каталог №" + catalog?.serial + " · Подписи проверены";
  return (
    <FluentProvider
      theme={dark ? webDarkTheme : webLightTheme}
      className={"app " + (dark ? "dark" : "")}
    >
      <Context.Provider value={{ f, set, go, modal, setModal, authors, tags }}>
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
                  {label}
                </Button>
              );
            })}
          </nav>
          <div className="foot">
            <small>Версия 0.2.0</small>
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
              <h1>{pages[page]}</h1>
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
                    ? gameMessage ||
                      warnings[0] ||
                      library.folder ||
                      "Папка игры не выбрана"
                    : "Параметры приложения"}
              </small>
            </div>
            <div className="line">
              {page === 1 && (
                <>
                  <small>
                    {data.length} из {items.length}
                  </small>
                  <Tool
                    label="Обновить каталог"
                    icon={<ArrowClockwise20Regular />}
                    disabled={busy}
                    onClick={loadCatalog}
                  />
                  <TabList
                    selectedValue={tiles ? "tiles" : "list"}
                    onTabSelect={(_, d) => layout(d.value === "tiles")}
                  >
                    <Tab
                      value="tiles"
                      aria-label="Плитки"
                      icon={<Grid20Regular />}
                    />
                    <Tab
                      value="list"
                      aria-label="Список"
                      icon={<AppsList20Regular />}
                    />
                  </TabList>
                </>
              )}
              {page === 0 && library.folder && (
                <Tool
                  label="Обновить список"
                  disabled={blocked}
                  icon={<ArrowClockwise20Regular />}
                  onClick={() => loadGame()}
                />
              )}
            </div>
          </header>

          {page === 1 && (
            <>
              <Filters />
              {!data.length ? (
                <Empty
                  title={
                    busy
                      ? "Загрузка каталога"
                      : catalog?.error
                        ? "Каталог не прошёл проверку"
                        : items.length
                          ? "Ничего не найдено"
                          : "В каталоге пока нет аддонов"
                  }
                  body={
                    busy
                      ? "Получаем данные из Registry."
                      : catalog?.error
                        ? "Проверьте подключение и обновите каталог."
                        : items.length
                          ? "Попробуйте изменить запрос или сбросить фильтры."
                          : null
                  }
                  action={
                    items.length ? (
                      <Button onClick={() => set(defaults)}>
                        Сбросить фильтры
                      </Button>
                    ) : null
                  }
                />
              ) : (
                <div className={tiles ? "grid" : "stack"}>
                  {data.slice(0, limit).map((a) => (
                    <Addon key={a.i} a={a} tile={tiles} />
                  ))}
                </div>
              )}
              {limit < data.length && (
                <div className="empty">
                  <Button onClick={() => more(limit + 24)}>Показать ещё</Button>
                </div>
              )}
            </>
          )}
          {page === 0 &&
            (blocked || busy || catalog?.error ? (
              <Empty
                title={
                  blocked
                    ? game === "running"
                      ? "Игра запущена"
                      : "Проверка состояния игры"
                    : busy
                      ? "Проверяем каталог…"
                      : "Каталог недоступен"
                }
                body={
                  blocked
                    ? "Список обновится автоматически, когда игра будет закрыта."
                    : catalog?.error
                      ? "Обновите каталог, чтобы проверить аддоны."
                      : null
                }
              />
            ) : (
              <Library
                {...{ library, items, choose, query, search, blocked }}
              />
            ))}
          {page === 2 && (
            <section className="settings stack">
              <Card className="folderPanel">
                <Folder20Regular />
                <div className="folderText">
                  <h2>Папка игры</h2>
                  <p title={library.folder}>
                    {library.folder || "Папка не выбрана"}
                  </p>
                  <small
                    role="status"
                    className={warnings[2] ? "folderError" : ""}
                  >
                    {gameMessage ||
                      warnings[2] ||
                      "Выберите папку, в которой установлены Аллоды Онлайн."}
                  </small>
                </div>
                <Button disabled={blocked} onClick={choose}>
                  Выбрать папку
                </Button>
              </Card>
              <Card className="logPanel">
                <h2>
                  <History24Regular />
                  Логи приложения
                </h2>
                <Journal journal={journal} />
              </Card>
            </section>
          )}
        </main>
        {modal?.a && <Details a={modal.a} close={() => setModal(null)} />}
      </Context.Provider>
    </FluentProvider>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
