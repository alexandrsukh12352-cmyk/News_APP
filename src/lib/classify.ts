import type { Country, ScienceTag, Topic } from "./types";

const LETTER = /[a-zа-яё0-9]/i;

function hasMark(hay: string, word: string, exact: boolean) {
  let from = 0;
  while (from <= hay.length) {
    const index = hay.indexOf(word, from);
    if (index < 0) return false;
    const before = index === 0 ? " " : hay[index - 1];
    const after = hay[index + word.length] || " ";
    const leftOk = !LETTER.test(before);
    const rightOk = !exact || !LETTER.test(after);
    if (leftOk && rightOk) return true;
    from = index + 1;
  }
  return false;
}

/** "=слово" matches the whole word only, anything else matches the start of a word. */
function hasAny(hay: string, words: string[]) {
  return words.some((word) => (word.startsWith("=") ? hasMark(hay, word.slice(1), true) : hasMark(hay, word, false)));
}

const TAG_RULES: {
  tag: ScienceTag;
  strong: string[];
  weak?: string[];
  exact?: string[];
}[] = [
  {
    tag: "ai",
    strong: [
      "искусственный интеллект", "искусственного интеллекта", "искусственному интеллекту", "искусственным интеллектом",
      "искусственном интеллекте", "нейросет", "машинное обучение", "машинного обучения", "языковая модель",
      "языковой модели", "языковых моделей", "chatgpt", "openai", "anthropic", "deepseek", "artificial intelligence",
      "machine learning",
    ],
    exact: ["ии", "llm", "gpt", "neural"],
  },
  {
    tag: "space",
    strong: ["космос", "космич", "вселенн", "галактик", "телескоп", "nasa", "астроном", "galaxy", "telescope", "universe", "space telescope", "space station", "outer space", "solar flare", "на солнце"],
    weak: ["орбит", "planet"],
    exact: ["марс", "марса", "марсе", "луна", "луны", "луне"],
  },
  {
    tag: "medicine",
    strong: ["медицин", "вакцин", "клинич", "геном", "medicine", "vaccine", "clinical"],
    weak: ["пациент", "болезн", "вирус", "patient", "virus", "cancer", "днк", "dna"],
    exact: ["рак", "рака", "раком"],
  },
  {
    tag: "industry",
    strong: ["промышлен", "робот", "станок", "manufactur", "robot"],
    weak: ["завод", "производств", "factory"],
  },
  {
    tag: "physics",
    strong: ["физик", "квант", "physics", "quantum"],
    weak: ["частиц", "particle"],
  },
  {
    tag: "biology",
    strong: ["биолог", "эволюц", "biology", "evolution"],
    weak: ["клетк"],
    exact: ["cell", "cells"],
  },
  {
    tag: "theory",
    strong: ["теори", "гипотез", "происхожден", "большого взрыва", "big bang", "theory", "hypothesis", "origin of"],
  },
  {
    tag: "engineering",
    strong: ["новый телескоп", "построили телескоп", "собрали телескоп"],
    weak: ["собрали", "построили", "запустили", "установили", "прибор", "built", "launched", "assembled", "installed"],
  },
];

const TAG_ORDER: ScienceTag[] = ["theory", "ai", "space", "medicine", "physics", "biology", "industry", "engineering"];

function ruleHits(hay: string, rule: (typeof TAG_RULES)[number], allowWeak: boolean) {
  if (rule.strong.some((word) => hasMark(hay, word, false))) return true;
  if (rule.exact?.some((word) => hasMark(hay, word, true))) return true;
  return allowWeak && Boolean(rule.weak?.some((word) => hasMark(hay, word, false)));
}

const TOPIC_RULES: { topic: Topic; words: string[] }[] = [
  {
    topic: "economy",
    words: [
      "эконом",
      "рубл",
      "доллар",
      "ставк",
      "инфляц",
      "бюджет",
      "бирж",
      "нефт",
      "=газ",
      "=газа",
      "газов",
      "газпром",
      "банк",
      "ввп",
      "налог",
      "рынок",
      "акци",
      "economy",
      "market",
      "inflation",
      "stocks",
      "bank",
      "trade",
      "tariff",
      "=oil",
      "=fed",
    ],
  },
  {
    topic: "science",
    words: [
      "наук",
      "учен",
      "исследов",
      "космос",
      "nasa",
      "климат",
      "вакцин",
      "геном",
      "физик",
      "биолог",
      "science",
      "research",
      "study",
      "scientist",
      "climate",
      "quantum",
    ],
  },
  {
    topic: "politics",
    words: [
      "президент",
      "правительств",
      "выбор",
      "парламент",
      "министр",
      "санкц",
      "дипломат",
      "кремл",
      "госдум",
      "закон",
      "politic",
      "election",
      "minister",
      "parliament",
      "sanction",
      "diplomat",
      "white house",
      "congress",
    ],
  },
  {
    topic: "incidents",
    words: [
      "погиб",
      "взрыв",
      "пожар",
      "атак",
      "=удар",
      "=удара",
      "=удары",
      "=ударов",
      "крушен",
      "авария",
      "теракт",
      "killed",
      "explosion",
      "crash",
      "attack",
      "=fire",
      "=fires",
      "wildfire",
    ],
  },
  {
    topic: "society",
    words: [
      "школ",
      "врач",
      "=суд",
      "=суда",
      "=суде",
      "=судом",
      "судеб",
      "судья",
      "жител",
      "город",
      "культур",
      "спорт",
      "health",
      "school",
      "court",
      "=city",
    ],
  },
];

