import type { Country, Topic } from "./types";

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
      "газ",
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
      "oil",
      "fed ",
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
      "space",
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
      "удар",
      "крушен",
      "авария",
      "теракт",
      "killed",
      "explosion",
      "crash",
      "attack",
      "fire",
    ],
  },
  {
    topic: "society",
    words: [
      "школ",
      "врач",
      "суд",
      "жител",
      "город",
      "культур",
      "спорт",
      "health",
      "school",
      "court",
      "city",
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
  "погиб",
  "убит",
  "взрыв",
  "теракт",
  "войн",
  "удар",
  "ядерн",
  "чрезвычайн",
  "срочно",
  "killed",
  "dead",
  "war",
  "nuclear",
  "attack",
  "explosion",
  "emergency",
  "breaking",
];

export function classify(text: string): {
  topics: Topic[];
  countries: Country[];
  modes: string[];
  attention: boolean;
} {
  const hay = ` ${text.toLowerCase()} `;
  const topics = TOPIC_RULES.filter((rule) =>
    rule.words.some((word) => hay.includes(word)),
  ).map((rule) => rule.topic);
  const countries = COUNTRY_RULES.filter((rule) =>
    rule.words.some((word) => hay.includes(word)),
  ).map((rule) => rule.country);
  const modes: string[] = [];
  if (
    countries.includes("ukraine") ||
    hay.includes("сво") ||
    hay.includes("донбас")
  ) {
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
  return {
    topics: topics.length ? topics : ["society"],
    countries: countries.length ? countries : ["world"],
    modes,
    attention: ATTENTION.some((word) => hay.includes(word)),
  };
}
