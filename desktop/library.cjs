const fs = require("node:fs/promises");
const path = require("node:path");
const { whenClosed } = require("./game.cjs");
const { verifyInstalled } = require("./verify.cjs");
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
      const matches = [];
      for (const entry of trusted) {
        if (
          (entry.pak ? !file.isFile() : !file.isDirectory()) ||
          (entry.name + (entry.pak ? ".pak" : "")).toLowerCase() !==
            file.name.toLowerCase()
        )
          continue;
        try {
          if (await verifyInstalled(path.join(dir, file.name), entry, check))
            matches.push(entry);
        } catch (e) {
          if (["UNKNOWN", "RUNNING"].includes(e.code)) throw e;
          // A damaged or unreadable package cannot prove its identity.
        }
      }
      if (matches.length === 1) {
        const { name, id, version } = matches[0];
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
