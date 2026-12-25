"use client";

import { useEffect, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { App } from "@capacitor/app";
import { findApkUpdate, type AppUpdate } from "@/lib/app-update";

const CHECK_EVERY = 6 * 60 * 60 * 1000;
const LATER_KEY = "svodka-update-later";

/** Android installs an APK only after the owner confirms it, so the app finds the update and hands over the file. */
export function AndroidUpdate() {
  const [update, setUpdate] = useState<AppUpdate | null>(null);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let checkedAt = 0;
    const check = async () => {
      if (Date.now() - checkedAt < CHECK_EVERY) return;
      checkedAt = Date.now();
      try {
        const found = await findApkUpdate((await App.getInfo()).version);
        setUpdate(found && localStorage.getItem(LATER_KEY) !== found.version ? found : null);
      } catch {
        // Without a network the next return to the app checks again.
        checkedAt = 0;
      }
    };
    void check();
    const listener = App.addListener("resume", () => void check());
    return () => void listener.then((handle) => handle.remove());
  }, []);

  if (!update) return null;
  return (
    <div className="app-update" role="status">
      <p>
        <strong>Вышла версия {update.version}</strong>
        Когда файл скачается, откройте его и нажмите «Обновить».
      </p>
      <button
        className="text-btn"
        onClick={() => {
          localStorage.setItem(LATER_KEY, update.version);
          setUpdate(null);
        }}
      >
        Позже
      </button>
      <a href={update.url} target="_blank" rel="noreferrer">
        Скачать
      </a>
    </div>
  );
}
