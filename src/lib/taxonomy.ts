import type { FeedShelf, InterestId, InterestSub } from "./types";

/**
 * Three levels: category > subcategory > sub-subcategory.
 * Words match the start of a word; "=word" matches the whole word only; "_" stands for a space.
 */
export type Category = { id: string; label: string; words?: string; children?: Category[] };

type Tree = [label: string, key: string, words: string, children?: Tree[]];

const NEWS: Tree[] = [
  ["Политика", "politics", "президент правительств министр депутат политик партия партии выбор", [
    ["Власть в России", "russia", "кремл путин госдум совфед губернатор мэр чиновник минфин", [
      ["Законы", "laws", "законопроект закон_ поправк в_первом_чтении вступает_в_силу подписал_указ"],
      ["Регионы", "regions", "губернатор мэр области краев республик региональн"],
      ["Чиновники и суды", "courts", "=суд =суда =суде приговор арест задержа взятк коррупц прокуратур следком =ск =фсб"],
    ]],
    ["Мир", "world", "сша трамп китай пекин евросоюз европ нато оон мид посол дипломат", [
      ["США", "usa", "сша вашингтон трамп белый_дом конгресс"],
      ["Китай и Азия", "asia", "китай китая пекин япон инди корея корее"],
      ["Европа", "europe", "евросоюз европ герман франц британ польш брюссел"],
      ["Ближний Восток", "mideast", "израил иран сири турци палестин ливан"],
    ]],
    ["Санкции и переговоры", "talks", "санкц переговор договор соглашен урегулирован гаранти"],
  ]],
  ["Война", "war", "=сво всу беспилотник =бпла фронт обстрел минобороны войск военн ракет", [
    ["Украина", "ukraine", "украин киев всу =сво донбас запорож херсон харьков чернигов", [
      ["Удары и атаки", "strikes", "=удар удары ударил атак обстрел беспилотник =бпла =дрон дроны"],
      ["Фронт", "front", "фронт освободил наступлен позици бригад мобилизац"],
      ["Переговоры", "peace", "переговор перемири мирн_план урегулирован гаранти_безопасности"],
    ]],
    ["Армии и оружие", "arms", "оружи вооружен танк истребител ракетн_комплекс =пво учени"],
  ]],
  ["Экономика", "economy", "эконом бизнес компани инфляц бюджет налог рынок рубл", [
    ["Деньги", "money", "рубл доллар евро юань курс ставк =цб банк кредит ипотек вклад", [
      ["Курсы валют", "currency", "курс_доллар курс_евро курс_юан рубль укрепл рубль ослаб валют"],
      ["Ставка и инфляция", "rate", "ключев_ставк инфляц центробанк =цб"],
      ["Кредиты и ипотека", "loans", "кредит ипотек вклад заем займ долг"],
    ]],
    ["Рынки", "markets", "бирж акци мосбирж индекс нефт газов крипт биткоин", [
      ["Акции", "stocks", "акци мосбирж =ртс котиров дивиденд"],
      ["Нефть и газ", "oil", "нефт =газ =газа газпром =опек"],
      ["Криптовалюты", "crypto", "крипт биткоин эфириум блокчейн"],
    ]],
    ["Цены и доходы", "prices", "цены подорожа подешев зарплат пенси доход пособи"],
    ["Бизнес и технологии", "business", "компани стартап маркетплейс wildberries ozon сделк банкрот", [
      ["Маркетплейсы", "marketplaces", "маркетплейс wildberries ozon доставк"],
      ["Компании", "companies", "корпорац компани холдинг банкрот сделк"],
    ]],
  ]],
  ["Общество", "society", "россиян жител школ врач семь дет город транспорт мошенни", [
    ["Здоровье", "health", "врач здоровь болезн вирус =грипп вакцин больниц медицин лекарств", [
      ["Болезни", "disease", "вирус =грипп =орви эпидеми болезн инфекци"],
      ["Советы врачей", "advice", "врач_рассказ эксперт_назвал диетолог психолог терапевт"],
    ]],
    ["Дети и образование", "education", "школ учител вуз студент =егэ образован дети детей ребен"],
    ["Транспорт и связь", "transport", "транспорт метро поезд авиарейс аэропорт рейс проезд дорог автомобил авто_ автобренд lada интернет связь_"],
    ["Мошенничество", "fraud", "мошенни аферист обман фишинг взлом"],
    ["Мигранты", "migrants", "мигрант иностранц патент гражданств депортац"],
    ["Культура и праздники", "culture", "театр музе выставк фестивал кино фильм праздник новогодн рождеств"],
  ]],
  ["Происшествия", "incidents", "погиб пострадал пожар дтп авари взрыв крушен", [
    ["Пожары и взрывы", "fire", "пожар возгоран взрыв загорел"],
    ["Аварии и транспорт", "crash", "дтп авари столкновен наезд крушен опрокинул сошел_с_рельсов"],
    ["Преступления", "crime", "убийств убил напал грабеж краж стрельб =нож теракт задержа"],
    ["Погода и стихия", "weather", "погод синоптик снег оттепел метель мороз наводнен землетрясен шторм гололед непогод ураган"],
  ]],
  ["Наука и техника", "science", "ученые учёные исследовател открыт эксперимент наук", [
    ["ИИ и технологии", "tech", "искусственн_интеллект нейросет =ии chatgpt openai робот смартфон гаджет", [
      ["ИИ", "ai", "искусственн_интеллект нейросет =ии chatgpt openai anthropic deepseek"],
      ["Устройства и роботы", "devices", "робот смартфон гаджет процессор чип ноутбук"],
    ]],
    ["Космос", "space", "космос космич =мкс астронавт космонавт ракета-носител спутник телескоп планет марс луна", [
      ["Полёты", "flights", "=мкс астронавт космонавт запуск_ракет ракета-носител старт_с_космодром"],
      ["Астрономия", "astronomy", "телескоп планет галактик астроном комет астероид солнц"],
    ]],
    ["Природа и человек", "nature", "биолог эволюц климат животн археолог мозг физик квант", [
      ["Биология и мозг", "biology", "биолог эволюц генетик клетк мозг нейрон"],
      ["Физика", "physics", "физик квант частиц материал"],
      ["Климат и животные", "climate", "климат эколог животн птиц киты =кит"],
    ]],
  ]],
  ["Спорт", "sport", "чемпионат сборная футбол хоккей теннис фигурист матч турнир олимпи тренер", [
    ["Футбол", "football", "футбол =фифа =уефа лига_чемпионов =рпл"],
    ["Хоккей", "hockey", "хоккей хоккеист =нхл =кхл"],
    ["Другое", "other", "теннис фигурист биатлон бокс боец поединок соперник шахмат борьб гимнаст олимпи"],
  ]],
];

