const esbuild = require("esbuild");
esbuild.buildSync({
  entryPoints: ["app.jsx"],
  bundle: true,
  minify: true,
  legalComments: "external",
  define: { "process.env.NODE_ENV": '"production"' },
  outfile: "app.js",
  target: "es2020",
});
