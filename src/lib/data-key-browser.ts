import { freshDataKey } from "./secret";

const STORAGE_KEY = "svodka-data-key";

export async function readOrCreateFileKey(): Promise<string> {
  const stored = window.localStorage.getItem(STORAGE_KEY)?.trim() || "";
  if (stored) return stored;
  const created = freshDataKey();
  window.localStorage.setItem(STORAGE_KEY, created);
  return created;
}
