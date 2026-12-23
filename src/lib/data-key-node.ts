import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { freshDataKey } from "./secret";

function keyPath(): string {
  if (process.env.NEWS_DATA_DIR) return `${process.env.NEWS_DATA_DIR}.key`;
  return path.join(/*turbopackIgnore: true*/ process.cwd(), ".pglite.key");
}

export async function readOrCreateFileKey(): Promise<string> {
  const file = keyPath();
  try {
    const stored = (await readFile(/*turbopackIgnore: true*/ file, "utf8")).trim();
    if (stored) return stored;
  } catch {
    // The key file is created on first use.
  }
  const created = freshDataKey();
  await mkdir(/*turbopackIgnore: true*/ path.dirname(file), { recursive: true });
  await writeFile(/*turbopackIgnore: true*/ file, created, { mode: 0o600 });
  return created;
}
