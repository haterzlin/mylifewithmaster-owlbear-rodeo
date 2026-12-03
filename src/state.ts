export type Role = "GM" | "PLAYER";

export type Servant = {
  id: string;
  name: string;
  ownerId: string;
  selfHatred: number;
  fatigue: number;
  moreHuman: string;
  lessHuman: string;
  background: string;
  acquaintances: { id: string; name: string; love: number; description: string }[];
};

export type GameState = {
  master: { name: string; description: string; reason: number; fear: number };
  environment: string;
  servants: Servant[];
  finaleServantId?: string;
};

export type FeedEntry = { id: string; createdAt: number; cs: string; en: string };

export type ActionKind = "violence" | "villainy" | "approach";
export type BonusKind = "none" | "intimacy" | "despair" | "honesty";

export type DiceRoll = { dice: number; rolls: number[]; total: number };

export const emptyState: GameState = {
  master: { name: "", description: "", reason: 0, fear: 0 },
  environment: "",
  servants: [],
};

const MAX_NUMBER = 100;
const MAX_TEXT = 2_000;
const MAX_FEED_ENTRIES = 10;

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function text(value: unknown, fallback = "") {
  return typeof value === "string" ? value.slice(0, MAX_TEXT) : fallback;
}

function number(value: unknown, fallback = 0) {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.min(MAX_NUMBER, value)) : fallback;
}

function id(value: unknown, fallback: string) {
  const result = text(value).trim();
  return result.slice(0, 100) || fallback;
}

export function normalizeFeed(value: unknown): FeedEntry[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const entry = record(item);
    const cs = text(entry.cs);
    const en = text(entry.en);
    if (!cs || !en) return [];
    return [{ id: id(entry.id, `${cs}:${en}`), createdAt: typeof entry.createdAt === "number" && Number.isFinite(entry.createdAt) ? entry.createdAt : 0, cs, en }];
  }).filter((entry, index, entries) => entries.findIndex((item) => item.id === entry.id) === index).sort((left, right) => right.createdAt - left.createdAt).slice(0, MAX_FEED_ENTRIES);
}

export function addFeedEntry(feed: FeedEntry[], entry: FeedEntry): FeedEntry[] {
  return [entry, ...feed.filter((item) => item.id !== entry.id)].slice(0, MAX_FEED_ENTRIES);
}

export function feedFromMetadata(metadata: Record<string, unknown>): FeedEntry[] {
  const individualEntries = Object.entries(metadata)
    .filter(([key]) => key.startsWith("com.mujzivotspanem/feed/"))
    .map(([, value]) => value);
  return normalizeFeed([...(Array.isArray(metadata["com.mujzivotspanem/feed"]) ? metadata["com.mujzivotspanem/feed"] : []), ...individualEntries]);
}

export function normalizeState(value: Partial<GameState> | undefined): GameState {
  const source = record(value);
  const master = record(source.master);
  const oldAcquaintances = Array.isArray(source.acquaintances) ? source.acquaintances.filter((item) => Object.values(record(item)).length > 0).map((item, index) => {
    const acquaintance = record(item);
    return {
      id: id(acquaintance.id, `acquaintance-${index}`),
      name: text(acquaintance.name),
    };
  }) : [];
  const servants = Array.isArray(source.servants) ? source.servants.filter((item) => Object.values(record(item)).length > 0).map((item, index) => {
    const servant = record(item);
    const links = Array.isArray(servant.acquaintances) ? servant.acquaintances.filter((link) => Object.values(record(link)).length > 0).map((link, linkIndex) => {
      const acquaintance = record(link);
      const legacy = oldAcquaintances.find((item) => item.id === id(acquaintance.acquaintanceId, ""));
      return {
        id: id(acquaintance.id, legacy?.id || `acquaintance-${index}-${linkIndex}`),
        name: text(acquaintance.name, legacy?.name || ""),
        love: number(acquaintance.love),
        description: text(acquaintance.description),
      };
    }).filter((link) => link.name) : [];
    const migratedLinks = links.length ? links : oldAcquaintances.map((item) => ({ ...item, love: 0, description: "" }));
    return {
      id: id(servant.id, `servant-${index}`),
      name: text(servant.name),
      ownerId: id(servant.ownerId, "unknown"),
      selfHatred: number(servant.selfHatred),
      fatigue: number(servant.fatigue),
      moreHuman: text(servant.moreHuman),
      lessHuman: text(servant.lessHuman),
      background: text(servant.background),
      acquaintances: migratedLinks,
    };
  }) : [];
  return {
    master: {
      name: text(master.name),
      description: text(master.description),
      reason: number(master.reason),
      fear: number(master.fear),
    },
    environment: text(source.environment),
    servants,
    finaleServantId: typeof source.finaleServantId === "string" ? source.finaleServantId.slice(0, 100) : undefined,
  };
}

