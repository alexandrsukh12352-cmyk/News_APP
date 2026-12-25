/** The events tab covers one city. utc: hours ahead of UTC, there is no daylight saving time. */
export const CITY = { name: "Владивосток", lat: 43.1155, lon: 131.8855, utc: 10 };

export type EventSub = { id: string; label: string };
export type EventGroup = { id: string; label: string; subs: EventSub[] };
export type EventLane = { id: string; label: string; groups: EventGroup[] };

export const EVENT_TREE: EventLane[] = [
  {
    id: "stage",
    label: "Культура",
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
      { id: "screen", label: "Кино", subs: [{ id: "cinema", label: "Кино" }] },
      {
        id: "show",
        label: "Выставки",
        subs: [
          { id: "exhibition", label: "Музеи и выставки" },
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
          { id: "games", label: "Игры и квесты" },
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
        id: "town",
        label: "Город",
        subs: [
          { id: "fair", label: "Ярмарки" },
          { id: "cityevent", label: "Городские события" },
        ],
      },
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
    (id) => !["nightclub", "basketball", "football", "na", "fair", "cityevent"].includes(id),
  ),
);

export function subsFor(lane?: string | null, group?: string | null): string[] {
  const lanes = lane ? EVENT_TREE.filter((item) => item.id === lane) : EVENT_TREE;
  return lanes.flatMap((item) =>
    item.groups.filter((entry) => !group || entry.id === group).flatMap((entry) => entry.subs.map((sub) => sub.id)),
  );
}
