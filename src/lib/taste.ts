import { completeChat } from "./ai";
import { getSetting, setSetting } from "./db";
import { buildStory, wordIdea, type HiddenStory, type HideIdea, type HideMode } from "./mute";

const KEEP = 200;

export async function hiddenStories(): Promise<HiddenStory[]> {
  const raw = await getSetting("hiddenStories");
  if (raw) {
    try {
      // Stories hidden by older versions have no mode: they hide only themselves and retellings.
      return (JSON.parse(raw) as Partial<HiddenStory>[]).map((story) => ({
        id: story.id || "",
        title: story.title || "Скрытая новость",
        mode: story.mode || "one",
        keys: story.keys || [],
        words: story.words,
        topic: story.topic,
      }));
    } catch {
      return [];
    }
  }
  // The first versions kept ids and titles in separate rows.
  let ids: string[] = [];
  try {
    ids = JSON.parse((await getSetting("hiddenIds")) || "[]") as string[];
  } catch {
    ids = [];
  }
  const stories: HiddenStory[] = [];
  for (const id of ids) {
    stories.push({ id, title: (await getSetting(`hiddenTitle:${id}`)) || "Скрытая новость", mode: "one", keys: [] });
  }
  if (stories.length) await save(stories);
  return stories;
}

async function save(stories: HiddenStory[]) {
  await setSetting("hiddenStories", JSON.stringify(stories.slice(-KEEP)));
}

export async function learnHiddenEnabled(): Promise<boolean> {
  return (await getSetting("learnHidden")) !== "0";
}

export async function hideCard(id: string, title: string, mode: HideMode = "one", idea?: HideIdea) {
  const stories = (await hiddenStories()).filter((story) => story.id !== id);
  await save([...stories, buildStory(id, title.slice(0, 180), mode, idea)]);
}

export async function restoreCard(id: string) {
  await save((await hiddenStories()).filter((story) => story.id !== id));
}

/** Keeps the stories hidden but stops them from hiding others. */
export async function clearLearning() {
  await save((await hiddenStories()).map((story) => ({ ...story, mode: "one", keys: [], words: [], topic: undefined })));
}

/** Asks the model what the story is about, so similar news is found without shared wording. */
export async function hideIdea(title: string): Promise<HideIdea> {
  const fallback = wordIdea(title);
  try {
    const answer = await completeChat({
      complexity: "brief",
      maxTokens: 250,
      system:
        'Читатель скрывает новость. Верни только JSON: {"topic":"тема одним-двумя словами","similar":[3-6 слов: участники и предмет этой новости],"topicWords":[3-8 характерных слов всей темы]}. Слова по-русски, в именительном падеже, без общих слов вроде «новости», «Россия», «заявил».',
      messages: [{ role: "user", content: title }],
    });
    const data = JSON.parse(answer.slice(answer.indexOf("{"), answer.lastIndexOf("}") + 1)) as Partial<HideIdea>;
    const list = (value: unknown) =>
      Array.isArray(value) ? value.filter((word): word is string => typeof word === "string").slice(0, 8) : [];
    const similar = list(data.similar);
    const topicWords = list(data.topicWords);
    if (!similar.length || !topicWords.length) return fallback;
    return { topic: String(data.topic || fallback.topic).slice(0, 40), similar, topicWords };
  } catch {
    return fallback;
  }
}
