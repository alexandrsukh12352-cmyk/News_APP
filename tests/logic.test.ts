import assert from "node:assert/strict";
import { test } from "node:test";
import { translationChunks } from "../src/lib/ai";
import { classify } from "../src/lib/classify";
import { dedupeEvents, fromKudago, sortEvents, type DayEvent } from "../src/lib/events";
import { buildMuteModel, isMuted, tiredWords } from "../src/lib/mute";
import { decodeText } from "../src/lib/net";
import { importance } from "../src/lib/pipeline";
import { htmlToText, stripHtml, toParagraphs } from "../src/lib/text";
import type { ClusterCard } from "../src/lib/types";

const hide = (...titles: string[]) => buildMuteModel(titles.map((title, index) => ({ id: String(index), title, learn: true })));

test("hiding a story removes its retellings", () => {
  const model = hide("Собянин открыл новую станцию метро на юге Москвы");
  assert.equal(isMuted("На юге Москвы открыли станцию метро, сообщил Собянин", model), true);
});

test("hiding one story does not remove others that share common words", () => {
  const model = hide("Правительство России увеличило расходы бюджета на дороги");
  assert.equal(isMuted("Правительство России обсудило поддержку школ", model), false);
  assert.equal(isMuted("Расходы бюджета на науку вырастут", model), false);
});

test("unrelated hidden stories do not add up to a mute", () => {
  const model = hide("Цены на бензин выросли в Сибири", "Футбольный клуб сменил тренера", "Актёр получил премию за роль");
  assert.equal(isMuted("Цены на премию для тренера обсудили актёры", model), false);
});

test("a topic goes away after three hidden stories", () => {
  const two = hide("Курс биткоина упал на криптобирже", "Биткоин обновил максимум криптобиржи");
  const three = hide(
    "Курс биткоина упал на криптобирже",
    "Биткоин обновил максимум криптобиржи",
    "Криптобиржа остановила вывод биткоинов",
  );
  const next = "Биткоин подорожал после заявления криптобиржи";
  assert.equal(isMuted(next, two), false);
  assert.equal(isMuted(next, three), true);
  assert.ok(tiredWords(three).length >= 2);
});

test("words that fill the whole feed are not treated as taste", () => {
  const model = hide(...Array.from({ length: 5 }, (_, index) => `Трамп ${["голосование", "гольф", "суд", "речь", "визит"][index]}`));
  assert.equal(isMuted("Трамп встретился с послом", model, new Map([["трамп", 0.2]])), false);
  assert.equal(isMuted("Трамп встретился с послом", model, new Map([["трамп", 0.01]])), true);
});

test("article text keeps paragraphs", () => {
  assert.equal(htmlToText("<p>Первый.</p><p>Второй&nbsp;&mdash; &laquo;да&raquo;.</p>"), "Первый.\n\nВторой — «да».");
  assert.equal(stripHtml("Цены выросли.Рост продолжится"), "Цены выросли. Рост продолжится");
  assert.equal(stripHtml("Курс 3.5 и U.S. Army"), "Курс 3.5 и U.S. Army");
});

test("a wall of text is split at sentences without losing words", () => {
  const wall = Array.from({ length: 30 }, (_, i) => `Предложение номер ${i} рассказывает о событии подробно и по делу.`).join(" ");
  const parts = toParagraphs(wall);
  assert.ok(parts.length > 3);
  assert.equal(parts.join(" "), wall);
});

test("long articles are translated in full", () => {
  const body = Array.from({ length: 40 }, (_, i) => `Paragraph ${i}. ${"word ".repeat(50)}end.`).join("\n\n");
  const chunks = translationChunks(body);
  assert.ok(chunks.length > 1);
  assert.equal(chunks.join("\n\n"), body);
});

test("windows-1251 feeds are readable", () => {
  const head = new TextEncoder().encode('<?xml version="1.0" encoding="windows-1251"?><title>');
  const bytes = new Uint8Array([...head, 0xcd, 0xee, 0xe2, 0xee, 0xf1, 0xf2, 0xe8]);
  assert.match(decodeText(bytes, "text/xml"), /Новости$/);
});

test("attention needs a whole word", () => {
  assert.equal(classify("Software award: new warranty deadline").attention, false);
  assert.equal(classify("При взрыве на заводе погибли двое").attention, true);
  assert.deepEqual(classify("Газета рассказала о судьбе музея").topics, ["society"]);
});

test("a widely covered story beats a fresher single one", () => {
  const card = (sources: number, hoursAgo: number) =>
    ({
      sources: Array.from({ length: sources }, (_, i) => ({ id: String(i), name: "" })),
      publishedAt: new Date(1e12 - hoursAgo * 3_600_000).toISOString(),
    }) as ClusterCard;
  assert.ok(importance(card(4, 5), 1e12) > importance(card(1, 0), 1e12));
});

test("KudaGo events are placed on the right local day", () => {
  const day = Date.parse("2026-12-24T21:00:00Z") / 1000; // 25 December in Moscow
  const event = fromKudago(
    { id: 1, title: "джаз", categories: ["concert"], dates: [{ start: day + 19 * 3600, end: day + 21 * 3600 }] },
    day,
    3,
  );
  assert.equal(event?.when, "19:00");
  assert.equal(event?.lane, "stage");
  const past = fromKudago({ id: 2, title: "было", dates: [{ start: day - 7200, end: day - 3600 }] }, day, 3);
  assert.equal(past, null);
  const long = fromKudago({ id: 3, title: "выставка", dates: [{ start: day - 9e5, end: day + 9e5 }] }, day, 3);
  assert.match(long?.when || "", /^идёт до/);
});

test("the same show from two sources is listed once, timed events go first", () => {
  const event = (over: Partial<DayEvent>) =>
    ({ kind: "event", title: "Щелкунчик", when: "19:00", startsAt: "19:00", venue: "", address: "", ...over }) as DayEvent;
  const list = sortEvents(
    dedupeEvents([
      event({ title: "Площадка", kind: "place", startsAt: null }),
      event({ address: "Театральная пл., 1" }),
      event({ title: "«Щелкунчик»", startsAt: "2026-12-25T19:00:00+03:00", when: "сегодня, 19:00" }),
      event({ title: "Лекция", startsAt: "12:00" }),
    ]),
  );
  assert.deepEqual(list.map((item) => item.title), ["Лекция", "Щелкунчик", "Площадка"]);
});
