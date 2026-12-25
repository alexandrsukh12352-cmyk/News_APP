import assert from "node:assert/strict";
import { test } from "node:test";
import { apkUpdate } from "../src/lib/app-update";
import { translationChunks } from "../src/lib/ai";
import { classify } from "../src/lib/classify";
import { dedupeEvents, localRange, shareCoordinates, sortEvents, type DayEvent } from "../src/lib/events";
import { buildMuteModel, isMuted, tiredWords } from "../src/lib/mute";
import { decodeText } from "../src/lib/net";
import { importance } from "../src/lib/pipeline";
import { htmlToText, stripHtml, toParagraphs } from "../src/lib/text";
import { parseVlEvents, vlSlot } from "../src/lib/vl-afisha";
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

const vlBlock = `<li class="event-list__item swiper-slide">
  <div class="event-list__item-date event-multiple_long">26 дек., 9:00 <span class="event-count">и еще 12</span></div>
  <a href="/afisha/vladivostok/event/263162"><img data-src="x"></a>
  <a href="/afisha/vladivostok/events/by-category-city-event">Городские события</a>
  <script type="application/ld+json">{"@type":"Event","name":"Новогодняя ярмарка","startDate":"2026-12-26","endDate":"2027-01-07","location":{"name":"ЛОТТЕ Отель","address":"ул. Семеновская, 29, Владивосток, Россия"},"image":"https:\\/\\/static.vl.ru\\/afisha\\/1_big"}</script></li>
  <li class="event-list__item_empty"></li>`;

test("VL.ru cards are read with section, time and sessions", () => {
  const [item, ...rest] = parseVlEvents(vlBlock);
  assert.equal(rest.length, 0);
  assert.deepEqual(
    [item.id, item.sub, item.time, item.moreSessions, item.address, item.image],
    ["263162", "fair", "09:00", 12, "ул. Семеновская, 29", "https://static.vl.ru/afisha/1_217x295"],
  );
  const day = (from: string, to = from) => ({ from, to });
  assert.equal(vlSlot(item, day("2026-12-25")), null);
  assert.equal(vlSlot(item, day("2026-12-26"))?.when, "09:00");
  assert.equal(vlSlot(item, day("2026-12-26", "2026-12-27"))?.when, "26.12, 09:00");
  assert.equal(vlSlot(item, day("2026-12-28"))?.when, "сеансы до 07.01");
  assert.equal(vlSlot({ ...item, moreSessions: 0 }, day("2026-12-28")), null);
  assert.equal(vlSlot({ ...item, time: "" }, day("2026-12-28"))?.when, "до 07.01");
});

test("VL.ru events borrow map coordinates by address", () => {
  const event = (address: string, lat: number | null) => ({ address, lat, lon: lat }) as DayEvent;
  const list = shareCoordinates([event("Светланская ул., 15", 43), event("ул. Светланская, 15", null), event("ул. Светланская, 150", null)]);
  assert.deepEqual(list.map((item) => item.lat), [43, 43, null]);
});

test("the same show is listed once, what is still ahead goes first", () => {
  const event = (over: Partial<DayEvent>) =>
    ({ id: `${over.title}${over.address}${over.startsAt}`, kind: "event", title: "Щелкунчик", when: "", startsAt: "2026-12-25T19:00", venue: "", address: "", ...over }) as DayEvent;
  const list = sortEvents(
    dedupeEvents([
      event({ title: "Площадка", kind: "place", startsAt: null }),
      event({ title: "Завтрашний", startsAt: "2026-12-26T10:00" }),
      event({ address: "Театральная пл., 1" }),
      event({ title: "«Щелкунчик»", startsAt: "2026-12-25T19:00:00+03:00" }),
      event({ title: "Выставка", startsAt: "2026-12-25" }),
      event({ title: "Утренний", startsAt: "2026-12-25T09:00" }),
      event({ title: "Лекция", startsAt: "2026-12-25T16:00" }),
    ]),
    "2026-12-25T12:00",
  );
  assert.deepEqual(
    list.map((item) => item.title),
    ["Лекция", "Щелкунчик", "Выставка", "Утренний", "Завтрашний", "Площадка"],
  );
});

test("periods follow the local calendar", () => {
  const friday = Date.parse("2026-12-25T20:00:00Z");
  assert.deepEqual(localRange(3, "today", friday), { from: "2026-12-25", to: "2026-12-25" });
  assert.deepEqual(localRange(10, "today", friday), { from: "2026-12-26", to: "2026-12-26" });
  assert.deepEqual(localRange(3, "weekend", friday), { from: "2026-12-26", to: "2026-12-27" });
  assert.deepEqual(localRange(3, "week", friday), { from: "2026-12-25", to: "2026-12-31" });
});

test("a phone is offered only a newer release that has an APK", () => {
  const apk = {
    name: "Svodka.apk",
    browser_download_url: "https://github.com/alexandrsukh12352-cmyk/News_APP/releases/download/v0.10.0/Svodka.apk",
  };
  assert.equal(apkUpdate({ tag_name: "v0.10.0", assets: [apk] }, "0.9.0")?.version, "0.10.0");
  assert.equal(apkUpdate({ tag_name: "v0.10.0", assets: [apk] }, "0.10.0"), null);
  assert.equal(apkUpdate({ tag_name: "v0.10.0", assets: [{ name: "Svodka.exe" }] }, "0.9.0"), null);
  assert.equal(apkUpdate({ tag_name: "v0.10.0", draft: true, assets: [apk] }, "0.9.0"), null);
});