const COUNTRY_RULES: { country: Country; words: string[] }[] = [
  {
    country: "russia",
    words: [
      "росси",
      "рф",
      "москв",
      "путин",
      "кремл",
      "госдум",
      "russia",
      "moscow",
      "putin",
      "kremlin",
    ],
  },
  {
    country: "china",
    words: ["кита", "пекин", "си цзиньпин", "china", "beijing", "chinese"],
  },
  {
    country: "usa",
    words: [
      "сша",
      "америк",
      "вашингтон",
      "байден",
      "трамп",
      "usa",
      "u.s.",
      "united states",
      "washington",
      "trump",
      "biden",
    ],
  },
  {
    country: "ukraine",
    words: ["украин", "киев", "ukraine", "kyiv", "kiev", "zelensk"],
  },
  {
    country: "europe",
    words: [
      "европ",
      "ес ",
      "брюссел",
      "герман",
      "франц",
      "europe",
      "eu ",
      "brussels",
      "germany",
      "france",
    ],
  },
];

const ATTENTION = [
  "погиб", "убит", "теракт", "=война", "=войны", "=войну", "=войне", "=войной", "ядерн", "чрезвычайн", "=срочно",
  "=взрыв", "=взрыва", "=взрывы", "=взрывов", "=взрывом", "взорвал",
  "=удар", "=удара", "=удары", "=ударов", "=ударом", "=ударами",
  "=killed", "=dead", "=war", "nuclear", "=attack", "=attacks", "=attacked", "explosion", "=emergency", "=breaking",
];

function warStory(hay: string) {
  const strong = [
    "донбас",
    "спецоперац",
    "военная операция",
    "военной операции",
    "обстрел",
    "перемири",
    "наступлен",
    "бпла",
    "беспилот",
    "всу",
    "зсу",
  ];
  if (hasMark(hay, "сво", true)) return true;
  if (strong.some((word) => hasMark(hay, word, word === "всу" || word === "зсу" || word === "бпла"))) return true;
  const aboutUkraine =
    hasMark(hay, "украин", false) ||
    hasMark(hay, "ukraine", false) ||
    hasMark(hay, "киев", false) ||
    hasMark(hay, "kyiv", false) ||
    hasMark(hay, "kiev", false);
  const fighting = ["войн", "удар", "войск", "арми", "фронт", "ракет", "дрон", "пво", "attack", "strike", "war", "military", "drone"].some(
    (word) => hasMark(hay, word, word.length <= 3),
  );
  if (aboutUkraine && fighting) return true;
  const market = ["акци", "бирж", "индекс мосбирж", "котиров"].some((word) => hasMark(hay, word, false));
  if (market) return false;
  return aboutUkraine && (hasMark(hay, "урегулир", false) || hasMark(hay, "переговор", false));
}

export function classify(text: string): {
  topics: Topic[];
  tags: ScienceTag[];
  countries: Country[];
  modes: string[];
  attention: boolean;
} {
  const hay = ` ${text.toLowerCase()} `;
  const topics = TOPIC_RULES.filter((rule) =>
    hasAny(hay, rule.words),
  ).map((rule) => rule.topic);
  const countries = COUNTRY_RULES.filter((rule) =>
    rule.words.some((word) => hasMark(hay, word, word.trim().length <= 3)),
  ).map((rule) => rule.country);
  const modes: string[] = [];
  if (warStory(hay)) {
    modes.push("ukraine");
  }
  if (
    (countries.includes("russia") || hay.includes(" рф")) &&
    (hay.includes("закон") ||
      hay.includes("госдум") ||
      hay.includes("законопроект") ||
      hay.includes("поправк"))
  ) {
    modes.push("laws");
  }
  const research = ["исследов", "учены", "учёны", "ученого", "открыти", "обнаруж", "эксперимент", "scientist", "research", "discovered"].some((word) =>
    hasMark(hay, word, false),
  );
  const discovery = ["открыти", "обнаруж", "разработа", "новый метод", "new method", "discover"].some((word) =>
    hasMark(hay, word, false),
  );
  const directionStrong = TAG_RULES.some(
    (rule) => rule.tag !== "theory" && rule.tag !== "engineering" && rule.tag !== "space" && ruleHits(hay, rule, false),
  );
  const scienceTalk = topics.includes("science") || research || (discovery && directionStrong);
  const spaceRule = TAG_RULES.find((rule) => rule.tag === "space");
  const spaceHit = spaceRule ? ruleHits(hay, spaceRule, scienceTalk) : false;
  const tags = TAG_ORDER.filter((tag) => {
    const rule = TAG_RULES.find((item) => item.tag === tag);
    if (!rule) return false;
    if (tag === "space") return spaceHit;
    if (tag === "theory" || tag === "engineering") return (scienceTalk || spaceHit) && ruleHits(hay, rule, true);
    // AI news is recognisable by itself; the other tags need a science context.
    if (tag === "ai") return ruleHits(hay, rule, true);
    return scienceTalk && ruleHits(hay, rule, true);
  });
  const science = scienceTalk || tags.length > 0;
  return {
    topics: topics.length ? topics : science ? ["science"] : ["society"],
    tags,
    countries: countries.length ? countries : ["world"],
    modes,
    attention: hasAny(hay, ATTENTION),
  };
}

export const TAG_LABELS: Record<ScienceTag, string> = {
  ai: "ИИ",
  space: "космос",
  medicine: "медицина",
  industry: "промышленность",
  physics: "физика",
  biology: "биология",
  theory: "теория",
  engineering: "техника",
};

export const TAG_FILTER_LABELS: Record<ScienceTag, string> = {
  ai: "ИИ в науке",
  space: "космос",
  medicine: "медицина",
  industry: "промышленность",
  physics: "физика",
  biology: "биология",
  theory: "теория",
  engineering: "техника",
};
