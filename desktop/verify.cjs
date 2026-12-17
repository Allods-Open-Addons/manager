const fs = require("node:fs/promises");
const path = require("node:path");
const { createHash } = require("node:crypto");
const yauzl = require("yauzl");
const MB = 1024 ** 2;
const manifest = /^addon-manifest\.(json|ya?ml)$/;
async function read(file, limit) {
  const stat = await fs.lstat(file);
  if (!stat.isFile() || stat.size > limit) throw Error("Invalid file");
  return fs.readFile(file);
}

async function archive(file, name, accept, check) {
  const zip = await yauzl.fromBufferPromise(await read(file, 50 * MB), {
    strictFileNames: true,
  });
  const root = "Mods/Addons/" + name + "/";
  try {
    if (zip.entryCount > 10000) return false;
    const seen = new Set();
    let total = 0;
    for await (const entry of zip.eachEntry()) {
      await check();
      const key = entry.fileName;
      const dir = key.endsWith("/");
      const normalized = key.replace(/\/$/, "").toLowerCase();
      const type = (entry.externalFileAttributes >>> 16) & 0xf000;
      if (
        seen.has(normalized) ||
        entry.isEncrypted() ||
        (type && type !== (dir ? 0x4000 : 0x8000))
      )
        return false;
      seen.add(normalized);
      if (dir) {
        if (
          entry.uncompressedSize ||
          !(root.startsWith(key) || key.startsWith(root))
        )
          return false;
        continue;
      }
      total += entry.uncompressedSize;
      if (
        !key.startsWith(root) ||
        total > 150 * MB ||
        entry.uncompressedSize > 16 * MB
      )
        return false;
      const stream = await zip.openReadStreamPromise(entry);
      const hash = createHash("sha256");
      let size = 0;
      for await (const chunk of stream) {
        await check();
        size += chunk.length;
        if (size > entry.uncompressedSize) return false;
        hash.update(chunk);
      }
      if (
        size !== entry.uncompressedSize ||
        !accept(key.slice(root.length), hash)
      )
        return false;
    }
    return true;
  } finally {
    zip.close();
  }
}

async function directory(dir, prefix, accept, check, expected) {
  for (const child of await fs.readdir(dir, { withFileTypes: true })) {
    await check();
    const key = prefix + child.name;
    const full = path.join(dir, child.name);
    if (child.isDirectory()) {
      if (
        !expected.has(key + "/") ||
        !(await directory(full, key + "/", accept, check, expected))
      )
        return false;
    } else if (
      !child.isFile() ||
      !accept(key, createHash("sha256").update(await read(full, 16 * MB)))
    )
      return false;
  }
  return true;
}

// Narrow the candidate list while reading each installed file only once.
async function identify(file, candidates, check) {
  let matches = candidates.filter(
    ({ files }) =>
      files &&
      Object.hasOwn(files, "AddonDesc.(UIAddon).xdb") &&
      Object.keys(files).filter((f) => manifest.test(f)).length === 1,
  );
  if (!matches.length) return null;
  const { pak, name } = matches[0];
  let count = 0;
  function accept(key, hash) {
    const value = "sha256:" + hash.digest("hex");
    matches = matches.filter(
      ({ files }) => Object.hasOwn(files, key) && files[key] === value,
    );
    count++;
    return matches.length > 0;
  }
  const expected = new Set();
  if (!pak)
    for (const { files } of matches) {
      for (const key of Object.keys(files)) {
        for (let i = key.indexOf("/"); i >= 0; i = key.indexOf("/", i + 1))
          expected.add(key.slice(0, i + 1));
      }
    }
  const ok = pak
    ? await archive(file, name, accept, check)
    : await directory(file, "", accept, check, expected);
  if (!ok) return null;
  matches = matches.filter(({ files }) => Object.keys(files).length === count);
  return matches.length === 1 ? matches[0] : null;
}
module.exports = { identify };