const INTERESTS_TREE: Tree[] = [
  ["Музыка", "music", "музык альбом концерт песн гитар панк гранж =рок band album song", [
    ["Панк и гранж", "punk", "панк punk гранж grunge хардкор hardcore эмо =emo", [
      ["Панк", "punkrock", "панк punk"],
      ["Гранж", "grunge", "гранж grunge nirvana"],
      ["Хардкор и эмо", "hardcore", "хардкор hardcore =emo эмо screamo"],
    ]],
    ["Альтернатива и инди", "alternative", "альтернатив alternative инди indie shoegaze шугейз post-punk постпанк dream_pop noise", [
      ["Постпанк", "postpunk", "постпанк post-punk darkwave"],
      ["Шугейз и дрим-поп", "shoegaze", "shoegaze шугейз dream_pop dreampop"],
      ["Инди-рок", "indie", "инди indie"],
    ]],
    ["Метал", "metal", "метал metal doom sludge", [
      ["Блэк и дум", "blackdoom", "black_metal блэк doom dsbm sludge"],
      ["Дэт и ню", "deathnu", "death_metal дэт nu_metal ню-метал metalcore"],
    ]],
    ["Российская сцена", "local", ""],
    ["Что происходит", "kinds", "альбом релиз интервью тур концерт топ лучшие review interview tour", [
      ["Новые релизы", "releases", "релиз новый_альбом сингл announce release new_album single ep_ review"],
      ["Интервью", "interviews", "интервью interview"],
      ["Концерты и туры", "shows", "концерт гастрол =тур tour gig live_"],
      ["Подборки и топы", "tops", "топ лучшие итоги best top_ of_the_year playlist"],
    ]],
  ]],
  ["ИИ и данные", "data", "искусственн_интеллект нейросет =ии =ai llm gpt openai anthropic sql баз_данных анализ_данных статистик вероятност database", [
    ["ИИ", "ai", "искусственн_интеллект нейросет =ии =ai =llm gpt openai anthropic deepseek claude gemini qwen модел", [
      ["Модели", "models", "модел =llm gpt claude gemini qwen deepseek model"],
      ["Агенты и разработка", "agents", "агент agent =mcp copilot cursor код code разработ"],
      ["Картинки, видео, звук", "media", "изображен картинк видео video image audio голос"],
    ]],
    ["SQL и базы", "sql", "=sql postgres postgresql mysql clickhouse баз_данных database запрос", [
      ["PostgreSQL", "postgres", "postgres postgresql"],
      ["Запросы и оптимизация", "queries", "запрос =join индекс оптимиз query"],
    ]],
    ["Статистика и анализ", "stats", "статистик вероятност выборк распределен регресс график визуализац анализ_данных statistic probability chart data", [
      ["Вероятности", "probability", "вероятност probability случайн байес"],
      ["Графики и визуализация", "charts", "график визуализац диаграм chart map визуал dashboard дашборд"],
      ["Математика", "maths", "математик теорем формул доказатель алгебр геометр"],
    ]],
  ]],
  ["Книги и искусство", "books", "книг писател поэт литератур роман выставк художник искусств book novel writer art", [
    ["Книги", "reading", "книг писател поэт литератур роман book novel writer", [
      ["Мои авторы", "authors", "буковски bukowski паланик palahniuk томпсон thompson"],
      ["Новинки и рецензии", "new", "новинк вышла_книга рецензи review"],
    ]],
    ["Искусство", "art", "выставк художник искусств музе галере живопис exhibition artist museum"],
  ]],
  ["Кино и сериалы", "series", "сериал фильм кино трейлер премьер netflix hbo movie film", [
    ["Сериалы", "shows", "сериал netflix hbo tv_series сезон", [
      ["Мои сериалы", "mine", "черное_зеркало black_mirror разделение severance тьма"],
    ]],
    ["Фильмы", "films", "фильм кино movie film режиссер"],
  ]],
  ["Мысль и человек", "thought", "справедлив этик морал порок философ психолог зависимост общество мозг эволюц", [
    ["Философия", "philosophy", "философ метафиз экзистенц стоиц philosophy ethic этик морал смысл"],
    ["Пороки и как с ними борются", "vices", "порок зависимост алкогол наркот игроман насили травл буллинг бездомн бедност", [
      ["Зависимости", "addiction", "зависимост алкогол наркот игроман куре"],
      ["Насилие", "violence", "насили травл буллинг избива домашн_насили"],
      ["Помощь и фонды", "help", "фонд волонтер благотворит помощь_людям поддержк нко приют бездомн"],
    ]],
    ["Справедливость", "justice", "справедлив неравенств права_человека правосуди дискриминац"],
    ["Человек", "person", "мозг психолог личност эволюц биолог поведени", [
      ["Мозг и психика", "brain", "мозг нейрон психик психолог вниман памят brain"],
      ["Эволюция", "evolution", "эволюц естественн_отбор дарвин evolution"],
    ]],
  ]],
  ["Прошлое", "past", "истори археолог древн средневек ссср век_ столет history ancient", [
    ["Как жили", "daily", "как_жили быт_ быта повседневн одежд кухн жилищ купц крестьян daily_life"],
    ["История России", "russia", "росси русск ссср импери царск революц советск московск"],
    ["Археология", "archaeology", "археолог раскопк находк древн artifact archaeolog"],
  ]],
  ["Юмор", "humor", ""],
  ["Учёба", "study", "английск english grammar vocabulary"],
];

