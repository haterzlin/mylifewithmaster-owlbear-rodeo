import OBR from "@owlbear-rodeo/sdk";
import "./style.css";
import { addAcquaintance, addFeedEntry, applyActionOutcome, applyFinaleOutcome, canEditLove, canEditServant, emptyState, epilogueOptions, feedFromMetadata, mergeStateChanges, normalizeFeed, normalizeState, poolSize, removeAcquaintance as removeAcquaintanceState, rollDice, validStartingStats, wouldTriggerHorror } from "./state";
import type { ActionKind, BonusKind, EpilogueKind, FeedEntry, GameState, Servant } from "./state";

const KEY = "com.mujzivotspanem/state";
const FEED_KEY = "com.mujzivotspanem/feed";
const FEED_PREFIX = "com.mujzivotspanem/feed/";
const MAX_METADATA_BYTES = 12_000;
const MAX_SAVE_ATTEMPTS = 3;
const FEED_REFRESH_INTERVAL = 30_000;
const app = document.querySelector<HTMLDivElement>("#app")!;

let state = structuredClone(emptyState);
let role: "GM" | "PLAYER" = "PLAYER";
let playerId = "local";
let feed: FeedEntry[] = [];
let feedRefreshInProgress = false;
let finaleCompleted = false;
let view: { kind: "master" } | { kind: "servant"; id: string } | { kind: "acquaintance"; servantId: string; acquaintanceId?: string } | { kind: "finale"; servantId: string } | { kind: "create-servant" } | null = null;
type Language = "cs" | "en";
let language: Language = (localStorage.getItem("mlwm-language") as Language) || (navigator.language.toLowerCase().startsWith("cs") ? "cs" : "en");

const epilogueLabels: Record<EpilogueKind, [string, string]> = {
  escape: ["uprchne, schová se nebo odejde pryč", "escapes, hides, or leaves"],
  killed: ["bude zabit", "is killed"],
  selfDestruct: ["zničí sám sebe", "destroys themselves"],
  joinVillagers: ["začlení se mezi vesničany", "joins the villagers"],
  sourceOfFear: ["povstane z popela Finále a stane se zdrojem Strachu", "rises from the ashes of the Finale and becomes a source of Fear"],
  newMaster: ["najde si nového Pána", "finds a new Master"],
};

function t(cs: string, en: string) {
  return language === "cs" ? cs : en;
}

function die(sides: number) {
  return `${language === "cs" ? "k" : "d"}${sides}`;
}

function applyTheme(theme: Awaited<ReturnType<typeof OBR.theme.getTheme>>) {
  const root = document.documentElement;
  root.style.setProperty("--color-primary", theme.primary.main);
  root.style.setProperty("--color-primary-contrast", theme.primary.contrastText);
  root.style.setProperty("--color-background", theme.background.default);
  root.style.setProperty("--color-paper", theme.background.paper);
  root.style.setProperty("--color-text", theme.text.primary);
  root.style.setProperty("--color-text-secondary", theme.text.secondary);
  root.style.setProperty("--color-text-muted", theme.text.disabled);
  root.style.setProperty("--color-border", theme.text.disabled);
}

