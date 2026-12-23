const { app, BrowserWindow, shell } = require("electron");
const { spawn } = require("node:child_process");
const path = require("node:path");
const http = require("node:http");

const PORT = process.env.NEWS_PORT || "47821";
let serverProcess = null;

function waitForServer(url, attempts = 60) {
  return new Promise((resolve, reject) => {
    const tryOnce = (left) => {
      const req = http.get(url, (res) => {
        res.resume();
        resolve();
      });
      req.on("error", () => {
        if (left <= 0) reject(new Error("Сервер приложения не запустился"));
        else setTimeout(() => tryOnce(left - 1), 500);
      });
    };
    tryOnce(attempts);
  });
}

function startStandalone() {
  const serverPath = path.join(process.resourcesPath, "standalone", "server.js");
  serverProcess = spawn(process.execPath, [serverPath], {
    env: {
      ...process.env,
      PORT,
      HOSTNAME: "127.0.0.1",
      NEWS_DATA_DIR: path.join(app.getPath("userData"), "data"),
      NEWS_DESKTOP: "1",
      ELECTRON_RUN_AS_NODE: "1",
    },
    stdio: "inherit",
  });
}

async function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 900,
    minHeight: 640,
    backgroundColor: "#f7f1e8",
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });

  const devUrl = process.env.NEWS_DEV_URL;
  if (devUrl) {
    await waitForServer(devUrl);
    await win.loadURL(devUrl);
    return;
  }

  startStandalone();
  const url = `http://127.0.0.1:${PORT}`;
  await waitForServer(url);
  await win.loadURL(url);
}

app.whenReady().then(createWindow);

app.on("window-all-closed", () => {
  if (serverProcess) serverProcess.kill();
  app.quit();
});
