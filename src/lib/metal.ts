/**
 * The reader wants no metal music at all. The first list is unambiguous anywhere;
 * the second also means the material, so it counts only for stories about music.
 */
const METAL_ANYWHERE =
  /(black|death|heavy|thrash|doom|nu|power|speed|sludge|folk|symphonic|progressive)[\s-]metal|metalcore|deathcore|grindcore|metalhead|\bdsbm\b|(бл[эе]к|дэт|тр[эе]ш|хэви|хеви|дум|ню|пауэр|фолк)[\s-]?метал|металл?кор|дэткор|грайндкор|металхед|металл?[\s-](групп|бэнд|концерт|фест|альбом|сцен)/i;
const METAL_IN_MUSIC = /\bmetal\b|\bthrash\b|\bdoom\b|(?<![а-яё])металл?(?![а-яё])|(?<![а-яё])металл?(а|у|ом|е|ист[а-яё]*|ическ[а-яё]*)(?![а-яё])/i;

export function isMetal(text: string, aboutMusic: boolean): boolean {
  return METAL_ANYWHERE.test(text) || (aboutMusic && METAL_IN_MUSIC.test(text));
}
