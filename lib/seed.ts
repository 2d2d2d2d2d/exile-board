import type { Post } from "./types";

/**
 * SAMPLE DATA for demo mode only. These are invented example posts so the UI
 * can be evaluated before Supabase is wired up. They are labelled as sample
 * data in the UI and must never be presented as real community posts.
 */

function hoursAgo(h: number): string {
  return new Date(Date.now() - h * 3_600_000).toISOString();
}

type SeedInput = Omit<
  Post,
  | "myVote" | "removed" | "duplicateOf" | "isSample" | "authorId" | "createdAt"
  | "communityPoints" | "displayAffectedCount" | "displaySupportCount"
> & { ageHours: number; authorId?: string };

const SEED: SeedInput[] = [
  // ---- PoE 2 ----
  {
    id: "sample-poe2-1", game: "poe2", category: "bugs", status: "open",
    title: "Disconnect when entering maps after the latest patch",
    description: "Since the last patch I get disconnected to the login screen roughly one in three times when entering a map portal. The map instance is sometimes consumed. Wired connection, EU gateway, no issues in campaign areas.",
    tags: ["Maps", "Endgame"], authorName: "SampleExileOne", patchLabel: "PoE2 1.0",
    ageHours: 5, affectedCount: 1284, cantReproduceCount: 96, supportCount: 0, opposeCount: 0,
  },
  {
    id: "sample-poe2-2", game: "poe2", category: "qol-ui", status: "open",
    title: "Let us search the passive tree by keyword",
    description: "A search box on the passive tree that highlights matching nodes (like searching 'minion' or 'block') would save alt-tabbing to a planner for basic questions.",
    tags: ["Skills", "Accessibility"], authorName: "SampleExileTwo", patchLabel: "PoE2 1.0",
    ageHours: 26, affectedCount: 0, cantReproduceCount: 0, supportCount: 3421, opposeCount: 118,
  },
  {
    id: "sample-poe2-3", game: "poe2", category: "performance-technical", status: "open",
    title: "Severe FPS drops in dense breach encounters",
    description: "Frame rate drops from 120 to under 25 during breach splinter explosions on a high-end GPU. Lowering settings does not help much; seems CPU/particle bound.",
    tags: ["Endgame", "Maps"], authorName: "SampleExileThree", patchLabel: "PoE2 1.0",
    ageHours: 11, affectedCount: 0, cantReproduceCount: 0, supportCount: 2107, opposeCount: 203,
  },
  {
    id: "sample-poe2-4", game: "poe2", category: "bugs", status: "open",
    title: "Minions get stuck behind doors in campaign zones",
    description: "Summoned minions frequently stop following after passing through narrow doorways and only teleport back after moving two screens away. Very noticeable in Act 2 interiors.",
    tags: ["Minions", "Campaign"], authorName: "SampleExileFour", patchLabel: "PoE2 1.0",
    ageHours: 49, affectedCount: 763, cantReproduceCount: 141, supportCount: 0, opposeCount: 0,
  },
  {
    id: "sample-poe2-5", game: "poe2", category: "gameplay-balance", status: "open",
    title: "Respec costs punish experimentation too early",
    description: "Gold respec costs ramp up before players understand their build. Cheaper respecs until endgame would encourage trying different skills instead of following a guide from level 1.",
    tags: ["Skills", "Campaign"], authorName: "SampleExileFive", patchLabel: "PoE2 1.0",
    ageHours: 72, affectedCount: 0, cantReproduceCount: 0, supportCount: 2890, opposeCount: 964,
  },
  {
    id: "sample-poe2-6", game: "poe2", category: "qol-ui", status: "implemented",
    title: "Show item level and quality on ground item labels",
    description: "Optional loot-filter style display of item level on the ground label would reduce pickup-and-check friction while mapping.",
    tags: ["Items", "Maps"], authorName: "SampleExileSix", patchLabel: "PoE2 1.0",
    ageHours: 400, affectedCount: 0, cantReproduceCount: 0, supportCount: 1980, opposeCount: 87,
  },
  {
    id: "sample-poe2-7", game: "poe2", category: "bugs", status: "fixed",
    title: "Controller players cannot assign skills to the second weapon set",
    description: "On gamepad, opening the skill assignment panel while weapon set II is active still edits weapon set I. PC mouse/keyboard works correctly.",
    tags: ["Controller", "Console", "Skills"], authorName: "SampleExileSeven", patchLabel: "PoE2 1.0",
    ageHours: 300, affectedCount: 512, cantReproduceCount: 38, supportCount: 0, opposeCount: 0,
  },
  {
    id: "sample-poe2-8", game: "poe2", category: "other-feedback", status: "open",
    title: "Campaign boss fights are the highlight — more like these in endgame",
    description: "The campaign bosses with readable mechanics are excellent. Endgame bosses leaning on one-shot area denial feel worse by comparison; more mechanical fights, fewer stat checks.",
    tags: ["Bosses", "Campaign", "Endgame"], authorName: "SampleExileEight", patchLabel: "PoE2 1.0",
    ageHours: 30, affectedCount: 0, cantReproduceCount: 0, supportCount: 1544, opposeCount: 391,
  },
  {
    id: "sample-poe2-9", game: "poe2", category: "gameplay-balance", status: "open",
    title: "Currency exchange fees make small trades pointless",
    description: "The flat gold fee per exchange order eats the margin on small currency trades, pushing players back to whisper-based trading for anything under a few exalted.",
    tags: ["Trade", "Economy"], authorName: "SampleExileNine", patchLabel: "PoE2 1.0",
    ageHours: 96, affectedCount: 0, cantReproduceCount: 0, supportCount: 1205, opposeCount: 512,
  },
  {
    id: "sample-poe2-10", game: "poe2", category: "performance-technical", status: "open",
    title: "Loading screens between hideout and town take 20+ seconds",
    description: "Intermittently, loading into town or hideout takes over 20 seconds on an NVMe SSD. Restarting the client fixes it for a while, suggesting a cache/memory issue.",
    tags: ["Console"], authorName: "SampleExileTen", patchLabel: "PoE2 1.0",
    ageHours: 8, affectedCount: 0, cantReproduceCount: 0, supportCount: 688, opposeCount: 44,
  },
  // ---- PoE 1 ----
  {
    id: "sample-poe1-1", game: "poe1", category: "bugs", status: "open",
    title: "Trade whispers sometimes never arrive for listed items",
    description: "Items listed in a public stash tab occasionally do not appear in trade search, or whispers from buyers never arrive, until the tab is toggled private/public again.",
    tags: ["Trade", "Economy"], authorName: "SampleExileEleven", patchLabel: "PoE1 3.29",
    ageHours: 14, affectedCount: 932, cantReproduceCount: 210, supportCount: 0, opposeCount: 0,
  },
  {
    id: "sample-poe1-2", game: "poe1", category: "qol-ui", status: "open",
    title: "Bulk delete / sort tools for remove-only stash tabs",
    description: "Standard players accumulate dozens of remove-only tabs. A 'vendor all' or sort-into-affinity-tabs action per tab would clear years of clutter.",
    tags: ["Items"], authorName: "SampleExileTwelve", patchLabel: "PoE1 3.29",
    ageHours: 55, affectedCount: 0, cantReproduceCount: 0, supportCount: 2650, opposeCount: 96,
  },
  {
    id: "sample-poe1-3", game: "poe1", category: "gameplay-balance", status: "open",
    title: "League mechanic rewards are too concentrated in one strategy",
    description: "One atlas strategy currently out-earns everything else by a wide margin, so build and strategy diversity collapses a week into the league. Flatten the top end, raise the rest.",
    tags: ["Endgame", "Economy", "Maps"], authorName: "SampleExileThirteen", patchLabel: "PoE1 3.29",
    ageHours: 20, affectedCount: 0, cantReproduceCount: 0, supportCount: 1712, opposeCount: 803,
  },
  {
    id: "sample-poe1-4", game: "poe1", category: "bugs", status: "open",
    title: "Game crashes when opening the atlas passive tree",
    description: "Opening the atlas passive tree after completing a map crashes the client to desktop about half the time. No error message; happens on both DirectX 12 and Vulkan.",
    tags: ["Endgame", "Maps"], authorName: "SampleExileFourteen", patchLabel: "PoE1 3.29",
    ageHours: 3, affectedCount: 421, cantReproduceCount: 67, supportCount: 0, opposeCount: 0,
  },
  {
    id: "sample-poe1-5", game: "poe1", category: "performance-technical", status: "open",
    title: "Shader compilation stutter every league start",
    description: "First hours of each league stutter badly while shaders compile, even on hardware that ran the previous league smoothly. Pre-compilation or a persistent cache would help.",
    tags: ["Maps"], authorName: "SampleExileFifteen", patchLabel: "PoE1 3.29",
    ageHours: 130, affectedCount: 0, cantReproduceCount: 0, supportCount: 1408, opposeCount: 121,
  },
  {
    id: "sample-poe1-6", game: "poe1", category: "qol-ui", status: "implemented",
    title: "Let loot filters hide items by base type quality",
    description: "Filter syntax for quality thresholds on bases would cut ground clutter in high-quantity maps without hiding crafting bases.",
    tags: ["Items", "Crafting"], authorName: "SampleExileSixteen", patchLabel: "PoE1 3.29",
    ageHours: 600, affectedCount: 0, cantReproduceCount: 0, supportCount: 990, opposeCount: 54,
  },
  {
    id: "sample-poe1-7", game: "poe1", category: "other-feedback", status: "open",
    title: "Keep private leagues affordable for small friend groups",
    description: "Private league pricing makes sense for streamers but is steep for a group of five friends. A small-group tier would keep more people playing between leagues.",
    tags: ["Guilds"], authorName: "SampleExileSeventeen", patchLabel: "PoE1 3.29",
    ageHours: 80, affectedCount: 0, cantReproduceCount: 0, supportCount: 764, opposeCount: 188,
  },
  {
    id: "sample-poe1-8", game: "poe1", category: "bugs", status: "duplicate",
    title: "Disconnects entering maps",
    description: "Getting disconnected when entering maps since the patch. (Sample duplicate entry, merged into the main report.)",
    tags: ["Maps"], authorName: "SampleExileEighteen", patchLabel: "PoE1 3.29",
    ageHours: 16, affectedCount: 88, cantReproduceCount: 5, supportCount: 0, opposeCount: 0,
  },
];

export function seedPosts(): Post[] {
  return SEED.map((s) => {
    const { ageHours, ...rest } = s;
    return {
      ...rest,
      authorId: s.authorId ?? `sample-author-${s.id}`,
      createdAt: hoursAgo(ageHours),
      duplicateOf: s.id === "sample-poe1-8" ? "sample-poe1-4" : null,
      removed: false,
      myVote: null,
      isSample: true,
      // Demo samples are invented, not community-sourced: never seeded,
      // no source threads.
      isSeeded: false,
      sources: [],
      community: null,
      communityPoints: 0,
      displayAffectedCount: s.affectedCount,
      displaySupportCount: s.supportCount,
    };
  });
}