function sameValue(left: unknown, right: unknown) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function mergeRecord<T extends Record<string, any>>(base: T, changed: T, latest: T): T {
  const merged = { ...latest } as Record<string, any>;
  Object.keys(changed).forEach((key) => {
    if (!sameValue(changed[key], base[key])) merged[key] = changed[key];
  });
  return merged as T;
}

function mergeById<T extends { id: string }>(base: T[], changed: T[], latest: T[], mergeItem: (base: T, changed: T, latest: T) => T): T[] {
  const result = [...latest];
  base.forEach((baseItem) => {
    const changedItem = changed.find((item) => item.id === baseItem.id);
    const latestIndex = result.findIndex((item) => item.id === baseItem.id);
    if (!changedItem) {
      if (latestIndex >= 0 && sameValue(result[latestIndex], baseItem)) result.splice(latestIndex, 1);
    } else if (latestIndex >= 0) {
      result[latestIndex] = mergeItem(baseItem, changedItem, result[latestIndex]);
    }
  });
  changed.filter((item) => !base.some((baseItem) => baseItem.id === item.id)).forEach((item) => {
    if (!result.some((latestItem) => latestItem.id === item.id)) result.push(item);
  });
  return result;
}

export function mergeStateChanges(base: GameState, changed: GameState, latest: GameState): GameState {
  const merged = mergeRecord(base, changed, latest);
  merged.master = mergeRecord(base.master, changed.master, latest.master);
  merged.servants = mergeById(base.servants, changed.servants, latest.servants, (baseServant, changedServant, latestServant) => {
    const servant = mergeRecord(baseServant, changedServant, latestServant);
    servant.acquaintances = mergeById(baseServant.acquaintances, changedServant.acquaintances, latestServant.acquaintances, (baseAcquaintance, changedAcquaintance, latestAcquaintance) => mergeRecord(baseAcquaintance, changedAcquaintance, latestAcquaintance));
    return servant;
  });
  if (sameValue(changed.finaleServantId, base.finaleServantId)) merged.finaleServantId = latest.finaleServantId;
  return merged;
}

export function canEditServant(role: Role, playerId: string, servant: Servant) {
  return role === "GM" || servant.ownerId === playerId;
}

export function canEditLove(role: Role) {
  return role === "GM";
}

export function validStartingStats(selfHatred: number, fatigue: number) {
  return Number.isInteger(selfHatred) && Number.isInteger(fatigue)
    && selfHatred >= 0 && fatigue >= 0 && selfHatred + fatigue === 3;
}

export function addAcquaintance(state: GameState, servantId: string, acquaintance: { id: string; name: string; description: string }): GameState {
  return {
    ...structuredClone(state),
    servants: state.servants.map((servant) => servant.id !== servantId ? servant : ({
      ...servant,
      acquaintances: [...servant.acquaintances, { ...acquaintance, love: 0 }],
    })),
  };
}

