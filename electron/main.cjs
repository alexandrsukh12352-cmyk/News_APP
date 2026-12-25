const { app, BrowserWindow, Menu, ipcMain, shell } = require("electron");
const { spawn } = require("node:child_process");
const path = require("node:path");
const http = require("node:http");
const { startUpdateChecks } = require("./updater.cjs");

const PORT = process.env.NEWS_PORT || "47821";
let serverProcess = null;
let mainWindow = null;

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

function localAppUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost";
  } catch {
    return false;
  }
}

async function createWindow() {
  Menu.setApplicationMenu(null);
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 900,
    minHeight: 640,
    backgroundColor: "#edf0f3",
    title: "Сводка",
    frame: false,
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.once("ready-to-show", () => mainWindow?.show());

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });

  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (localAppUrl(url)) return;
    event.preventDefault();
    void shell.openExternal(url);
  });

  const devUrl = process.env.NEWS_DEV_URL;
  if (devUrl) {
    await waitForServer(devUrl);
    await mainWindow.loadURL(devUrl);
  } else {
    startStandalone();
    const url = `http://127.0.0.1:${PORT}`;
    await waitForServer(url);
    await mainWindow.loadURL(url);
  }

  startUpdateChecks((message) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("update-status", message);
    }
  });
}

ipcMain.on("window-minimize", () => mainWindow?.minimize());
ipcMain.on("window-maximize", () => {
  if (!mainWindow) return;
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  else mainWindow.maximize();
});
ipcMain.on("window-close", () => mainWindow?.close());

app.setName("Сводка");
app.whenReady().then(createWindow);

app.on("window-all-closed", () => {
  if (serverProcess) serverProcess.kill();
  app.quit();
});
