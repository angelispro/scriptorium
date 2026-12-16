// Scriptorium: the kit's journal reader (the owner's pick A) and each hero's own book (pick 1), in the campaign's
// paper. Replaces Monk's Enhanced Journal; works beside it while both are on.
// 0.14.0: the kit's GM vault (a plain script, the same file in every kit module that keeps secrets), loaded for its globalThis.KitVault
import "./kit-vault.js";
import * as M from "./model.js";
import { Reader, ReaderSheet, questPages, themeNow, dropSearch } from "./reader.js";
import { HeroBook, HERO_SHEET, heroOf, onShare } from "./hero.js";
import { doBuy, onTold } from "./shop.js";
import { HandoutSheet, onHandout } from "./give.js";
import { onLoot } from "./encounter.js";
import { ensureLootPage, stashActor } from "./loot.js";
import { offerNarrow, onPreCreatePage, onPreUpdatePage, onPreDelete, putBack, lockShops } from "./edit.js";
import { storedKeys, askFirstRun, storeAnswer } from "./firstrun.js";
import { noteHooks, onRenderSettings } from "./hooknote.js";
import { onRenderActorSheet } from "./appears.js";
import { t } from "./i18n.js";
import { kitBooks } from "./kit-books.js";
import { loadNotes, moveNotes } from "./gm-notes.js";

const ID = M.ID;
HandoutSheet.theme = themeNow;
const READER_SHEET = `${ID}.ReaderSheet`;
const DSC = () => foundry.applications.apps.DocumentSheetConfig;
/** 0.5.1: the first-run question's state, read at init before anything is written (model.firstRun). */
let start = { state: "decided" };
const setting = (k) => (start.state === "decided" ? game.settings.get(ID, k) : start[k] ?? game.settings.get(ID, k));

Hooks.once("init", () => {
  const reg = (key, data) => game.settings.register(ID, key, { scope: "world", config: true, name: `SCRIPTORIUM.Set.${key}.Name`, hint: `SCRIPTORIUM.Set.${key}.Hint`, ...data });
  reg("takeOver", { type: String, default: "all", choices: { all: "SCRIPTORIUM.Set.takeOver.all", marked: "SCRIPTORIUM.Set.takeOver.marked" }, onChange: (v) => applyTakeOver(v) });
  reg("playersToo", { type: Boolean, default: true });
  reg("paper", { type: String, default: "auto",
    choices: { auto: "SCRIPTORIUM.Set.paper.auto", norse: "SCRIPTORIUM.Set.paper.norse", gothic: "SCRIPTORIUM.Set.paper.gothic", lich: "SCRIPTORIUM.Set.paper.lich", scholar: "SCRIPTORIUM.Set.paper.scholar" }, onChange: () => refreshAll() });
  reg("leaveAlone", { type: String, default: "the-lorekeeper, grand-bazaar, foundryvtt-simple-calendar" });
  reg("heroBooks", { type: Boolean, default: true, requiresReload: true });
  reg("makeMissing", { type: Boolean, default: true });
  reg("heroFolder", { type: String, default: "Player's Journal" });
  game.settings.register(ID, "made", { scope: "world", config: false, type: Object, default: {} });
  game.settings.register(ID, "lootPageMade", { scope: "world", config: false, type: Boolean, default: false });
  game.settings.register(ID, "narrowAsked", { scope: "world", config: false, type: Boolean, default: false });
  game.settings.register(ID, "shopsLocked", { scope: "world", config: false, type: Boolean, default: false });
  game.settings.register(ID, "hookNote", { scope: "client", config: false, type: String, default: "" });
  game.settings.register(ID, "hookScan", { scope: "client", config: false, type: Object, default: {} });
  // 0.10.0 (1B): the quick jump, from anywhere
  game.keybindings?.register(ID, "jump", { name: "SCRIPTORIUM.Keys.Jump", hint: "SCRIPTORIUM.Keys.JumpHint", editable: [{ key: "KeyJ", modifiers: ["Shift"] }], onDown: () => Reader.jump() });

  try { start = M.firstRun({ storedKeys: storedKeys(), journals: game.data?.journal ?? [], users: game.data?.users ?? [] }); }
  catch (e) { console.warn(`${ID} | first run`, e); start = { state: "decided" }; }
  const all = setting("takeOver") !== "marked";
  DSC().registerSheet(JournalEntry, ID, ReaderSheet, { label: "SCRIPTORIUM.Sheet.Reader", makeDefault: all });
  DSC().registerSheet(JournalEntry, ID, HeroBook, { label: "SCRIPTORIUM.Sheet.HeroBook", makeDefault: false });
});

