import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  root: "mobile",
  base: "./",
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: [
      {
        find: "@/lib/sql",
        replacement: path.resolve(__dirname, "src/lib/sql-browser.ts"),
      },
      {
        find: "@/lib/dns-node",
        replacement: path.resolve(__dirname, "src/lib/dns-browser.ts"),
      },
      {
        find: "@/lib/fetch-node",
        replacement: path.resolve(__dirname, "src/lib/fetch-browser.ts"),
      },
      {
        find: "@/lib/data-key-node",
        replacement: path.resolve(__dirname, "src/lib/data-key-browser.ts"),
      },
      { find: "@", replacement: path.resolve(__dirname, "src") },
    ],
  },
  define: {
    "process.env": "{}",
  },
  optimizeDeps: {
    exclude: ["@electric-sql/pglite"],
  },
  build: {
    outDir: "../mobile-dist",
    emptyOutDir: true,
  },
  server: {
    host: "127.0.0.1",
    port: 47822,
  },
});
