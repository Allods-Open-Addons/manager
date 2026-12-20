const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const { JSDOM } = require("jsdom");
const { filterItems, defaults, fmt } = require("../dist/tests/model.cjs");
const { setTimeout: delay } = require("node:timers/promises");
const addon = {
  name: "Example",
  installName: "Example",
  i: "abc",
  v: "1.2.3",
  author: "Someone",
  desc: "Описание",
  tags: ["чат", "карта", "группа", "люди"],
  color: "#be55ec,#039",
  addedAt: "2026-12-01",
  updatedAt: "2026-12-10",
  showreel: [],
  readme:
    '<h2>Описание</h2><script>alert(1)</script><img src="https://test.invalid/" onerror="alert(1)"><iframe></iframe>',
};
test("filter tags, author and short download counts", () => {
  assert.equal(
    filterItems([addon], {
      ...defaults,
      author: "Someone",
      selected: ["чат", "карта"],
    }).length,
    1,
  );
  assert.equal(
    filterItems([addon], { ...defaults, selected: ["чат", "бой"] }).length,
    0,
  );
  assert.equal(fmt(12345), "12345");
  assert.equal(fmt(null), "—");
});
async function mount(t, manager, update, prepare) {
  const w = new JSDOM(await fs.readFile("dist/ui/index.html", "utf8"), {
    runScripts: "outside-only",
    pretendToBeVisual: true,
    url: "https://example.invalid/",
  }).window;
  t.after(() => w.close());
  w.matchMedia = () => ({
    matches: false,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
  });
  w.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  w.scrollTo = w.HTMLElement.prototype.scrollIntoView = () => {};
  const errors = [];
  w.addEventListener("error", (e) => errors.push(e.message));
  w.manager = manager ?? {
    gameState: async () => "closed",
    catalog: async () => ({ serial: 10, items: [addon] }),
    library: async () => ({
      folder: "game",
      items: [{ name: "Local", id: "abc" }],
    }),
  };
  if (update)
    w.__TAURI_INTERNALS__ = {
      invoke: async (command, args) => {
        if (command === "interface_settings") return args.defaults;
        if (command === "manager_update") return update(args);
        if (command === "automation") return false;
        if (command === "cache_settings")
          return { limit: { amount: 250, unit: "MB" }, used: 0 };
      },
    };
  prepare?.(w);
  w.eval(await fs.readFile("dist/ui/app.js", "utf8"));
  async function element(selector) {
    for (let i = 0; i < 60; i++) {
      const node = w.document.querySelector(selector);
      if (node) return node;
      await delay(30);
    }
    assert.fail(selector + " " + errors.join());
  }
  return { w, element, errors };
}
test("render verified entries, filter tags and strip unsafe markup", async (t) => {
  const { w, element, errors } = await mount(t);
  const refresh = await element('button[aria-label="Обновить каталог"]');
  assert.ok(refresh.querySelector("svg"));
  assert.equal(refresh.textContent, "");
  await element('main[data-catalog="catalog-10"]');
  assert.equal((await element("header .statusLine")).textContent, "");
  (await element(".tile .cover")).click();
  assert.equal((await element(".read h2")).textContent, "Описание");
  assert.equal(
    w.document.querySelectorAll(".read script,.read img,.read iframe,[onerror]")
      .length,
    0,
  );
  (await element('[aria-label="Закрыть"]')).click();
  await delay(100);
  (await element("nav button")).click();
  await element(".libraryHead");
  assert.equal(w.document.querySelectorAll(".libraryHead").length, 1);
  assert.equal((await element(".library strong")).textContent, "Local");
  (await element(".library .openAddon")).click();
  assert.equal((await element(".read h2")).textContent, "Описание");
  (await element('[aria-label="Закрыть"]')).click();
  await delay(100);
  const buttons = w.document.querySelectorAll("nav button");
  assert.deepEqual(
    Array.from(buttons, (b) => b.textContent),
    ["Мои аддоны", "Каталог", "Настройки"],
  );
  w.manager.select = async () => ({ error: true, code: "ENOENT" });
  const flags = { startup: false, addons: false, tray: false };
  let saved, preferences;
  let cache = { limit: { amount: 250, unit: "MB" }, used: 2 * 1024 * 1024 };
  w.__TAURI_INTERNALS__ = {
    invoke: async (command, args) => {
      if (command === "automation") {
        if (args.enabled !== null) flags[args.setting] = args.enabled;
        return flags[args.setting];
      }
      if (command === "manager_update")
        return {
          status: args.install ? "simulated" : "available",
          version: "0.3.0",
        };
      if (command === "interface_settings") {
        preferences = args.defaults;
        return preferences;
      }
      if (command === "cache_settings") {
        if (args.limit) cache.limit = args.limit;
        if (args.clear) cache.used = 0;
        return { ...cache };
      }
      saved = { command, args };
    },
  };
  buttons[2].click();
  const exportButton = await element(".exportLogs button");
  assert.equal(exportButton.textContent, "Выгрузить логи приложения");
  assert.equal(w.document.querySelector(".journal,.logPanel"), null);
  const startup = await element("#auto-startup:enabled");
  const automatic = await element("#auto-addons:enabled");
  assert.ok(!startup.checked && !automatic.checked);
  const tray = await element("#auto-tray:enabled");
  tray.click();
  await delay(40);
  assert.ok(tray.checked && flags.tray && !flags.startup && !flags.addons);
  startup.click();
  await delay(40);
  assert.ok(flags.startup && !flags.addons && startup.checked);
  startup.click();
  await delay(40);
  assert.ok(!flags.startup);
  automatic.click();
  await delay(100);
  assert.ok(automatic.checked && flags.addons && !flags.startup);
  automatic.click();
  await delay(40);
  assert.ok(!flags.addons);
  const update = await element(".systemPanel .updateRow button");
  update.click();
  await delay(50);
  assert.match(w.document.querySelector(".updateRow").textContent, /0\.3\.0/);
  (await element(".managerUpdate")).querySelectorAll("button")[1].click();
  await delay(50);
  assert.ok(!update.disabled);
  (await element(".managerUpdate button")).click();
  await delay(100);
  const scale = await element("select#ui-scale");
  assert.equal(scale.value, "100");
  scale.value = "125";
  scale.dispatchEvent(new w.Event("change", { bubbles: true }));
  await delay(40);
  assert.equal(saved.command, "set_ui_scale");
  assert.equal(saved.args.percent, 125);
  assert.equal(preferences.scale, 125);
  const locale = await element("select#locale");
  locale.value = "en";
  locale.dispatchEvent(new w.Event("change", { bubbles: true }));
  await delay(50);
  assert.equal(w.document.documentElement.lang, "en");
  assert.equal(preferences.language, "en");
  assert.equal(buttons[1].textContent, "Catalog");
  assert.equal(
    w.document.querySelector('label[for="ui-scale"]').textContent,
    "Scale",
  );
  assert.equal(scale.value, "125");
  assert.equal(exportButton.textContent, "Export app logs");
  assert.equal(w.document.querySelector(".cacheTitle h2").textContent, "Cache");
  locale.value = "ru";
  locale.dispatchEvent(new w.Event("change", { bubbles: true }));
  await delay(50);
  assert.equal(preferences.language, "ru");
  const input = await element("#cache-limit:enabled");
  const unit = await element(".cacheControls select");
  const save = await element(".cacheControls button[type=submit]");
  const clear = await element(".cacheControls button[type=button]");
  assert.equal(input.value, "250");
  assert.equal(unit.value, "MB");
  const enter = async (v) => {
    Object.getOwnPropertyDescriptor(
      w.HTMLInputElement.prototype,
      "value",
    ).set.call(input, v);
    input.dispatchEvent(new w.Event("input", { bubbles: true }));
    await delay(25);
  };
  await enter("0");
  assert.ok(save.disabled);
  await enter("2");
  unit.value = "GB";
  unit.dispatchEvent(new w.Event("change", { bubbles: true }));
  await delay(25);
  save.click();
  await delay(35);
  assert.equal(cache.limit.unit, "GB");
  assert.equal(cache.limit.amount, 2);
  clear.click();
  await delay(35);
  assert.equal(cache.used, 0);
  assert.ok(clear.disabled);
  assert.equal(unit.value, "GB");
  assert.equal(input.value, "2");
  assert.match(
    w.document.querySelector(".cacheTitle").textContent,
    /0 МБ из 2 ГБ/,
  );
  exportButton.click();
  await delay(30);
  assert.equal(saved.command, "export_log");
  assert.match(saved.args.content, /Запуск/);
  assert.match(saved.args.content, /Проверен каталог №10 · Подписи проверены/);
  (await element(".folderPanel button")).click();
  await element(".folderPanel .folderError");
  buttons[0].click();
  await element(".library");
  assert.equal(w.document.querySelector(".folderError, .fui-MessageBar"), null);
  buttons[1].click();
  await element(".tile");
  assert.equal(w.document.querySelector(".folderError, .fui-MessageBar"), null);
  let progress, finish;
  w.manager.catalog = (notify) =>
    new Promise((resolve) => {
      progress = notify;
      finish = resolve;
    });

  (await element('button[aria-label="Обновить каталог"]')).click();
  const line = await element(".loadingLine");
  assert.match(line.textContent, /Получаем актуальный каталог/);
  progress("verify");
  await delay(30);
  assert.match(line.textContent, /Проверяем подлинность/);
  progress("index");
  await delay(30);
  assert.match(line.textContent, /Загружаем список/);
  finish({ serial: 11, items: [] });
  const blank = await element(".blankState");
  assert.equal(blank.textContent, "В каталоге пока нет аддонов");
  assert.equal(blank.children.length, 2);
  assert.deepEqual(errors, []);
});

