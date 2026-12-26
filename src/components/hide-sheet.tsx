"use client";

import { useEffect, useState } from "react";
import { wordIdea, type HideIdea, type HideMode } from "@/lib/mute";

/** Asks what exactly to remove. The words shown are the ones that will be matched. */
export function HideSheet({
  title,
  onChoose,
  onClose,
}: {
  title: string;
  onChoose: (mode: HideMode, idea: HideIdea) => void;
  onClose: () => void;
}) {
  const [idea, setIdea] = useState<HideIdea>(() => wordIdea(title));

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/hide-idea", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title }),
    })
      .then((response) => (response.ok ? (response.json() as Promise<HideIdea>) : null))
      .then((data) => {
        if (data && !cancelled) setIdea(data);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [title]);

  return (
    <div className="overlay center">
      <button className="overlay-dim" aria-label="Отмена" onClick={onClose} />
      <div className="preview-card">
        <h2>Что убрать?</h2>
        <p className="muted">{title}</p>
        <button className="hide-option" onClick={() => onChoose("one", idea)}>
          <strong>Только эту новость</strong>
          <span>и её пересказы в других изданиях</span>
        </button>
        <button className="hide-option" onClick={() => onChoose("similar", idea)}>
          <strong>Похожие тоже</strong>
          <span>где встречаются два слова из: {idea.similar.join(", ")}</span>
        </button>
        <button className="hide-option" onClick={() => onChoose("topic", idea)}>
          <strong>Всю тему «{idea.topic}»</strong>
          <span>где есть хотя бы одно слово: {idea.topicWords.join(", ")}</span>
        </button>
      </div>
    </div>
  );
}
