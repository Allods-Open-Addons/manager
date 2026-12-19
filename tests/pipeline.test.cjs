const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { execFileSync } = require("node:child_process");
const { next, version, bump, candidate } = require("../tools/version.cjs");
const { eligible, mergeSelected, safeTree } = require("../tools/pipeline.cjs");

function scratch(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "manager-release-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("Release selects the largest bump once and never infers 1.0", () => {
  assert.equal(next("0.2.1", ["fix/cache", "ci/release"]), "0.2.2");
  assert.equal(
    next("0.2.1", ["fix/cache", "feature/one", "feature/two"]),
    "0.3.0",
  );
  assert.equal(next("0.2.1", ["docs/guide", "test/integration"]), "0.2.1");
  assert.equal(next("0.2.1", ["feature/one"], "major"), "1.0.0");
  assert.throws(() => next("0.2.1", ["release/0.3.0"]));
  assert.throws(() => next("0.2.1", []));
  assert.ok(candidate.test("0.3.0-rc.1"));
  for (const bad of ["0.3.0-rc.0", "0.3.0-rc.01", "0.3.0-beta.1", "0.3.0+test"])
    assert.ok(!candidate.test(bad));
});

test("Only selected local PRs or one explicit fix can enter preparation", () => {
  const repo = "owner/manager";
  const p = {
    state: "open",
    draft: false,
    base: { ref: "main" },
    head: { repo: { full_name: repo }, ref: "feature/first" },
    labels: [{ name: "release" }],
  };
  assert.equal(eligible(p, repo), "");
  for (const patch of [
    { draft: true },
    { state: "closed" },
    { base: { ref: "other" } },
    { labels: [] },
    { head: { ...p.head, repo: { full_name: "other/fork" } } },
    { head: { ...p.head, ref: "release/1.2.3" } },
  ])
    assert.ok(eligible({ ...p, ...patch }, repo));
  assert.ok(eligible(p, repo, true));
  assert.equal(
    eligible(
      { ...p, labels: [], head: { ...p.head, ref: "fix/one" } },
      repo,
      true,
    ),
    "",
  );
});

test("npm version updates all locks, handles RC and skips lifecycle scripts", (t) => {
  const dir = scratch(t);
  for (const f of [
    "package.json",
    "package-lock.json",
    "src-tauri/Cargo.lock",
    "src-tauri/Cargo.toml",
    "src-tauri/tauri.conf.json",
  ]) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.copyFileSync(f, path.join(dir, f));
  }
  const pkg = path.join(dir, "package.json");
  const json = JSON.parse(fs.readFileSync(pkg));
  json.scripts.version = "exit 1";
  fs.writeFileSync(pkg, JSON.stringify(json));
  const v = next(version(dir), ["feature/one"]);
  bump(dir, v);
  assert.equal(version(dir), v);
  bump(dir, v + "-rc.1");
  assert.equal(version(dir), v + "-rc.1");
  fs.writeFileSync(pkg, JSON.stringify(json));
  assert.throws(() => version(dir));
});

test("Integration preserves selected history and stops on conflicts and moved refs", (t) => {
  const dir = scratch(t);
  const git = (...args) =>
    execFileSync("git", args, {
      cwd: dir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  git("init", "-b", "main");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.invalid");
  git("config", "commit.gpgsign", "false");
  git("commit", "--allow-empty", "-m", "base");
  const make = (number, file) => {
    const ref = "feature/f" + number;
    git("switch", "-c", ref, "main");
    fs.writeFileSync(path.join(dir, file), String(number));
    git("add", file);
    git("commit", "-m", ref);
    const sha = git("rev-parse", "HEAD");
    git("update-ref", "refs/remotes/origin/" + ref, sha);
    return { number, head: { ref, sha } };
  };
  const a = make(1, "one"),
    b = make(2, "two"),
    c = make(3, "one");
  git("switch", "-c", "selection", "main");
  mergeSelected(git, [a, b]);
  safeTree(git);
  for (const p of [a, b])
    git("merge-base", "--is-ancestor", p.head.sha, "HEAD");
  assert.throws(
    () => mergeSelected(git, [{ ...a, head: { ...a.head, sha: b.head.sha } }]),
    /changed/,
  );
  assert.throws(() => mergeSelected(git, [c]), /Conflict in PR #3/);
});

test("Only a complete, verified draft is published to the selected channel", () => {
  const { publicationArgs } = require("../tools/publish.cjs");
  const { createHash } = require("node:crypto");
  for (const version of ["0.2.3", "0.3.0-rc.1"]) {
    const rc = version.includes("-rc.");
    const sha256 = "a".repeat(64);
    const metadata = JSON.stringify({ version, sha256 });
    const draft = {
      id: 123,
      draft: true,
      tag_name: "v" + version,
      target_commitish: "head",
      prerelease: rc,
      assets: [
        {
          name: "manager-windows-x64.exe",
          state: "uploaded",
          digest: "sha256:" + sha256,
        },
        {
          name: "manager-windows-x64.json",
          state: "uploaded",
          digest:
            "sha256:" + createHash("sha256").update(metadata).digest("hex"),
        },
      ],
    };
    const args = (patch) =>
      publicationArgs(
        { ...draft, ...patch },
        version,
        "head",
        sha256,
        metadata,
      );
    assert.deepEqual(args({}), [
      "-F",
      "draft=false",
      "-F",
      "prerelease=" + rc,
      "-f",
      "make_latest=" + !rc,
    ]);
    for (const patch of [
      { draft: false },
      { tag_name: "v0.2.1" },
      { target_commitish: "other" },
      { prerelease: !rc },
      { assets: [] },
      { assets: [draft.assets[0], draft.assets[0]] },
    ])
      assert.throws(() => args(patch));
    for (const i of [0, 1]) {
      const assets = structuredClone(draft.assets);
      assets[i].digest = "sha256:" + "0".repeat(64);
      assert.throws(() => args({ assets }));
    }
    assert.throws(() =>
      publicationArgs(draft, version, "head", "b".repeat(64), metadata),
    );
  }
});