export function removeAcquaintance(state: GameState, servantId: string, acquaintanceId: string): GameState {
  return {
    ...structuredClone(state),
    servants: state.servants.map((servant) => ({
      ...servant,
      acquaintances: servant.id === servantId ? servant.acquaintances.filter((link) => link.id !== acquaintanceId) : servant.acquaintances,
    })),
  };
}

export function rollDice(dice: number, sides = 4, random = Math.random): DiceRoll {
  const count = Math.max(1, Math.min(MAX_NUMBER, Math.floor(Number.isFinite(dice) ? dice : 1)));
  const safeSides = Math.max(1, Math.min(MAX_NUMBER, Math.floor(Number.isFinite(sides) ? sides : 4)));
  const rolls = Array.from({ length: count }, () => Math.floor(random() * safeSides) + 1);
  return { dice: count, rolls, total: rolls.reduce((sum, roll) => sum + (safeSides === 4 && roll === 4 ? 0 : roll), 0) };
}

export function poolSize(value: number) {
  return Math.max(1, Math.min(MAX_NUMBER, Math.floor(Number.isFinite(value) ? value : 1)));
}

export type EpilogueKind = "escape" | "killed" | "selfDestruct" | "joinVillagers" | "sourceOfFear" | "newMaster";

export function epilogueOptions(servant: Servant, reason: number): EpilogueKind[] {
  const love = servant.acquaintances.reduce((sum, link) => sum + link.love, 0);
  const options: EpilogueKind[] = [];
  if (servant.fatigue > reason + servant.selfHatred) options.push("escape");
  if (servant.selfHatred + servant.fatigue > love + reason) options.push("killed");
  if (servant.selfHatred > servant.fatigue + reason) options.push("selfDestruct");
  if (love + reason > servant.selfHatred + servant.fatigue) options.push("joinVillagers");
  if (love === 0) options.push("sourceOfFear");
  if (servant.selfHatred + servant.fatigue === love + reason) options.push("newMaster");
  return options;
}

export function wouldTriggerHorror(servant: Servant, kind: ActionKind, won: boolean, tied: boolean, reason: number) {
  if (tied) return false;
  const selfHatredIncrease = kind === "approach" ? !won : won;
  const love = servant.acquaintances.reduce((sum, link) => sum + link.love, 0);
  return servant.selfHatred + (selfHatredIncrease ? 1 : 0) > love + reason;
}

export function applyActionOutcome(state: GameState, servantId: string, kind: ActionKind, acquaintanceId: string, won: boolean, horror = false, helperId?: string, tied = false): GameState {
  if (tied) return structuredClone(state);
  const result = {
    ...structuredClone(state),
    servants: state.servants.map((servant) => {
      if (servant.id !== servantId) return servant;
      if (kind === "approach") return {
        ...servant,
        selfHatred: servant.selfHatred + (won || horror ? 0 : 1),
        acquaintances: servant.acquaintances.map((link) => link.id === acquaintanceId ? { ...link, love: link.love + 1 } : link),
      };
      return {
        ...servant,
        selfHatred: servant.selfHatred + (won && !horror ? 1 : 0),
        fatigue: servant.fatigue + (!won && kind === "violence" ? 1 : 0),
      };
    }),
  };
  if (helperId && !won) {
    result.servants = result.servants.map((servant) => servant.id === helperId
      ? { ...servant, selfHatred: servant.selfHatred + (kind === "approach" ? 1 : 0), fatigue: servant.fatigue + (kind === "violence" ? 1 : 0) }
      : servant);
  }
  return result;
}

export function applyFinaleOutcome(state: GameState, servantId: string, won: boolean, tied = false, helperIds: string[] = []): GameState {
  return {
    ...structuredClone(state),
    servants: state.servants.map((servant) => !won && !tied && (servant.id === servantId || helperIds.includes(servant.id))
      ? { ...servant, fatigue: servant.fatigue + 1 }
      : servant),
    finaleServantId: won ? undefined : state.finaleServantId,
  };
}