function build(trees: Tree[], prefix: string): Category[] {
  return trees.map(([label, key, words, children]) => {
    const id = `${prefix}.${key}`;
    return { id, label, words, ...(children ? { children: build(children, id) } : {}) };
  });
}

export const CATEGORIES: Record<FeedShelf, Category[]> = {
  news: build(NEWS, "n"),
  interests: build(INTERESTS_TREE, "i"),
};

const LETTER = "a-zа-я0-9";

function compile(words: string): RegExp | null {
  const parts = words.split(/\s+/).filter(Boolean).map((word) => {
    const exact = word.startsWith("=");
    const open = word.endsWith("_");
    const text = (exact ? word.slice(1) : word).replace(/_$/, "").replace(/ё/g, "е").replace(/_/g, " ");
    const safe = text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return exact || open ? `${safe}(?![${LETTER}])` : safe;
  });
  return parts.length ? new RegExp(`(?<![${LETTER}])(?:${parts.join("|")})`) : null;
}

type Flat = { category: Category; pattern: RegExp | null; path: string[]; depth: number };

const FLAT: Record<FeedShelf, Flat[]> = { news: [], interests: [] };
export const CATEGORY_BY_ID = new Map<string, Category>();

for (const shelf of ["news", "interests"] as const) {
  const walk = (list: Category[], path: string[]) => {
    for (const category of list) {
      const own = [...path, category.id];
      CATEGORY_BY_ID.set(category.id, category);
      FLAT[shelf].push({ category, pattern: compile(category.words || ""), path: own, depth: own.length });
      walk(category.children || [], own);
    }
  };
  walk(CATEGORIES[shelf], []);
}

