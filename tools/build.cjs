const fs = require("node:fs");
const esbuild = require("esbuild");

fs.mkdirSync("dist/ui", { recursive: true });
for (const file of ["style.css", "index.html"]) {
  fs.copyFileSync("src/" + file, "dist/ui/" + file);
}
esbuild.buildSync({
  entryPoints: ["src/app.tsx"],
  bundle: true,
  minify: true,
  legalComments: "external",
  define: {
    APP_VERSION: JSON.stringify(require("../package.json").version),
    "process.env.NODE_ENV": '"production"',
  },
  outfile: "dist/ui/app.js",
  target: "es2020",
});
if (process.argv.includes("--test")) {
  esbuild.buildSync({
    entryPoints: ["src/model.ts"],
    platform: "node",
    outfile: "dist/tests/model.cjs",
    format: "cjs",
  });
}
