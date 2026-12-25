const STOP = new Set([
  "и",
  "в",
  "на",
  "с",
  "по",
  "для",
  "что",
  "это",
  "как",
  "из",
  "от",
  "о",
  "об",
  "к",
  "же",
  "не",
  "но",
  "а",
  "the",
  "a",
  "an",
  "of",
  "to",
  "in",
  "on",
  "for",
  "and",
  "or",
  "with",
  "from",
  "by",
  "at",
  "is",
  "are",
  "was",
  "be",
]);

const ENTITIES: Record<string, string> = {
  nbsp: " ", quot: '"', apos: "'", lt: "<", gt: ">", laquo: "«", raquo: "»", ldquo: "“", rdquo: "”",
  bdquo: "„", lsquo: "‘", rsquo: "’", ndash: "–", mdash: "—", minus: "−", hellip: "…", bull: "•", middot: "·",
  shy: "", thinsp: " ", ensp: " ", emsp: " ", copy: "©", reg: "®", trade: "™", deg: "°", euro: "€", pound: "£",
  times: "×", eacute: "é", egrave: "è", ouml: "ö", uuml: "ü", auml: "ä", ccedil: "ç", ntilde: "ñ",
};

function codePoint(code: number): string {
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
}

export function decodeEntities(input: string): string {
  return input
    .replace(/&amp;/g, "&")
    .replace(/&#(\d+);/g, (_, code) => codePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => codePoint(parseInt(code, 16)))
    .replace(/&([a-z]+);/gi, (raw, name: string) => ENTITIES[name.toLowerCase()] ?? raw);
}

function dropTags(input: string): string {
  return input
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");
}

/** One line of text, for headlines and short descriptions. */
export function stripHtml(input: string): string {
  return unglue(decodeEntities(dropTags(input).replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim());
}

/** Article text: block tags and line breaks become paragraph breaks. */
export function htmlToText(input: string): string {
  const text = dropTags(input)
    .replace(/<(?:br|hr)\b[^>]*>/gi, "\n")
    .replace(/<\/?(?:p|div|li|ul|ol|h[1-6]|blockquote|section|article|figure|figcaption|table|tr)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  return decodeEntities(text)
    .split(/\n+/)
    .map((line) => unglue(line.replace(/\s+/g, " ").trim()))
    .filter(Boolean)
    .join("\n\n");
}

/** "весны.Регулятор" -> "весны. Регулятор" */
function unglue(text: string): string {
  return text
    .replace(/([а-яё»)][.!?…])(?=[А-ЯЁ«][а-яё«А-ЯЁ])/g, "$1 ")
    .replace(/([a-z”)]{2}[.!?])(?=[A-Z“][a-z])/g, "$1 ");
}

const PARAGRAPH = 420;

/** Splits text for reading. A wall without breaks is cut at sentence ends. */
export function toParagraphs(text: string): string[] {
  return text
    .split(/\n+/)
    .map((line) => unglue(line.trim()))
    .filter(Boolean)
    .flatMap((line) => {
      if (line.length <= PARAGRAPH * 2) return [line];
      const sentences = line.split(/(?<=[а-яёa-z0-9»”")][.!?…]["»”]?)\s+(?=[«“"—–A-ZА-ЯЁ])/);
      const parts: string[] = [];
      for (const sentence of sentences) {
        const last = parts.length - 1;
        if (last >= 0 && parts[last].length < PARAGRAPH) parts[last] += ` ${sentence}`;
        else parts.push(sentence);
      }
      return parts;
    });
}

export function detectLanguage(text: string): string {
  const sample = text.slice(0, 800);
  const cyr = (sample.match(/[А-Яа-яЁё]/g) || []).length;
  const lat = (sample.match(/[A-Za-z]/g) || []).length;
  if (cyr > 12 && cyr >= lat) return "ru";
  if (lat > 12) return "en";
  if (cyr > lat) return "ru";
  return lat > 0 ? "en" : "ru";
}

export function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-zа-яё0-9\s-]/gi, " ")
    .split(/\s+/)
    .map((word) => word.trim())
    .filter((word) => word.length > 2 && !STOP.has(word));
}

export function jaccard(a: string[], b: string[]): number {
  if (!a.length || !b.length) return 0;
  const left = new Set(a);
  const right = new Set(b);
  let inter = 0;
  for (const item of left) if (right.has(item)) inter += 1;
  return inter / (left.size + right.size - inter);
}

export function hashId(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16);
}

export function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).trim()}…`;
}
