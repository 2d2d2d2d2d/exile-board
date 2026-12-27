import type { Category, Game, PostStatus, SortMode } from "./types";

export const GAMES: { id: Game; label: string }[] = [
  { id: "poe2", label: "Path of Exile 2" },
  { id: "poe1", label: "Path of Exile 1" },
];

export const CATEGORIES: { id: Category; label: string }[] = [
  { id: "bugs", label: "Bugs" },
  { id: "qol-ui", label: "QoL & UI" },
  { id: "gameplay-balance", label: "Gameplay & Balance" },
  { id: "performance-technical", label: "Performance & Technical" },
  { id: "other-feedback", label: "Other Feedback" },
];

export const CATEGORY_LABELS: Record<Category, string> = Object.fromEntries(
  CATEGORIES.map((c) => [c.id, c.label]),
) as Record<Category, string>;

export const STATUSES: { id: PostStatus; label: string }[] = [
  { id: "open", label: "Open" },
  { id: "fixed", label: "Fixed" },
  { id: "implemented", label: "Implemented" },
  { id: "duplicate", label: "Duplicate" },
  { id: "closed", label: "Closed" },
];

export const STATUS_LABELS: Record<PostStatus, string> = Object.fromEntries(
  STATUSES.map((s) => [s.id, s.label]),
) as Record<PostStatus, string>;

export const SORTS: { id: SortMode; label: string }[] = [
  { id: "trending", label: "Trending" },
  { id: "top-week", label: "Top this week" },
  { id: "top-all", label: "Top all time" },
  { id: "new", label: "New" },
];

export const AREA_TAGS = [
  "Trade",
  "Endgame",
  "Campaign",
  "Skills",
  "Items",
  "Crafting",
  "Controller",
  "Console",
  "Maps",
  "Bosses",
  "Minions",
  "Economy",
  "Guilds",
  "Accessibility",
] as const;

export function isGame(v: string | null | undefined): v is Game {
  return v === "poe1" || v === "poe2";
}
export function isCategory(v: string | null | undefined): v is Category {
  return CATEGORIES.some((c) => c.id === v);
}
export function isStatus(v: string | null | undefined): v is PostStatus {
  return STATUSES.some((s) => s.id === v);
}
export function isSort(v: string | null | undefined): v is SortMode {
  return SORTS.some((s) => s.id === v);
}
