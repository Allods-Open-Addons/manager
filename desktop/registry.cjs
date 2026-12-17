const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { createHash, randomUUID } = require("node:crypto");
const { Readable } = require("node:stream");
const { Updater } = require("tuf-js");
const api = "https://api.github.com/repos/Allods-Open-Addons/registry/releases";
const MB = 1024 ** 2;
const pin = "1a2182ffc5eb8e34e1284421f25513a609dcfd89162bad297608b3e1ce571951";
const hash = (b) => createHash("sha256").update(b).digest("hex");
function check(condition, message) {
  if (!condition) throw new Error(message);
}

async function download(url, limit) {
  const signal = AbortSignal.timeout(30000);
  for (let n = 0; n < 4; n++) {
    const u = new URL(url);
    check(
      u.protocol === "https:" &&
        [
          "api.github.com",
          "release-assets.githubusercontent.com",
          "objects.githubusercontent.com",
        ].includes(u.host) &&
        !u.username &&
        !u.password,
      "Unsafe release URL",
    );
    const res = await fetch(u, {
      signal,
      redirect: "manual",
      headers: {
        Accept: url.endsWith("/latest")
          ? "application/vnd.github+json"
          : "application/octet-stream",
        "User-Agent": "Allods-Open-Addons-Manager",
      },
    });
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      await res.body?.cancel();
      url = new URL(res.headers.get("location"), u).href;
      continue;
    }
    check(res.ok && res.body, "GitHub HTTP " + res.status);
    const chunks = [];
    let total = 0;
    for await (const part of res.body) {
      total += part.length;
      check(total <= limit, "Release file too large");
      chunks.push(part);
    }
    return Buffer.concat(chunks);
  }
  throw Error("Excessive redirects");
}

