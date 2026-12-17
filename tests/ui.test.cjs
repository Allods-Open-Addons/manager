const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { JSDOM } = require("jsdom");
const { scan } = require("../desktop/library.cjs");
const { filterItems, defaults, fmt } = require("../model.cjs");
const { setTimeout: delay } = require("node:timers/promises");
test("scan folders and PAK without altering the game", async (t) => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), "aoa game "));
  t.after(() => fs.rm(temp, { recursive: true, force: true }));
  await assert.rejects(scan(temp));
  const dir = path.join(temp, "data", "Mods", "Addons");
  await fs.mkdir(path.join(dir, "Тест"), { recursive: true });
  await fs.mkdir(path.join(dir, "Unrelated"));
  const desc = path.join(dir, "Тест", "AddonDesc.(UIAddon).xdb");
  const content = Buffer.from(
    "\ufeff<UIAddon><userAddonInfo><version>1.2.3</version></userAddonInfo></UIAddon>",
    "utf16le",
  );
  await fs.writeFile(desc, content);
  await fs.writeFile(path.join(dir, "Map.PAK"), "");
  const { items } = await scan(temp);
  assert.equal(items.length, 2);
  for (const picked of [
    dir,
    path.dirname(dir),
    path.dirname(path.dirname(dir)),
  ]) {
    assert.deepEqual(await scan(picked), { folder: temp, items });
  }
  assert.equal(items.find((x) => x.name === "Тест").version, "1.2.3");
  assert.ok(items.find((x) => x.name === "Map"));
  assert.deepEqual(await fs.readFile(desc), content);
});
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
test("render verified entries, filter tags and strip unsafe markup", async (t) => {
  const w = new JSDOM(await fs.readFile("index.html", "utf8"), {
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
  w.manager = {
    catalog: async () => ({ serial: 10, items: [addon] }),
    library: async () => ({
      folder: "game",
      items: [{ name: "Local", id: "Local" }],
    }),
  };
  w.eval(await fs.readFile("app.js", "utf8"));
  async function element(selector) {
    for (let i = 0; i < 60; i++) {
      const node = w.document.querySelector(selector);
      if (node) return node;
      await delay(30);
    }
    assert.fail(selector + " " + errors.join());
  }
  const refresh = await element('button[aria-label="Обновить каталог"]');
  assert.ok(refresh.querySelector("svg"));
  assert.equal(refresh.textContent, "");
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
  assert.equal((await element(".library strong")).textContent, "Local");
  const buttons = w.document.querySelectorAll("nav button");
  assert.deepEqual(
    Array.from(buttons, (b) => b.textContent),
    ["Мои аддоны", "Каталог", "Настройки"],
  );
  w.manager.select = async () => ({ error: true, code: "ENOENT" });
  buttons[2].click();
  assert.equal((await element(".logPanel h2")).textContent, "Логи приложения");
  (await element(".folderPanel button")).click();
  await element(".folderPanel .folderError");
  buttons[0].click();
  await element(".library");
  assert.equal(w.document.querySelector(".folderError, .fui-MessageBar"), null);
  buttons[1].click();
  await element(".tile");
  assert.equal(w.document.querySelector(".folderError, .fui-MessageBar"), null);
  assert.deepEqual(errors, []);
});