function escapeHtml(value: string) {
  return value.replace(/[&<>'"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[char]!);
}

function selectorValue(value: string) {
  return CSS.escape(value);
}

function numberInput(label: string, name: string, value: number) {
  return `<label>${label}<input name="${name}" type="number" min="0" value="${escapeHtml(String(value))}" /></label>`;
}

function render() {
  const own = state.servants.find((servant) => servant.ownerId === playerId);
  const viewingServantId = view?.kind === "servant" ? view.id : view?.kind === "acquaintance" || view?.kind === "finale" ? view.servantId : undefined;
  if (viewingServantId && !state.servants.some((servant) => servant.id === viewingServantId)) view = null;
  if (view?.kind === "finale" && state.finaleServantId !== view.servantId) view = null;
  const header = `<header><div><h1>${t("Můj život s Pánem", "My Life with Master")}</h1><small>${t("Režim", "Role")}: ${role === "GM" ? t("Vypravěč", "Game Master") : t("Hráč", "Player")}</small></div><div class="header-actions">${view ? `<button id="back-to-characters">${t("← Zpět na seznam postav", "← Back to characters")}</button>` : ""}<button id="toggle-language" title="${t("Přepnout do angličtiny", "Switch to Czech")}">${language === "cs" ? "CS" : "EN"}</button></div></header>`;
  if (!view) {
    app.innerHTML = `${header}
      <section class="card"><div class="section-title"><h2>${t("Pán", "Master")}</h2>${own ? "" : `<button id="new-servant">${t("Vytvořit postavu", "Create character")}</button>`}</div>
        <div class="character-list"><button class="character" data-open-master><span>${escapeHtml(state.master.name || t("Bezejmenný Pán", "Unnamed Master"))}</span></button></div>
        <h3>${t("Služebníci", "Servants")}</h3>
        <div class="character-list">${state.servants.map((servant) => `<button class="character" data-open-servant="${escapeHtml(servant.id)}"><span>${escapeHtml(servant.name || t("Bezejmenný služebník", "Unnamed servant"))}</span></button>`).join("") || `<p class=muted>${t("Zatím není vytvořen žádný služebník.", "No servant has been created yet.")}</p>`}</div>
      </section>${finaleCompleted ? epilogueCard() : ""}${feedCard()}`;
    bindEvents();
    return;
  }
  if (view.kind === "master") app.innerHTML = `${header}${masterCard()}${feedCard()}`;
  else if (view.kind === "servant") app.innerHTML = `${header}${servantCard(state.servants.find((servant) => servant.id === viewingServantId)!)}${feedCard()}`;
  else if (view.kind === "acquaintance") app.innerHTML = `${header}${acquaintanceForm(view.servantId, view.acquaintanceId)}${feedCard()}`;
  else if (view.kind === "create-servant") app.innerHTML = `${header}${servantCreationCard()}${feedCard()}`;
  else app.innerHTML = `${header}${finaleCard(view.servantId)}${feedCard()}`;
  bindEvents();
}

function masterCard() {
  return `<section class="card ${role === "GM" ? "" : "readonly"}">
      <h2>${t("Pán", "Master")}</h2>
      <label>${t("Jméno", "Name")}<input id="master-name" maxlength="100" value="${escapeHtml(state.master.name)}" ${role === "GM" ? "" : "disabled"} /></label>
      <label>${t("Popis", "Description")}<textarea id="master-description" maxlength="2000" rows="7" ${role === "GM" ? "" : "disabled"}>${escapeHtml(state.master.description)}</textarea></label>
      <h2>${t("Sídlo a prostředí", "Lair and environment")}</h2>
      <label><textarea id="environment" maxlength="2000" rows="6" ${role === "GM" ? "" : "disabled"}>${escapeHtml(state.environment)}</textarea></label>
      <div class="grid">${numberInput(t("Rozum", "Reason"), "master-reason", state.master.reason)}${numberInput(t("Strach", "Fear"), "master-fear", state.master.fear)}</div>
      ${role === "GM" ? `<button id="save-master">${t("Uložit Pána", "Save Master")}</button>` : ""}
    </section>${role === "GM" ? commandCard() : ""}`;
}

function commandCard() {
  const servant = state.servants[0];
  const finaleReady = servant && totalLove(servant) > state.master.fear + servant.fatigue;
  const helpers = state.servants.map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name || t("Služebník bez jména", "Unnamed servant"))}</option>`).join("");
  return `<section class="card"><h2>${t("Vzdorovat příkazu pána", "Defy the Master's command")}</h2><p id="command-finale-hint" class="muted">${finaleReady ? t("Úspěch vyvolá Finále.", "Success will trigger the Finale.") : t("Úspěch nevyvolá Finále.", "Success will not trigger the Finale.")}</p><label>${t("Cíl", "Target")}<select id="command-target">${state.servants.length ? state.servants.map((servant) => `<option value="${escapeHtml(servant.id)}">${escapeHtml(servant.name || t("Služebník bez jména", "Unnamed servant"))}</option>`).join("") : `<option disabled selected>${t("Nejdříve vytvoř služebníka", "Create a servant first")}</option>`}</select></label><label>${t("Pomocník", "Helper")}<select id="command-helper"><option value="">${t("Bez pomoci", "No help")}</option>${helpers}</select></label><label>${t("Bonus Pána", "Master bonus")}<select id="command-master-bonus"><option value="none">${t("Bez bonusové kostky", "No bonus die")}</option><option value="intimacy">${t("Intimita", "Intimacy")} (${die(4)})</option><option value="despair">${t("Zoufalství", "Despair")} (${die(6)})</option></select></label><label>${t("Bonus služebníka", "Servant bonus")}<select id="command-servant-bonus"><option value="none">${t("Bez bonusové kostky", "No bonus die")}</option><option value="intimacy">${t("Intimita", "Intimacy")} (${die(4)})</option><option value="despair">${t("Zoufalství", "Despair")} (${die(6)})</option><option value="honesty">${t("Upřímnost", "Honesty")} (${die(8)})</select></label><button id="run-command" ${state.servants.length ? "" : "disabled"}>${t("Hodit", "Roll")}</button>${state.finaleServantId ? `<button data-open-finale="${escapeHtml(state.finaleServantId)}">${t("Otevřít Finále", "Open Finale")}</button>` : ""}</section>`;
}

function feedCard() {
  return `<section class="card feed"><div class="section-title feed-title"><h2>${t("Záznam hry", "Game Log")}</h2><button id="refresh-feed" type="button" title="${t("Obnovit záznam hry", "Refresh game log")}" aria-label="${t("Obnovit záznam hry", "Refresh game log")}">↻</button></div>${feed.length ? feed.map((item) => `<p>${escapeHtml(item[language]).replace(/4̶/g, '<span class="dropped-die">4</span>').replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")}</p>`).join("") : `<p class="muted">${t("Zatím zde nejsou žádné akce.", "No actions yet.")}</p>`}</section>`;
}

function servantCard(servant: Servant) {
  const editable = role === "GM" || servant.ownerId === playerId;
  const statsEditable = role === "GM";
  const stats = statsEditable
    ? `${numberInput(t("Sebenenávist", "Self-hatred"), "selfHatred", servant.selfHatred)}${numberInput(t("Únava", "Fatigue"), "fatigue", servant.fatigue)}`
    : `<label>${t("Sebenenávist", "Self-hatred")} <output>${servant.selfHatred}</output></label><label>${t("Únava", "Fatigue")} <output>${servant.fatigue}</output></label>`;
  return `<article class="servant ${editable ? "" : "readonly"}">
    ${editable ? `<label>${t("Jméno", "Name")}<input class="servant-name" name="name" maxlength="100" value="${escapeHtml(servant.name)}" placeholder="${t("Jméno služebníka", "Servant name")}" /></label>` : `<h3>${escapeHtml(servant.name || t("Bezejmenný služebník", "Unnamed servant"))}</h3>`}
    <label>${t("Pozadí", "Background")}<textarea name="background" maxlength="2000" rows="4" ${editable ? "" : "disabled"}>${escapeHtml(servant.background)}</textarea></label>
    <div class="grid">${stats}</div>
    <label>${t("Více než lidský", "More than human")}<textarea name="moreHuman" maxlength="2000" rows="2" ${editable ? "" : "disabled"}>${escapeHtml(servant.moreHuman)}</textarea></label>
    <label>${t("Méně než lidský", "Less than human")}<textarea name="lessHuman" maxlength="2000" rows="2" ${editable ? "" : "disabled"}>${escapeHtml(servant.lessHuman)}</textarea></label>
    <ul class="muted rules-hint"><li>${t("Únava > Rozum = zajetí", "Fatigue > Reason = captivity")}</li><li>${t("Sebenenávist > Láska + Rozum = Projev hrůzy", "Self-hatred > Love + Reason = Horror manifestation")}</li><li>${t("Láska > Strach + Únava = Finále", "Love > Fear + Fatigue = Finale")}</li></ul>
    ${editable ? `<button data-save-servant="${escapeHtml(servant.id)}">${t("Uložit služebníka", "Save servant")}</button>` : `<small class="muted">${t("Postava jiného hráče", "Another player's character")}</small>`}
  </article>${acquaintanceCard(servant)}${editable ? actionCard(servant) : ""}`;
}

function servantCreationCard() {
  return `<section class="card"><h2>${t("Vytvořit služebníka", "Create servant")}</h2>
    <label>${t("Jméno", "Name")}<input id="new-servant-name" maxlength="100" value="Nový služebník" /></label>
    <div class="grid"><label>${t("Sebenenávist", "Self-hatred")}<input id="new-self-hatred" type="number" min="0" max="3" step="1" value="2" /></label><label>${t("Únava", "Fatigue")}<input id="new-fatigue" type="number" min="0" max="3" step="1" value="1" /></label></div>
    <p class="muted">${t("Rozděl mezi Sebenenávist a Únavu přesně 3 body.", "Distribute exactly 3 points between Self-hatred and Fatigue.")}</p>
    <p id="new-servant-error" class="muted"></p>
    <button id="save-new-servant">${t("Vytvořit služebníka", "Create servant")}</button>
  </section>`;
}

function acquaintanceCard(servant: Servant) {
  const editable = role === "GM" || servant.ownerId === playerId;
  const loveEditable = canEditLove(role);
  const linked = servant.acquaintances ?? [];
  const sortedLinked = [...linked].sort((a, b) => b.love - a.love);
  return `<section class="card acquaintances-section"><h2>${t("Známosti", "Acquaintances")}</h2>
    <table class="acquaintances"><thead><tr><th>${t("Jméno", "Name")}</th><th>${t("Láska", "Love")}</th><th></th></tr></thead><tbody>${sortedLinked.map((link) => {
      const title = escapeHtml(link.description || t("Bez popisu", "No description"));
      const name = editable
        ? `<button class="acquaintance-link" data-edit-acquaintance="${escapeHtml(link.id)}" title="${title}" aria-label="${title}">${escapeHtml(link.name)}</button>`
        : `<span title="${title}">${escapeHtml(link.name)}</span>`;
      const love = editable && loveEditable
        ? `<input class="love" type="number" min="0" value="${escapeHtml(String(link.love))}" data-love="${escapeHtml(servant.id)}" data-acquaintance="${escapeHtml(link.id)}" />`
        : escapeHtml(String(link.love));
      const remove = editable ? `<button class="remove-acquaintance" title="${t("Odebrat známost", "Remove acquaintance")}" data-remove-acquaintance="${escapeHtml(link.id)}">×</button>` : "";
      return `<tr><td>${name}</td><td>${love}</td><td>${remove}</td></tr>`;
    }).join("")}</tbody></table>
    ${editable ? `<button data-new-acquaintance="${escapeHtml(servant.id)}">${t("Nová známost", "New acquaintance")}</button>` : ""}${editable ? `<button data-save-servant="${escapeHtml(servant.id)}">${t("Uložit změny", "Save changes")}</button>` : ""}
  </section>`;
}

function acquaintanceForm(servantId: string, acquaintanceId?: string) {
  const servant = state.servants.find((item) => item.id === servantId);
  const link = acquaintanceId ? servant?.acquaintances.find((item) => item.id === acquaintanceId) : undefined;
  const acquaintance = link;
  const editing = Boolean(acquaintanceId);
  return `<section class="card"><h2>${editing ? t("Upravit známost", "Edit acquaintance") : t("Nová známost", "New acquaintance")}</h2>
    <label>${t("Jméno", "Name")}<input id="acquaintance-name" maxlength="100" value="${escapeHtml(acquaintance?.name || "")}" /></label>
    <label>${t("Proč mě přitahuje", "Why I am drawn to this person")}<textarea id="acquaintance-description" maxlength="2000" rows="4">${escapeHtml(link?.description || "")}</textarea></label>
    <button id="save-acquaintance" data-servant-id="${escapeHtml(servantId)}" data-acquaintance-id="${escapeHtml(acquaintanceId || "")}">${t("Uložit známost", "Save acquaintance")}</button>
    <button id="cancel-acquaintance" data-servant-id="${escapeHtml(servantId)}">${t("Zpět na služebníka", "Back to servant")}</button>
  </section>`;
}

function actionCard(servant: Servant) {
  const targets = state.servants.filter((item) => item.id !== servant.id).map((item) => `<option value="servant:${escapeHtml(item.id)}">${escapeHtml(item.name || t("Bezejmenný služebník", "Unnamed servant"))}</option>`).join("");
  const acquaintances = servant.acquaintances.map((item) => `<option value="acquaintance:${escapeHtml(item.id)}">${escapeHtml(item.name)}</option>`).join("");
  const helpers = state.servants.filter((item) => item.id !== servant.id).map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name || t("Bezejmenný služebník", "Unnamed servant"))}</option>`).join("");
  return `<section class="card action-box"><h2>${t("Herní akce", "Game actions")}</h2><select data-action-kind="${escapeHtml(servant.id)}"><option value="violence">${t("Násilí", "Violence")}</option><option value="villainy">${t("Zlotřilost", "Villainy")}</option><option value="approach">${t("Sbližování", "Approach")}</option></select><select data-action-target="${escapeHtml(servant.id)}"><option value="npc">${t("Vesničané / cizinci", "Villagers / strangers")}</option>${targets}${acquaintances}</select><select data-action-bonus="${escapeHtml(servant.id)}"><option value="none">${t("Bez bonusové kostky", "No bonus die")}</option><option value="intimacy">${t("Intimita", "Intimacy")} (${die(4)})</option><option value="despair">${t("Zoufalství", "Despair")} (${die(6)})</option><option value="honesty">${t("Upřímnost", "Honesty")} (${die(8)})</option></select><select data-action-helper="${escapeHtml(servant.id)}"><option value="">${t("Bez pomoci", "No help")}</option>${helpers}</select><button data-run-action="${escapeHtml(servant.id)}">${t("Hodit", "Roll")}</button></section>`;
}