/** A source that is about one thing puts its stories there whatever the headline says. */
const BY_INTEREST: Partial<Record<InterestId, string>> = {
  music: "i.music",
  data: "i.data",
  books: "i.books",
  series: "i.series",
  thought: "i.thought",
  philosophy: "i.thought.philosophy",
  person: "i.thought.person",
  past: "i.past",
  study: "i.study",
  humor: "i.humor",
};
const BY_SUB: Partial<Record<InterestSub, string>> = {
  ai: "i.data.ai",
  sql: "i.data.sql",
  stats: "i.data.stats",
  local: "i.music.local",
  english: "i.study",
};

function withParents(ids: Set<string>, id: string) {
  const parts = id.split(".");
  for (let length = 2; length <= parts.length; length += 1) ids.add(parts.slice(0, length).join("."));
}

/** Every category the story belongs to, parents included. */
export function categoriesOf(
  shelf: FeedShelf,
  text: string,
  interests: InterestId[] = [],
  subs: InterestSub[] = [],
): string[] {
  const hay = text.toLowerCase().replace(/ё/g, "е");
  const ids = new Set<string>();
  // Satire stays in its own category: a joke about AI is not AI news.
  if (interests.includes("humor")) return ["i.humor"];
  for (const { category, pattern, path, depth } of FLAT[shelf]) {
    if (!pattern || !pattern.test(hay)) continue;
    // A sub-subcategory counts only inside its subcategory, so "review" of a book is not a music review.
    if (depth === 3) {
      const parent = CATEGORY_BY_ID.get(path[1]);
      const own = FLAT[shelf].find((item) => item.category === parent)?.pattern;
      if (own && !own.test(hay) && !ids.has(path[1])) continue;
    }
    withParents(ids, category.id);
  }
  if (shelf === "interests") {
    for (const interest of interests) if (BY_INTEREST[interest]) withParents(ids, BY_INTEREST[interest]);
    for (const sub of subs) if (BY_SUB[sub]) withParents(ids, BY_SUB[sub]);
  }
  return [...ids];
}

/** The two most specific names, shown on a card. */
export function cardLabels(ids: string[]): { id: string; label: string }[] {
  const deepest = ids.filter((id) => id.split(".").length > 2 && !ids.some((other) => other.startsWith(`${id}.`)));
  return deepest
    .sort((a, b) => b.split(".").length - a.split(".").length)
    .slice(0, 2)
    .map((id) => ({ id, label: CATEGORY_BY_ID.get(id)?.label || id }));
}

export function countCategories(cards: { cats: string[] }[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const card of cards) for (const id of card.cats) counts[id] = (counts[id] || 0) + 1;
  return counts;
}