test("demo updates one or all and reinstalls without changing versions", async (t) => {
  const items = ["A", "B", "C"].map((i) => ({ ...addon, i, name: i }));
  const { w, element } = await mount(t, {
    gameState: async () => "closed",
    catalog: async () => ({ serial: 1, demo: true, items }),
    library: async () => ({
      folder: "Demo",
      items: items.map((a) => ({
        id: a.i,
        name: a.name,
        version: a.i === "C" ? a.v : "0.9.0",
      })),
    }),
  });
  await element(".tile");
  (await element("nav button")).click();
  const single = await element(".menuSlot button");
  const [reinstall, update] = w.document.querySelectorAll(".demoTools button");
  const versions = () =>
    Array.from(
      w.document.querySelectorAll(".library .version"),
      (el) => el.textContent,
    );
  const result = async (text) => {
    for (let i = 0; i < 80; i++) {
      if (w.document.querySelector(".demoStatus").textContent.includes(text))
        return;
      await delay(30);
    }
    assert.fail(w.document.querySelector(".demoStatus").textContent);
  };
  assert.equal(
    w.document.querySelectorAll(".menuSlot button:disabled").length,
    1,
  );
  single.click();
  await delay(100);
  assert.ok(update.disabled && reinstall.disabled);
  assert.equal(w.document.querySelector('[role="dialog"]'), null);
  await result("0.9.0 → 1.2.3");
  (await element('[aria-label="Обновить список"]')).click();
  await delay(100);
  assert.deepEqual(versions(), ["1.2.3", "0.9.0", "1.2.3"]);
  reinstall.click();
  await result("Переустановлено аддонов · 3");
  assert.deepEqual(versions(), ["1.2.3", "0.9.0", "1.2.3"]);
  update.click();
  await result("Обновлено аддонов · 1");
  assert.deepEqual(versions(), Array(3).fill("1.2.3"));
  assert.ok(update.disabled && !reinstall.disabled);
});

