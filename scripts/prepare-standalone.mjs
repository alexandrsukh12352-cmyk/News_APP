import { cp, lstat, mkdir, readdir, readlink, rm } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(".next/standalone");

async function materialize(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    const stat = await lstat(full);
    if (stat.isSymbolicLink()) {
      const target = path.resolve(dir, await readlink(full));
      await rm(full, { recursive: true, force: true });
      await cp(target, full, { recursive: true, dereference: true });
      continue;
    }
    if (stat.isDirectory()) await materialize(full);
  }
}

await mkdir(root, { recursive: true });
await materialize(root);
console.log("standalone links copied");
