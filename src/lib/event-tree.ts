export type EventCity = {
  id: string;
  name: string;
  lat: number;
  lon: number;
  /** Hours ahead of UTC. Russian cities have no daylight saving time. */
  utc: number;
};

export type EventSub = { id: string; label: string };
export type EventGroup = { id: string; label: string; subs: EventSub[] };
export type EventLane = { id: string; label: string; groups: EventGroup[] };

export const EVENT_CITIES: EventCity[] = [
  { id: "moscow", name: "Москва", lat: 55.7558, lon: 37.6173, utc: 3 },
  { id: "spb", name: "Санкт-Петербург", lat: 59.9343, lon: 30.3351, utc: 3 },
  { id: "ekb", name: "Екатеринбург", lat: 56.8389, lon: 60.6057, utc: 5 },
  { id: "kzn", name: "Казань", lat: 55.7963, lon: 49.1088, utc: 3 },
  { id: "nnv", name: "Нижний Новгород", lat: 56.2965, lon: 43.9361, utc: 3 },
  { id: "nsk", name: "Новосибирск", lat: 55.0084, lon: 82.9357, utc: 7 },
  { id: "rostov", name: "Ростов-на-Дону", lat: 47.2357, lon: 39.7015, utc: 3 },
  { id: "krasnoyarsk", name: "Красноярск", lat: 56.0153, lon: 92.8932, utc: 7 },
  { id: "perm", name: "Пермь", lat: 58.0105, lon: 56.2502, utc: 5 },
  { id: "krd", name: "Краснодар", lat: 45.0355, lon: 38.9753, utc: 3 },
  { id: "kaliningrad", name: "Калининград", lat: 54.7104, lon: 20.4522, utc: 2 },
  { id: "voronezh", name: "Воронеж", lat: 51.672, lon: 39.1843, utc: 3 },
  { id: "vladivostok", name: "Владивосток", lat: 43.1155, lon: 131.8855, utc: 10 },
];

export const EVENT_TREE: EventLane[] = [
  {
    id: "stage",
    label: "Сцена и выставки",
    groups: [
      {
        id: "scene",
        label: "Сцена",
        subs: [
          { id: "theatre", label: "Театр" },
          { id: "music", label: "Концерты" },
          { id: "standup", label: "Стендап" },
          { id: "ballet", label: "Балет" },
          { id: "circus", label: "Цирк" },
          { id: "festival", label: "Фестивали" },
        ],
      },
      { id: "screen", label: "Кино", subs: [{ id: "cinema", label: "Сеансы" }] },
      {
        id: "show",
        label: "Выставки",
        subs: [
          { id: "exhibition", label: "Выставки" },
          { id: "art", label: "Искусство" },
        ],
      },
    ],
  },
  {
    id: "night",
    label: "Ночь",
    groups: [
      { id: "parties", label: "Вечеринки", subs: [{ id: "party", label: "Вечеринки и DJ" }] },
      { id: "clubs", label: "Клубы", subs: [{ id: "nightclub", label: "Ночные клубы" }] },
    ],
  },
  {
    id: "sport",
    label: "Спорт",
    groups: [
      { id: "matches", label: "События", subs: [{ id: "sport", label: "Матчи и старты" }] },
      {
        id: "yards",
        label: "Площадки",
        subs: [
          { id: "basketball", label: "Баскетбол" },
          { id: "football", label: "Футбол" },
        ],
      },
    ],
  },
  {
    id: "meet",
    label: "Встречи",
    groups: [
      {
        id: "talks",
        label: "Разговор",
        subs: [
          { id: "lecture", label: "Лекции" },
          { id: "workshop", label: "Мастер-классы" },
        ],
      },
      { id: "support", label: "Поддержка", subs: [{ id: "na", label: "Анонимные наркоманы" }] },
      {
        id: "gather",
        label: "Сборы",
        subs: [
          { id: "games", label: "Игры" },
          { id: "dating", label: "Знакомства" },
          { id: "other", label: "Другое" },
        ],
      },
    ],
  },
  {
    id: "city",
    label: "Город",
    groups: [
      {
        id: "walk",
        label: "Прогулки",
        subs: [
          { id: "tour", label: "Экскурсии" },
          { id: "outdoor", label: "На улице" },
        ],
      },
      { id: "family", label: "Семья", subs: [{ id: "kids", label: "Детям" }] },
      { id: "table", label: "Стол", subs: [{ id: "food", label: "Еда" }] },
    ],
  },
];

export const SPONTANNO_SUBS = new Set(
  EVENT_TREE.flatMap((lane) => lane.groups.flatMap((group) => group.subs.map((sub) => sub.id))).filter(
    (id) => !["nightclub", "basketball", "football", "na"].includes(id),
  ),
);

export function cityById(id: string): EventCity {
  return EVENT_CITIES.find((city) => city.id === id) ?? EVENT_CITIES[0];
}

export function subsFor(lane?: string | null, group?: string | null): string[] {
  const lanes = lane ? EVENT_TREE.filter((item) => item.id === lane) : EVENT_TREE;
  return lanes.flatMap((item) =>
    item.groups.filter((entry) => !group || entry.id === group).flatMap((entry) => entry.subs.map((sub) => sub.id)),
  );
}
