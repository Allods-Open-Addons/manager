// Local-only data for the demo. The production binary does not include the demo feature.
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const root = path.resolve("dist/load");
const dest = path.resolve("dist/demo");
const full = process.argv.includes("--full");
const out = path.join(dest, full ? "full" : "data");
fs.mkdirSync(out, { recursive: true });
if (
  !fs.existsSync(path.join(root, "data", "399.json")) ||
  (full && !fs.existsSync(path.join(root, "original", "4.txt")))
)
  execFileSync("pwsh", ["-NoProfile", "-File", "tests/demo/images.ps1"], {
    stdio: "inherit",
  });
const themes = [
  [
    "BestAutoAccept",
    "Автоматическое принятие приглашений в группу и команд.",
    "Automatically accept group invitations and commands.",
    "группа чат общение команды приглашения",
    "party chat social commands invites",
  ],
  [
    "MyrrhAlert",
    "Предупреждения о нехватке мирры и заряде батареи.",
    "Warnings for low myrrh and battery charge.",
    "ресурсы мирра уведомления персонаж бой",
    "resources myrrh alerts character combat",
  ],
  [
    "MyLabs",
    "Лабиринты, рога изобилия и ресурсы персонажей.",
    "Labyrinths, cornucopias and character resources.",
    "ресурсы лабиринты персонаж добыча статистика",
    "resources labyrinths character loot statistics",
  ],
  [
    "MyContacts",
    "Заметки об игроках, история имён и гильдий.",
    "Player notes, name changes and guild history.",
    "общение игроки гильдии заметки чат",
    "social players guilds notes chat",
  ],
  [
    "RaidPartyLeader",
    "Сохранение состава и повторный сбор отряда.",
    "Save and restore your raid composition.",
    "рейд группа команды бой приглашения",
    "raid party commands combat invites",
  ],
];
const suffixes = [
  "Atlas",
  "Beacon",
  "Chronicle",
  "Compass",
  "Finder",
  "Guide",
  "Helper",
  "Journal",
  "Keeper",
  "Ledger",
  "Monitor",
  "Notes",
  "Observer",
  "Panel",
  "Quick",
  "Radar",
  "Stats",
  "Tracker",
  "View",
  "Watch",
];
const authors =
  "NoMercy Arden Lira Selena Ivar Iskra Kora Arion Astra Nord Eon Mira Vera Fox Rune Raven".split(
    " ",
  );
const index = [];
const originals = full
  ? Array.from({ length: 5 }, (_, i) =>
      fs.readFileSync(path.join(root, "original", i + ".txt"), "utf8"),
    )
  : [];
for (let i = 0; i < 400; i++) {
  const n = i % 25,
    kind = n < 5 ? 0 : n < 8 ? 1 : n < 14 ? 2 : n < 19 ? 3 : 4;
  const [title, ru, eng, rt, et] = themes[kind];
  const key = String(i + 1).padStart(3, "0");
  const name = [0, 5, 8, 14, 19].includes(i)
    ? title
    : title + suffixes[i % 20] + key;
  const tag = (s) =>
    s.split(" ").concat(["alpha", "beta", "gamma"].map((t) => t + key));
  const data = JSON.parse(
    fs.readFileSync(path.join(root, "data", i + ".json")),
  );
  if (full)
    for (const [j, k] of ["preview", "first", "second"].entries())
      data.images[k] = originals[(i + j) % 5];
  data.docs = {
    "ru.md":
      "## " +
      name +
      "\n\n" +
      ru +
      "\n\n### Как пользоваться\n\nОткройте меню аддона в игре и выберите нужные параметры.\n\n*Демонстрационная карточка " +
      key +
      ".*",
    "en.md":
      "## " +
      name +
      "\n\n" +
      eng +
      "\n\n### Getting started\n\nOpen the addon menu in the game and select your preferences.\n\n*Demo entry " +
      key +
      ".*",
  };
  const bytes = JSON.stringify(data);
  fs.writeFileSync(path.join(out, i + ".json"), bytes);
  index.push({
    id: String(i),
    enabled: true,
    resources:
      "sha256:" + crypto.createHash("sha256").update(bytes).digest("hex"),
    release: {
      asset: name + ".pak",
      digest:
        "sha256:" + crypto.createHash("sha256").update(name).digest("hex"),
      version: "1." + (i % 7) + "." + (i % 12),
      downloads: 98432 - i * 243,
    },
    manifest: {
      schema: { version: "1.0.0" },
      name,
      authors: [{ name: i < 20 ? "NoMercy" : authors[i % authors.length] }],
      description: { short: { ru, eng }, full: { ru: "ru.md", eng: "en.md" } },
      tags: tag(rt).map((ru, j) => ({ ru, eng: tag(et)[j] })),
      assets: {
        images: {
          icon: "icon",
          main: "preview",
          carousel: ["first", "second"],
        },
      },
    },
  });
}
fs.writeFileSync(path.join(out, "catalog.json"), JSON.stringify(index));
if (!full) {
  execFileSync(
    "cargo",
    [
      "build",
      "--release",
      "--locked",
      "--features",
      "demo",
      "--manifest-path",
      "src-tauri/Cargo.toml",
    ],
    { stdio: "inherit" },
  );
  fs.copyFileSync(
    "src-tauri/target/release/aoa-manager.exe",
    path.join(dest, "AOA-Demo.exe"),
  );
}
console.log(out);
