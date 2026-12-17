const { app, BrowserWindow, dialog, ipcMain, session } = require("electron");
const path = require("node:path");
const fs = require("node:fs/promises");
const { pathToFileURL } = require("node:url");
const { refresh } = require("./registry.cjs");
const { scan } = require("./library.cjs");
const smoke = process.argv.includes("--smoke");
const entry = path.join(__dirname, "../index.html");
const url = pathToFileURL(entry).href;
const data = path.join(
  process.env.LOCALAPPDATA || app.getPath("home"),
  "Allods Open Addons",
);
const pref = path.join(data, "game.json");
const { gameState } = require("./game.cjs");
let win, request, catalog;
async function library(folder) {
  if (request) await request.catch(() => {});
  return scan(folder, catalog?.expires > Date.now() ? catalog.trusted : []);
}
function handle(name, run) {
  ipcMain.handle(name, async (event) => {
    if (
      event.sender !== win.webContents ||
      event.senderFrame !== event.sender.mainFrame ||
      event.senderFrame.url !== url
    )
      throw Error("Blocked frame");
    try {
      return await run();
    } catch (e) {
      console.error(name, e.message);
      return { error: true, code: e.code };
    }
  });
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => {
    if (win) {
      win.restore();
      win.focus();
    }
  });
  app
    .whenReady()
    .then(async () => {
      await fs.mkdir(data, { recursive: true });
      session.defaultSession.setPermissionRequestHandler(
        (_wc, _permission, reply) => reply(false),
      );
      session.defaultSession.setPermissionCheckHandler(() => false);
      handle("game:state", () => gameState());
      handle(
        "registry:refresh",
        () =>
          (request ??= refresh(path.join(data, "registry"))
            .then(({ trusted, expires, ...result }) => {
              catalog = { trusted, expires };
              return result;
            })
            .catch((e) => {
              catalog = null;
              throw e;
            })
            .finally(() => {
              request = null;
            })),
      );
      handle("game:scan", async () => {
        let folder;
        try {
          folder = JSON.parse(await fs.readFile(pref)).folder;
        } catch (err) {
          if (err.code === "ENOENT") return { folder: null, items: [] };
          throw err;
        }
        return library(folder);
      });
      handle("game:choose", async () => {
        const { filePaths, canceled } = await dialog.showOpenDialog(win, {
          title: "Выберите папку Аллодов Онлайн",
          properties: ["openDirectory"],
        });
        if (canceled) return null;
        const result = await library(filePaths[0]);
        await fs.writeFile(pref, JSON.stringify({ folder: result.folder }));
        return result;
      });
      win = new BrowserWindow({
        width: 1280,
        height: 860,
        minWidth: 980,
        minHeight: 660,
        show: !smoke,
        autoHideMenuBar: true,
        backgroundColor: "#f5f6f9",
        title: "Allods Open Addons",
        webPreferences: {
          nodeIntegration: false,
          contextIsolation: true,
          sandbox: true,
          webSecurity: true,
          preload: path.join(__dirname, "preload.cjs"),
        },
      });
      win.removeMenu();
      win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
      win.webContents.on("will-navigate", (e) => e.preventDefault());
      win.webContents.on("will-attach-webview", (e) => e.preventDefault());
      await win.loadFile(entry);
      if (smoke) {
        for (let step = 0; step < 60; step++) {
          const status = await win.webContents.executeJavaScript(
            "document.querySelector('[data-catalog]')?.dataset.catalog",
          );
          if (status && status !== "loading") {
            console.log("Desktop:", status);
            app.exit(status.startsWith("catalog-") ? 0 : 1);
            return;
          }
          await new Promise((r) => setTimeout(r, 500));
        }
        app.exit(1);
      }
    })
    .catch((err) => {
      console.error(err);
      app.exit(1);
    });
  app.on("window-all-closed", () => app.quit());
}
