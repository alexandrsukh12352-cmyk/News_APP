"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import type { Category } from "@/lib/taxonomy";

/** A tree of categories with counts; any number can be chosen. */
export function CategoryTree({
  categories,
  counts,
  selected,
  onToggle,
  hideEmpty = false,
}: {
  categories: Category[];
  counts: Record<string, number>;
  selected: string[];
  onToggle: (id: string) => void;
  /** Leave out branches with nothing in them, unless chosen. */
  hideEmpty?: boolean;
}) {
  // Branches with a choice inside start open.
  const [open, setOpen] = useState<string[]>(() =>
    selected.flatMap((id) => {
      const parts = id.split(".");
      return parts.slice(1).map((_, index) => parts.slice(0, index + 1).join("."));
    }),
  );

  const visible = (list: Category[]) =>
    hideEmpty ? list.filter((item) => counts[item.id] || selected.includes(item.id)) : list;

  const branch = (category: Category) => {
    const on = selected.includes(category.id);
    const expanded = open.includes(category.id);
    return (
      <li key={category.id}>
        <div className={on ? "branch on" : "branch"}>
          <button className="branch-pick" aria-pressed={on} onClick={() => onToggle(category.id)}>
            <span>{category.label}</span>
            <i>{counts[category.id] || 0}</i>
          </button>
          {visible(category.children || []).length ? (
            <button
              className="branch-open"
              aria-expanded={expanded}
              aria-label={`Подкатегории: ${category.label}`}
              onClick={() =>
                setOpen((current) =>
                  expanded ? current.filter((id) => id !== category.id) : [...current, category.id],
                )
              }
            >
              {expanded ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
            </button>
          ) : null}
        </div>
        {expanded && category.children ? <ul>{visible(category.children).map(branch)}</ul> : null}
      </li>
    );
  };

  return <ul className="tree">{visible(categories).map(branch)}</ul>;
}
