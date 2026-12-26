"use client";

import { useCallback, useEffect, useState } from "react";
import { X } from "lucide-react";
import { plural, type TodayItem } from "@/lib/today";
import { useBack } from "@/lib/use-back";

/** "Read today": a short list that ends, shown as one strip above the news. */
export function TodayStrip({ version, onOpen }: { version: string; onOpen: (item: TodayItem) => Promise<void> }) {
  const [items, setItems] = useState<TodayItem[]>([]);
  const [open, setOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/today");
      const data = (await response.json()) as { items?: TodayItem[] };
      if (response.ok) setItems(data.items || []);
    } catch {
      // The strip is an extra: the feed below works without it.
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load, version]);

  useBack(open, () => setOpen(false));

  if (!items.length) return null;
  const read = items.filter((item) => item.card.viewed).length;
  const left = items.length - read;
  return (
    <>
      <button className="today-strip" onClick={() => setOpen(true)}>
        <strong>{left ? `Прочитать сегодня: ${items.length}` : "Сегодня всё прочитано"}</strong>
        {left ? (
          <span>
            прочитано {read} из {items.length}, около {Math.ceil(left * 1.2)} {plural(Math.ceil(left * 1.2), "минуты", "минут", "минут")}
          </span>
        ) : null}
        <span className="today-bar" aria-hidden="true">
          {items.map((item) => (
            <i key={item.card.id} className={item.card.viewed ? "read" : ""} />
          ))}
        </span>
      </button>
      {open ? (
        <div className="overlay">
          <button className="overlay-dim" aria-label="Закрыть подборку" onClick={() => setOpen(false)} />
          <aside className="filter-panel">
            <div className="filter-head">
              <h2>Сегодня</h2>
              <button className="icon-btn" aria-label="Закрыть" onClick={() => setOpen(false)}>
                <X size={20} />
              </button>
            </div>
            <ol className="today-list">
              {items.map((item, index) => (
                <li key={item.card.id}>
                  <button
                    className={item.card.viewed ? "today-item read" : "today-item"}
                    onClick={() => void onOpen(item).then(load)}
                  >
                    <b>{item.card.viewed ? "прочитано" : `${index + 1} из ${items.length}`}</b>
                    <strong>{item.card.title}</strong>
                    <span>{item.reason}</span>
                  </button>
                </li>
              ))}
            </ol>
          </aside>
        </div>
      ) : null}
    </>
  );
}
