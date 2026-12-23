const { spawn } = require("node:child_process");

const next = spawn("npx", ["next", "dev", "-H", "127.0.0.1", "-p", "47821"], {
  stdio: "inherit",
  shell: true,
});

const electron = spawn("npx", ["electron", "."], {
  stdio: "inherit",
  shell: true,
  env: { ...process.env, NEWS_DEV_URL: "http://127.0.0.1:47821" },
});

function stop() {
  next.kill();
  electron.kill();
}

process.on("SIGINT", stop);
process.on("SIGTERM", stop);
