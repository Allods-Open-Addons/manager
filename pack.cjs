const fs = require("node:fs");
const path = require("node:path");
const electron = require("electron");
const { name, productName, version, main } = require("./package.json");
if (process.platform !== "win32")
  throw Error("Build the Windows package on Windows");
const dest = path.resolve("dist", productName);
const app = path.join(dest, "resources", "app");
fs.cpSync(path.dirname(electron), dest, {
  recursive: true,
  filter: (source) =>
    !["default_app.asar", "electron.exe"].includes(path.basename(source)),
});
fs.copyFileSync(electron, path.join(dest, productName + ".exe"));
for (const file of [
  "index.html",
  "style.css",
  "app.js",
  "app.js.LEGAL.txt",
  "trust/1.root.json",
  "desktop/preload.cjs",
]) {
  const target = path.join(app, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(file, target);
}
fs.writeFileSync(
  path.join(app, "package.json"),
  JSON.stringify({ name, productName, version, main }),
);
require("esbuild").buildSync({
  entryPoints: [main],
  outfile: path.join(app, main),
  platform: "node",
  bundle: true,
  external: ["electron"],
  format: "cjs",
  target: "node22",
  legalComments: "external",
});
console.log(dest);
