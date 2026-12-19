const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const test = require("node:test");
const { publicKey } = require("../tools/release.cjs");

test("CI signing requires a matching encrypted key and signs the built EXE", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aoa-release-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const file of [
    "package.json",
    "package-lock.json",
    "tools/release.cjs",
    "src-tauri/Cargo.toml",
    "src-tauri/Cargo.lock",
    "src-tauri/tauri.conf.json",
  ]) {
    const dest = path.join(root, file);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(file, dest);
  }
  const { version } = require("../package.json");
  const { privateKey } = crypto.generateKeyPairSync("ed25519");
  const password = crypto.randomBytes(24).toString("hex");
  const env = {
    MANAGER_SIGNING_KEY: privateKey.export({
      format: "pem",
      type: "pkcs8",
      cipher: "aes-256-cbc",
      passphrase: password,
    }),
    MANAGER_SIGNING_PASSPHRASE: password,
  };
  const run = (overrides = {}) =>
    spawnSync(process.execPath, ["tools/release.cjs", "sign-ci"], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, ...env, ...overrides },
    });
  const bytes = Buffer.from("MZtest");
  fs.mkdirSync(path.join(root, "dist/tauri"), { recursive: true });
  fs.writeFileSync(path.join(root, "dist/tauri/Allods Open Addons.exe"), bytes);
  fs.mkdirSync(path.join(root, "trust"));
  const pin = path.join(root, "trust/manager.pub");
  fs.writeFileSync(pin, "");
  assert.notEqual(run().status, 0);
  fs.writeFileSync(
    pin,
    publicKey(crypto.generateKeyPairSync("ed25519").privateKey),
  );
  assert.notEqual(run().status, 0);
  fs.writeFileSync(pin, publicKey(privateKey) + "\n");
  const failure = run({ MANAGER_SIGNING_PASSPHRASE: "wrong" });
  assert.notEqual(failure.status, 0);
  assert.ok(!failure.stderr.includes(password));
  assert.ok(!fs.existsSync(path.join(root, "dist/release")));
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  const base = path.join(
    root,
    "dist/release",
    "v" + version,
    "manager-windows-x64",
  );
  const data = JSON.parse(fs.readFileSync(base + ".json"));
  const { bump } = require("../tools/version.cjs");
  bump(root, version + "-rc.1");
  const rc = run();
  assert.equal(rc.status, 0, rc.stderr);
  const rcData = JSON.parse(
    fs.readFileSync(
      path.join(
        root,
        "dist",
        "release",
        "v" + version + "-rc.1",
        "manager-windows-x64.json",
      ),
    ),
  );
  assert.equal(rcData.version, version + "-rc.1");
  assert.notEqual(rcData.signature, data.signature);
  assert.deepEqual(fs.readFileSync(base + ".exe"), bytes);
  assert.equal(data.version, version);
  assert.equal(
    data.sha256,
    crypto.createHash("sha256").update(bytes).digest("hex"),
  );
  assert.ok(
    crypto.verify(
      null,
      Buffer.from(
        "aoa-manager/windows-x64/v1\n" + version + "\n" + data.sha256 + "\n",
      ),
      crypto.createPublicKey(privateKey),
      Buffer.from(data.signature, "base64"),
    ),
  );
});
