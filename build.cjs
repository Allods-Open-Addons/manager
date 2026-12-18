const fs = require("node:fs");
const esbuild = require("esbuild");
fs.mkdirSync("web/ui", { recursive: true });
for (const f of ["style.css", "index.html"]) fs.copyFileSync(f, "web/ui/" + f);
esbuild.buildSync({
  entryPoints: ["app.tsx"],
  bundle: true,
  minify: true,
  legalComments: "external",
  define: {
    APP_VERSION: JSON.stringify(require("./package.json").version),
    "process.env.NODE_ENV": '"production"',
  },
  outfile: "web/ui/app.js",
  target: "es2020",
});
esbuild.buildSync({
  entryPoints: ["model.ts"],
  platform: "node",
  outfile: "web/model.cjs",
  format: "cjs",
});
