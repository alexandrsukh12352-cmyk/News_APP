"use client";

import { Star } from "lucide-react";
import { sameFilters } from "@/lib/filters";
import { CATEGORIES, CATEGORY_BY_ID, type Category } from "@/lib/taxonomy";
import type { FeedFilters, FilterSet } from "@/lib/types";

/** One row of saved sets and categories; choosing one opens its subcategories below. */
export function TopicBar({
  filters,
  sets,
  onChange,
}: {
  filters: FeedFilters;
  sets: FilterSet[];
  onChange: (next: FeedFilters) => void;
}) {
  const shelf = filters.shelf === "interests" ? "interests" : "news";
  const active = sets.find((set) => sameFilters(set.filters, filters));
  const selected = !active && filters.cats.length === 1 ? filters.cats[0] : "";
  const parts = selected.split(".");
  // "n.war.ukraine" -> ["n.war", "n.war.ukraine"]
  const path = selected ? parts.slice(1).map((_, index) => parts.slice(0, index + 2).join(".")) : [];
  const rows = path.flatMap((id) => {
    const category = CATEGORY_BY_ID.get(id);
    return category?.children?.length ? [category] : [];
  });
  const pick = (id: string) => onChange({ ...filters, cats: id ? [id] : [] });
  const chip = (category: Category, parent: string) => {
    const on = path.includes(category.id);
    return (
      <button
        key={category.id}
        className={on ? "chip active" : "chip"}
        aria-pressed={on}
        onClick={() => pick(filters.cats[0] === category.id ? parent : category.id)}
      >
        {category.label}
      </button>
    );
  };

  return (
    <>
      <div className="quick-row" aria-label="Темы и наборы">
        <button className={!filters.cats.length && !active ? "chip active" : "chip"} onClick={() => pick("")}>
          Всё
        </button>
        {sets
          .filter((set) => (set.filters.shelf === "interests" ? "interests" : "news") === shelf)
          .map((set) => (
            <button
              key={set.id}
              className={active?.id === set.id ? "chip active set-chip" : "chip set-chip"}
              onClick={() => onChange(set.filters)}
            >
              <Star size={13} /> {set.name}
            </button>
          ))}
        {CATEGORIES[shelf].map((category) => chip(category, ""))}
      </div>
      {rows.map((category) => (
        <div key={category.id} className="quick-row sub-row" aria-label={category.label}>
          {category.children?.map((child) => chip(child, category.id))}
        </div>
      ))}
    </>
  );
}
