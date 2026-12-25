import { tokens } from "./text";

/** One story the reader hid. Everything the feed learns comes from this list. */
export type HiddenStory = {
  id: string;
  title: string;
  /** false after the reader resets learning: the story stays hidden, its words stop counting. */
  learn: boolean;
};

export type MuteModel = {
  stories: Set<string>[];
  /** stem -> in how many hidden stories it appeared */
  counts: Map<string, number>;
  /** stem -> readable word for the settings screen */
  words: Map<string, string>;
};

const STOP = new Set(
  (
    "после который которые также этого будет может более через своих новости сообщил сообщили заявил заявила " +
    "рассказал рассказали назвал назвали ученые учёные ученых исследователи исследование новый новая новые нового " +
    "первый первая первые почему россии россия российский москве москва президент сегодня вчера года году лет " +
    "about after their which would could scientists researchers says said first years people"
  )
    .split(" ")
    .map(stem),
);

function stem(word: string): string {
  return word.replace(/ё/g, "е").slice(0, 6);
}

function stems(title: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const word of tokens(title)) {
    if (word.length < 4 || /^\d+$/.test(word)) continue;
    const key = stem(word);
    if (!STOP.has(key) && !found.has(key)) found.set(key, word);
  }
  return found;
}

export function buildMuteModel(hidden: HiddenStory[]): MuteModel {
  const model: MuteModel = { stories: [], counts: new Map(), words: new Map() };
  for (const story of hidden) {
    if (!story.learn) continue;
    const found = stems(story.title);
    model.stories.push(new Set(found.keys()));
    for (const [key, word] of found) {
      model.counts.set(key, (model.counts.get(key) || 0) + 1);
      if (!model.words.has(key)) model.words.set(key, word);
    }
  }
  return model;
}

/** Share of current headlines that contain each stem: words that are everywhere say nothing about taste. */
export function stemShare(titles: string[]): Map<string, number> {
  const share = new Map<string, number>();
  for (const title of titles) {
    for (const key of stems(title).keys()) share.set(key, (share.get(key) || 0) + 1 / titles.length);
  }
  return share;
}

const TIRED_AFTER = 3;
const VERY_TIRED_AFTER = 5;
const COMMON_SHARE = 0.05;

/**
 * A story is muted for one of two reasons:
 * 1. it retells a single hidden story (at least 3 shared words and half of the headline);
 * 2. its headline is about something hidden again and again (two words hidden 3+ times, or one hidden 5+ times).
 */
export function isMuted(title: string, model: MuteModel, share: Map<string, number> = new Map()): boolean {
  if (!model.stories.length) return false;
  const words = [...stems(title).keys()];
  if (!words.length) return false;
  for (const story of model.stories) {
    const shared = words.filter((key) => story.has(key)).length;
    if (shared >= 3 && shared / Math.min(words.length, story.size) >= 0.5) return true;
  }
  const tired = words
    .filter((key) => (share.get(key) || 0) <= COMMON_SHARE)
    .map((key) => model.counts.get(key) || 0)
    .filter((count) => count >= TIRED_AFTER);
  return tired.length >= 2 || tired.some((count) => count >= VERY_TIRED_AFTER);
}

export function tiredWords(model: MuteModel): string[] {
  return [...model.counts]
    .filter(([, count]) => count >= TIRED_AFTER)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([key]) => model.words.get(key) || key);
}
