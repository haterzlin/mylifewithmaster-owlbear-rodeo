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

test("normalizace doplní výchozí hodnoty a prázdné známosti", () => {
  const state = normalizeState({ servants: [{ ...servant }] });
  assert.deepEqual(state.master, emptyState.master);
  assert.deepEqual(state.servants[0].acquaintances, []);
});

test("záznam hry se sloučí bez duplicit a omezí na deset položek", () => {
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

test("normalizace odmítne poškozené typy a omezí čísla", () => {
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

test("normalizace doplní Pozadí služebníka", () => {
  assert.equal(normalizeState({ servants: [{ ...servant, background: "Dříve žil ve městě." }] }).servants[0].background, "Dříve žil ve městě.");
  assert.equal(normalizeState({ servants: [{ ...servant }] }).servants[0].background, "");
});

test("hráč upravuje jen vlastního služebníka, Vypravěč všechny", () => {
  assert.equal(canEditServant("PLAYER", "player-1", servant), true);
  assert.equal(canEditServant("PLAYER", "player-2", servant), false);
  assert.equal(canEditServant("GM", "player-2", servant), true);
});

test("Lásku může ručně upravovat jen Vypravěč", () => {
  assert.equal(canEditLove("PLAYER"), false);
  assert.equal(canEditLove("GM"), true);
});

test("počáteční body musí být přesně tři celé nezáporné body", () => {
  assert.equal(validStartingStats(2, 1), true);
  assert.equal(validStartingStats(3, 0), true);
  assert.equal(validStartingStats(1.5, 1.5), false);
  assert.equal(validStartingStats(2, 2), false);
});

test("nová známost se uloží pouze vybranému služebníkovi", () => {
  const state = { ...emptyState, servants: [{ ...servant }, { ...servant, id: "servant-2", ownerId: "player-2" }] };
  const result = addAcquaintance(state, servant.id, { id: "acq-1", name: "Mlynář", description: "Připomíná mi otce." });
  assert.deepEqual(result.servants[0].acquaintances, [{ id: "acq-1", name: "Mlynář", love: 0, description: "Připomíná mi otce." }]);
  assert.deepEqual(result.servants[1].acquaintances, []);
});

test("normalizace zachová pouze vlastní známosti", () => {
  const state = normalizeState({ acquaintances: [{ id: "acq-1", name: "Mlynář" }], servants: [{ ...servant }] });
  assert.deepEqual(state.servants[0].acquaintances, [{ id: "acq-1", name: "Mlynář", love: 0, description: "" }]);
});

test("normalizace zachová Lásku a nepřidá cizí známosti", () => {
  const state = normalizeState({
    acquaintances: [{ id: "acq-1", name: "Mlynář" }, { id: "acq-2", name: "Kovář" }],
    servants: [{ ...servant, acquaintances: [{ acquaintanceId: "acq-1", love: 3 }] }],
  });
  assert.deepEqual(state.servants[0].acquaintances, [
    { id: "acq-1", name: "Mlynář", love: 3, description: "" },
  ]);
});

test("stejná známost má u každého služebníka vlastní popis", () => {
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

test("odstranění známosti smaže pouze záznam vybraného služebníka", () => {
  const state = { ...emptyState, servants: [
    { ...servant, acquaintances: [{ id: "acq-1", name: "Mlynář", love: 2, description: "" }] },
    { ...servant, id: "servant-2", acquaintances: [{ id: "acq-1", name: "Mlynář", love: 1, description: "" }] },
  ] };
  const result = removeAcquaintance(state, servant.id, "acq-1");
  assert.deepEqual(result.servants.map((item) => item.acquaintances), [[], [{ id: "acq-1", name: "Mlynář", love: 1, description: "" }]]);
});

test("sloučení změn zachová souběžné změny Pána, služebníka a známosti", () => {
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

test("uložení starého formuláře nepřepíše mezitím změněné statistiky", () => {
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

test("sloučení nerozbije souběžné přidání ani úpravu známosti", () => {
  const link = { id: "acq-1", name: "Mlynář", love: 1, description: "" };
  const base = { ...emptyState, servants: [{ ...servant, acquaintances: [link] }] };
  const changed = { ...base, servants: [{ ...base.servants[0], acquaintances: [] }] };
  const latest = { ...base, servants: [{ ...base.servants[0], acquaintances: [link, { id: "acq-2", name: "Kovář", love: 0, description: "" }] }] };
  assert.deepEqual(mergeStateChanges(base, changed, latest).servants[0].acquaintances.map(({ id }) => id), ["acq-2"]);
  assert.deepEqual(mergeStateChanges(base, { ...base, servants: [{ ...base.servants[0], acquaintances: [{ ...link, name: "Starý Mlynář" }] }] }, latest).servants[0].acquaintances.map(({ name }) => name), ["Starý Mlynář", "Kovář"]);
});

test("hod k4 ignoruje čtyřky a nikdy nevytvoří prázdnou hromádku", () => {
  const result = rollDice(3, 4, () => 0.99);
  assert.deepEqual(result.rolls, [4, 4, 4]);
  assert.equal(result.total, 0);
  assert.equal(poolSize(-3), 1);
});

test("hod kostkami omezí neplatný nebo nebezpečně velký počet kostek", () => {
  const result = rollDice(Infinity, 4, () => 0);
  assert.equal(result.dice, 1);
  assert.equal(result.total, 1);
});

test("neúspěšné násilí zvýší Únavu o jedna", () => {
  const state = { ...emptyState, servants: [{ ...servant, fatigue: 2 }] };
  const result = applyActionOutcome(state, servant.id, "violence", "npc", false);
  assert.equal(result.servants[0].fatigue, 3);
  assert.equal(result.servants[0].selfHatred, servant.selfHatred);
});

test("sblížení vždy zvýší Lásku a při neúspěchu i Sebenenávist", () => {
  const state = { ...emptyState, servants: [{ ...servant, acquaintances: [{ id: "acq-1", name: "Mlynář", love: 0, description: "" }] }] };
  const result = applyActionOutcome(state, servant.id, "approach", "acq-1", false);
  assert.equal(result.servants[0].acquaintances[0].love, 1);
  assert.equal(result.servants[0].selfHatred, servant.selfHatred + 1);
});

test("Projev hrůzy zabrání zvýšení Sebenenávisti", () => {
  const state = { ...emptyState, servants: [{ ...servant, selfHatred: 3 }] };
  const result = applyActionOutcome(state, servant.id, "villainy", "npc", true, true);
  assert.equal(result.servants[0].selfHatred, 3);
});

test("úspěšné Sbližování nespustí Projev hrůzy bez zvýšení Sebenenávisti", () => {
  const subject = { ...servant, selfHatred: 3, acquaintances: [{ id: "acq-1", name: "Mlynář", love: 0, description: "" }] };
  assert.equal(wouldTriggerHorror(subject, "approach", true, false, 3), false);
  assert.equal(wouldTriggerHorror(subject, "approach", false, false, 3), true);
});

test("neúspěšné Finále zvýší Únavu, úspěšné ho ukončí", () => {
  const helper = { ...servant, id: "helper-1", fatigue: 2 };
  const state = { ...emptyState, finaleServantId: servant.id, servants: [{ ...servant, fatigue: 1 }, helper] };
  assert.equal(applyFinaleOutcome(state, servant.id, false, false, [helper.id]).servants[0].fatigue, 2);
  assert.equal(applyFinaleOutcome(state, servant.id, false, false, [helper.id]).servants[1].fatigue, 3);
  assert.equal(applyFinaleOutcome(state, servant.id, true).finaleServantId, undefined);
});

test("Epilog vrátí všechny platné možnosti podle konečných statistik", () => {
  assert.deepEqual(epilogueOptions({ ...servant, selfHatred: 2, fatigue: 1, acquaintances: [{ id: "a", name: "A", love: 4, description: "" }] }, 2), ["joinVillagers"]);
  assert.deepEqual(epilogueOptions({ ...servant, selfHatred: 5, fatigue: 2, acquaintances: [] }, 2), ["killed", "selfDestruct", "sourceOfFear"]);
});

test("remíza nepřidá následky akce", () => {
  const state = { ...emptyState, servants: [{ ...servant, fatigue: 2 }] };
  const result = applyActionOutcome(state, servant.id, "violence", "npc", false, false, undefined, true);
  assert.deepEqual(result, state);
});

test("neúspěšná akce zvýší následky pomocníkovi", () => {
  const helper = { ...servant, id: "helper-1", fatigue: 2 };
  const state = { ...emptyState, servants: [{ ...servant }, helper] };
  const result = applyActionOutcome(state, servant.id, "violence", "npc", false, false, helper.id);
  assert.equal(result.servants[1].fatigue, 3);
  assert.equal(result.servants[1].selfHatred, helper.selfHatred);
});

test("pomocník při zlotřilosti ani při úspěchu nepřidá nesprávný následek", () => {
  const helper = { ...servant, id: "helper-1", selfHatred: 2, fatigue: 2 };
  const state = { ...emptyState, servants: [{ ...servant }, helper] };
  const result = applyActionOutcome(state, servant.id, "villainy", "npc", false, false, helper.id);
  assert.equal(result.servants[1].selfHatred, helper.selfHatred);
  assert.equal(result.servants[1].fatigue, helper.fatigue);
});

test("remíza ve Finále nezvýší Únavu a Finále pokračuje", () => {
  const state = { ...emptyState, finaleServantId: servant.id, servants: [{ ...servant, fatigue: 2 }] };
  const result = applyFinaleOutcome(state, servant.id, false, true);
  assert.equal(result.servants[0].fatigue, 2);
  assert.equal(result.finaleServantId, servant.id);
});

test("běžný hod k6 započítá šestku", () => {
  const result = rollDice(1, 6, () => 0.99);
  assert.deepEqual(result.rolls, [6]);
  assert.equal(result.total, 6);
});
