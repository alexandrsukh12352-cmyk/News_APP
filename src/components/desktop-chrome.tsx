"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

type DesktopApi = {
  minimize: () => void;
  maximize: () => void;
  close: () => void;
  onUpdate: (callback: (message: string) => void) => (() => void) | void;
};

function desktopApi(): DesktopApi | null {
  if (typeof window === "undefined") return null;
  return (window as Window & { svodkaDesktop?: DesktopApi }).svodkaDesktop ?? null;
}

function subscribeDesktop() {
  return () => undefined;
}

function desktopPresent() {
  return desktopApi() !== null;
}

function desktopAbsent() {
  return false;
}

export function DesktopChrome() {
  const desktop = useSyncExternalStore(subscribeDesktop, desktopPresent, desktopAbsent);
  const [update, setUpdate] = useState("");

  useEffect(() => {
    const api = desktopApi();
    if (!api) return;
    return api.onUpdate(setUpdate) ?? undefined;
  }, []);

  if (!desktop) return null;

  return (
    <>
      <div className="desktop-titlebar">
        <strong>Сводка</strong>
        <div className="desktop-window-buttons">
          <button type="button" aria-label="Свернуть" onClick={() => desktopApi()?.minimize()}>
            –
          </button>
          <button type="button" aria-label="Развернуть" onClick={() => desktopApi()?.maximize()}>
            □
          </button>
          <button type="button" className="close" aria-label="Закрыть" onClick={() => desktopApi()?.close()}>
            ×
          </button>
        </div>
      </div>
      {update ? <p className="desktop-update">{update}</p> : null}
    </>
  );
}