function finaleCard(servantId: string) {
  const servant = state.servants.find((item) => item.id === servantId)!;
  const participants = state.servants.map((item) => `<div class="epilogue ${item.id === servantId ? "finale-initiator" : ""}"><h3>${escapeHtml(item.name || t("Bezejmenný služebník", "Unnamed servant"))}${item.id === servantId ? ` <small>(${t("vyvolal Finále", "triggered the Finale")})</small>` : ""}</h3><p class="fate-stats">${t("Láska", "Love")} ${totalLove(item)} · ${t("Únava", "Fatigue")} ${item.fatigue} · ${t("Sebenenávist", "Self-hatred")} ${item.selfHatred}</p><p><strong>${t("Osud:", "Fate:")}</strong> ${escapeHtml(servantFate(item))}</p></div>`).join("");
  const helpers = state.servants.filter((item) => item.id !== servantId).map((item) => `<label class="check"><input type="checkbox" data-finale-helper="${escapeHtml(item.id)}" /> ${escapeHtml(item.name || t("Bezejmenný služebník", "Unnamed servant"))}</label>`).join("");
  return `<section class="card finale"><h2>${t("Finále", "Finale")}</h2><p><strong>${escapeHtml(servant.name || t("Bezejmenný služebník", "Unnamed servant"))}</strong> ${t("se střetává s Pánem.", "faces the Master.")}</p><h3>${t("Osudy po smrti Pána", "Fates after the Master's death")}</h3><p class="muted">${t("Osud se počítá z aktuálních hodnot a může se během hry změnit.", "Fates are calculated from the current values and may change during the game.")}</p><div class="fates">${participants}</div><h3>${t("Pomocníci", "Helpers")}</h3>${helpers || `<p class="muted">${t("Nejsou k dispozici další služebníci.", "No other servants are available.")}</p>`}<label>${t("Bonus Pána", "Master bonus")}<select id="finale-master-bonus"><option value="none">${t("Bez bonusové kostky", "No bonus die")}</option><option value="intimacy">${t("Intimita", "Intimacy")} (${die(4)})</option><option value="despair">${t("Zoufalství", "Despair")} (${die(6)})</option></select></label><label>${t("Bonus služebníka", "Servant bonus")}<select id="finale-servant-bonus"><option value="none">${t("Bez bonusové kostky", "No bonus die")}</option><option value="intimacy">${t("Intimita", "Intimacy")} (${die(4)})</option><option value="despair">${t("Zoufalství", "Despair")} (${die(6)})</option><option value="honesty">${t("Upřímnost", "Honesty")} (${die(8)})</option></select></label><button data-run-finale="${escapeHtml(servantId)}">${t("Hodit Finále", "Roll Finale")}</button></section>`;
}

