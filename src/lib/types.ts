export type Topic =
  | "politics"
  | "economy"
  | "science"
  | "society"
  | "incidents";

export type ScienceTag =
  | "ai"
  | "space"
  | "medicine"
  | "industry"
  | "physics"
  | "biology"
  | "theory"
  | "engineering";

export type Country =
  | "world"
  | "russia"
  | "china"
  | "usa"
  | "ukraine"
  | "europe"
  | "other";

export type Recency = "hour" | "today" | "3days" | "week" | "custom";

export type AiButtonAction =
  | "important"
  | "smart"
  | "unread"
  | "attention";

export type ProviderId =
  | "openai"
  | "anthropic"
  | "google"
  | "xai"
  | "openrouter"
  | "deepseek"
  | "custom";

export type FeedShelf = "news" | "interests";
export type FeedLane = "main" | "platforms";
export type FeedView = "feed" | "bookmarks" | "watch";
export type WatchKind = "story" | "topic";

export type InterestId =
  | "music"
  | "books"
  | "series"
  | "thought"
  | "person"
  | "study"
  | "data"
  | "humor"
  | "past"
  | "philosophy";

export type InterestSub =
  | "underground"
  | "trends"
  | "reading"
  | "art"
  | "shows"
  | "justice"
  | "vices"
  | "evolution"
  | "biology"
  | "brain"
  | "personality"
  | "society"
  | "local"
  | "ai"
  | "sql"
  | "stats"
  | "english"
  | "daily"
  | "homeland";

export type AgentMode = "chat" | "deep" | "science" | "plan";

export type Complexity = "brief" | "normal" | "deep";

export interface SourceDef {
  id: string;
  name: string;
  feedUrl: string;
  fallbackUrl?: string;
  homepage: string;
  language: "ru" | "en" | "mixed";
  kind: "news" | "economy" | "science" | "agency";
  shelf?: "news" | "interest" | "platform";
  interests?: InterestId[];
  /** Refinement every story of this source gets, whatever its headline says. */
  subs?: InterestSub[];
  enabled: boolean;
  builtin: boolean;
  note?: string;
}

export interface ArticleRecord {
  id: string;
  sourceId: string;
  sourceName: string;
  url: string;
  title: string;
  titleRu: string | null;
  summary: string;
  summaryRu: string | null;
  body: string | null;
  bodyRu: string | null;
  imageUrl: string | null;
  publishedAt: string;
  language: string;
  topics: Topic[];
  tags?: ScienceTag[];
  countries: Country[];
  modes: string[];
  clusterId: string;
  attention: boolean;
  attentionReason: string | null;
  viewed: boolean;
  originHint: string | null;
  fetchedBody: boolean;
  /** The article page was already asked for a picture. */
  imageTried?: boolean;
  /** Raised when text extraction changes, so old bodies are fetched and translated again. */
  textVersion?: number;
}

export interface ClusterCard {
  /** Taxonomy ids, parents included. */
  cats: string[];
  /** The same, found in the headline alone. */
  titleCats?: string[];
  id: string;
  title: string;
  titleOriginal: string;
  summary: string;
  imageUrl: string | null;
  publishedAt: string;
  sources: { id: string; name: string }[];
  articleIds: string[];
  topics: Topic[];
  tags: ScienceTag[];
  interests: InterestId[];
  countries: Country[];
  modes: string[];
  attention: boolean;
  viewed: boolean;
  translated: boolean;
  multiSource: boolean;
  hasOrigin: boolean;
  language: string;
  opinion: boolean;
  bookmarked?: boolean;
  watched?: boolean;
}

export interface BookmarkRecord {
  id: string;
  cardId: string;
  title: string;
  createdAt: string;
}

export interface WatchRecord {
  id: string;
  kind: WatchKind;
  title: string;
  cardId: string | null;
  tokens: string[];
  createdAt: string;
}

export interface WatchUpdate {
  id: string;
  title: string;
  sourceName: string;
  publishedAt: string;
  summary: string;
}

export interface WatchView extends WatchRecord {
  updates: WatchUpdate[];
}

export interface FeedFilters {
  recency: Recency;
  customFrom?: string;
  customTo?: string;
  countries: Country[];
  sources: string[];
  unreadOnly: boolean;
  multiOnly: boolean;
  attentionOnly: boolean;
  shelf?: FeedShelf;
  lane?: FeedLane;
  view?: FeedView;
  savedIds?: string[];
  watchKind?: WatchKind | null;
  query?: string;
  sort?: "smart" | "fresh" | "important";
  /** Category ids from the taxonomy; a story passes if it is in any of them. */
  cats: string[];
}

export interface PublicSettings {
  provider: ProviderId;
  baseUrl: string;
  model: string;
  hasKey: boolean;
  keyHint: string;
  aiButton: AiButtonAction;
  refreshMinutes: number;
  attentionEnabled: boolean;
  learnHidden: boolean;
  hidden: { id: string; title: string; mode: "one" | "similar" | "topic"; words: string[]; topic?: string }[];
  sources: SourceDef[];
}

export interface TokenUsage {
  prompt: number;
  completion: number;
  total: number;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  promptTokens?: number;
  completionTokens?: number;
}

export interface ChatThread {
  id: string;
  parentId: string | null;
  title: string;
  mode: AgentMode;
  createdAt: string;
  updatedAt?: string;
}

export interface ChatUsageView {
  last: TokenUsage;
  chat: TokenUsage;
  contextLimit: number;
  remainingContext: number;
  balance?: string;
}

/** A filter the reader saved under a name. */
export type FilterSet = { id: string; name: string; filters: FeedFilters };
