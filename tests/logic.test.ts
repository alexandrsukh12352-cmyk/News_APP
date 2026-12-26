import assert from "node:assert/strict";
import { test } from "node:test";
import { apkUpdate } from "../src/lib/app-update";
import { translationChunks } from "../src/lib/ai";
import { classify } from "../src/lib/classify";
import { dedupeEvents, localRange, shareCoordinates, sortEvents, type DayEvent } from "../src/lib/events";
import { parseDvach, parsePanorama } from "../src/lib/boards";
import { importance } from "../src/lib/importance";
import { parseFeed } from "../src/lib/rss";
import { classifyInterests } from "../src/lib/interests";
import { categoriesOf, cardLabels, countCategories } from "../src/lib/taxonomy";
import { activeFilters, EMPTY_FILTERS, feedParams, toggleCategory } from "../src/lib/filters";
import { eventNodes } from "../src/lib/event-categories";
import { rankCards } from "../src/lib/rank";
import { isMetal } from "../src/lib/metal";
import { buildStory, isMuted } from "../src/lib/mute";
import { pickToday } from "../src/lib/today";
import { decodeText } from "../src/lib/net";
import { htmlToText, stripHtml, toParagraphs } from "../src/lib/text";
import { parseVlEvents, vlSlot } from "../src/lib/vl-afisha";
import type { ClusterCard } from "../src/lib/types";

const hidden = (title: string, mode: "one" | "similar" | "topic" = "one") => [buildStory("x", title, mode)];

test("hiding one story removes only it and its retellings", () => {
  const list = hidden("Собянин открыл новую станцию метро на юге Москвы");
  assert.equal(isMuted("На юге Москвы открыли станцию метро, сообщил Собянин", list), true);
  assert.equal(isMuted("Собянин рассказал о ремонте метро", list), false);
});

test("\"similar\" needs two words of the story, \"topic\" needs one", () => {
  const idea = { topic: "криптовалюты", similar: ["биткоин", "криптобиржа", "курс"], topicWords: ["биткоин", "блокчейн", "криптовалюта"] };
  const similar = [buildStory("x", "Курс биткоина обновил максимум на криптобирже", "similar", idea)];
  const topic = [buildStory("x", "Курс биткоина обновил максимум на криптобирже", "topic", idea)];
  assert.equal(isMuted("Криптобиржа приостановила вывод биткоинов", similar), true);
  assert.equal(isMuted("В банке обсудили блокчейн", similar), false);
  assert.equal(isMuted("В банке обсудили блокчейн", topic), true);
  assert.equal(isMuted("Курс доллара снизился", topic), false);
});

test("a restored story has no influence left", () => {
  assert.equal(isMuted("Криптобиржа приостановила вывод биткоинов", []), false);
});

test("AI news is tagged without a science word", () => {
  assert.ok(classify("Искусственный интеллект научился писать код").tags.includes("ai"));
  assert.ok(classify("OpenAI представила новую модель GPT").tags.includes("ai"));
  assert.equal(classify("Искусственное дыхание спасло пловца").tags.includes("ai"), false);
});

test("interests find AI, data and statistics but not \"a series of attacks\"", () => {
  assert.deepEqual(classifyInterests("Теория вероятностей объяснила парадокс").subs, ["stats"]);
  assert.deepEqual(classifyInterests("OpenAI представила новую модель").subs, ["ai"]);
  assert.equal(classifyInterests("A series of attacks on the city").interests.length, 0);
  assert.deepEqual(classifyInterests("Сталин велел создать нейросеть", ["humor"]).interests, ["humor"]);
  assert.deepEqual(classifyInterests("Три интервала слияния", ["data"], ["sql"]).subs, ["sql"]);
});

test("panorama.pub front page gives titles with pictures", () => {
  const html = `<a href="/news/kot-izbran" data-ui2-ajax class="x" data-bg-image-webp="https://panorama.pub/a.webp" data-bg-image-jpeg="https://panorama.pub/a.jpg" > <div class="t"> Кот избран мэром </div> </a>`;
  const listed = `<a href="/news/drugoe" class="y"> <div><picture><img loading="lazy" src="https://panorama.pub/b.jpg"></picture></div> <div class="pt-2"> <div class="flex text-xs"> <div> 12 </div> </div> Второй заголовок </div> <div class="mt-1 flex text-xs"> <div> 17 </div> </div> </a>`;
  assert.deepEqual(parsePanorama(html + listed).map((entry) => entry.title), ["Кот избран мэром", "Второй заголовок"]);
  const [item] = parsePanorama(html + html);
  assert.equal(item.title, "Кот избран мэром");
  assert.equal(item.imageUrl, "https://panorama.pub/a.jpg");
  assert.equal(parsePanorama(html + html).length, 1);
});

test("2ch threads keep their words and picture; stale and pinned are dropped", () => {
  const now = 1_800_000_000_000;
  const thread = (num: number, subject: string, extra = {}) => ({ num, subject, posts_count: 50, timestamp: now / 1000 - 3600, sticky: "0", ...extra });
  const file = { path: "/mu/src/1/a.jpg", thumbnail: "/mu/thumb/1/as.jpg", size: 100 };
  const json = JSON.stringify({
    threads: [
      thread(1, "Тред про постпанк", { files: [file] }),
      thread(2, "Какая же это хуйня", { files: [{ ...file, size: 5000 }] }),
      thread(3, "Закреплённый тред", { sticky: "5" }),
      thread(4, "Старый тред про панк", { timestamp: 1 }),
    ],
  });
  assert.deepEqual(
    parseDvach(json, now).map((item) => item.imageUrl),
    ["https://2ch.hk/mu/src/1/a.jpg", "https://2ch.hk/mu/thumb/1/as.jpg"],
  );
});

