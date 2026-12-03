import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addAcquaintance,
  addFeedEntry,
  applyFinaleOutcome,
  applyActionOutcome,
  canEditLove,
  canEditServant,
  emptyState,
  epilogueOptions,
  feedFromMetadata,
  mergeStateChanges,
  normalizeState,
  normalizeFeed,
  poolSize,
  removeAcquaintance,
  rollDice,
  validStartingStats,
  wouldTriggerHorror,
} from "../src/state.ts";

const servant = {
  id: "servant-1",
  name: "Anna",
  ownerId: "player-1",
  selfHatred: 2,
  fatigue: 1,
  moreHuman: "",
  lessHuman: "",
  acquaintances: [],
};

test("normalization adds default values and empty acquaintances", () => {
  const state = normalizeState({ servants: [{ ...servant }] });
  assert.deepEqual(state.master, emptyState.master);
  assert.deepEqual(state.servants[0].acquaintances, []);
});

test("game log entries are merged without duplicates and limited to ten items", () => {
  const entries = Array.from({ length: 10 }, (_, index) => ({ id: `id-${index}`, createdAt: index, cs: `cs-${index}`, en: `en-${index}` }));
  assert.equal(addFeedEntry(entries, entries[4])[0].id, "id-4");
  assert.equal(addFeedEntry(entries, { id: "id-10", createdAt: 10, cs: "cs-10", en: "en-10" }).length, 10);
  assert.deepEqual(normalizeFeed([{ id: "a", cs: "A", en: "A" }, { id: "a", cs: "dup", en: "dup" }]), [{ id: "a", createdAt: 0, cs: "A", en: "A" }]);
});

test("feed synchronization loads newer entries from room metadata", () => {
  const oldEntry = { id: "old", createdAt: 1, cs: "Starý záznam", en: "Old entry" };
  const newEntry = { id: "new", createdAt: 2, cs: "Nový záznam", en: "New entry" };
  const result = feedFromMetadata({
    "com.mujzivotspanem/feed/old": oldEntry,
    "com.mujzivotspanem/feed/new": newEntry,
  });

  assert.deepEqual(result.map((entry) => entry.id), ["new", "old"]);
  assert.equal(result[0].cs, "Nový záznam");
});

test("normalization rejects invalid types and clamps numbers", () => {
  const state = normalizeState({
    master: { reason: Infinity, fear: "<script>" },
    environment: 42,
    servants: [null, { ...servant, selfHatred: 999999, acquaintances: "bad" }],
    acquaintances: "bad",
  });
  assert.equal(state.master.reason, 0);
  assert.equal(state.master.fear, 0);
  assert.equal(state.environment, "");
  assert.equal(state.servants.length, 1);
  assert.equal(state.servants[0].selfHatred, 100);
  assert.deepEqual(state.servants[0].acquaintances, []);
});

test("normalization adds a servant background", () => {
  assert.equal(normalizeState({ servants: [{ ...servant, background: "Dříve žil ve městě." }] }).servants[0].background, "Dříve žil ve městě.");
  assert.equal(normalizeState({ servants: [{ ...servant }] }).servants[0].background, "");
});

test("a player edits only their own servant, while the GM edits all servants", () => {
  assert.equal(canEditServant("PLAYER", "player-1", servant), true);
  assert.equal(canEditServant("PLAYER", "player-2", servant), false);
  assert.equal(canEditServant("GM", "player-2", servant), true);
});

test("only the GM can edit Love manually", () => {
  assert.equal(canEditLove("PLAYER"), false);
  assert.equal(canEditLove("GM"), true);
});

test("starting points must be exactly three whole non-negative points", () => {
  assert.equal(validStartingStats(2, 1), true);
  assert.equal(validStartingStats(3, 0), true);
  assert.equal(validStartingStats(1.5, 1.5), false);
  assert.equal(validStartingStats(2, 2), false);
});

test("a new acquaintance is saved only for the selected servant", () => {
  const state = { ...emptyState, servants: [{ ...servant }, { ...servant, id: "servant-2", ownerId: "player-2" }] };
  const result = addAcquaintance(state, servant.id, { id: "acq-1", name: "Mlynář", description: "Připomíná mi otce." });
  assert.deepEqual(result.servants[0].acquaintances, [{ id: "acq-1", name: "Mlynář", love: 0, description: "Připomíná mi otce." }]);
  assert.deepEqual(result.servants[1].acquaintances, []);
});

test("normalization keeps only the servant's own acquaintances", () => {
  const state = normalizeState({ acquaintances: [{ id: "acq-1", name: "Mlynář" }], servants: [{ ...servant }] });
  assert.deepEqual(state.servants[0].acquaintances, [{ id: "acq-1", name: "Mlynář", love: 0, description: "" }]);
});