test("demo sorting with search, author, tags, details and empty results", async (t) => {
  const items = ["A", "B", "C", "D", "E"].map((i, n) => ({
    ...addon,
    i,
    name: "Test " + i,
    author: i === "D" ? "Other" : "Someone",
    tags: i === "E" ? ["карта"] : ["чат", "карта"],
    downloads: 100 - n,
    addedAt: "2026-01-0" + [2, 3, 1, 4, 5][n],
    updatedAt: "2026-02-0" + [2, 1, 3, 4, 5][n],
  }));
  const { w, element, errors } = await mount(t, {
    gameState: async () => "closed",
    catalog: async () => ({ serial: 1, demo: true, items }),
    library: async () => ({ items: [] }),
  });
  const select = async (label, value) => {
    const el = await element('select[aria-label="' + label + '"]');
    el.value = value;
    el.dispatchEvent(new w.Event("change", { bubbles: true }));
    await delay(45);
  };
  const search = async (value) => {
    const el = await element('input[aria-label="Поиск аддонов"]');
    Object.getOwnPropertyDescriptor(
      w.HTMLInputElement.prototype,
      "value",
    ).set.call(el, value);
    el.dispatchEvent(new w.Event("input", { bubbles: true }));
    await delay(45);
  };
  const order = () =>
    Array.from(w.document.querySelectorAll(".tile .identity strong"), (el) =>
      el.textContent.slice(-1),
    ).join("");
  await element(".tile");
  await select("Автор", "Someone");
  await search("Test");
  (await element('.tile .tagSlots [title="чат"]')).click();
  await delay(50);
  assert.equal(order(), "ABC");
  await select("Сортировка", "updatedAt");
  assert.equal(order(), "CAB");
  await select("Сортировка", "addedAt");
  assert.equal(order(), "BAC");
  (await element(".tile .cover")).click();
  (await element('.detailMedia [title="чат"]')).click();
  await delay(100);
  const sort = await element('select[aria-label="Сортировка"]');
  assert.equal(sort.value, "addedAt");
  await search("missing");
  (await element(".blankState button")).click();
  await delay(50);
  assert.equal(sort.value, "addedAt");
  assert.equal(order(), "EDBAC");
  assert.deepEqual(errors, []);
});