function epilogueCard() {
  return `<section class="card finale-results"><h2>${t("Epilogy", "Epilogues")}</h2><p class="muted">${t("Pán zemřel. U každé postavy vyberte jednu z platných možností; při více možnostech rozhoduje hráč.", "The Master is dead. Choose one valid ending for each character; when several apply, the player decides.")}</p>${state.servants.map((servant) => {
    const options = epilogueOptions(servant, state.master.reason);
    return `<div class="epilogue"><h3>${escapeHtml(servant.name || t("Bezejmenný služebník", "Unnamed servant"))}</h3><small>${t("Sebenenávist", "Self-hatred")} ${servant.selfHatred} · ${t("Únava", "Fatigue")} ${servant.fatigue} · ${t("Láska", "Love")} ${totalLove(servant)}</small><ul>${options.map((option) => `<li>${t(...epilogueLabels[option])}</li>`).join("")}</ul></div>`;
  }).join("")}</section>`;
}

function formValue(selector: string) {
  return (document.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)?.value ?? "").trim();
}

function inputNumber(value: string) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(0, Math.min(100, parsed)) : 0;
}

async function updateState(update: (current: GameState) => GameState) {
  try {
    for (let attempt = 0; attempt < MAX_SAVE_ATTEMPTS; attempt += 1) {
      const metadata = await OBR.room.getMetadata();
      const current = normalizeState(metadata[KEY] as Partial<GameState> | undefined);
      const changed = update(structuredClone(current));
      const latestMetadata = await OBR.room.getMetadata();
      const next = mergeStateChanges(current, changed, normalizeState(latestMetadata[KEY] as Partial<GameState> | undefined));
      if (new TextEncoder().encode(JSON.stringify(next)).byteLength > MAX_METADATA_BYTES) {
        window.alert(t("Stav hry je příliš velký. Zkrať některý z popisů.", "The game state is too large. Shorten one of the descriptions."));
        return null;
      }
      await OBR.room.setMetadata({ [KEY]: next });
      const confirmed = normalizeState((await OBR.room.getMetadata())[KEY] as Partial<GameState> | undefined);
      if (JSON.stringify(confirmed) === JSON.stringify(next)) {
        state = confirmed;
        return confirmed;
      }
    }
    window.alert(t("Změny se nepodařilo bezpečně uložit. Zkus to znovu.", "The changes could not be saved safely. Try again."));
    return null;
  } catch (error) {
    console.error("Failed to save room state", error);
    window.alert(t("Změny se nepodařilo uložit.", "The changes could not be saved."));
    return null;
  }
}

async function refreshState() {
  const metadata = await OBR.room.getMetadata();
  state = normalizeState(metadata[KEY] as Partial<GameState> | undefined);
  return state;
}

async function refreshFeed() {
  if (feedRefreshInProgress) return;
  feedRefreshInProgress = true;
  try {
    const metadata = await OBR.room.getMetadata();
    const next = feedFromMetadata(metadata);
    if (JSON.stringify(next) !== JSON.stringify(feed)) {
      feed = next;
      render();
    }
  } catch (error) {
    console.error("Nepodařilo se obnovit záznam hry.", error);
  } finally {
    feedRefreshInProgress = false;
  }
}

async function publish(build: () => string) {
  const originalLanguage = language;
  language = "cs";
  const cs = build();
  language = "en";
  const en = build();
  language = originalLanguage;
  const entry = { id: crypto.randomUUID(), createdAt: Date.now(), cs: cs.slice(0, 2_000), en: en.slice(0, 2_000) };
  await saveFeedEntry(entry);
  feed = addFeedEntry(feed, entry);
  render();
  try {
    await OBR.broadcast.sendMessage(KEY, JSON.stringify(entry), { destination: "REMOTE" });
  } catch (error) {
    console.error("Nepodařilo se odeslat záznam hry ostatním hráčům.", error);
  }
}

async function saveFeedEntry(entry: FeedEntry) {
  try {
    await OBR.room.setMetadata({ [`${FEED_PREFIX}${entry.id}`]: entry });
    await trimFeedMetadata();
  } catch (error) {
    console.error("Nepodařilo se uložit záznam hry do metadat místnosti.", error);
  }
}

async function trimFeedMetadata() {
  const metadata = await OBR.room.getMetadata();
  const entries = Object.entries(metadata).filter(([key]) => key.startsWith(FEED_PREFIX));
  const keep = feedFromMetadata(metadata).slice(0, 10);
  const keepIds = new Set(keep.map((entry) => entry.id));
  const update: Record<string, unknown> = {};
  keep.forEach((entry) => { if (!metadata[`${FEED_PREFIX}${entry.id}`]) update[`${FEED_PREFIX}${entry.id}`] = entry; });
  entries.forEach(([key]) => { if (!keepIds.has(key.slice(FEED_PREFIX.length))) update[key] = undefined; });
  if (metadata[FEED_KEY] !== undefined) update[FEED_KEY] = undefined;
  if (Object.keys(update).length) await OBR.room.setMetadata(update);
}

function totalLove(servant: Servant) {
  return servant.acquaintances.reduce((sum, link) => sum + link.love, 0);
}

function servantFate(servant: Servant) {
  const options = epilogueOptions(servant, state.master.reason);
  return options.length ? options.map((option) => t(...epilogueLabels[option])).join(language === "cs" ? " nebo " : " or ") : t("zatím není možné určit", "cannot be determined yet");
}

function bonusSides(bonus: BonusKind) {
  return bonus === "intimacy" ? 4 : bonus === "despair" ? 6 : bonus === "honesty" ? 8 : 0;
}

function rollPool(pool: number, bonus: BonusKind) {
  const result = rollDice(pool);
  const sides = bonusSides(bonus);
  const extra = sides ? Math.floor(Math.random() * sides) + 1 : 0;
  return { ...result, total: result.total + extra, bonusRoll: extra, bonusSides: sides };
}

function rollLine(prefix: string, expression: string, values: string, roll: ReturnType<typeof rollPool>, bonus: BonusKind) {
  const bonusText = bonus === "intimacy" ? ` + ${t("Intimita", "Intimacy")}` : bonus === "despair" ? ` + ${t("Zoufalství", "Despair")}` : bonus === "honesty" ? ` + ${t("Upřímnost", "Honesty")}` : "";
  const diceText = `${roll.dice}${die(4)}${bonusSides(bonus) ? " + " + die(bonusSides(bonus)) : ""}`;
  const rollsText = `${roll.rolls.map((value) => value === 4 ? "4̶" : value).join(", ")}${roll.bonusRoll ? ` + ${roll.bonusRoll}` : ""}`;
  return `${prefix} (${expression})${bonusText} -> (${values}) = ${diceText} -> ${t("padlo", "rolled")} ${rollsText} -> ${roll.total}`;
}

