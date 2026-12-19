const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const readline = require("node:readline");
const root = path.resolve(__dirname, "..");
const pin = path.join(root, "trust", "manager.pub");
const version = require("../package.json").version;

async function prompt(label) {
  const input = process.stdin;
  if (!input.isTTY || !input.setRawMode)
    throw Error("Run in an interactive terminal.");
  process.stdout.write(label + " ");
  readline.emitKeypressEvents(input);
  input.setRawMode(true);
  input.resume();
  let value = "";
  try {
    return await new Promise((resolve, reject) => {
      function keypress(text, key) {
        if (
          key?.name === "return" ||
          key?.name === "enter" ||
          (key?.ctrl && key.name === "c")
        ) {
          input.off("keypress", keypress);
          if (key.ctrl) reject(Error("Cancelled."));
          else resolve(value);
        } else if (key?.name === "backspace")
          value = Array.from(value).slice(0, -1).join("");
        else if (text && !key?.ctrl && !key?.meta && !/\p{Cc}/u.test(text))
          value += text;
      }
      input.on("keypress", keypress);
    });
  } finally {
    input.setRawMode(false);
    input.pause();
    process.stdout.write("\n");
  }
}
function publicKey(key) {
  const jwk = crypto.createPublicKey(key).export({ format: "jwk" });
  if (jwk.crv !== "Ed25519") throw Error("Expected Ed25519.");
  return Buffer.from(jwk.x, "base64url").toString("base64");
}
function sign(key, bytes, version) {
  const sha256 = crypto.createHash("sha256").update(bytes).digest("hex");
  const message = Buffer.from(
    "aoa-manager/windows-x64/v1\n" + version + "\n" + sha256 + "\n",
  );
  const signature = crypto.sign(null, message, key);
  if (!crypto.verify(null, message, crypto.createPublicKey(key), signature))
    throw Error("Signature check failed.");
  return { version, sha256, signature: signature.toString("base64") };
}
async function main() {
  const [mode, file] = process.argv.slice(2);
  const ci = mode === "sign-ci";
  if (!ci && (!file || !["generate", "public", "sign"].includes(mode)))
    throw Error(
      "Usage: node tools/release.cjs generate|public|sign PRIVATE_KEY_PATH",
    );
  const privatePath = ci ? "" : path.resolve(file);
  const pinned = fs.readFileSync(pin, "utf8").trim();
  if (mode === "generate") {
    if (pinned) throw Error("A public key is already configured.");
    const directory = path.dirname(privatePath);
    fs.mkdirSync(directory, { recursive: true });
    const relative = path.relative(
      fs.realpathSync(root),
      fs.realpathSync(directory),
    );
    if (
      !path.isAbsolute(relative) &&
      relative !== ".." &&
      !relative.startsWith(".." + path.sep)
    )
      throw Error("Keep the signing key outside this repository.");
    if (fs.existsSync(privatePath)) throw Error("Key file already exists.");
    const password = await prompt("New passphrase (at least 16 characters):");
    if (
      password.length < 16 ||
      password !== (await prompt("Repeat passphrase:"))
    )
      throw Error("Passphrase too short or mismatch.");
    const { privateKey } = crypto.generateKeyPairSync("ed25519");
    fs.writeFileSync(
      privatePath,
      privateKey.export({
        format: "pem",
        type: "pkcs8",
        cipher: "aes-256-cbc",
        passphrase: password,
      }),
      { flag: "wx", mode: 0o600 },
    );
    fs.writeFileSync(pin, publicKey(privateKey) + "\n");
    console.log("Encrypted private key:", privatePath, "\nPublic key:", pin);
    return;
  }
  const pem = ci
    ? process.env.MANAGER_SIGNING_KEY
    : fs.readFileSync(privatePath, "utf8");
  const passphrase = ci
    ? process.env.MANAGER_SIGNING_PASSPHRASE
    : await prompt("Passphrase:");
  if (!pem?.startsWith("-----BEGIN ENCRYPTED PRIVATE KEY-----") || !passphrase)
    throw Error("Provide the encrypted Manager key and its passphrase.");
  const privateKey = crypto.createPrivateKey({ key: pem, passphrase });
  const derived = publicKey(privateKey);
  if (pinned && pinned !== derived)
    throw Error("The private key does not match trust/manager.pub.");
  if (mode === "public") {
    fs.writeFileSync(pin, derived + "\n");
    console.log(pin);
    return;
  }
  if (!pinned) throw Error("Configure the public key before building.");
  if (
    !/^\d+\.\d+\.\d+(?:-rc\.[1-9]\d*)?$/.test(version) ||
    require("../package-lock.json").packages[""].version !== version ||
    !fs
      .readFileSync(path.join(root, "src-tauri/Cargo.lock"), "utf8")
      .replaceAll("\r\n", "\n")
      .includes('name = "aoa-manager"\nversion = "' + version + '"') ||
    require("../src-tauri/tauri.conf.json").version !== version ||
    !fs
      .readFileSync(path.join(root, "src-tauri/Cargo.toml"), "utf8")
      .split("[build-dependencies]")[0]
      .includes('version="' + version + '"')
  )
    throw Error("Check the release version and lock files.");
  const out = path.join(root, "dist", "release", "v" + version);
  const bytes = fs.readFileSync(
    path.join(root, "dist", "tauri", "Allods Open Addons.exe"),
  );
  if (
    bytes.length > 128 * 1024 * 1024 ||
    bytes[0] !== 0x4d ||
    bytes[1] !== 0x5a
  )
    throw Error("Expected a Windows executable.");
  const metadata = sign(privateKey, bytes, version);
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, "manager-windows-x64.exe"), bytes);
  fs.writeFileSync(
    path.join(out, "manager-windows-x64.json"),
    JSON.stringify(metadata, null, 2) + "\n",
  );
  console.log("Prepared local release v" + version, out);
}
if (require.main === module)
  main().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
module.exports = { sign, publicKey };
