"use client";

import { useEffect } from "react";

export function PwaRegister() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const desktop = Boolean((window as Window & { svodkaDesktop?: unknown }).svodkaDesktop);
    if (desktop) {
      void navigator.serviceWorker.getRegistrations().then((registrations) => {
        for (const registration of registrations) void registration.unregister();
      });
      return;
    }
    void navigator.serviceWorker.register("/sw.js");
  }, []);
  return null;
}