async function runAction(servantId: string) {
  await refreshState();
  const servant = state.servants.find((item) => item.id === servantId);
  if (!servant || !canEditServant(role, playerId, servant)) return;
  const safeServantId = selectorValue(servantId);
  const kindValue = document.querySelector<HTMLSelectElement>(`[data-action-kind="${safeServantId}"]`)?.value;
  if (kindValue !== "violence" && kindValue !== "villainy" && kindValue !== "approach") return;
  const kind = kindValue as ActionKind;
  const target = document.querySelector<HTMLSelectElement>(`[data-action-target="${safeServantId}"]`)?.value;
  const bonusValue = document.querySelector<HTMLSelectElement>(`[data-action-bonus="${safeServantId}"]`)?.value || "none";
  if (!["none", "intimacy", "despair", "honesty"].includes(bonusValue)) return;
  const bonus = bonusValue as BonusKind;
  const helperId = document.querySelector<HTMLSelectElement>(`[data-action-helper="${safeServantId}"]`)?.value || undefined;
  if (kind === "approach" && !target?.startsWith("acquaintance:")) {
    await publish(() => t("Sbližovat se lze jenom se Známostí.", "You can only approach an Acquaintance."));
    return;
  }
  if (!target) return;
  const targetId = target.split(":")[1];
  let opponent = 1;
  let actorRule = "Strach + Sebenenávist";
  let actorValues = `${state.master.fear} + ${servant.selfHatred}`;
  let opponentRule = "Rozum";
  let opponentValues = `${state.master.reason}`;
  let targetName = "vesničanů / cizinců";
  let opponentName = "Vesničané / cizinci";
  if (kind === "approach") {
    const acquaintance = servant.acquaintances.find((item) => item.id === targetId);
    if (!acquaintance) return;
    opponent = poolSize(state.master.fear - state.master.reason);
    actorRule = "Rozum − Sebenenávist";
    actorValues = `${state.master.reason} - ${servant.selfHatred}`;
    opponentRule = "Strach − Rozum";
    opponentValues = `${state.master.fear} - ${state.master.reason}`;
    targetName = acquaintance.name;
    opponentName = acquaintance.name;
  } else if (target.startsWith("servant:")) {
    const other = state.servants.find((item) => item.id === targetId);
    if (!other) return;
    opponent = poolSize(state.master.fear + other.selfHatred);
    opponentRule = "Strach + Sebenenávist";
    opponentValues = `${state.master.fear} + ${other.selfHatred}`;
    targetName = other.name;
    opponentName = other.name;
  } else {
    const acquaintance = servant.acquaintances.find((item) => item.id === targetId);
    if (target.startsWith("acquaintance:") && !acquaintance) return;
    opponent = poolSize(state.master.reason + (kind === "violence" ? servant.fatigue : 0));
    opponentRule = kind === "violence" ? "Rozum + Únava" : "Rozum";
    opponentValues = kind === "violence" ? `${state.master.reason} + ${servant.fatigue}` : `${state.master.reason}`;
    targetName = acquaintance?.name || "vesničanům / cizincům";
    opponentName = acquaintance?.name || "Vesničané / cizinci";
  }
  const helper = helperId ? state.servants.find((item) => item.id === helperId) : undefined;
  const helpDice = helper ? poolSize(totalLove(helper) - helper.fatigue) : 0;
  const actor = kind === "approach" ? poolSize(state.master.reason - servant.selfHatred) + helpDice : poolSize(state.master.fear + servant.selfHatred) + helpDice;
  const actorRoll = rollPool(actor, bonus);
  const opponentRoll = rollPool(opponent, "none");
  const tied = actorRoll.total === opponentRoll.total;
  const won = actorRoll.total > opponentRoll.total;
  const horror = wouldTriggerHorror(servant, kind, won, tied, state.master.reason);
  const previousFatigue = new Map(state.servants.map((item) => [item.id, item.fatigue]));
  const next = await updateState((current) => {
    let updated = applyActionOutcome(current, servantId, kind, targetId, won, horror, helperId, tied);
    return updated;
  });
  if (!next) return;
  const affectedIds = [servantId, helperId].filter((value): value is string => Boolean(value));
  const capturedNames = next.servants
    .filter((item) => affectedIds.includes(item.id) && item.fatigue > next.master.reason && (previousFatigue.get(item.id) ?? 0) <= next.master.reason)
    .map((item) => item.name);
  const translateRule = (rule: string) => ({
    "Strach + Sebenenávist": t("Strach + Sebenenávist", "Fear + Self-hatred"),
    "Rozum": t("Rozum", "Reason"),
    "Rozum − Sebenenávist": t("Rozum − Sebenenávist", "Reason − Self-hatred"),
    "Strach − Rozum": t("Strach − Rozum", "Fear − Reason"),
    "Rozum + Únava": t("Rozum + Únava", "Reason + Fatigue"),
  }[rule] || rule);
  await publish(() => {
    const actorLine = rollLine(`${servant.name} ${t("hází", "rolls")}`, translateRule(actorRule) + (helpDice ? ` + ${t("pomoc", "help")} ${helpDice}${die(4)}` : ""), actorValues + (helpDice ? ` + ${helpDice}` : ""), actorRoll, bonus);
    const opponentLine = rollLine(`${t(opponentName, opponentName === "Vesničané / cizinci" ? "Villagers / strangers" : opponentName)} ${t("hází", "rolls")}`, translateRule(opponentRule), opponentValues, opponentRoll, "none");
    let consequence = tied ? t("remíza, scéna je přerušena", "tie, the scene is interrupted") : won ? t("uspěl", "succeeded") : t("neuspěl", "failed");
    if (!tied && kind === "approach") consequence += `; ${t("Láska", "Love")} +1` + (won || horror ? "" : `, ${t("Sebenenávist", "Self-hatred")} +1`);
    else if (!tied && won && !horror) consequence += `; ${t("Sebenenávist", "Self-hatred")} +1`;
    else if (!tied && kind === "violence") consequence += `; ${t("Únava", "Fatigue")} +1`;
    if (horror) consequence += `; ${t("Sebenenávist se nezvýší, scéna se odehraje jako při jejím zvýšení a v příštím kole hráč vypráví Projev hrůzy místo ovládání služebníka", "Self-hatred does not increase, the scene plays out as if it had increased, and next round the player narrates a Horror manifestation instead of controlling the servant")}`;
    if (capturedNames.length) consequence += `; ${t(`${capturedNames.join(" a ")} padá do zajetí, protože Únava převýšila Rozum. V následující scéně se bude vymanit ze zajetí`, `${capturedNames.join(" and ")} is captured because Fatigue exceeded Reason. The next scene should be about escaping captivity`)}`;
    const displayTarget = targetName === "vesničanům / cizincům" ? t("vesničanům / cizincům", "villagers / strangers") : targetName;
    const actionText = kind === "approach" ? `${t("Sbližování s", "Approach with")} ${displayTarget}` : `${kind === "violence" ? t("Násilí", "Violence") : t("Zlotřilost", "Villainy")} ${t("proti", "against")} ${displayTarget}`;
    return `**${servant.name} ${t("provádí", "performs")} ${actionText}**\n${actorLine}\n${opponentLine}\n${actorRoll.total} ${tied ? "=" : won ? ">" : "<"} ${opponentRoll.total} -> **${servant.name} ${(consequence + (!tied && helper ? `. ${t("Pomáhá", "Helped by")} ${helper.name}` : "")).replace(/; /g, ". ")}.**`;
  });
}