test("the daily list is short and keeps places for own interests", () => {
  const now = 1e12;
  const card = (id: string, sources: number, interests: string[] = []) =>
    ({
      id,
      interests,
      sources: Array.from({ length: sources }, (_, i) => ({ id: String(i), name: "" })),
      publishedAt: new Date(now - 3_600_000).toISOString(),
    }) as unknown as ClusterCard;
  const news = Array.from({ length: 12 }, (_, i) => card(`n${i}`, (i % 3) + 1));
  const list = pickToday(news, [card("a", 1, ["data"]), card("m", 1, ["music"])], now);
  assert.equal(list.length, 7);
  assert.equal(list[0].reason, "пишут 3 издания");
  assert.deepEqual(list.slice(-2).map((item) => item.card.id), ["a", "m"]);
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

test("a story gets category, subcategory and sub-subcategory", () => {
  const cats = categoriesOf("news", "ВСУ нанесли удар беспилотниками по Белгороду");
  assert.ok(cats.includes("n.war") && cats.includes("n.war.ukraine") && cats.includes("n.war.ukraine.strikes"));
  assert.deepEqual(categoriesOf("news", "Ударный труд на стройке").filter((id) => id.startsWith("n.war")), []);
  assert.ok(categoriesOf("interests", "Группа выпустила новый гранж-альбом").includes("i.music.punk.grunge"));
  assert.deepEqual(categoriesOf("interests", "Сталин велел создать нейросеть", ["humor"]), ["i.humor"]);
  assert.deepEqual(cardLabels(cats).map((tag) => tag.label).includes("Удары и атаки"), true);
});

test("a source hint fills the category even without words", () => {
  assert.deepEqual(categoriesOf("interests", "Land of Talk", ["music"]), ["i.music"]);
  assert.deepEqual(categoriesOf("interests", "Три интервала", ["data"], ["sql"]), ["i.data", "i.data.sql"]);
});

test("category choices replace their parents and children, counts include parents", () => {
  assert.deepEqual(toggleCategory(["n.war"], "n.war.ukraine"), ["n.war.ukraine"]);
  assert.deepEqual(toggleCategory(["n.war.ukraine", "n.sport"], "n.war"), ["n.sport", "n.war"]);
  assert.deepEqual(toggleCategory(["n.sport"], "n.sport"), []);
  assert.deepEqual(countCategories([{ cats: ["n.war"] }, { cats: ["n.war", "n.war.ukraine"] }]), { "n.war": 2, "n.war.ukraine": 1 });
});

test("filters travel to the feed and show what is on", () => {
  const filters = { ...EMPTY_FILTERS, cats: ["n.war", "n.sport"], unreadOnly: true };
  assert.equal(feedParams(filters).get("cats"), "n.war,n.sport");
  assert.deepEqual(activeFilters(filters, []).map((item) => item.label), ["Война", "Спорт", "Непросмотренные"]);
});

test("a feed with blank lines before the declaration is still read", () => {
  const xml = `\n\n<?xml version="1.0"?><rss><channel><item><title>Новость</title><link>/a</link></item></channel></rss>`;
  assert.equal(parseFeed(xml, "https://example.com/feed/")[0].url, "https://example.com/a");
});

test("Google News headlines lose the site name, Russian scene gets its own place", () => {
  const xml = `<rss><channel><item><title>Новый альбом - Горький Медиа</title><link>https://example.com/a</link><source url="https://gorky.media">Горький Медиа</source></item></channel></rss>`;
  assert.equal(parseFeed(xml)[0].title, "Новый альбом");
  assert.ok(categoriesOf("interests", "Концерт в Чите", ["music"], ["local"]).includes("i.music.local"));
});

test("metal music is dropped, metal as a material is not", () => {
  for (const title of ["BLACK METAL THREAD #161", "Nu Metal Thread 2026", "DSBM THREAD", "Новый альбом метал-группы", "Фестиваль металкора"]) {
    assert.equal(isMetal(title, true), true, title);
  }
  assert.equal(isMetal("Цены на металл выросли на бирже", false), false);
  assert.equal(isMetal("День металлурга отметили концертом", true), false);
  assert.equal(isMetal("Панк-группа выпустила альбом", true), false);
});

test("an event has category, group and subgroup", () => {
  assert.deepEqual(eventNodes({ lane: "stage", sub: "music", title: "Вечер джаза" }), ["stage", "stage.music", "stage.music.jazz"]);
  assert.deepEqual(eventNodes({ lane: "sport", sub: "sport", title: "Йога в парке" }), ["sport", "sport.sport", "sport.sport.yoga"]);
});

test("with a category chosen, stories about it in the headline go first", () => {
  const now = 1e12;
  const card = (id: string, hours: number, titleCats: string[], source = id) =>
    ({ id, cats: ["n.war"], titleCats, sources: [{ id: source, name: source }], publishedAt: new Date(now - hours * 3_600_000).toISOString() }) as ClusterCard;
  const cards = [card("mention", 1, []), card("headline", 6, ["n.war"])];
  assert.deepEqual(rankCards(cards, ["n.war"], "smart", now).map((item) => item.id), ["headline", "mention"]);
  assert.deepEqual(rankCards(cards, [], "smart", now).map((item) => item.id), ["mention", "headline"]);
  const many = [card("a", 1, [], "tass"), card("b", 2, [], "tass"), card("c", 3, [], "tass"), card("d", 9, [], "rbc")];
  assert.deepEqual(rankCards(many, ["n.sport"], "smart", now).map((item) => item.id), ["a", "b", "d", "c"]);
});
