"use client";

import { useEffect, useRef } from "react";
import { Capacitor } from "@capacitor/core";
import { App } from "@capacitor/app";

/** What "back" closes, newest last. */
const stack: { close: () => void }[] = [];

function goBack(): boolean {
  const top = stack.at(-1);
  if (!top) return false;
  top.close();
  return true;
}

/** While active, the Android back swipe (and Escape on a computer) closes this instead of leaving the app. */
export function useBack(active: boolean, close: () => void) {
  const latest = useRef(close);
  useEffect(() => {
    latest.current = close;
  });
  useEffect(() => {
    if (!active) return;
    const entry = { close: () => latest.current() };
    stack.push(entry);
    return () => {
      stack.splice(stack.indexOf(entry), 1);
    };
  }, [active]);
}

/** Call once, at the root of the app. */
export function useBackGesture() {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") goBack();
    };
    window.addEventListener("keydown", onKey);
    if (!Capacitor.isNativePlatform()) return () => window.removeEventListener("keydown", onKey);
    const listener = App.addListener("backButton", () => {
      // Nothing left to close: leave the app running in the background.
      if (!goBack()) void App.minimizeApp();
    });
    return () => {
      window.removeEventListener("keydown", onKey);
      void listener.then((handle) => handle.remove());
    };
  }, []);
}
