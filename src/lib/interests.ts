import type { InterestId, InterestSub } from "./types";

const LETTER = /[a-zа-яё0-9]/i;

function hasMark(hay: string, word: string, exact = false) {
  let from = 0;
  while (from <= hay.length) {
    const index = hay.indexOf(word, from);
    if (index < 0) return false;
    const before = index === 0 ? " " : hay[index - 1];
    const after = hay[index + word.length] || " ";
    if (!LETTER.test(before) && (!exact || !LETTER.test(after))) return true;
    from = index + 1;
  }
  return false;
}

function hits(hay: string, words: string[], exact: string[] = []) {
  return (
    words.some((word) => {
      if (word === "искусств" && hay.includes("искусствен")) {
        const cleaned = hay.replaceAll("искусствен", " ");
        return hasMark(cleaned, word);
      }
      return hasMark(hay, word);
    }) || exact.some((word) => hasMark(hay, word, true))
  );
}

const RULES: {
  id: InterestId;
  words: string[];
  exact?: string[];
  subs: { id: InterestSub; words: string[]; exact?: string[] }[];
}[] = [
  {
    id: "music",
    words: [
      "музык",
      "альбом",
      "концерт",
      "гитар",
      "панк",
      "гранж",
      "музыкальн групп",
      "рок-групп",
      "рок групп",
      "album",
      "punk",
      "grunge",
      "concert",
      "guitar",
      "singer",
      "playlist",
      "indie rock",
    ],
    exact: ["рок", "рока", "роке", "band", "bands"],
    subs: [
      {
        id: "underground",
        words: ["андерграунд", "андеграунд", "панк", "гранж", "indie rock", "punk", "grunge", "постпанк", "post-punk", "diy music"],
      },
      {
        id: "trends",
        words: ["чарт", "тренд", "популярн", "жанр", "направлен", "chart", "trend", "genre", "streaming", "billboard"],
      },
    ],
  },
  {
    id: "books",
    words: [
      "книг",
      "писател",
      "поэт",
      "литератур",
      "издательств",
      "выставк",
      "художник",
      "искусств",
      "буковски",
      "паланик",
      "томпсон",
      "book",
      "novel",
      "writer",
      "poet",
      "literature",
      "exhibition",
      "artist",
      "museum",
      "bukowski",
      "palahniuk",
    ],
    exact: ["роман", "романа", "романе", "романом", "романы"],
    subs: [
      {
        id: "reading",
        words: ["книг", "писател", "поэт", "литератур", "издательств", "буковски", "паланик", "book", "novel", "writer", "literature"],
        exact: ["роман", "романа", "романе", "романом", "романы"],
      },
      {
        id: "art",
        words: ["выставк", "художник", "искусств", "музей", "галере", "живопис", "exhibition", "artist", "museum", "gallery", "painting"],
      },
    ],
  },
  {
    id: "series",
    words: [
      "сериал",
      "эпизод",
      "трейлер",
      "сезона",
      "сезоне",
      "чёрное зеркало",
      "черное зеркало",
      "тьма",
      "разделение",
      "tv series",
      "black mirror",
      "dark netflix",
      "severance",
      "netflix",
      "hbo",
    ],
    subs: [
      {
        id: "shows",
        words: ["сериал", "эпизод", "трейлер", "сезона", "сезоне", "tv series", "netflix", "hbo"],
      },
    ],
  },
  {
    id: "thought",
    words: [
      "справедлив",
      "этик",
      "морал",
      "порок",
      "эволюц",
      "ethic",
      "moral",
      "evolution",
      "consciousness",
    ],
    subs: [
      { id: "justice", words: ["справедлив", "правосуд", "равенств", "justice", "fairness", "inequality"] },
      { id: "vices", words: ["порок", "завист", "жадност", "лицемер", "vice", "greed", "envy"] },
      { id: "evolution", words: ["эволюц", "естественн отбор", "происхожден", "evolution", "natural selection"] },
    ],
  },
  {
    id: "person",
    words: [
      "мозг",
      "нейрон",
      "психик",
      "личност",
      "биолог",
      "клетк",
      "генетик",
      "общен",
      "межличност",
      "brain",
      "neuron",
      "memory",
      "personality",
      "biology",
      "society",
    ],
    exact: ["cell", "cells", "gene", "genes"],
    subs: [
      { id: "biology", words: ["биолог", "клетк", "генетик", "организм", "метабол", "biology", "organism"], exact: ["cell", "cells", "gene", "genes"] },
      { id: "brain", words: ["мозг", "нейрон", "вниман", "brain", "neuron", "memory", "память мозга", "рабочая память"] },
      { id: "personality", words: ["личност", "характер", "выбор", "ответствен", "personality", "character", "identity"] },
      { id: "society", words: ["общен", "межличност", "довер", "society", "trust"], exact: ["общество", "общества", "обществе", "обществом"] },
    ],
  },
  {
    id: "study",
    words: ["английск", "english language", "grammar", "vocabulary"],
    subs: [{ id: "english", words: ["английск", "english language", "grammar", "vocabulary"] }],
  },
  {
    id: "data",
    words: [
      "нейросет", "искусственный интеллект", "искусственного интеллекта", "искусственным интеллектом",
      "машинное обучение", "машинного обучения", "языковая модель", "языковой модели", "языковых моделей",
      "chatgpt", "openai", "anthropic", "deepseek", "artificial intelligence", "machine learning",
      "sql", "баз данных", "базы данных", "анализ данных", "анализа данных", "статистик", "вероятност",
      "database", "dataset", "statistic", "probability",
    ],
    exact: ["ии", "ai", "llm", "gpt"],
    subs: [
      {
        id: "ai",
        words: [
          "нейросет", "искусственный интеллект", "искусственного интеллекта", "искусственным интеллектом",
          "машинное обучение", "машинного обучения", "языковая модель", "языковой модели", "языковых моделей",
          "chatgpt", "openai", "anthropic", "deepseek", "artificial intelligence", "machine learning",
        ],
        exact: ["ии", "ai", "llm", "gpt"],
      },
      { id: "sql", words: ["sql", "баз данных", "базы данных", "postgres", "database"] },
      { id: "stats", words: ["статистик", "вероятност", "выборк", "statistic", "probability"] },
    ],
  },
  {
    id: "philosophy",
    words: [
      "философ",
      "метафиз",
      "онтолог",
      "экзистенц",
      "стоиц",
      "philosophy",
      "philosopher",
      "existential",
      "stoic",
    ],
    subs: [],
  },
  {
    id: "past",
    words: [
      "история",
      "истории",
      "историк",
      "бытов",
      "повседнев",
      "как жили",
      "археолог",
      "средневек",
      "history",
      "everyday life",
      "daily life",
      "archaeolog",
      "medieval",
      "century",
    ],
    exact: ["быт", "быта", "быту", "бытом", "быте"],
    subs: [
      {
        id: "daily",
        words: ["бытов", "повседнев", "как жили", "одежд", "everyday life", "daily life", "household"],
        exact: ["быт", "быта", "быту", "бытом", "быте", "еда", "еды", "еде", "еду", "едой"],
      },
      { id: "homeland", words: ["росси", "русск", "ссср", "российск", "russia", "russian", "soviet"] },
    ],
  },
];