async function latest() {
  const rel = JSON.parse(await download(api + "/latest", 4 * MB));
  check(
    !rel.draft && !rel.prerelease && /^catalog-[1-9]\d*$/.test(rel.tag_name),
    "Invalid release",
  );
  const assets = new Map(rel.assets.map((a) => [a.name, a]));
  check(assets.size === rel.assets.length, "Duplicate assets");
  return {
    tag: rel.tag_name,
    names: [...assets.keys()],
    async read(name, limit) {
      const a = assets.get(name);
      check(
        a && Number.isSafeInteger(a.id) && a.size > 0 && a.size <= limit,
        "Missing or oversized " + name,
      );
      const raw = await download(api + "/assets/" + a.id, limit);
      check(raw.length === a.size, "Incomplete asset");
      return raw;
    },
  };
}
function validate(index, serial) {
  const now = Date.now();
  check(
    index.schema === 1 &&
      index.serial === serial &&
      Number.isSafeInteger(serial) &&
      serial > 0 &&
      /^[a-f0-9]{40}([a-f0-9]{24})?$/.test(index.revision),
    "Wrong catalog version",
  );
  check(
    Date.parse(index.created) <= now && now < Date.parse(index.expires),
    "Invalid catalog dates",
  );
  check(
    Array.isArray(index.addons) && Array.isArray(index.revoked),
    "Invalid catalog",
  );
  const blocked = new Set(index.revoked.map((r) => r.digest));
  const seen = new Set();
  for (const a of index.addons) {
    check(
      /^[a-f0-9]{8}-[a-f0-9]{4}-5[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
        a.id,
      ) && !seen.has(a.id),
      "Invalid addon ID",
    );
    seen.add(a.id);
    check(
      /^sha256:[a-f0-9]{64}$/.test(a.release.digest) &&
        !blocked.has(a.release.digest),
      "Revoked or invalid package",
    );
    check(
      a.enabled === true &&
        a.manifest.schema.version === "1.0.0" &&
        typeof a.manifest.name === "string" &&
        typeof (a.manifest.installName ?? a.manifest.name) === "string" &&
        typeof a.manifest.description.short.ru === "string" &&
        typeof a.release.version === "string" &&
        Array.isArray(a.manifest.authors) &&
        a.manifest.authors.length &&
        a.manifest.authors.every((author) => typeof author.name === "string") &&
        Array.isArray(a.manifest.tags) &&
        a.manifest.tags.every((tag) => typeof tag.ru === "string"),
      "Invalid entry",
    );
  }
}
function approvedVersions(a, data, blocked) {
  const current = { ...a.release, fileHashes: data.fileHashes };
  return [current, ...(data.history ?? [])]
    .filter((r) => !blocked.has(r.digest))
    .map((r) => {
      check(
        /^sha256:[a-f0-9]{64}$/.test(r.digest) &&
          typeof r.version === "string" &&
          typeof r.asset === "string" &&
          r.fileHashes &&
          typeof r.fileHashes === "object",
        "Invalid package history",
      );
      return {
        id: a.id,
        name: a.manifest.installName || a.manifest.name,
        version: r.version,
        pak: r.asset.endsWith(".pak"),
        files: r.fileHashes,
      };
    });
}
function card(a, resource) {
  const m = a.manifest;
  const img = m.assets?.images || {};
  const image = (name) =>
    name && resource.images?.[name]
      ? "data:image/png;base64," + resource.images[name]
      : null;
  const readme =
    resource.docs?.[m.description.full?.ru] ||
    resource.docs?.[m.assets?.docs?.readme || "README.md"] ||
    m.description.short.ru;
  return {
    installName: m.installName || m.name,
    i: a.id,
    name: m.name,
    v: a.release.version,
    desc: m.description.short.ru,
    author: m.authors.map((a) => a.name).join(", "),
    tags: m.tags.map((t) => t.ru),
    downloads: a.release.downloads,
    addedAt: a.addedAt.slice(0, 10),
    updatedAt: a.release.updatedAt.slice(0, 10),
    color: "#904edb,#6533af",
    icon256x256: image(img.icon),
    preview: image(img.main),
    showreel: (img.carousel || []).map(image).filter(Boolean),
    readme,
  };
}
async function refresh(dir, release) {
  const embedded = await fs.readFile(
    path.join(__dirname, "../trust/1.root.json"),
  );
  check(hash(embedded) === pin, "Invalid embedded root");
  await fs.mkdir(dir, { recursive: true });
  const statePath = path.join(dir, "accepted.json");
  let previous;
  try {
    previous = JSON.parse(await fs.readFile(statePath));
    check(
      previous.serial > 0 &&
        previous.rootVersion > 0 &&
        previous.digest === hash(Buffer.from(previous.index)),
      "Invalid local state",
    );
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
  release ??= await latest();
  const roots = release.names.filter((name) =>
    /^\d+\.root\.json$/.test(name),
  ).length;
  check(
    roots >= 1 && roots <= 256 && roots >= (previous?.rootVersion || 1),
    "Root rollback or missing history",
  );
  const stage = await fs.mkdtemp(path.join(os.tmpdir(), "aoa-"));
  try {
    await fs.writeFile(path.join(stage, "root.json"), embedded);
    const base = "https://registry.invalid/";
    // Verify every transition from the bundled root, even on a fresh installation.
    const fetcher = {
      async downloadBytes(url, limit) {
        const name = url.slice(base.length);
        check(
          url.startsWith(base) &&
            /^(?:\d+\.root|timestamp|snapshot|targets)\.json$/.test(name),
          "Unexpected metadata",
        );
        const raw = await release.read(name, limit);
        if (previous && name === previous.rootVersion + ".root.json")
          check(hash(raw) === previous.rootDigest, "Replaced trusted root");
        return raw;
      },
    };
    const client = new Updater({
      metadataDir: stage,
      metadataBaseUrl: base,
      fetcher,
      config: { maxRootRotations: roots - 1 },
    });
    await client.refresh();
    const metadata = {};
    for (const role of ["root", "targets", "snapshot", "timestamp"]) {
      const raw = await fs.readFile(path.join(stage, role + ".json"));
      metadata[role] = {
        version: JSON.parse(raw).signed.version,
        digest: hash(raw),
      };
    }
    const serial = metadata.targets.version;
    check(
      metadata.root.version === roots &&
        metadata.timestamp.version === serial &&
        metadata.snapshot.version === serial &&
        release.tag === "catalog-" + serial,
      "Inconsistent release",
    );
    check(!previous || serial >= previous.serial, "Catalog rollback");
    async function target(name, limit) {
      const info = await client.getTargetInfo(name);
      check(
        info && info.length <= limit && info.hashes.sha256,
        "Missing target " + name,
      );
      const data = await release.read(name, info.length);
      await info.verify(Readable.from([data]));
      return data;
    }
    const raw = await target("index.json", 16 * MB);
    const digest = hash(raw);
    if (previous?.serial === serial)
      check(digest === previous.digest, "Replaced catalog");
    const index = JSON.parse(raw);
    validate(index, serial);
    const blocked = new Set(index.revoked.map((r) => r.digest));
    const items = [],
      trusted = [];
    for (const a of index.addons) {
      const resource = await target("resources-" + a.id + ".json", 45 * MB);
      check("sha256:" + hash(resource) === a.resources, "Resource mismatch");
      const data = JSON.parse(resource);
      items.push(card(a, data));
      trusted.push(...approvedVersions(a, data, blocked));
    }
    const next = {
      serial,
      digest,
      index: raw.toString(),
      rootVersion: roots,
      rootDigest: metadata.root.digest,
      metadata,
    };
    const tmp = path.join(dir, randomUUID() + ".tmp");
    try {
      await fs.writeFile(tmp, JSON.stringify(next), { flag: "wx" });
      await fs.rename(tmp, statePath);
    } finally {
      await fs.rm(tmp, { force: true });
    }
    return {
      serial,
      items,
      created: index.created,
      trusted,
      expires: Date.parse(index.expires),
    };
  } finally {
    await fs.rm(stage, { recursive: true, force: true });
  }
}
module.exports = { approvedVersions, refresh, latest, validate, card };
