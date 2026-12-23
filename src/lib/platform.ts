const JUNK = [
  "гороскоп",
  "похуд",
  "казино",
  "ставк",
  "букмекер",
  "вы не поверите",
  "шок",
  "срочно",
  "кликбейт",
  "реклама",
  "розыгрыш",
  "бесплатно скачать",
  "18+",
  "эротик",
  "порно",
];

export function platformJunk(title: string, summary: string): boolean {
  const clean = title
    .replace(/\s+/g, " ")
    .replace(/\s+[-–—]\s+(Дзен|ИА Панорама)\s*$/i, "")
    .trim();
  if (clean.length < 28) return true;
  if (/^[-–—\s]*дзен$/i.test(clean)) return true;
  if ((clean.match(/!/g) || []).length >= 3) return true;
  const letters = clean.replace(/[^A-Za-zА-Яа-яЁё]/g, "");
  if (letters.length >= 12 && letters === letters.toUpperCase()) return true;
  const hay = `${clean} ${summary}`.toLowerCase();
  return JUNK.some((word) => hay.includes(word));
}