export const INTERESTS: { id: InterestId; label: string; subs: { id: InterestSub; label: string }[] }[] = [
  {
    id: "music",
    label: "Музыка",
    subs: [
      { id: "underground", label: "Андеграунд" },
      { id: "trends", label: "Тренды" },
    ],
  },
  {
    id: "data",
    label: "ИИ и данные",
    subs: [
      { id: "ai", label: "ИИ" },
      { id: "sql", label: "SQL" },
      { id: "stats", label: "Статистика и вероятности" },
    ],
  },
  {
    id: "books",
    label: "Книги и искусство",
    subs: [
      { id: "reading", label: "Книги" },
      { id: "art", label: "Искусство" },
    ],
  },
  { id: "series", label: "Сериалы", subs: [{ id: "shows", label: "Сериалы" }] },
  {
    id: "thought",
    label: "Мысль",
    subs: [
      { id: "justice", label: "Справедливость" },
      { id: "vices", label: "Пороки" },
      { id: "evolution", label: "Эволюция" },
    ],
  },
  {
    id: "person",
    label: "Человек",
    subs: [
      { id: "biology", label: "Биология" },
      { id: "brain", label: "Мозг" },
      { id: "personality", label: "Личность" },
      { id: "society", label: "Общество" },
    ],
  },
  { id: "study", label: "Учёба", subs: [{ id: "english", label: "Английский" }] },
  { id: "humor", label: "Юмор", subs: [] },
  { id: "philosophy", label: "Философия", subs: [] },
  {
    id: "past",
    label: "Прошлое",
    subs: [
      { id: "daily", label: "Быт" },
      { id: "homeland", label: "История страны" },
    ],
  },
];

export const INTEREST_LABELS: Record<InterestId, string> = Object.fromEntries(
  INTERESTS.map((item) => [item.id, item.label]),
) as Record<InterestId, string>;

export function classifyInterests(
  text: string,
  hints: InterestId[] = [],
  subHints: InterestSub[] = [],
): { interests: InterestId[]; subs: InterestSub[] } {
  // Satire stays in its own section: a joke about AI is not AI news.
  if (hints.includes("humor")) return { interests: ["humor"], subs: [] };
  const hay = ` ${text.toLowerCase()} `;
  const interests = new Set<InterestId>(hints);
  const subs = new Set<InterestSub>(subHints);
  for (const rule of RULES) {
    const matched = hits(hay, rule.words, rule.exact);
    if (matched) interests.add(rule.id);
    if (!matched && !hints.includes(rule.id)) continue;
    for (const sub of rule.subs) {
      if (hits(hay, sub.words, sub.exact)) subs.add(sub.id);
    }
  }
  return { interests: [...interests], subs: [...subs] };
}
