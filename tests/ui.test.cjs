const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { JSDOM } = require("jsdom");
const { scan } = require("../desktop/library.cjs");
const { filterItems, defaults, fmt } = require("../model.cjs");
const { setTimeout: delay } = require("node:timers/promises");
const { whenClosed, gameState } = require("../desktop/game.cjs");
const closed = async () => "closed";
test("block scans and other operations while playing or if status is unknown", async () => {
  for (const state of ["running", "unknown"]) {
    const probe = async () => state;
    let called = false;
    await assert.rejects(
      whenClosed(() => {
        called = true;
      }, probe),
    );
    assert.equal(called, false);
    await assert.rejects(scan("missing", [], probe), {
      code: state.toUpperCase(),
    });
  }
  let calls = 0;
  await assert.rejects(
    whenClosed(
      async () => 1,
      async () => (calls++ ? "running" : "closed"),
    ),
    { code: "RUNNING" },
  );
  assert.equal(
    await gameState(async () => ({ stdout: '"AOGame.exe","12","Console"' })),
    "running",
  );
  assert.equal(
    await gameState(async () => ({ stdout: '"launcher.exe","12","Console"' })),
    "closed",
  );
  assert.equal(await gameState(async () => ({ stdout: "" })), "unknown");
});
test("verify signed files and PAK, reject copied manifests and unrelated addons", async (t) => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), "aoa game "));
  t.after(() => fs.rm(temp, { recursive: true, force: true }));
  const dir = path.join(temp, "data", "Mods", "Addons");
  const folder = path.join(dir, "Demo");
  await fs.mkdir(folder, { recursive: true });
  const digest = (b) =>
    "sha256:" +
    require("node:crypto").createHash("sha256").update(b).digest("hex");
  const files = {};
  const zip = new (require("yazl").ZipFile)();
  for (const [key, value] of Object.entries({
    "addon-manifest.yaml": "name: Demo",
    "AddonDesc.(UIAddon).xdb": "xml",
    "main.lua": "-- script",
  })) {
    files[key] = digest(value);
    await fs.writeFile(path.join(folder, key), value);
    zip.addBuffer(Buffer.from(value), "Mods/Addons/Demo/" + key);
  }
  zip.end();
  const data = await require("node:stream/consumers").buffer(zip.outputStream);
  const archive = path.join(dir, "Demo.pak");
  await fs.writeFile(archive, data);
  const base = { name: "Demo", id: "one", version: "1", files };
  const trusted = [base, { ...base, id: "two", pak: true, hash: digest(data) }];
  const list = async () =>
    (await scan(temp, trusted, closed)).items.map((x) => x.id).sort();
  assert.deepEqual(await list(), ["one", "two"]);
  for (const chosen of [
    dir,
    path.dirname(dir),
    path.dirname(path.dirname(dir)),
  ])
    assert.equal((await scan(chosen, trusted, closed)).folder, temp);
  assert.deepEqual((await scan(temp, [], closed)).items, []);
  async function replaceArchive(changes = {}, skip = "") {
    const out = new (require("yazl").ZipFile)();
    for (const key of new Set([
      ...Object.keys(files),
      ...Object.keys(changes),
    ])) {
      if (key === skip) continue;
      out.addBuffer(
        changes[key] !== undefined
          ? Buffer.from(changes[key])
          : await fs.readFile(path.join(folder, key)),
        "Mods/Addons/Demo/" + key,
        { compress: false },
      );
    }
    out.end();
    await fs.writeFile(
      archive,
      await require("node:stream/consumers").buffer(out.outputStream),
    );
  }
  await replaceArchive();
  assert.notEqual(digest(await fs.readFile(archive)), digest(data));
  assert.deepEqual(await list(), ["one", "two"]);
  const { approvedVersions } = require("../desktop/registry.cjs");
  const old = {
    asset: "Demo.pak",
    version: "1",
    digest: digest(data),
    fileHashes: files,
  };
  const current = {
    id: "demo",
    manifest: { name: "Demo" },
    release: { version: "2", asset: "Demo.zip", digest: digest("new") },
  };
  const resource = {
    fileHashes: { ...files, "main.lua": digest("new") },
    history: [old],
  };
  const versions = approvedVersions(current, resource, new Set());
  assert.deepEqual((await scan(temp, versions, closed)).items, [
    { name: "Demo", id: "demo", version: "1" },
  ]);
  assert.deepEqual(
    (
      await scan(
        temp,
        approvedVersions(current, resource, new Set([old.digest])),
        closed,
      )
    ).items,
    [],
  );
  for (const changes of [
    { "main.lua": "changed" },
    { "extra.lua": "added" },
    { "addon-manifest.yaml": "different" },
  ]) {
    await replaceArchive(changes);
    assert.deepEqual(await list(), ["one"]);
  }
  await replaceArchive({}, "addon-manifest.yaml");
  assert.deepEqual(await list(), ["one"]);
  await fs.writeFile(path.join(folder, "extra.lua"), "");
  assert.deepEqual(await list(), []);
  await fs.unlink(path.join(folder, "extra.lua"));
  await fs.writeFile(path.join(folder, "main.lua"), "changed");
  assert.deepEqual(await list(), []);
  await fs.writeFile(path.join(folder, "main.lua"), "-- script");
  await fs.unlink(path.join(folder, "addon-manifest.yaml"));
  assert.deepEqual(await list(), []);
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
    gameState: async () => "closed",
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