test("unsigned counts affect only matching catalog and library rows", async (t) => {
  const requests = [];
  const { w, element } = await mount(t, {
    gameState: async () => "closed",
    catalog: async () => ({
      serial: 10,
      items: [addon, { ...addon, name: "Second", i: "xyz" }],
    }),
    statistics: async (versions, force) => {
      requests.push({ versions, force });
      return { abc: 12, xyz: force ? 0 : 345, unknown: 999 };
    },
    library: async () => ({
      folder: "game",
      items: [{ id: "abc", name: "Local", version: "1.0.0" }],
    }),
  });
  await element(".tile");
  await delay(80);
  assert.deepEqual(
    Array.from(
      w.document.querySelectorAll(".tile .downloads"),
      (el) => el.textContent,
    ),
    ["345", "12"],
  );
  assert.equal((await element(".tile strong")).textContent, "Second");
  assert.equal(requests[0].force, false);
  assert.equal(requests[0].versions.xyz, addon.v);
  (await element('[aria-label="Обновить каталог"]')).click();
  await delay(100);
  assert.equal(requests.at(-1).force, true);
  assert.deepEqual(
    Array.from(
      w.document.querySelectorAll(".tile .downloads"),
      (el) => el.textContent,
    ),
    ["12", "0"],
  );
  (await element("nav button")).click();
  assert.equal((await element(".library .downloads")).textContent, "12");
});
test("catalog installs, confirms a reinstall and blocks conflicting entries", async (t) => {
  const calls = [];
  const { w, element, errors } = await mount(t, {
    gameState: async () => "closed",
    catalog: async () => ({
      serial: 10,
      items: [
        { ...addon, installName: "Example" },
        { ...addon, i: "def", name: "Conflict" },
      ],
    }),
    library: async () => ({ folder: "test", items: [], conflicts: ["def"] }),
    install: async (...args) => {
      calls.push(args);
      return { error: false };
    },
  });
  const install = await element(
    '.tile [aria-label="Установить · Example"]:enabled',
  );
  (await element('.tile [aria-label="Заменить · Conflict"]')).click();
  const dialog = await element('[role="dialog"]');
  assert.equal(calls.length, 0);
  Array.from(dialog.querySelectorAll("button"))
    .find((x) => x.textContent === "Заменить")
    .click();
  await element('.tile [aria-label="Переустановить · Conflict"]');
  assert.deepEqual(calls.pop(), ["def", "1.2.3", null, true]);
  install.click();
  await element('.tile [aria-label="Переустановить · Example"]');
  assert.deepEqual(calls, [["abc", "1.2.3", null]]);
  (await element('.tile .cover[aria-label="Подробнее о Example"]')).click();
  (await element(".wide .installSlot button")).click();
  await delay(100);
  assert.equal(calls.length, 1);
  const confirm = Array.from(
    w.document.querySelectorAll('[role="dialog"] button'),
  ).find(
    (b) => b.textContent === "Переустановить" && !b.closest(".installSlot"),
  );
  assert.ok(confirm);
  confirm.click();
  await delay(100);
  assert.deepEqual(calls[1], ["abc", "1.2.3", "1.2.3"]);
  assert.deepEqual(errors, []);
});

