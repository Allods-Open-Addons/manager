const fs = require("node:fs/promises");
const path = require("node:path");
const { createHash } = require("node:crypto");
const yauzl = require("yauzl");
const digest = (data) =>
  "sha256:" + createHash("sha256").update(data).digest("hex");
const manifest = /^addon-manifest\.(json|ya?ml)$/;
async function read(file, limit) {
  const stat = await fs.lstat(file);
  if (!stat.isFile() || stat.size > limit) throw Error("Invalid file");
  return fs.readFile(file);
}
function archiveHasManifest(data, expected) {
  return new Promise((resolve) => {
    yauzl.fromBuffer(data, { lazyEntries: true }, (err, z) => {
      if (err) return resolve(false);
      let found = false;
      z.on("error", () => resolve(false));
      z.on("entry", (entry) => {
        if (entry.fileName === expected) found = true;
        z.readEntry();
      });
      z.on("end", () => resolve(found));
      z.readEntry();
    });
  });
}
async function verifyInstalled(file, entry, check) {
  const { files, name, pak, hash } = entry;
  if (!files || typeof files !== "object") return false;
  const manifests = Object.keys(files).filter((f) => manifest.test(f));
  if (
    manifests.length !== 1 ||
    !Object.hasOwn(files, "AddonDesc.(UIAddon).xdb")
  )
    return false;
  if (pak) {
    const data = await read(file, 50 * 1024 ** 2);
    return (
      digest(data) === hash &&
      archiveHasManifest(data, "Mods/Addons/" + name + "/" + manifests[0])
    );
  }
  let count = 0;
  async function walk(dir, prefix) {
    for (const child of await fs.readdir(dir, { withFileTypes: true })) {
      await check();
      const key = prefix + child.name;
      const full = path.join(dir, child.name);
      if (child.isDirectory()) {
        if (
          !Object.keys(files).some((f) => f.startsWith(key + "/")) ||
          !(await walk(full, key + "/"))
        )
          return false;
      } else {
        if (
          !child.isFile() ||
          !Object.hasOwn(files, key) ||
          digest(await read(full, 16 * 1024 ** 2)) !== files[key]
        )
          return false;
        count++;
      }
    }
    return true;
  }
  return (await walk(file, "")) && count === Object.keys(files).length;
}
module.exports = { verifyInstalled };
