const { createHash } = require("node:crypto");
const { readFileSync } = require("node:fs");
const {
  gh,
  pages,
  checkBase,
  api,
  requireTrue,
  summary,
} = require("./pipeline.cjs");
const { candidate, stable } = require("./version.cjs");

function publicationArgs(draft, version, target, expected, metadata) {
  const rc = candidate.test(version);
  requireTrue(rc || stable.test(version), "Invalid release version");
  requireTrue(
    draft?.draft === true &&
      Number.isSafeInteger(draft.id) &&
      draft.tag_name === "v" + version &&
      draft.target_commitish === target &&
      draft.prerelease === rc,
    "Unexpected release draft",
  );
  const signed = JSON.parse(metadata);
  requireTrue(
    /^[a-f0-9]{64}$/.test(expected) &&
      signed.version === version &&
      signed.sha256 === expected,
    "Metadata does not match tested build",
  );
  const assets = draft.assets;
  requireTrue(assets.length === 2, "Unexpected asset count");
  const hashes = {
    exe: expected,
    json: createHash("sha256").update(metadata).digest("hex"),
  };
  for (const [ext, hash] of Object.entries(hashes)) {
    const file = assets.find((a) => a.name === "manager-windows-x64." + ext);
    requireTrue(
      file?.state === "uploaded" && file.digest === "sha256:" + hash,
      "Missing or changed " + ext + " asset",
    );
  }
  return [
    "-F",
    "draft=false",
    "-F",
    "prerelease=" + rc,
    "-f",
    "make_latest=" + !rc,
  ];
}

function publish() {
  const {
    VERSION: v,
    TARGET: target,
    EXPECTED: expected,
    GITHUB_REPOSITORY: repo,
  } = process.env;
  const tag = "v" + v;
  const matches = pages("releases?per_page=100").filter(
    (r) => r.tag_name === tag,
  );
  requireTrue(matches.length === 1, "Expected one release draft");
  const [draft] = matches;
  const args = publicationArgs(
    draft,
    v,
    target,
    expected,
    readFileSync("dist/release/" + tag + "/manager-windows-x64.json"),
  );
  checkBase();
  const ref = candidate.test(v) ? "heads/rc/" + v : "heads/main";
  requireTrue(
    api("git/ref/" + ref).object.sha === target,
    "Source moved before publication",
  );
  const release = JSON.parse(
    gh(
      "api",
      "--method",
      "PATCH",
      "repos/" + repo + "/releases/" + draft.id,
      ...args,
    ),
  );
  requireTrue(
    release.draft === false &&
      release.tag_name === tag &&
      release.prerelease === candidate.test(v),
    "Unexpected publication result",
  );
  summary("Published [" + tag + "](" + release.html_url + ")");
}
if (require.main === module) publish();
module.exports = { publicationArgs };