async function runCommand() {
  if (role !== "GM") return;
  await refreshState();
  const servantId = document.querySelector<HTMLSelectElement>("#command-target")?.value;
  const servant = state.servants.find((item) => item.id === servantId);
  if (!servant) return;
  const helperId = document.querySelector<HTMLSelectElement>("#command-helper")?.value || undefined;
  const helper = helperId ? state.servants.find((item) => item.id === helperId) : undefined;
  if (helper?.id === servant.id) return;
  const masterBonusValue = document.querySelector<HTMLSelectElement>("#command-master-bonus")?.value || "none";
  const servantBonusValue = document.querySelector<HTMLSelectElement>("#command-servant-bonus")?.value || "none";
  if (!["none", "intimacy", "despair"].includes(masterBonusValue) || !["none", "intimacy", "despair", "honesty"].includes(servantBonusValue)) return;
  const masterBonus = masterBonusValue as BonusKind;
  const servantBonus = servantBonusValue as BonusKind;
  const masterRoll = rollPool(poolSize(state.master.fear + servant.selfHatred), masterBonus);
  const helperDice = helper ? poolSize(totalLove(helper) - helper.fatigue) : 0;
  const servantRoll = rollPool(poolSize(totalLove(servant) - servant.fatigue) + helperDice, servantBonus);
  const tied = masterRoll.total === servantRoll.total;
  const won = masterRoll.total > servantRoll.total;
  const finale = !tied && !won && totalLove(servant) > state.master.fear + servant.fatigue;
  if (finale) {
    if (!await updateState((current) => ({ ...current, finaleServantId: servant.id }))) return;
  }
  await publish(() => {
    const helperConsequence = helper && won ? `; ${helper.name} ${t("musí uposlechnout tentýž příkaz", "must obey the same command")}` : "";
    const consequence = tied ? t("Remíza, příkaz je přerušen", "Tie, the command is interrupted") : finale ? `${servant.name} ${t("se vzepřel Pánovi – začíná Finále", "defied the Master – Finale begins")}` : won ? `${servant.name} ${t("musí uposlechnout Pánův příkaz", "must obey the Master's command")}${helperConsequence}` : `${servant.name} ${t("se příkazu vzepřel", "defied the command")}${t(", Finále nezačalo, protože služebník má příliš nízkou Lásku", ", Finale did not start because the servant's Love is too low")}`;
    const helperText = helper ? ` + ${t("pomoc", "help")} ${helper.name}` : "";
    const helperValues = helper ? ` + ${helperDice}` : "";
    return `**${t("Pán přikazuje", "The Master commands")} ${servant.name}.**\n${rollLine(t("Pán hází", "Master rolls"), t("Strach + Sebenenávist", "Fear + Self-hatred"), `${state.master.fear} + ${servant.selfHatred}`, masterRoll, masterBonus)}\n${rollLine(`${servant.name} ${t("hází", "rolls")}`, t("Láska − Únava", "Love − Fatigue") + helperText, `${totalLove(servant)} - ${servant.fatigue}${helperValues}`, servantRoll, servantBonus)}\n${masterRoll.total} ${tied ? "=" : won ? ">" : "<"} ${servantRoll.total} -> **${consequence}.**`;
  });
}

async function runFinale(id: string) {
  await refreshState();
  if (state.finaleServantId !== id) return;
  const servant = state.servants.find((item) => item.id === id);
  if (!servant || !canEditServant(role, playerId, servant)) return;
  const masterBonusValue = document.querySelector<HTMLSelectElement>("#finale-master-bonus")?.value || "none";
  const servantBonusValue = document.querySelector<HTMLSelectElement>("#finale-servant-bonus")?.value || "none";
  if (!["none", "intimacy", "despair"].includes(masterBonusValue) || !["none", "intimacy", "despair", "honesty"].includes(servantBonusValue)) return;
  const masterBonus = masterBonusValue as BonusKind;
  const servantBonus = servantBonusValue as BonusKind;
  const helperIds = [...document.querySelectorAll<HTMLInputElement>("[data-finale-helper]:checked")].map((input) => input.dataset.finaleHelper!);
  const helpers = helperIds.map((helperId) => state.servants.find((item) => item.id === helperId)).filter(Boolean) as Servant[];
  const helperDice = helpers.reduce((sum, helper) => sum + poolSize(totalLove(helper) - helper.fatigue), 0);
  const servantBase = poolSize(totalLove(servant) - servant.fatigue);
  const servantRoll = rollPool(servantBase + helperDice, servantBonus);
  const masterRoll = rollPool(poolSize(state.master.fear + servant.selfHatred), masterBonus);
  const tied = servantRoll.total === masterRoll.total;
  const won = servantRoll.total > masterRoll.total;
  if (!await updateState((current) => applyFinaleOutcome(current, id, won, tied, helperIds))) return;
  if (won) { finaleCompleted = true; view = null; }
  await publish(() => {
    const helperText = helpers.length ? ` + ${t("pomoc", "help")} ${helpers.map((helper) => helper.name).join(", ")}` : "";
    return `**${t("Finále", "Finale")}: ${servant.name}**\n${rollLine(`${servant.name} ${t("hází", "rolls")}`, t("Láska − Únava", "Love − Fatigue") + helperText, `${totalLove(servant)} - ${servant.fatigue}${helpers.length ? ` + ${helperDice}` : ""}`, servantRoll, servantBonus)}\n${rollLine(t("Pán hází", "Master rolls"), t("Strach + Sebenenávist", "Fear + Self-hatred"), `${state.master.fear} + ${servant.selfHatred}`, masterRoll, masterBonus)}\n${servantRoll.total} ${tied ? "=" : won ? ">" : "<"} ${masterRoll.total} -> **${tied ? t("Remíza, scéna je přerušena.", "Tie, the scene is interrupted.") : won ? t("Pán je zabit.", "The Master is killed.") : t("Pán přežil, Únava +1.", "The Master survives, Fatigue +1.")}**`;
  });
}

