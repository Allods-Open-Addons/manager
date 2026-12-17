const { refresh } = require("./registry.cjs");
const path = require("node:path");
const os = require("node:os");
refresh(
  path.join(
    process.env.LOCALAPPDATA || os.homedir(),
    "Allods Open Addons",
    "registry",
  ),
)
  .then(({ serial, items }) =>
    console.log("Verified catalog-" + serial + ", addons: " + items.length),
  )
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
