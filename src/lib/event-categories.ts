import { EVENT_TREE } from "./event-tree";
import type { Category } from "./taxonomy";

/** Subgroups are read from the headline: [key, label, pattern]. */
const REFINE: Record<string, [string, string, RegExp][]> = {
  music: [
    ["rock", "Рок, панк, альтернатива", /(?<![а-яa-z])(рок|панк|гранж|альтернатив|инди|rock|punk)/i],
    ["jazz", "Джаз и блюз", /джаз|блюз|jazz|blues/i],
    ["classic", "Классика и орган", /орган|симфон|классич|оркестр|камерн|филармон|опер/i],
    ["pop", "Поп, хиты, трибьюты", /хит|трибьют|эстрад|(?<![а-я])поп(?![а-я])/i],
    ["rap", "Рэп и хип-хоп", /рэп|хип-хоп/i],
  ],
  theatre: [
    ["kids", "Сказки и куклы", /сказк|кукол|кукольн/i],
    ["musical", "Мюзиклы", /мюзикл|оперетт/i],
    ["drama", "Спектакли", /спектакл|драм|постановк|комеди/i],
  ],
  exhibition: [
    ["museum", "Музеи", /музе|экспозиц|экскурси/i],
    ["gallery", "Выставки и галереи", /выставк|галере|живопис|вернисаж/i],
  ],
  workshop: [
    ["painting", "Рисование и керамика", /рисован|живопис|картин|керамик|роспис|гончар/i],
    ["food", "Кулинария", /кулинар|гастроном|кондитер|шоколад|пицц|пряник|дегустац/i],
    ["craft", "Рукоделие", /свеч|украшен|мыл|декупаж|гипс|лепк|шить|вязан|флорист/i],
  ],
  lecture: [
    ["history", "История", /истори/i],
    ["science", "Наука", /наук|космос|физик|биолог|астроном/i],
    ["psychology", "Психология", /психолог|отношени|личност/i],
  ],
  tour: [
    ["sea", "Морские", /морск|катер|яхт|парус|остров/i],
    ["walk", "Пешие и прогулки", /прогулк|пешеход|пешая/i],
    ["bus", "Автобусные и туры", /автобус|тур /i],
  ],
  sport: [
    ["fitness", "Фитнес", /фитнес|тренировк|пилатес|растяжк|силов|кроссфит/i],
    ["yoga", "Йога", /йог/i],
    ["dance", "Танцы", /танц|бачат|сальс|кизомб/i],
    ["outdoor", "Активный отдых", /сап|восхожден|парашют|воздушн|дайв|поход|лыж|кат(ок|ки|ание)/i],
  ],
  kids: [
    ["show", "Праздники и ёлки", /утренник|[её]лк|новогодн|программ|праздник/i],
    ["classes", "Занятия", /занят|урок|школ|развива|подготовк/i],
    ["quest", "Квесты", /квест/i],
  ],
  games: [
    ["quest", "Квесты", /квест/i],
    ["board", "Настольные и интеллектуальные", /настольн|мафи|покер|квиз|викторин/i],
  ],
  cityevent: [
    ["newyear", "Новый год и Рождество", /новогодн|рождеств|[её]лк/i],
    ["festival", "Фестивали и открытия", /фестивал|открыти|праздник/i],
  ],
  fair: [["newyear", "Новогодние", /новогодн|рождеств/i]],
};

export const EVENT_CATEGORIES: Category[] = EVENT_TREE.map((lane) => ({
  id: lane.id,
  label: lane.label,
  children: lane.groups
    .flatMap((group) => group.subs)
    .map((sub) => ({
      id: `${lane.id}.${sub.id}`,
      label: sub.label,
      children: (REFINE[sub.id] || []).map(([key, label]) => ({ id: `${lane.id}.${sub.id}.${key}`, label })),
    })),
}));

/** Category, group and subgroups of one event. */
export function eventNodes(event: { lane: string; sub: string; title: string }): string[] {
  const group = `${event.lane}.${event.sub}`;
  const refined = (REFINE[event.sub] || []).filter(([, , pattern]) => pattern.test(event.title));
  return [event.lane, group, ...refined.map(([key]) => `${group}.${key}`)];
}
