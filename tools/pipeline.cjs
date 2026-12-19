const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { version, bump, next, level, stable } = require("./version.cjs");
const env = process.env;
const repo = env.GITHUB_REPOSITORY;
const root = process.cwd();
function run(cmd, args, cwd = root) {
  return execFileSync(cmd, args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  }).trim();
}
const git = (...args) => run("git", args);
const gh = (...args) => run("gh", args);
const api = (p) => JSON.parse(gh("api", "repos/" + repo + "/" + p));
const pages = (p) =>
  JSON.parse(
    gh("api", "--paginate", "--slurp", "repos/" + repo + "/" + p),
  ).flat();
const output = (k, v) =>
  fs.appendFileSync(env.GITHUB_OUTPUT, k + "=" + v + "\n");
const summary = (s) => fs.appendFileSync(env.GITHUB_STEP_SUMMARY, s + "\n");
function requireTrue(ok, why) {
  if (!ok) throw Error(why);
}
function checkBase() {
  requireTrue(
    env.GITHUB_REF === "refs/heads/main" &&
      api("git/ref/heads/main").object.sha === env.GITHUB_SHA,
    "main changed. Start a new run.",
  );
}
function eligible(pr, owner, hotfix = false) {
  if (pr.draft || pr.state !== "open" || pr.base.ref !== "main")
    return "Not ready";
  if (pr.head.repo?.full_name !== owner)
    return "Use a branch in this repository";
  const name = pr.head.ref;
  if (
    level(name) < 0 ||
    (hotfix ? !name.startsWith("fix/") : name.startsWith("hotfix/"))
  )
    return "Wrong branch type";
  if (!hotfix && !pr.labels.some((l) => l.name === "release"))
    return "Missing label";
  return "";
}
function green(pr) {
  const runs = api(
    "actions/workflows/ci.yml/runs?event=pull_request&head_sha=" +
      pr.head.sha +
      "&per_page=100",
  ).workflow_runs;
  const last = runs.find(
    (r) =>
      r.head_branch === pr.head.ref &&
      r.head_repository?.full_name === repo &&
      r.head_sha === pr.head.sha &&
      r.event === "pull_request" &&
      (!r.pull_requests?.length ||
        r.pull_requests.some((p) => p.number === pr.number)),
  );
  return last?.conclusion === "success" && last.status === "completed";
}
function checkout(sha) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aoa-"));
  git("worktree", "add", "--detach", dir, sha);
  const local = (...args) => run("git", args, dir);
  return { dir, local };
}
function publishBranch(local, name) {
  checkBase();
  git("push", "origin", local("rev-parse", "HEAD") + ":refs/heads/" + name);
  output("branch", name);
  summary("Prepared " + name + " from " + env.GITHUB_SHA);
}
function mergeSelected(local, selected) {
  for (const pr of selected) {
    const ref = "refs/remotes/origin/" + pr.head.ref;
    requireTrue(
      local("rev-parse", ref) === pr.head.sha,
      "Branch changed for #" + pr.number,
    );
    try {
      local(
        "merge",
        "--no-ff",
        "--no-edit",
        "-m",
        "Include PR #" + pr.number,
        pr.head.sha,
      );
    } catch {
      throw Error(
        "Conflict in PR #" +
          pr.number +
          "\n" +
          local("diff", "--name-only", "--diff-filter=U"),
      );
    }
  }
}
function safeTree(local) {
  requireTrue(
    !/^120000 |^160000 /m.test(local("ls-files", "--stage")),
    "Symlinks and submodules are not allowed in release inputs",
  );
}
function prepare() {
  checkBase();
  const hot = env.HOTFIX || "";
  requireTrue(!hot || /^[1-9]\d*$/.test(hot), "Enter a PR number");
  const prs = hot
    ? [api("pulls/" + hot)]
    : pages("pulls?state=open&base=main&per_page=100").filter((p) =>
        p.labels.some((l) => l.name === "release"),
      );
  const selected = [];
  for (const pr of prs.sort((a, b) => a.number - b.number)) {
    const reason =
      eligible(pr, repo, !!hot) ||
      (!green(pr) && "CI not successful on the current commit");
    if (reason) {
      summary("Skipped #" + pr.number + " — " + reason);
      continue;
    }
    summary("Selected #" + pr.number + " at " + pr.head.sha);
    selected.push(pr);
  }
  requireTrue(selected.length, "No eligible PRs");
  const { dir, local } = checkout(env.GITHUB_SHA);
  try {
    assemble(dir, local, hot, selected);
  } finally {
    git("worktree", "remove", "--force", dir);
  }
}
function assemble(dir, local, hot, selected) {
  const base = version(root);
  const mode = hot ? "patch" : env.BUMP || "auto";
  const v = next(
    base,
    selected.map((p) => p.head.ref),
    mode,
  );
  const branch = (hot ? "hotfix/" : "release/") + v;
  mergeSelected(local, selected);
  safeTree(local);
  requireTrue(version(dir) === base, "Source PRs must not change the version");
  const notes = selected
    .map(
      (p) =>
        "- " +
        p.title.replace(/[\r\n<>]/g, " ").replaceAll("@", "＠") +
        " (#" +
        p.number +
        ")",
    )
    .join("\n");
  const plan = {
    base: env.GITHUB_SHA,
    version: v,
    mode,
    prs: selected.map((p) => ({
      number: p.number,
      sha: p.head.sha,
      branch: p.head.ref,
    })),
  };
  bump(dir, v);
  if (env.PREVIEW === "true") {
    summary("Preview " + branch + "\n\n" + notes);
    return;
  }
  const log = path.join(dir, "CHANGELOG.md");
  fs.writeFileSync(
    log,
    "## " +
      (base === v ? "Unreleased" : "v" + v) +
      "\n\n" +
      notes +
      "\n\n" +
      (fs.existsSync(log) ? fs.readFileSync(log, "utf8") : ""),
  );
  fs.writeFileSync(
    path.join(dir, ".github/release.json"),
    JSON.stringify(plan, null, 2) + "\n",
  );
  local("add", "-A");
  local("commit", "-m", "Prepare " + branch);
  for (const p of selected) {
    const live = api("pulls/" + p.number);
    requireTrue(
      live.head.sha === p.head.sha &&
        !eligible(live, repo, !!hot) &&
        green(live),
      "Selection changed for #" + p.number,
    );
  }
  publishBranch(local, branch);
  fs.writeFileSync(path.join(env.RUNNER_TEMP, "notes.md"), notes + "\n");
}
function policy() {
  const e = JSON.parse(fs.readFileSync(env.GITHUB_EVENT_PATH));
  const pr = e.pull_request;
  const base = pr.base.sha;
  const v = version(root);
  const prev = JSON.parse(git("show", base + ":package.json")).version;
  const name = pr.head.ref;
  const hot = name === "hotfix/" + v;
  if (!hot && name !== "release/" + v) {
    requireTrue(
      !/^(hotfix|release)\//i.test(name) && v === prev,
      "Only release PRs can change the version",
    );
    return;
  }
  const plan = JSON.parse(fs.readFileSync(".github/release.json"));
  requireTrue(
    stable.test(v) &&
      pr.head.repo.full_name === repo &&
      plan.base === base &&
      plan.version === v,
    "Recreate this release from current main",
  );
  requireTrue(
    plan.prs.length > 0 &&
      (!hot || (plan.prs.length === 1 && plan.mode === "patch")),
    "Invalid selection",
  );
  for (const p of plan.prs) {
    requireTrue(
      /^[a-f0-9]{40,64}$/.test(p.sha) && (!hot || p.branch.startsWith("fix/")),
      "Unexpected source",
    );
    git("merge-base", "--is-ancestor", p.sha, pr.head.sha);
  }
  requireTrue(
    v ===
      next(
        prev,
        plan.prs.map((p) => p.branch),
        plan.mode,
      ),
    "Version mismatch",
  );
}
module.exports = {
  green,
  safeTree,
  eligible,
  mergeSelected,
  checkout,
  prepare,
  policy,
  git,
  gh,
  api,
  pages,
  requireTrue,
  output,
  checkBase,
  publishBranch,
  summary,
};
if (require.main === module) ({ prepare, policy })[process.argv[2]]();