Hooks.once("ready", async () => {
  game.modules.get(ID).api = {
    open: async (uuid) => { const d = await foundry.utils.fromUuid(uuid); const e = d?.documentName === "JournalEntryPage" ? d.parent : d; e?.sheet.render({ force: true, ...(d?.documentName === "JournalEntryPage" ? { pageId: d.id } : {}) }); },
    quests: () => Reader.showQuests(), questPages, theme: themeNow, Reader, heroOf,
  };
  keepMonksAside();
  // 0.5.3: the hook note reads the packages' scripts, so it waits until the world has settled
  // (not while a new world's first question is open: until the GM says yes, journals are not in the reader)
  setTimeout(() => { if (setting("takeOver") !== "marked") noteHooks().catch((e) => console.warn(`${ID} | hook note`, e)); }, 4000)?.unref?.();
  game.socket.on(`module.${ID}`, onSocket);
  if (!game.user.isGM) return;
  await loadNotes(); // 0.14.0: the GM vault's notes, drawn from memory
  // which GM is active is known a moment after ready on a fresh load: wait for it (up to 15 s)
  for (let i = 0; i < 30 && !game.users.activeGM; i++) await new Promise((r) => setTimeout(r, 500));
  if (!game.users.activeGM?.isSelf) return;
  try { await moveNotes(); } catch (e) { console.error(`${ID} | GM vault: nothing was moved`, e); }
  let heroes = setting("heroBooks");
  try { heroes = await settleFirstRun(heroes); } catch (e) { console.error(`${ID} | first run`, e); ui.notifications.error(t("First.Failed", { why: e?.message ?? e })); return; }
  if (heroes === null) return; // not answered yet: nothing is written, not even the narrow offer's mark
  if (heroes) { try { await bindHeroBooks(); } catch (e) { console.error(`${ID} | hero books`, e); } }
  try { await ensureLootPage(); } catch (e) { console.error(`${ID} | loot page`, e); }
  try { await offerNarrow(); } catch (e) { console.error(`${ID} | Let players edit`, e); }
  try { await lockShops(); } catch (e) { console.error(`${ID} | shop pages`, e); }
});

/**
 * 0.5.1, on the active GM's client. A world that used Scriptorium before stores what it already had (no question). A new
 * world is asked; until the GM saves an answer nothing is written, and closing the window asks again next load.
 * Returns whether hero books are on now, or null while the question is unanswered.
 */
async function settleFirstRun(heroes) {
  if (start.state === "keep") {
    await game.settings.set(ID, "takeOver", game.settings.get(ID, "takeOver"));
    await game.settings.set(ID, "heroBooks", game.settings.get(ID, "heroBooks"));
    start = { state: "decided" };
    return game.settings.get(ID, "heroBooks");
  }
  if (start.state !== "ask") return heroes;
  const answer = await askFirstRun();
  if (!answer) return null;
  await storeAnswer(answer);
  start = { state: "decided" };
  // 0.13.1: no reload. The takeOver setting's onChange makes the reader the default on every client as it is stored.
  return answer.heroes;
}

/**
 * 0.13.1: the reader's place as the journal default follows takeOver live, on every client, so neither the first-run
 * answer nor a later change reloads anyone. A default the GM picked in Configure Sheet (core sheetClasses) still wins.
 */
export function applyTakeOver(value) {
  const classes = globalThis.CONFIG?.JournalEntry?.sheetClasses;
  if (!classes) return false;
  let picked = {};
  try { picked = game.settings.get("core", "sheetClasses")?.JournalEntry ?? {}; } catch { /* no core default stored */ }
  for (const [type, sheets] of Object.entries(classes)) {
    const reader = sheets?.[READER_SHEET];
    if (!reader || picked[type]) continue;
    const list = Object.values(sheets);
    if (value !== "marked") { list.forEach((s) => { s.default = s === reader; }); continue; }
    if (!reader.default) continue;
    reader.default = false;
    const back = list.find((s) => s.id?.startsWith("core.")) ?? list.find((s) => s !== reader && s.id !== `${ID}.HeroBook`);
    if (back) back.default = true;
  }
  // a journal not open now picks its window again next time it opens (an open one keeps its window until closed)
  for (const j of game.journal ?? []) if (j._sheet && !j._sheet.rendered) j._sheet = null;
  return true;
}

// 0.5.0: Let players edit opens pages, not the journal (edit.js)
Hooks.on("preCreateJournalEntryPage", onPreCreatePage);
Hooks.on("preUpdateJournalEntryPage", onPreUpdatePage);
Hooks.on("preDeleteJournalEntryPage", onPreDelete);
Hooks.on("preDeleteJournalEntry", onPreDelete);
// 0.5.1: a player who deletes one anyway (a macro skips the reader) gets it put back by the active GM's client
Hooks.on("deleteJournalEntryPage", putBack);
Hooks.on("deleteJournalEntry", putBack);

