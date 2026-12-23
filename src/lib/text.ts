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

export function stripHtml(input: string): string {
  return input
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCharCode(parseInt(code, 16)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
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