test("running game keeps the last verified list read-only", async (t) => {
  const { w, element } = await mount(t, {
    gameState: async () => "running",
    catalog: async () => ({ serial: 10, items: [addon] }),
    library: async () => ({ error: true, code: "RUNNING" }),
    install: async () => assert.fail("read only"),
  });
  w.localStorage.setItem(
    "lastLibrary",
    JSON.stringify({
      folder: "game",
      items: [{ name: "Saved", id: "abc", version: "1.0" }],
    }),
  );
  (await element("nav button")).click();
  assert.equal((await element(".library strong")).textContent, "Saved");
  assert.equal(w.document.querySelector(".menuSlot button:enabled"), null);
});

test("running game disables manual installation", async (t) => {
  const { element } = await mount(t, {
    gameState: async () => "running",
    catalog: async () => ({ serial: 10, items: [addon] }),
    library: async () => ({ folder: "test", items: [] }),
    install: async () => assert.fail("Install must be disabled"),
  });
  const button = await element('.tile [aria-label="Установить · Example"]');
  assert.ok(button.disabled);
  assert.match(button.parentElement.title, /Закройте игру/);
});

test("library batches run serially outside the search filter and stop on failure", async (t) => {
  const items = ["A", "B", "C"].map((i) => ({
    ...addon,
    i,
    name: i,
    installName: i,
  }));
  const calls = [];
  let running = 0,
    peak = 0;
  const { w, element } = await mount(t, {
    gameState: async () => "closed",
    catalog: async () => ({ serial: 1, items }),
    library: async () => ({
      folder: "test",
      items: items.map((a) => ({
        id: a.i,
        name: a.name,
        version: a.i === "C" ? a.v : "0.9.0",
      })),
    }),
    install: async (id) => {
      calls.push(id);
      peak = Math.max(peak, ++running);
      await delay(40);
      running--;
      return { error: id === "B" };
    },
  });
  await element(".tile");
  (await element("nav button")).click();
  await element('.menuSlot [aria-label="Обновить · A"]');
  await element('.menuSlot [aria-label="Переустановить · C"]');
  const [all, updates] = w.document.querySelectorAll(".demoTools button");
  assert.match(updates.textContent, /2/);
  all.click();
  const dialog = await element('[role="dialog"]');
  assert.match(dialog.textContent, /0.9.0 → 1.2.3/);
  assert.equal(calls.length, 0);
  Array.from(dialog.querySelectorAll("button"))
    .find((b) => b.textContent === "Переустановить все")
    .click();
  await element('.menuSlot [aria-label="Переустановить · A"]:enabled');
  assert.equal(peak, 1);
  assert.deepEqual(calls, ["A", "B"]);
});

test("remove requires confirmation and defaults to keeping settings", async (t) => {
  const calls = [];
  const { element } = await mount(t, {
    gameState: async () => "closed",
    catalog: async () => ({ serial: 1, items: [addon] }),
    library: async () => ({
      folder: "test",
      items: [{ id: addon.i, name: addon.name, version: addon.v }],
    }),
    install: async () => ({ error: false }),
    remove: async (...args) => {
      calls.push(args);
      return { error: false };
    },
  });
  await element(".tile");
  (await element("nav button")).click();
  (await element('.menuSlot [aria-label="Удалить · Example"]')).click();
  const dialog = await element('[role="dialog"]');
  assert.ok(dialog.querySelector("input").checked);
  assert.equal(calls.length, 0);
  Array.from(dialog.querySelectorAll("button"))
    .find((b) => b.textContent === "Удалить")
    .click();
  await element(".blankState");
  assert.deepEqual(calls, [[addon.i, addon.v, true]]);
});

