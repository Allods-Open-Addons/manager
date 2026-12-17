const fs = require("node:fs/promises");
const path = require("node:path");
async function version(file) {
  const stat = await fs.lstat(file);
  if (!stat.isFile()) return null;
  if (stat.size > 1024 * 1024) return "";
  const raw = await fs.readFile(file);
  const text = raw.toString(
    raw[0] === 255 && raw[1] === 254 ? "utf16le" : "utf8",
  );
  const match =
    /<userAddonInfo\b[^>]*>[\s\S]*?<version>\s*([0-9A-Za-z.+-]{1,60})\s*<\/version>/.exec(
      text,
    );
  return match?.[1] || "";
}
async function scan(folder) {
  const parts = ["data", "Mods", "Addons"];
  const selected = path.resolve(folder);
  for (let depth = parts.length; depth > 0; depth--) {
    const suffix = path.sep + parts.slice(0, depth).join(path.sep);
    if (selected.toLowerCase().endsWith(suffix.toLowerCase())) {
      folder = path.resolve(selected, ...Array(depth).fill(".."));
      break;
    }
  }
  const dir = path.join(folder, ...parts);
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const items = [];
  for (const file of entries) {
    if (file.isFile() && /\.pak$/i.test(file.name)) {
      items.push({ name: file.name.slice(0, -4), version: "", id: file.name });
    } else if (file.isDirectory()) {
      try {
        const v = await version(
          path.join(dir, file.name, "AddonDesc.(UIAddon).xdb"),
        );
        if (v !== null)
          items.push({ name: file.name, version: v, id: file.name });
      } catch (err) {
        if (err.code !== "ENOENT") throw err;
      }
    }
  }
  return {
    folder,
    items: items.sort((a, b) => a.name.localeCompare(b.name, "ru")),
  };
}
module.exports = { scan };