test("normalization preserves Love and does not add other servants' acquaintances", () => {
  const state = normalizeState({
    acquaintances: [{ id: "acq-1", name: "Mlynář" }, { id: "acq-2", name: "Kovář" }],
    servants: [{ ...servant, acquaintances: [{ acquaintanceId: "acq-1", love: 3 }] }],
  });
  assert.deepEqual(state.servants[0].acquaintances, [
    { id: "acq-1", name: "Mlynář", love: 3, description: "" },
  ]);
});

test("the same acquaintance has a separate description for each servant", () => {
  const state = normalizeState({
    acquaintances: [{ id: "acq-1", name: "Mlynář" }],
    servants: [
      { ...servant, acquaintances: [{ id: "acq-1", name: "Mlynář", love: 1, description: "Připomíná mi otce." }] },
      { ...servant, id: "servant-2", acquaintances: [{ id: "acq-1", name: "Mlynář", love: 2, description: "Obdivuji její odvahu." }] },
    ],
  });
  assert.equal(state.servants[0].acquaintances[0].description, "Připomíná mi otce.");
  assert.equal(state.servants[1].acquaintances[0].description, "Obdivuji její odvahu.");
});

test("removing an acquaintance deletes only the selected servant's record", () => {
  const state = { ...emptyState, servants: [
    { ...servant, acquaintances: [{ id: "acq-1", name: "Mlynář", love: 2, description: "" }] },
    { ...servant, id: "servant-2", acquaintances: [{ id: "acq-1", name: "Mlynář", love: 1, description: "" }] },
  ] };
  const result = removeAcquaintance(state, servant.id, "acq-1");
  assert.deepEqual(result.servants.map((item) => item.acquaintances), [[], [{ id: "acq-1", name: "Mlynář", love: 1, description: "" }]]);
});

test("merging changes preserves concurrent changes to the Master, servant, and acquaintance", () => {
  const base = { ...emptyState, master: { ...emptyState.master }, servants: [{ ...servant, acquaintances: [{ id: "acq-1", name: "Mlynář", love: 1, description: "Původní popis" }] }] };
  const changed = { ...base, master: { ...base.master, fear: 3 }, servants: [{ ...base.servants[0], selfHatred: 4, acquaintances: [{ ...base.servants[0].acquaintances[0], description: "Nový popis" }] }] };
  const latest = { ...base, master: { ...base.master, reason: 2 }, servants: [{ ...base.servants[0], fatigue: 2, acquaintances: [{ ...base.servants[0].acquaintances[0], love: 3 }] }] };
  const result = mergeStateChanges(base, changed, latest);
  assert.deepEqual(result.master, { ...emptyState.master, reason: 2, fear: 3 });
  assert.equal(result.servants[0].selfHatred, 4);
  assert.equal(result.servants[0].fatigue, 2);
  assert.equal(result.servants[0].acquaintances[0].love, 3);
  assert.equal(result.servants[0].acquaintances[0].description, "Nový popis");
});

test("saving a stale form does not overwrite statistics changed in the meantime", () => {
  const base = { ...emptyState, master: { ...emptyState.master }, servants: [{ ...servant }] };
  // Formulář byl otevřen nad base, ale uživatel v něm změnil pouze popis.
  const changed = {
    ...base,
    master: { ...base.master, description: "Nový popis Pána" },
    servants: [{ ...base.servants[0], background: "Nové pozadí" }],
  };
  const latest = {
    ...base,
    master: { ...base.master, fear: 4 },
    servants: [{ ...base.servants[0], selfHatred: 5, fatigue: 2 }],
  };

  const result = mergeStateChanges(base, changed, latest);

  assert.equal(result.master.description, "Nový popis Pána");
  assert.equal(result.master.fear, 4);
  assert.equal(result.servants[0].background, "Nové pozadí");
  assert.equal(result.servants[0].selfHatred, 5);
  assert.equal(result.servants[0].fatigue, 2);
});

test("merging does not break concurrent acquaintance additions or edits", () => {
  const link = { id: "acq-1", name: "Mlynář", love: 1, description: "" };
  const base = { ...emptyState, servants: [{ ...servant, acquaintances: [link] }] };
  const changed = { ...base, servants: [{ ...base.servants[0], acquaintances: [] }] };
  const latest = { ...base, servants: [{ ...base.servants[0], acquaintances: [link, { id: "acq-2", name: "Kovář", love: 0, description: "" }] }] };
  assert.deepEqual(mergeStateChanges(base, changed, latest).servants[0].acquaintances.map(({ id }) => id), ["acq-2"]);
  assert.deepEqual(mergeStateChanges(base, { ...base, servants: [{ ...base.servants[0], acquaintances: [{ ...link, name: "Starý Mlynář" }] }] }, latest).servants[0].acquaintances.map(({ name }) => name), ["Starý Mlynář", "Kovář"]);
});