async function saveMaster() {
  if (role !== "GM") return;
  const baseMaster = structuredClone(state.master);
  const baseEnvironment = state.environment;
  const next = {
    name: formValue("#master-name"), description: formValue("#master-description"),
    reason: inputNumber(formValue('[name="master-reason"]')), fear: inputNumber(formValue('[name="master-fear"]')),
    environment: formValue("#environment"),
  };
  if (!await updateState((current) => ({ ...current, master: {
    ...current.master,
    name: next.name === baseMaster.name ? current.master.name : next.name,
    description: next.description === baseMaster.description ? current.master.description : next.description,
    reason: next.reason === baseMaster.reason ? current.master.reason : next.reason,
    fear: next.fear === baseMaster.fear ? current.master.fear : next.fear,
  }, environment: next.environment === baseEnvironment ? current.environment : next.environment }))) return;
}

async function saveServant(id: string) {
  if (!document.querySelector(`[data-save-servant="${selectorValue(id)}"]`)) return;
  const servant = state.servants.find((item) => item.id === id);
  const currentRole = await OBR.player.getRole();
  if (!servant || !canEditServant(currentRole, playerId, servant)) return;
  const baseServant = structuredClone(servant);
  const value = (name: string) => document.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[name="${selectorValue(name)}"]`)?.value.trim() ?? "";
  const next = {
    name: value("name"), background: value("background"), moreHuman: value("moreHuman"), lessHuman: value("lessHuman"),
    selfHatred: currentRole === "GM" ? inputNumber(value("selfHatred")) : baseServant.selfHatred,
    fatigue: currentRole === "GM" ? inputNumber(value("fatigue")) : baseServant.fatigue,
    acquaintances: baseServant.acquaintances.map((link) => ({ ...link, love: canEditLove(currentRole) ? inputNumber(document.querySelector<HTMLInputElement>(`[data-love="${selectorValue(id)}"][data-acquaintance="${selectorValue(link.id)}"]`)?.value ?? "") : link.love })),
  };
  if (!await updateState((current) => ({
    ...current,
    servants: current.servants.map((item) => item.id === id ? {
      ...item,
      name: next.name === baseServant.name ? item.name : next.name,
      background: next.background === baseServant.background ? item.background : next.background,
      moreHuman: next.moreHuman === baseServant.moreHuman ? item.moreHuman : next.moreHuman,
      lessHuman: next.lessHuman === baseServant.lessHuman ? item.lessHuman : next.lessHuman,
      selfHatred: next.selfHatred === baseServant.selfHatred ? item.selfHatred : next.selfHatred,
      fatigue: next.fatigue === baseServant.fatigue ? item.fatigue : next.fatigue,
      acquaintances: item.acquaintances.map((link) => {
        const baseLink = baseServant.acquaintances.find((candidate) => candidate.id === link.id);
        const edited = next.acquaintances.find((candidate) => candidate.id === link.id);
        return baseLink && edited && edited.love !== baseLink.love ? { ...link, love: edited.love } : link;
      }),
    } : item),
  }))) return;
  const changes: { cs: string; en: string }[] = [];
  if (servant.selfHatred !== next.selfHatred) changes.push({ cs: `Sebenenávist ${servant.selfHatred} → ${next.selfHatred}`, en: `Self-hatred ${servant.selfHatred} → ${next.selfHatred}` });
  if (servant.fatigue !== next.fatigue) changes.push({ cs: `Únava ${servant.fatigue} → ${next.fatigue}`, en: `Fatigue ${servant.fatigue} → ${next.fatigue}` });
  servant.acquaintances.forEach((link) => {
    const updated = next.acquaintances.find((item) => item.id === link.id);
    if (updated && updated.love !== link.love) changes.push({ cs: `Láska (${link.name || "Známost"}) ${link.love} → ${updated.love}`, en: `Love (${link.name || "Acquaintance"}) ${link.love} → ${updated.love}` });
  });
  if (servant.moreHuman !== next.moreHuman) changes.push({ cs: "změnil popis Více než lidský", en: "changed the More than human description" });
  if (servant.lessHuman !== next.lessHuman) changes.push({ cs: "změnil popis Méně než lidský", en: "changed the Less than human description" });
  if (servant.background !== next.background) changes.push({ cs: "změnil Pozadí", en: "changed the Background" });
  if (changes.length) await publish(() => `${servant.name || t("Služebník", "Servant")}: ${changes.map((change) => change[language]).join(", ")}.`);
}

async function saveAcquaintance(servantId: string, acquaintanceId?: string) {
  const servant = state.servants.find((item) => item.id === servantId);
  if (!servant || !canEditServant(role, playerId, servant)) return;
  const name = formValue("#acquaintance-name");
  if (!name) return;
  const description = formValue("#acquaintance-description");
  const previous = acquaintanceId ? servant.acquaintances.find((item) => item.id === acquaintanceId) : undefined;
  if (acquaintanceId && !previous) return;
  const next = acquaintanceId ? { ...previous!, name } : { id: crypto.randomUUID(), name, love: 0, description };
  if (!await updateState((current) => {
    if (!acquaintanceId) return addAcquaintance(current, servantId, next);
    return { ...current, servants: current.servants.map((item) => item.id === servantId ? { ...item, acquaintances: item.acquaintances.map((item) => item.id === acquaintanceId ? { ...item, name, description } : item) } : item) };
  })) return;
  view = { kind: "servant", id: servantId };
  render();
  if (previous && (previous.name !== next.name || previous.description !== description)) {
    await publish(() => `${t("Známost", "Acquaintance")} ${name} ${t("byla upravena.", "was updated.")}`);
  }
}

async function deleteAcquaintance(servantId: string, id: string) {
  const servant = state.servants.find((item) => item.id === servantId);
  const acquaintance = servant?.acquaintances.find((item) => item.id === id);
  if (!servant || !acquaintance || !canEditServant(role, playerId, servant) || !window.confirm(`Opravdu odstranit známost „${acquaintance.name}“?`)) return;
  if (!await updateState((current) => removeAcquaintanceState(current, servantId, id))) return;
  await publish(() => `${t("Známost", "Acquaintance")} ${acquaintance.name} ${t("byla odstraněna.", "was deleted.")}`);
}

async function createServant() {
  if (state.servants.some((servant) => servant.ownerId === playerId) && role !== "GM") return;
  const selfHatred = Number(formValue("#new-self-hatred"));
  const fatigue = Number(formValue("#new-fatigue"));
  const error = document.querySelector<HTMLElement>("#new-servant-error");
  if (!validStartingStats(selfHatred, fatigue)) {
    if (error) error.textContent = t("Sebenenávist a Únava musí dohromady tvořit přesně 3 celé body.", "Self-hatred and Fatigue must total exactly 3 whole points.");
    return;
  }
  await updateState((current) => ({ ...current, servants: [...current.servants, {
    id: crypto.randomUUID(), name: formValue("#new-servant-name") || "Nový služebník", ownerId: playerId,
    selfHatred, fatigue, moreHuman: "", lessHuman: "", background: "",
    acquaintances: [],
  }] }));
}

function bindEvents() {
  document.querySelector("#toggle-language")?.addEventListener("click", () => { language = language === "cs" ? "en" : "cs"; localStorage.setItem("mlwm-language", language); render(); });
  document.querySelector("#back-to-characters")?.addEventListener("click", () => { view = null; render(); });
  document.querySelector("[data-open-master]")?.addEventListener("click", () => { view = { kind: "master" }; render(); });
  document.querySelectorAll<HTMLElement>("[data-open-servant]").forEach((button) => button.addEventListener("click", () => { view = { kind: "servant", id: button.dataset.openServant! }; render(); }));
  document.querySelector("#save-master")?.addEventListener("click", () => void saveMaster());
  document.querySelector("#refresh-feed")?.addEventListener("click", () => void refreshFeed());
  document.querySelector("#run-command")?.addEventListener("click", () => void runCommand());
  document.querySelectorAll<HTMLSelectElement>("[data-action-kind]").forEach((action) => {
    const target = document.querySelector<HTMLSelectElement>(`[data-action-target="${selectorValue(action.dataset.actionKind!)}"]`);
    if (!target) return;
    const updateTargets = () => {
      const approach = action.value === "approach";
      const valid = [...target.options].filter((option) => option.value.startsWith("acquaintance:"));
      [...target.options].forEach((option) => {
        option.hidden = approach && !option.value.startsWith("acquaintance:");
      });
      if (approach && !target.value.startsWith("acquaintance:")) target.value = valid[0]?.value || "";
      if (!approach && !target.value) target.value = "npc";
    };
    action.addEventListener("change", updateTargets);
    updateTargets();
  });
  document.querySelector<HTMLSelectElement>("#command-target")?.addEventListener("change", (event) => {
    const servant = state.servants.find((item) => item.id === (event.currentTarget as HTMLSelectElement).value);
    const hint = document.querySelector<HTMLElement>("#command-finale-hint");
    if (hint) hint.textContent = servant && totalLove(servant) > state.master.fear + servant.fatigue ? t("Úspěch vyvolá Finále.", "Success will trigger the Finale.") : t("Úspěch nevyvolá Finále.", "Success will not trigger the Finale.");
    const helper = document.querySelector<HTMLSelectElement>("#command-helper");
    if (helper) {
      [...helper.options].forEach((option) => { option.hidden = option.value === (event.currentTarget as HTMLSelectElement).value; });
      if (helper.value === (event.currentTarget as HTMLSelectElement).value) helper.value = "";
    }
  });
  document.querySelector<HTMLSelectElement>("#command-target")?.dispatchEvent(new Event("change"));
  document.querySelector("#new-servant")?.addEventListener("click", () => {
    const own = state.servants.find((servant) => servant.ownerId === playerId);
    if (own) { view = { kind: "servant", id: own.id }; render(); }
    else { view = { kind: "create-servant" }; render(); }
  });
  document.querySelector("#save-new-servant")?.addEventListener("click", () => void createServant());
  document.querySelector<HTMLButtonElement>("#save-acquaintance")?.addEventListener("click", (event) => {
    const element = event.currentTarget as HTMLElement;
    void saveAcquaintance(element.dataset.servantId!, element.dataset.acquaintanceId || undefined);
  });
  document.querySelector<HTMLButtonElement>("#cancel-acquaintance")?.addEventListener("click", (event) => {
    view = { kind: "servant", id: (event.currentTarget as HTMLElement).dataset.servantId! };
    render();
  });
  document.querySelectorAll<HTMLElement>("[data-save-servant]").forEach((button) => button.addEventListener("click", () => void saveServant(button.dataset.saveServant!)));
  document.querySelectorAll<HTMLElement>("[data-new-acquaintance]").forEach((button) => button.addEventListener("click", () => { view = { kind: "acquaintance", servantId: button.dataset.newAcquaintance! }; render(); }));
  document.querySelectorAll<HTMLElement>("[data-edit-acquaintance]").forEach((button) => button.addEventListener("click", () => { const servantId = view?.kind === "servant" ? view.id : undefined; if (servantId) { view = { kind: "acquaintance", servantId, acquaintanceId: button.dataset.editAcquaintance! }; render(); } }));
  document.querySelectorAll<HTMLElement>("[data-remove-acquaintance]").forEach((button) => button.addEventListener("click", () => void deleteAcquaintance(view?.kind === "servant" ? view.id : "", button.dataset.removeAcquaintance!)));
  document.querySelectorAll<HTMLElement>("[data-run-action]").forEach((button) => button.addEventListener("click", () => void runAction(button.dataset.runAction!)));
  document.querySelectorAll<HTMLElement>("[data-open-finale]").forEach((button) => button.addEventListener("click", () => { view = { kind: "finale", servantId: button.dataset.openFinale! }; render(); }));
  document.querySelectorAll<HTMLElement>("[data-run-finale]").forEach((button) => button.addEventListener("click", () => void runFinale(button.dataset.runFinale!)));
}

async function start() {
  applyTheme(await OBR.theme.getTheme());
  OBR.theme.onChange(applyTheme);
  playerId = OBR.player.id;
  role = await OBR.player.getRole();
  const metadata = await OBR.room.getMetadata();
  state = normalizeState(metadata[KEY] as Partial<GameState> | undefined);
  feed = feedFromMetadata(metadata);
  if (!metadata[KEY]) await OBR.room.setMetadata({ [KEY]: state });
  render();
  OBR.room.onMetadataChange((metadata) => {
    state = normalizeState(metadata[KEY] as Partial<GameState> | undefined);
    feed = feedFromMetadata(metadata);
    render();
  });
  OBR.player.onChange(async (player) => { playerId = player.id; role = await OBR.player.getRole(); render(); });
  OBR.broadcast.onMessage(KEY, (event) => {
    if (typeof event.data !== "string") return;
    if (event.data.length > 10_000) return;
    try {
      const entry = JSON.parse(event.data) as FeedEntry;
      const normalized = normalizeFeed([entry])[0];
      if (normalized) feed = addFeedEntry(feed, normalized);
    } catch {
      // Ignore feed messages from older plugin versions.
    }
    render();
  });
  window.setInterval(() => void refreshFeed(), FEED_REFRESH_INTERVAL);
}

if (OBR.isAvailable) OBR.onReady(() => void start());
else app.innerHTML = "<section class=card><h1>Vývojový náhled</h1><p>Otevři manifest v Owlbear Rodeo, aby se načetla synchronizace místnosti.</p></section>";
