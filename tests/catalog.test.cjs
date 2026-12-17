const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { refresh, validate, card } = require("../desktop/registry.cjs");
function fixture(t, broken, now = "2026-12-18T00:00:00Z") {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse(now) });
  return {
    tag: "catalog-6",
    names: ["1.root.json"],
    async read(name) {
      const bytes = await fs.readFile(path.join(__dirname, "fixtures", name));
      if (broken === name) {
        if (name === "index.json") bytes[4] ^= 1;
        else {
          const m = JSON.parse(bytes);
          m.signatures[0].sig = "0".repeat(128);
          return Buffer.from(JSON.stringify(m));
        }
      }
      return bytes;
    },
  };
}
async function temp(t) {
  const p = await fs.mkdtemp(path.join(os.tmpdir(), "aoa test "));
  t.after(() => fs.rm(p, { recursive: true, force: true }));
  return p;
}
test("accept the signed catalog, reopen and reject rollback", async (t) => {
  const d = await temp(t),
    rel = fixture(t);
  const result = await refresh(d, rel);
  assert.equal(result.serial, 6);
  assert.deepEqual(result.items, []);
  assert.deepEqual(await refresh(d, rel), result);
  const file = path.join(d, "accepted.json");
  const state = JSON.parse(await fs.readFile(file));
  await fs.writeFile(file, JSON.stringify({ ...state, serial: 7 }));
  await assert.rejects(refresh(d, rel), /rollback/);
  assert.equal(JSON.parse(await fs.readFile(file)).serial, 7);
});
for (const name of [
  "index.json",
  "timestamp.json",
  "snapshot.json",
  "targets.json",
]) {
  test("reject altered " + name, async (t) => {
    const dir = await temp(t);
    await assert.rejects(refresh(dir, fixture(t, name)));
    assert.deepEqual(await fs.readdir(dir), []);
  });
}
test("reject expired release", async (t) => {
  await assert.rejects(
    refresh(await temp(t), fixture(t, null, "2027-02-01T00:00:00Z")),
    /expir/i,
  );
});
test("reject revoked packages", () => {
  const digest = "sha256:" + "f".repeat(64);
  assert.throws(
    () =>
      validate(
        {
          created: new Date(Date.now() - 10000),
          expires: new Date(Date.now() + 10000),
          revision: "c".repeat(64),
          serial: 4,
          schema: 1,
          revoked: [{ digest }],
          addons: [
            { id: "11111111-1111-5111-8111-111111111111", release: { digest } },
          ],
        },
        4,
      ),
    /Revoked/,
  );
});
test("use the approved release and Russian metadata", () => {
  const item = card(
    {
      id: "id",
      addedAt: "2026-12-12",
      release: { version: "1.0.0", updatedAt: "2026-12-15" },
      manifest: {
        name: "Notes",
        authors: [{ name: "A" }],
        description: { short: { ru: "Заметки" } },
        tags: [{ ru: "чат" }],
      },
    },
    { docs: { "README.md": "Hello" } },
  );
  assert.equal(item.readme, "Hello");
  assert.equal(item.desc, "Заметки");
  assert.deepEqual(item.tags, ["чат"]);
});
