import { tokens } from "./text";

/** How far the reader wants a hidden story to reach. */
export type HideMode = "one" | "similar" | "topic";

export type HiddenStory = {
  id: string;
  title: string;
  mode: HideMode;
  /** Stems that mark similar stories or the whole topic. */
  keys: string[];
  /** The same words as the reader saw them. */
  words?: string[];
  /** Name of the topic, shown in settings. */
  topic?: string;
};

export type HideIdea = { topic: string; similar: string[]; topicWords: string[] };

const STOP = new Set(
  (
    "после который которые также этого будет может более через своих новости сообщил сообщили заявил заявила " +
    "рассказал рассказали назвал назвали ученые учёные ученых исследователи исследование новый новая новые нового " +
    "первый первая первые почему россии россия российский москве москва президент сегодня вчера года году лет " +
    "обновил максимум предупредило предупредили назвал тасс интерфакс коммерсант ведомости about after their which would could scientists researchers says said first years people"
  )
    .split(" ")
    .map(stem),
);

export function stem(word: string): string {
  return word.toLowerCase().replace(/ё/g, "е").slice(0, 6);
}

/** Readable words of a headline that say what it is about. */
export function keyWords(title: string): string[] {
  const found = new Map<string, string>();
  for (const word of tokens(title)) {
    const key = stem(word);
    if (word.length >= 4 && !/^\d+$/.test(word) && !STOP.has(key) && !found.has(key)) found.set(key, word);
  }
  return [...found.values()];
}

/** Offline guess, used without an API key or when the model does not answer. */
export function wordIdea(title: string): HideIdea {
  const words = keyWords(title);
  return { topic: words.slice(0, 2).join(", "), similar: words.slice(0, 6), topicWords: words.slice(0, 3) };
}

export function buildStory(id: string, title: string, mode: HideMode, idea: HideIdea = wordIdea(title)): HiddenStory {
  const words = mode === "similar" ? idea.similar : mode === "topic" ? idea.topicWords : [];
  const single = words.flatMap((word) => word.split(/\s+/)).filter((word) => word.length >= 3);
  const keys = [...new Set(single.map(stem))];
  return { id, title, mode, keys, words: single, ...(mode === "topic" && idea.topic ? { topic: idea.topic } : {}) };
}

/**
 * A retelling of a hidden story (at least 3 shared words and half of the headline) is always muted.
 * "similar" needs two of its keys in a headline, "topic" needs one. Nothing is learned beyond this list,
 * so restoring a story removes all of its influence.
 */
export function isMuted(title: string, hidden: HiddenStory[]): boolean {
  if (!hidden.length) return false;
  const words = [...new Set(tokens(title).map(stem))];
  const own = keyWords(title).map(stem);
  return hidden.some((story) => {
    const other = new Set(keyWords(story.title).map(stem));
    const shared = own.filter((key) => other.has(key)).length;
    if (shared >= 3 && shared / Math.min(own.length, other.size) >= 0.5) return true;
    if (!story.keys.length) return false;
    const hits = story.keys.filter((key) => words.some((word) => word.startsWith(key))).length;
    return hits >= (story.mode === "topic" ? 1 : Math.min(2, story.keys.length));
  });
}