/**
 * 0.4.0: requests trust Foundry's sender id (the listener's second argument), never a user written in the message,
 * which a player could set to the GM's. A word back counts only from a GM.
 */
export function onSocket(raw, senderId) {
  if (raw?.type === "told") { if (game.users.get(senderId)?.isGM) onTold(raw); return; }
  const msg = M.fromSender(raw, senderId);
  if (!msg || !game.users.get(msg.user)) return;
  if (msg.type === "share") onShare(msg).catch((e) => console.warn(`${ID} | share`, e));
  else if (msg.type === "buy") doBuy(msg).catch((e) => console.warn(`${ID} | buy`, e));
  else if (msg.type === "handout" && game.users.get(msg.user)?.isGM) onHandout(msg).catch((e) => console.warn(`${ID} | handout`, e));
  else if (msg.type === "loot" && game.users.get(msg.user)?.isGM) onLoot(msg);
}

/** Monk's Enhanced Journal opens every journal in its own window: while both are on, ours open in ours. */
function keepMonksAside() {
  const mej = game.MonksEnhancedJournal;
  if (!mej?.openJournalEntry || mej._scriptorium) return;
  const open = mej.openJournalEntry;
  mej.openJournalEntry = async function (doc, options = {}) {
    const entry = doc?.documentName === "JournalEntryPage" ? doc.parent : doc;
    const sheet = entry?.sheet;
    if (entry && (sheet instanceof ReaderSheet || sheet instanceof HeroBook) && options.render !== false && options.activate !== false) {
      // 0.5.5: the v13 render form (an options object with force), not the legacy boolean first argument
      sheet.render({ force: true, pageId: options.pageId ?? (doc?.documentName === "JournalEntryPage" ? doc.id : undefined), anchor: options.anchor });
      return true;
    }
    return open.call(this, doc, options);
  };
  mej._scriptorium = true;
}

/** Each hero's journal becomes their book (nothing in it moves); a hero with none gets one, once. Active GM only. */
async function bindHeroBooks() {
  const folderName = game.settings.get(ID, "heroFolder") || "Player's Journal";
  let folder = game.folders.find((f) => f.type === "JournalEntry" && f.name === folderName);
  const journals = game.journal.map((j) => ({ id: j.id, folderName: j.folder?.name ?? "", ownership: j.ownership, heroFlag: j.getFlag(ID, "hero") ?? null }));
  const users = game.users.map((u) => ({ id: u.id, isGM: u.isGM, character: u.character?.id ?? null }));
  const map = M.heroJournals(journals, users, folderName);
  const changes = [];
  for (const [actorId, jid] of Object.entries(map)) {
    const j = game.journal.get(jid), upd = { _id: jid };
    if (j.getFlag(ID, "hero") !== actorId) upd[`flags.${ID}.hero`] = actorId;
    if (!j.getFlag("core", "sheetClass")) upd["flags.core.sheetClass"] = HERO_SHEET;
    if (Object.keys(upd).length > 1) changes.push(upd);
  }
  if (changes.length) await JournalEntry.updateDocuments(changes);
  if (!game.settings.get(ID, "makeMissing")) return;
  const made = foundry.utils.deepClone(game.settings.get(ID, "made") ?? {});
  const create = [];
  for (const u of game.users) {
    const a = u.character;
    if (u.isGM || !a || map[a.id] || made[a.id]) continue;
    create.push({ name: a.name, folder: folder?.id ?? null, ownership: { default: 0, [u.id]: 3 }, flags: { core: { sheetClass: HERO_SHEET }, [ID]: { hero: a.id } } });
    made[a.id] = Date.now();
  }
  if (create.length) {
    // 0.5.1: the books go in the hero folder, made if the world has none
    if (!folder) { folder = await Folder.create({ name: folderName, type: "JournalEntry" }); for (const c of create) c.folder = folder?.id ?? null; }
    await JournalEntry.createDocuments(create);
    await game.settings.set(ID, "made", made);
  }
}

/**
 * Open readers and hero books re-draw when what they show changes. 0.5.2: each is asked whether the change touches it
 * (Reader.cares, HeroBook.cares), so a fight's tokens or a purse elsewhere no longer redraw a reader on a lore page.
 */
