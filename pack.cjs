const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const out = path.resolve("dist", "tauri", "Allods Open Addons.exe");
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.copyFileSync("src-tauri/target/release/aoa-manager.exe", out);
console.log(out);
if (process.argv.includes("--smoke")) {
  const start = performance.now();
  const result = spawnSync(out, ["--smoke"], {
    windowsHide: true,
    stdio: "inherit",
    timeout: 70000,
  });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw Error("Desktop check failed: " + result.status);
  console.log(
    "WebView2 and Registry OK, " +
      Math.round(performance.now() - start) +
      " ms",
  );
}
