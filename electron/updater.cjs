const { app } = require("electron");
const { spawn } = require("node:child_process");
const { createWriteStream } = require("node:fs");
const { mkdir, stat } = require("node:fs/promises");
const path = require("node:path");
const { Readable } = require("node:stream");
const { pipeline } = require("node:stream/promises");

const REPO = "alexandrsukh12352-cmyk/News_APP";
function allowedHost(hostname) {
  return hostname === "github.com" || hostname.endsWith(".githubusercontent.com");
}

function versionParts(value) {
  return String(value || "")
    .replace(/^v/i, "")
    .split(".")
    .map((part) => Number.parseInt(part, 10) || 0);
}

function isNewer(latest, current) {
  const left = versionParts(latest);
  const right = versionParts(current);
  for (let index = 0; index < 3; index += 1) {
    if ((left[index] || 0) > (right[index] || 0)) return true;
    if ((left[index] || 0) < (right[index] || 0)) return false;
  }
  return false;
}

function allowedDownload(raw) {
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && allowedHost(url.hostname);
  } catch {
    return false;
  }
}

async function latestRelease() {
  const response = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
    headers: {
      Accept: "application/vnd.github+json",
      "User-Agent": "Svodka-Desktop",
    },
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("Не удалось проверить обновление");
  return response.json();
}

function windowsAsset(release) {
  const assets = Array.isArray(release?.assets) ? release.assets : [];
  return assets.find((asset) => String(asset.name || "").toLowerCase().endsWith(".exe")) || null;
}

async function downloadExe(url, destination) {
  if (!allowedDownload(url)) throw new Error("Адрес обновления отклонён");
  const response = await fetch(url, {
    headers: { "User-Agent": "Svodka-Desktop", Accept: "application/octet-stream" },
    redirect: "follow",
  });
  if (!response.ok || !response.body) throw new Error("Не удалось скачать обновление");
  const finalUrl = response.url || url;
  if (!allowedDownload(finalUrl)) throw new Error("Адрес обновления отклонён");
  await pipeline(Readable.fromWeb(response.body), createWriteStream(destination));
  const info = await stat(destination);
  if (info.size < 1_000_000) throw new Error("Файл обновления слишком маленький");
}

function scheduleReplace(downloaded, target) {
  const script = path.join(app.getPath("temp"), "svodka-update.ps1");
  const quote = (value) => `'${String(value).replace(/'/g, "''")}'`;
  const body = [
    "$ErrorActionPreference = 'Stop'",
    "Start-Sleep -Seconds 2",
    `Copy-Item -LiteralPath ${quote(downloaded)} -Destination ${quote(target)} -Force`,
    `Start-Process -FilePath ${quote(target)}`,
  ].join("\r\n");
  require("node:fs").writeFileSync(script, body, "utf8");
  spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script], {
    detached: true,
    stdio: "ignore",
  }).unref();
}

async function checkForUpdate(notify) {
  if (process.env.NEWS_DEV_URL) return;
  const target = process.env.PORTABLE_EXECUTABLE_FILE;
  if (!target) return;

  const release = await latestRelease();
  if (!release || release.draft || release.prerelease) return;
  const latest = String(release.tag_name || release.name || "");
  if (!isNewer(latest, app.getVersion())) return;
  const asset = windowsAsset(release);
  if (!asset?.browser_download_url) return;

  notify(`Скачиваю обновление ${latest.replace(/^v/i, "")}…`);
  const folder = path.join(app.getPath("temp"), "svodka-update");
  await mkdir(folder, { recursive: true });
  const downloaded = path.join(folder, "Svodka-update.exe");
  await downloadExe(asset.browser_download_url, downloaded);
  notify("Обновление скачано. Программа перезапустится.");
  scheduleReplace(downloaded, target);
  setTimeout(() => app.quit(), 800);
}

function startUpdateChecks(notify) {
  const run = () => {
    void checkForUpdate(notify).catch(() => {
      notify("");
    });
  };
  setTimeout(run, 4000);
  return setInterval(run, 6 * 60 * 60 * 1000);
}

module.exports = { startUpdateChecks };