test("startup check runs alongside catalog and Later defers installation", async (t) => {
  const calls = [];
  let finish;
  const { element, w } = await mount(t, undefined, (args) => {
    calls.push([args.startup, args.install, args.version]);
    return new Promise((resolve) => {
      finish = resolve;
    });
  });
  await element(".tile");
  assert.deepEqual(calls, [[true, false, ""]]);
  finish({ status: "available", version: "9.0.0" });
  const prompt = await element(".managerUpdate");
  assert.ok(
    prompt.textContent.includes(
      require("../package.json").version + " → 9.0.0",
    ),
  );
  const later = prompt.querySelector("button");
  assert.equal(later.textContent, "Позже");
  later.click();
  await delay(120);
  assert.equal(w.document.querySelector(".managerUpdate"), null);
  w.document.querySelectorAll("nav button")[2].click();
  const install = await element(".updateRow button");
  assert.equal(calls.length, 1);
  install.click();
  assert.equal(calls.length, 1);
  (await element(".managerUpdate")).querySelectorAll("button")[1].click();
  assert.deepEqual(calls[1], [false, true, "9.0.0"]);
  finish({ status: "installed", version: "9.0.0" });
  await delay(80);
  (await element(".managerUpdate button")).click();
  await delay(120);
});
test("startup update installs only the confirmed version", async (t) => {
  const calls = [];
  const { element } = await mount(t, undefined, (args) => {
    calls.push([args.install, args.version]);
    return {
      status: args.install ? "installed" : "available",
      version: "9.1.0",
    };
  });
  const prompt = await element(".managerUpdate");
  assert.equal(calls.length, 1);
  prompt.querySelectorAll("button")[1].click();
  await delay(80);
  assert.deepEqual(calls, [
    [false, ""],
    [true, "9.1.0"],
  ]);
  assert.match(prompt.textContent, /Перезапустите/);
  prompt.querySelector("button").click();
  await delay(120);
});
test("scheduled checks refresh the catalog with automation off and never install Manager", async (t) => {
  const timers = new Map(),
    checks = [];
  let serial = 0;
  const { element, w } = await mount(
    t,
    {
      gameState: async () => "closed",
      catalog: async () => ({ serial: ++serial, items: [addon] }),
      library: async () => ({
        folder: "game",
        items: [{ id: "abc", name: "Local", version: "1.2.3" }],
      }),
    },
    (args) => {
      checks.push(args.install);
      return {
        status: checks.length === 1 ? "current" : "available",
        version: "9.2.0",
      };
    },
    (win) => {
      const original = win.setInterval.bind(win);
      win.setInterval = (fn, ms, ...args) => {
        if (ms === 900000 || ms === 3600000) timers.set(ms, fn);
        return original(fn, ms, ...args);
      };
    },
  );
  await element('main[data-catalog="catalog-1"]');
  await delay(80);
  assert.equal(
    JSON.parse(w.localStorage.lastLibrary).items[0].version,
    "1.2.3",
  );
  timers.get(900000)();
  await element('main[data-catalog="catalog-2"]');
  timers.get(3600000)();
  const later = await element(".managerUpdate button");
  assert.deepEqual(checks, [false, false]);
  later.click();
  await delay(120);
});

test("offline startup logs the error without opening a dialog", async (t) => {
  const { element, w } = await mount(t, undefined, () =>
    Promise.reject("network"),
  );
  await element(".tile");
  await delay(70);
  assert.equal(w.document.querySelector(".managerUpdate"), null);
  assert.match(
    JSON.stringify(w.localStorage),
    /Не удалось проверить обновления/,
  );
});
