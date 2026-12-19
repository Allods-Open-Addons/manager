const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const stable = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const candidate =
  /^((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))-rc\.([1-9]\d*)$/;
function level(branch) {
  const type = branch.split("/")[0];
  if (!branch.includes("/")) return -1;
  if (type === "feature") return 2;
  if (["fix", "performance", "refactor", "ci", "hotfix"].includes(type))
    return 1;
  return ["docs", "tests", "test"].includes(type) ? 0 : -1;
}
function next(base, branches, mode = "auto") {
  if (
    !stable.test(base) ||
    !branches.length ||
    branches.some((b) => level(b) < 0)
  )
    throw Error("Invalid base or selection");
  const [major, minor, patch] = base.split(".").map(Number);
  const bump =
    mode === "auto"
      ? Math.max(...branches.map(level))
      : ["none", "patch", "minor", "major"].indexOf(mode);
  if (bump === 3) return [major + 1, 0, 0].join(".");
  if (bump === 2) return [major, minor + 1, 0].join(".");
  if (bump === 1) return [major, minor, patch + 1].join(".");
  if (bump === 0 && mode === "auto") return base;
  throw Error("Invalid version mode");
}
const cargo = /^version\s*=\s*"([^"]+)"/m;
const lock = /(name = "aoa-manager"\r?\nversion = ")([^"]+)"/;
function read(dir, file) {
  return fs.readFileSync(path.join(dir, file), "utf8");
}
function version(dir) {
  const json = (f) => JSON.parse(read(dir, f));
  const v = json("package.json").version;
  const npm = json("package-lock.json");
  if (
    !(stable.test(v) || candidate.test(v)) ||
    npm.version !== v ||
    npm.packages[""].version !== v ||
    json("src-tauri/tauri.conf.json").version !== v ||
    read(dir, "src-tauri/Cargo.toml").match(cargo)?.[1] !== v ||
    read(dir, "src-tauri/Cargo.lock").match(lock)?.[2] !== v
  )
    throw Error("Inconsistent package versions");
  return v;
}
function bump(dir, v) {
  const prev = version(dir);
  if (prev === v) return;
  if (!stable.test(v) && !candidate.test(v)) throw Error("Invalid version");
  // Never execute lifecycle scripts from a selected pull request.
  const windowsCli =
    process.platform === "win32"
      ? process.env.npm_execpath ||
        path.join(
          path.dirname(process.execPath),
          "node_modules/npm/bin/npm-cli.js",
        )
      : undefined;
  execFileSync(
    windowsCli ? process.execPath : "npm",
    [
      ...(windowsCli ? [windowsCli] : []),
      "version",
      v,
      "--no-git-tag-version",
      "--ignore-scripts",
      "--workspaces=false",
    ],
    { cwd: dir, stdio: "inherit" },
  );
  function edit(f, re, replace) {
    fs.writeFileSync(path.join(dir, f), read(dir, f).replace(re, replace));
  }
  edit("src-tauri/Cargo.toml", cargo, (m) => m.replace(prev, v));
  edit("src-tauri/Cargo.lock", lock, (_, prefix) => prefix + v + '"');
  edit(
    "src-tauri/tauri.conf.json",
    /"version":\s*"[^"]+"/,
    '"version": "' + v + '"',
  );
  if (version(dir) !== v) throw Error("Version update failed");
}
module.exports = { next, level, bump, version, stable, candidate };
