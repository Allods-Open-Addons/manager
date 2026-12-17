const fs = require("node:fs/promises");
const path = require("node:path");
const { whenClosed } = require("./game.cjs");
const { identify } = require("./verify.cjs");
async function scan(folder, trusted = [], probe) {
  return whenClosed(async (check) => {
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
      await check();
      const candidates = trusted.filter(
        (entry) =>
          (entry.pak ? file.isFile() : file.isDirectory()) &&
          (entry.name + (entry.pak ? ".pak" : "")).toLowerCase() ===
            file.name.toLowerCase(),
      );
      if (!candidates.length) continue;
      let match;
      try {
        match = await identify(path.join(dir, file.name), candidates, check);
      } catch (e) {
        if (["RUNNING", "UNKNOWN"].includes(e.code)) throw e;
        continue;
      }
      if (match) {
        const { name, id, version } = match;
        items.push({ name, id, version });
      }
    }
    return {
      folder,
      items: items.sort((a, b) => a.name.localeCompare(b.name, "ru")),
    };
  }, probe);
}
module.exports = { scan };
