import { IdbFs, PGlite } from "@electric-sql/pglite";
import { SCHEMA_SQL } from "./schema";

const SAVE_DELAY_MS = 700;

const cache = globalThis as unknown as {
  dbBrowser?: Promise<PGlite>;
  dbSave?: () => Promise<void>;
};

/** For what the owner just did by hand: returns once it is on the phone's storage. */
export async function flush() {
  await cache.dbSave?.();
}

/**
 * PGlite writes the whole database to the phone's storage after every query, even a select,
 * and the app waits for it: saving one setting took half a minute.
 * Here queries return at once and one save collects the changes, run while no query touches the files.
 */
class DelayedIdbFs extends IdbFs {
  private timer: ReturnType<typeof setTimeout> | undefined;

  override async syncToFs() {
    this.timer ??= setTimeout(() => void this.saveNow(), SAVE_DELAY_MS);
  }

  async saveNow() {
    clearTimeout(this.timer);
    this.timer = undefined;
    try {
      await this.pg?.runExclusive(() => super.syncToFs());
    } catch {
      // The next query schedules another save.
    }
  }
}

export async function sql<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  cache.dbBrowser ??= startBrowser().catch((error: unknown) => {
    cache.dbBrowser = undefined;
    throw error;
  });
  return (await (await cache.dbBrowser).query<T>(text, params)).rows;
}

async function startBrowser(): Promise<PGlite> {
  // The same name "idb://svodka" used, so an installed app keeps its data.
  const storage = new DelayedIdbFs("svodka");
  cache.dbSave = () => storage.saveNow();
  const db = new PGlite({ fs: storage });
  await db.exec(SCHEMA_SQL);
  // Android may close an app in the background without warning.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") void flush();
  });
  return db;
}