export function refreshAll(what = null) {
  for (const app of foundry.applications.instances.values()) {
    if (!(app instanceof Reader || app instanceof HeroBook || app instanceof HandoutSheet) || !app.rendered) continue;
    if (what && typeof app.cares === "function" && !app.cares(what)) continue;
    app.refreshSoon();
  }
}
Hooks.on("updateActor", (actor, change) => {
  if (change?.system?.currency) refreshAll({ kind: actor === stashActor() ? "stash" : "currency", doc: actor });
  if (change?.flags?.["rotss-suite"]) refreshAll({ kind: "actor", doc: actor });
});
for (const hook of ["createToken", "deleteToken", "canvasReady"]) Hooks.on(hook, (doc) => refreshAll({ kind: "scene", doc }));
// the loot page follows the stash
for (const hook of ["createItem", "updateItem", "deleteItem"]) Hooks.on(hook, (item) => { if (item?.parent && item.parent === stashActor()) refreshAll({ kind: "stash", doc: item.parent }); });
Hooks.on("updateSetting", (s) => { if (s?.key?.startsWith?.("party-stash.")) refreshAll({ kind: "stash" }); });
// 0.11.0: Relics of Barovia's casebook gave or took back a handout
Hooks.on("relicsCasebookChanged", () => refreshAll({ kind: "casebook" }));
// 0.12.0: Raiders Campaign Journals 1.27.0 keeps a casebook too
Hooks.on("rcjCasebookChanged", () => refreshAll({ kind: "casebook" }));
for (const hook of ["createJournalEntryPage", "updateJournalEntryPage", "deleteJournalEntryPage"]) Hooks.on(hook, (page) => { dropSearch(page); refreshAll({ kind: "page", doc: page }); });
for (const hook of ["updateJournalEntry", "createJournalEntry", "deleteJournalEntry"]) Hooks.on(hook, (entry) => { dropSearch(entry); refreshAll({ kind: "journal", doc: entry }); });
Hooks.on("updateFolder", (folder) => { if (folder?.type === "JournalEntry") refreshAll({ kind: "journal", doc: folder }); });
Hooks.on("updateUser", (user, change) => { if (user.isSelf && change?.flags?.[ID]?.marks) refreshAll({ kind: "marks" }); });

// 0.10.0 (3A): where this appears, on actor sheets
for (const hook of ["renderActorSheetV2", "renderActorSheet"]) Hooks.on(hook, (app, html) => { try { onRenderActorSheet(app, html); } catch (e) { console.warn(`${ID} | where this appears`, e); } });
Hooks.on("renderSettingsConfig", (app, html) => { try { onRenderSettings(app, html); } catch (e) { console.warn(`${ID} | hook note`, e); } });

/**
 * 0.13.0 (the owner's look C): the reader, the quest log and the hero books are items in the kit's one Books menu
 * (kit-books.js, shared with Raiders Campaign Journals and Relics of Barovia) instead of a row of their own.
 */
Hooks.on("renderJournalDirectory", (app, html) => {
  const root = html instanceof HTMLElement ? html : html?.[0];
  try { addBooksItems(); kitBooks().mount(root); } catch (e) { console.warn(`${ID} | Books menu`, e); }
});
Hooks.on("updateJournalEntry", (entry, change) => { if (change?.flags?.[ID] || change?.ownership) kitBooks().refresh(); });

let booksAdded = false;
function addBooksItems() {
  if (booksAdded) return;
  booksAdded = true;
  const kb = kitBooks();
  const heroBooksOn = () => { try { return game.settings.get(ID, "heroBooks") !== false; } catch { return true; } };
  const openBook = (j) => j?.sheet?.render({ force: true });
  kb.add({ id: `${ID}.yours`, order: 10, icon: "fa-solid fa-book", label: () => t("Doors.Yours"),
    visible: () => !game.user.isGM && heroBooksOn() && !!M.yourBook(game.journal.contents, game.user),
    run: () => openBook(M.yourBook(game.journal.contents, game.user)) });
  kb.add({ id: `${ID}.heroes`, order: 10, icon: "fa-solid fa-book", label: () => t("Doors.Heroes"),
    visible: () => game.user.isGM && heroBooksOn(),
    children: () => M.heroBooks(game.journal.contents, (id) => game.actors.get(id)).map(({ entry, name }) => ({ id: entry.id, icon: "fa-solid fa-book", label: name, run: () => openBook(entry) })) });
  kb.add({ id: `${ID}.reader`, order: 30, icon: "fa-solid fa-book-bookmark", label: () => t("Doors.Reader"),
    run: () => { const r = Reader.instance; r.loadState(); r.render({ force: true }); } });
  kb.add({ id: `${ID}.quests`, order: 40, icon: "fa-solid fa-scroll", label: () => t("Doors.Quests"), run: () => Reader.showQuests() });
}
