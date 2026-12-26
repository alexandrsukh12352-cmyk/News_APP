"use client";

import { useEffect, useState } from "react";
import { ChevronDown, ChevronRight, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  COUNTRIES,
  EMPTY_FILTERS,
  RECENCY,
  activeFilters,
  defaultRecency,
  feedParams,
  filterProfile,
  sourcesForFilter,
  toggleCategory,
} from "@/lib/filters";
import { CATEGORIES, type Category } from "@/lib/taxonomy";
import type { FeedFilters, FilterSet, SourceDef } from "@/lib/types";

function toggle<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

/** Every choice shows how many stories it has, and the button says how many will be shown. */
export function FilterSheet({
  initial,
  sources,
  sets,
  onSets,
  onApply,
  onClose,
}: {
  initial: FeedFilters;
  sources: SourceDef[];
  sets: FilterSet[];
  onSets: (sets: FilterSet[]) => void;
  onApply: (filters: FeedFilters) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [total, setTotal] = useState<number | null>(null);
  const [open, setOpen] = useState<string[]>(() =>
    initial.cats.flatMap((id) => {
      const parts = id.split(".");
      return parts.slice(1, -1).map((_, index) => parts.slice(0, index + 2).join("."));
    }),
  );
  const [name, setName] = useState("");
  const [showSources, setShowSources] = useState(false);
  const [error, setError] = useState("");
  const profile = filterProfile(draft);
  const query = feedParams(draft).toString();

  useEffect(() => {
    let cancelled = false;
    void fetch(`/api/feed?${query}&limit=1`)
      .then((response) => (response.ok ? (response.json() as Promise<{ totalCards?: number; facets?: Record<string, number> }>) : null))
      .then((data) => {
        if (!data || cancelled) return;
        setCounts(data.facets || {});
        setTotal(data.totalCards ?? null);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [query]);

  async function sendSet(body: { name?: string; filters?: FeedFilters; remove?: string }) {
    setError("");
    try {
      const response = await fetch("/api/sets", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await response.json()) as { sets?: FilterSet[]; error?: string };
      if (!response.ok || !data.sets) throw new Error(data.error || "Набор не сохранился");
      onSets(data.sets);
      return true;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Набор не сохранился");
      return false;
    }
  }

  const branch = (category: Category) => {
    const count = counts[category.id] || 0;
    const on = draft.cats.includes(category.id);
    const expanded = open.includes(category.id);
    return (
      <li key={category.id}>
        <div className={on ? "branch on" : "branch"}>
          <button
            className="branch-pick"
            aria-pressed={on}
            onClick={() => setDraft((current) => ({ ...current, cats: toggleCategory(current.cats, category.id) }))}
          >
            <span>{category.label}</span>
            <i>{count}</i>
          </button>
          {category.children ? (
            <button
              className="branch-open"
              aria-expanded={expanded}
              aria-label={`Подкатегории: ${category.label}`}
              onClick={() => setOpen((current) => toggle(current, category.id))}
            >
              {expanded ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
            </button>
          ) : null}
        </div>
        {category.children && expanded ? <ul>{category.children.map(branch)}</ul> : null}
      </li>
    );
  };

  const shelfSources = sourcesForFilter(sources, draft);
  const switches = [
    { show: profile.unread, key: "unreadOnly" as const, label: "Только непросмотренные" },
    { show: profile.multi, key: "multiOnly" as const, label: "Только новости из нескольких изданий" },
    { show: profile.attention, key: "attentionOnly" as const, label: "Только «Обратите внимание»" },
  ];

  return (
    <div className="overlay">
      <button className="overlay-dim" aria-label="Закрыть фильтр" onClick={onClose} />
      <aside className="filter-panel sheet-panel">
        <div className="filter-head">
          <h2>Фильтр</h2>
          {activeFilters(draft, sources).length || draft.cats.length ? (
            <button
              className="text-btn"
              onClick={() =>
                setDraft({ ...EMPTY_FILTERS, view: draft.view, shelf: draft.shelf, recency: defaultRecency({ ...draft, lane: "main" }) })
              }
            >
              Сбросить
            </button>
          ) : null}
        </div>
        <div className="filter-scroll">
          {profile.feed ? (
            <section>
              <h3>Мои наборы</h3>
              <div className="chip-row">
                {sets.map((set) => (
                  <span key={set.id} className="chip set-chip">
                    <button onClick={() => onApply(set.filters)}>{set.name}</button>
                    <button aria-label={`Удалить набор ${set.name}`} onClick={() => void sendSet({ remove: set.id })}>
                      <X size={14} />
                    </button>
                  </span>
                ))}
                {!sets.length ? <p className="muted">Выберите нужное ниже и сохраните под своим именем.</p> : null}
              </div>
              <form
                className="set-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  void sendSet({ name, filters: draft }).then((ok) => ok && setName(""));
                }}
              >
                <Input value={name} onChange={(event) => setName(event.target.value)} placeholder="Название набора" maxLength={30} />
                <Button type="submit" variant="outline" disabled={!name.trim()}>
                  Сохранить
                </Button>
              </form>
              {error ? <p className="error">{error}</p> : null}
            </section>
          ) : null}
          {profile.recency ? (
            <section>
              <h3>Когда</h3>
              <div className="chip-row">
                {RECENCY.map((item) => (
                  <button
                    key={item.id}
                    className={draft.recency === item.id ? "chip active" : "chip"}
                    onClick={() => setDraft((current) => ({ ...current, recency: item.id }))}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              {draft.recency === "custom" ? (
                <div className="date-row">
                  <Input
                    type="datetime-local"
                    value={draft.customFrom || ""}
                    onChange={(event) => setDraft((current) => ({ ...current, customFrom: event.target.value }))}
                  />
                  <Input
                    type="datetime-local"
                    value={draft.customTo || ""}
                    onChange={(event) => setDraft((current) => ({ ...current, customTo: event.target.value }))}
                  />
                </div>
              ) : null}
            </section>
          ) : null}
          {profile.feed ? (
            <section>
              <h3>О чём</h3>
              <ul className="tree">{CATEGORIES[draft.shelf === "interests" ? "interests" : "news"].map(branch)}</ul>
              <label className="check-row">
                <Switch
                  checked={draft.lane === "platforms"}
                  onCheckedChange={(checked) =>
                    setDraft((current) => {
                      const next = { ...current, lane: checked ? ("platforms" as const) : ("main" as const), sources: [] };
                      return { ...next, recency: checked && current.recency === "today" ? "week" : current.recency };
                    })
                  }
                />
                Площадки (статьи Дзена)
              </label>
            </section>
          ) : null}
          {profile.countries ? (
            <section>
              <h3>Страна</h3>
              <div className="chip-row">
                {COUNTRIES.map((item) => (
                  <button
                    key={item.id}
                    className={draft.countries.includes(item.id) ? "chip active" : "chip"}
                    onClick={() => setDraft((current) => ({ ...current, countries: toggle(current.countries, item.id) }))}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </section>
          ) : null}
          {profile.watchKind ? (
            <section>
              <h3>Что отслеживать</h3>
              <div className="chip-row">
                {(
                  [
                    ["Все", null],
                    ["Сюжеты", "story"],
                    ["Темы", "topic"],
                  ] as const
                ).map(([label, kind]) => (
                  <button
                    key={label}
                    className={(draft.watchKind || null) === kind ? "chip active" : "chip"}
                    onClick={() => setDraft((current) => ({ ...current, watchKind: kind }))}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </section>
          ) : null}
          {profile.sources ? (
            <section>
              <button className="section-toggle" aria-expanded={showSources} onClick={() => setShowSources((value) => !value)}>
                <span>Источники</span>
                <i>{draft.sources.length ? `выбрано ${draft.sources.length}` : `все ${shelfSources.length}`}</i>
                {showSources ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
              </button>
              {showSources ? (
                <div className="chip-row">
                  {shelfSources.map((source) => (
                    <button
                      key={source.id}
                      className={draft.sources.includes(source.id) ? "chip active" : "chip"}
                      onClick={() => setDraft((current) => ({ ...current, sources: toggle(current.sources, source.id) }))}
                    >
                      {source.name}
                    </button>
                  ))}
                </div>
              ) : null}
            </section>
          ) : null}
          {switches
            .filter((item) => item.show)
            .map((item) => (
              <label key={item.key} className="check-row">
                <Switch
                  checked={draft[item.key]}
                  onCheckedChange={(checked) => setDraft((current) => ({ ...current, [item.key]: Boolean(checked) }))}
                />
                {item.label}
              </label>
            ))}
        </div>
        <div className="filter-actions">
          <Button onClick={() => onApply(draft)}>
            {profile.feed && total !== null ? `Показать: ${total}` : "Показать"}
          </Button>
        </div>
      </aside>
    </div>
  );
}