test("a d4 roll ignores fours and never creates an empty dice pool", () => {
  const result = rollDice(3, 4, () => 0.99);
  assert.deepEqual(result.rolls, [4, 4, 4]);
  assert.equal(result.total, 0);
  assert.equal(poolSize(-3), 1);
});

test("a dice roll clamps an invalid or dangerously large number of dice", () => {
  const result = rollDice(Infinity, 4, () => 0);
  assert.equal(result.dice, 1);
  assert.equal(result.total, 1);
});

test("failed Violence increases Fatigue by one", () => {
  const state = { ...emptyState, servants: [{ ...servant, fatigue: 2 }] };
  const result = applyActionOutcome(state, servant.id, "violence", "npc", false);
  assert.equal(result.servants[0].fatigue, 3);
  assert.equal(result.servants[0].selfHatred, servant.selfHatred);
});

test("Approach always increases Love and also increases Self-hatred on failure", () => {
  const state = { ...emptyState, servants: [{ ...servant, acquaintances: [{ id: "acq-1", name: "Mlynář", love: 0, description: "" }] }] };
  const result = applyActionOutcome(state, servant.id, "approach", "acq-1", false);
  assert.equal(result.servants[0].acquaintances[0].love, 1);
  assert.equal(result.servants[0].selfHatred, servant.selfHatred + 1);
});

test("a Horror manifestation prevents Self-hatred from increasing", () => {
  const state = { ...emptyState, servants: [{ ...servant, selfHatred: 3 }] };
  const result = applyActionOutcome(state, servant.id, "villainy", "npc", true, true);
  assert.equal(result.servants[0].selfHatred, 3);
});

test("successful Approach does not trigger a Horror manifestation without increasing Self-hatred", () => {
  const subject = { ...servant, selfHatred: 3, acquaintances: [{ id: "acq-1", name: "Mlynář", love: 0, description: "" }] };
  assert.equal(wouldTriggerHorror(subject, "approach", true, false, 3), false);
  assert.equal(wouldTriggerHorror(subject, "approach", false, false, 3), true);
});

test("failed Finale increases Fatigue, while a successful one ends it", () => {
  const helper = { ...servant, id: "helper-1", fatigue: 2 };
  const state = { ...emptyState, finaleServantId: servant.id, servants: [{ ...servant, fatigue: 1 }, helper] };
  assert.equal(applyFinaleOutcome(state, servant.id, false, false, [helper.id]).servants[0].fatigue, 2);
  assert.equal(applyFinaleOutcome(state, servant.id, false, false, [helper.id]).servants[1].fatigue, 3);
  assert.equal(applyFinaleOutcome(state, servant.id, true).finaleServantId, undefined);
});

test("the Epilogue returns all valid options based on final statistics", () => {
  assert.deepEqual(epilogueOptions({ ...servant, selfHatred: 2, fatigue: 1, acquaintances: [{ id: "a", name: "A", love: 4, description: "" }] }, 2), ["joinVillagers"]);
  assert.deepEqual(epilogueOptions({ ...servant, selfHatred: 5, fatigue: 2, acquaintances: [] }, 2), ["killed", "selfDestruct", "sourceOfFear"]);
});

test("a tie does not add action consequences", () => {
  const state = { ...emptyState, servants: [{ ...servant, fatigue: 2 }] };
  const result = applyActionOutcome(state, servant.id, "violence", "npc", false, false, undefined, true);
  assert.deepEqual(result, state);
});

test("a failed action increases consequences for the helper", () => {
  const helper = { ...servant, id: "helper-1", fatigue: 2 };
  const state = { ...emptyState, servants: [{ ...servant }, helper] };
  const result = applyActionOutcome(state, servant.id, "violence", "npc", false, false, helper.id);
  assert.equal(result.servants[1].fatigue, 3);
  assert.equal(result.servants[1].selfHatred, helper.selfHatred);
});

test("a helper does not receive the wrong consequence during Villainy or on success", () => {
  const helper = { ...servant, id: "helper-1", selfHatred: 2, fatigue: 2 };
  const state = { ...emptyState, servants: [{ ...servant }, helper] };
  const result = applyActionOutcome(state, servant.id, "villainy", "npc", false, false, helper.id);
  assert.equal(result.servants[1].selfHatred, helper.selfHatred);
  assert.equal(result.servants[1].fatigue, helper.fatigue);
});

test("a tie in the Finale does not increase Fatigue and the Finale continues", () => {
  const state = { ...emptyState, finaleServantId: servant.id, servants: [{ ...servant, fatigue: 2 }] };
  const result = applyFinaleOutcome(state, servant.id, false, true);
  assert.equal(result.servants[0].fatigue, 2);
  assert.equal(result.finaleServantId, servant.id);
});

test("a regular d6 roll counts a six", () => {
  const result = rollDice(1, 6, () => 0.99);
  assert.deepEqual(result.rolls, [6]);
  assert.equal(result.total, 6);
});
