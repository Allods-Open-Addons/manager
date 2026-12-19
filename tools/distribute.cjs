const {
  green,
  checkout,
  checkBase,
  api,
  pages,
  git,
  requireTrue,
  output,
  summary,
  publishBranch,
  safeTree,
} = require("./pipeline.cjs");
const { version, stable, candidate, bump } = require("./version.cjs");
const env = process.env;
function available(v) {
  const existing = pages("releases?per_page=100").find(
    (r) => r.tag_name === "v" + v,
  );
  if (existing || git("tag", "--list", "v" + v)) {
    summary("Skip existing draft, release or tag v" + v);
    return false;
  }
  return true;
}
function plan() {
  checkBase();
  let sha = env.GITHUB_SHA;
  let v = version(".");
  const pr = env.RC_PR || "";
  if (pr) {
    requireTrue(/^[1-9]\d*$/.test(pr), "Invalid release PR number");
    const p = api("pulls/" + pr);
    const name = p.head.ref;
    const target = name.split("/")[1];
    requireTrue(
      p.state === "open" &&
        !p.draft &&
        p.base.ref === "main" &&
        p.head.repo.full_name === env.GITHUB_REPOSITORY &&
        name === "release/" + target &&
        stable.test(target) &&
        target !== v,
      "Use a ready release PR",
    );
    const source = p.head.sha;
    const { dir, local } = checkout(source);
    try {
      safeTree(local);
      const info = JSON.parse(local("show", "HEAD:.github/release.json"));
      requireTrue(
        info.base === sha && version(dir) === target && info.version === target,
        "Stale release PR",
      );
      requireTrue(green(p), "Release PR checks must pass first");
      const prefix = target + "-rc.";
      const refs = git(
        "for-each-ref",
        "--format=%(refname:short)",
        "refs/remotes/origin/rc/",
        "refs/tags/",
      ).split("\n");
      const numbers = refs
        .map((s) => s.replace(/^(origin\/rc\/|v)/, ""))
        .filter((s) => s.startsWith(prefix) && candidate.test(s))
        .map((s) => Number(s.slice(prefix.length)));
      v = prefix + (1 + Math.max(0, ...numbers));
      if (!available(v)) return;
      bump(dir, v);
      local("add", "-u");
      local("commit", "-m", "Prepare v" + v + " from #" + pr);
      requireTrue(api("pulls/" + pr).head.sha === source, "Release PR changed");
      publishBranch(local, "rc/" + v);
      sha = local("rev-parse", "HEAD");
    } finally {
      git("worktree", "remove", "--force", dir);
    }
  } else {
    requireTrue(stable.test(v), "Expected a stable version on main");
    if (
      env.GITHUB_EVENT_NAME === "push" &&
      JSON.parse(git("show", env.BEFORE + ":package.json")).version === v
    ) {
      summary("No version change");
      return;
    }
    if (!available(v)) return;
  }
  output("sha", sha);
  output("version", v);
}
function verify() {
  checkBase();
  const v = env.VERSION;
  requireTrue(
    (stable.test(v) || candidate.test(v)) && available(v),
    "Invalid or existing release",
  );
  const ref = candidate.test(v) ? "heads/rc/" + v : "heads/main";
  requireTrue(api("git/ref/" + ref).object.sha === env.TARGET, "Source moved");
}
if (require.main === module) ({ plan, verify })[process.argv[2]]();
