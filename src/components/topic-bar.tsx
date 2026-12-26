"use client";

import { Star } from "lucide-react";
import { sameFilters, toggleCategory } from "@/lib/filters";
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
  const cats = active ? [] : filters.cats;
  // Subcategory rows follow the latest choice; earlier ones stay chosen.
  const parts = cats.at(-1)?.split(".") || [];
  // "n.war.ukraine" -> ["n.war", "n.war.ukraine"]
  const path = parts.slice(1).map((_, index) => parts.slice(0, index + 2).join("."));
  const rows = path.flatMap((id) => {
    const category = CATEGORY_BY_ID.get(id);
    return category?.children?.length ? [category] : [];
  });
  const chip = (category: Category) => {
    const on = cats.includes(category.id);
    const inside = !on && cats.some((id) => id.startsWith(`${category.id}.`));
    return (
      <button
        key={category.id}
        className={on ? "chip active" : inside ? "chip partly" : "chip"}
        aria-pressed={on}
        onClick={() => onChange({ ...filters, cats: toggleCategory(cats, category.id) })}
      >
        {category.label}
      </button>
    );
  };

  return (
    <>
      <div className="quick-row" aria-label="Темы и наборы">
        <button className={!filters.cats.length && !active ? "chip active" : "chip"} onClick={() => onChange({ ...filters, cats: [] })}>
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
        {CATEGORIES[shelf].map(chip)}
      </div>
      {rows.map((category) => (
        <div key={category.id} className="quick-row sub-row" aria-label={category.label}>
          {category.children?.map(chip)}
        </div>
      ))}
    </>
  );
}
