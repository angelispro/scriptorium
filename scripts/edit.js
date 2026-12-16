// 0.5.0: Let players edit, narrowed (the owner's 0.3.0 switch: "players should be able to edit the journal just the
// text"). The switch no longer makes players owners of the whole journal (0.3.0 did, so they could delete it, rename it
// and delete its pages). Now the journal goes only to observer, and each page that follows the journal's sharing becomes
// the players' to edit. Pages holding a GM secret stay read-only (a player editing a page sees its whole text), and so
// do shop and encounter pages (0.5.2: their prices and foes live in flags an owner can rewrite). A
// player's own client refuses to delete a page the switch opened, and one deleted anyway (a macro) is put back by the
// active GM's client (0.5.1). Foundry lets only a GM change who may see what.
import * as M from "./model.js";
import { t } from "./i18n.js";

const ID = M.ID;
const pageRows = (entry) => entry.pages.contents.map((p) => ({ id: p.id, level: p.ownership?.default ?? -1, opened: !!p.getFlag(ID, "openEdit"), secret: p.type === "text" && M.hasSecret(p.text?.content), locked: M.lockedKind(p.type, p.getFlag(ID, "kind")) }));

/** Is the switch on for this journal. */
export const isOpen = (entry) => M.editOn(entry?.getFlag?.(ID, "playersEdit"), entry?.ownership?.default);

/** Turn the switch on or off for one journal (GM). Returns { opened, kept } counts for the word to the GM. */
export async function setPlayersEdit(entry, on) {
  if (!game.user.isGM || !entry) return null;
  const plan = M.editPlan(pageRows(entry), on);
  const sw = M.editSwitch(entry.ownership.default, entry.getFlag(ID, "ownBefore"), on);
  // counted first: Foundry reshapes the update objects it is given
  const opened = plan.updates.filter((u) => u["ownership.default"] === 3).length;
  if (plan.updates.length) await entry.updateEmbeddedDocuments("JournalEntryPage", plan.updates);
  await entry.update(on
    ? { "ownership.default": sw.ownership, [`flags.${ID}.ownBefore`]: sw.keep, [`flags.${ID}.playersEdit`]: true }
    : { "ownership.default": sw.ownership, [`flags.${ID}.ownBefore`]: null, [`flags.${ID}.-=playersEdit`]: null });
  return { opened, kept: plan.kept.length };
}

/** The 0.3.0 switch's journals (default owner, old default kept, no 0.5.0 flag). */
export const oldWay = (journals) => journals.filter((j) => (j.ownership?.default ?? 0) >= 3 && j.getFlag(ID, "ownBefore") != null && !j.getFlag(ID, "playersEdit"));

/** Move a 0.3.0 journal to the narrow way: its old default comes back first (as observer at least), then the switch goes on. */
export async function narrow(entry) {
  const kept = entry.getFlag(ID, "ownBefore");
  await entry.update({ "ownership.default": Number.isFinite(kept) && kept < 3 ? kept : 2 });
  return setPlayersEdit(entry, true);
}

/**
 * Once, on the active GM's client: journals still open the 0.3.0 way are offered the narrow way. Nothing changes without
 * the GM's yes, and the old defaults stay kept on each journal, so pressing the switch off still gives them back.
 */
export async function offerNarrow() {
  if (!game.users.activeGM?.isSelf || game.settings.get(ID, "narrowAsked")) return;
  const old = oldWay([...game.journal]);
  if (!old.length) return game.settings.set(ID, "narrowAsked", true);
  // 0.5.1: only a real Yes or No is an answer; closing the window asks again next load
  const answer = await foundry.applications.api.DialogV2.wait({ window: { title: t("Edit.NarrowTitle") }, rejectClose: false,
    content: `<p>${t("Edit.NarrowAsk", { n: old.length })}</p><p>${foundry.utils.escapeHTML(old.map((j) => j.name).join(", "))}</p>`,
    buttons: [{ action: "yes", label: t("First.Yes"), icon: "fa-solid fa-check", default: true }, { action: "no", label: t("First.No"), icon: "fa-solid fa-xmark" }] });
  if (answer !== "yes" && answer !== "no") return;
  await game.settings.set(ID, "narrowAsked", true);
  if (answer === "no") return;
  let done = 0;
  for (const j of old) { try { await narrow(j); done++; } catch (e) { console.warn(`${ID} | ${j.name}`, e); } }
  ui.notifications.info(t("Edit.Narrowed", { n: done }));
}

/* ---------- hooks (exported for the tests) ---------- */

/** A page the GM adds to an open journal is the players' to edit too (unless it holds a secret, or is a shop or encounter). */
export function onPreCreatePage(page, data) {
  if (!game.user.isGM || !page.parent?.getFlag?.(ID, "playersEdit")) return;
  if ((data?.ownership?.default ?? -1) !== -1 || M.hasSecret(data?.text?.content)) return;
  if (M.lockedKind(data?.type ?? page.type, data?.flags?.[ID]?.kind)) return;
  page.updateSource({ "ownership.default": 3, [`flags.${ID}.openEdit`]: true });
}

/** The GM writes a secret into an opened page: it goes back to read-only for the players. */
export function onPreUpdatePage(page, change) {
  if (!game.user.isGM || !page.getFlag?.(ID, "openEdit")) return;
  const html = change?.text?.content ?? change?.["text.content"];
  if (html === undefined || !M.hasSecret(html)) return;
  foundry.utils.mergeObject(change, { "ownership.default": -1, [`flags.${ID}.-=openEdit`]: null });
  ui.notifications.info(t("Edit.SecretClosed", { name: page.name }));
}

/** The switch is on for this journal, the 0.5.0 way or the 0.3.0 way (a journal the GM made owner by hand is not counted). */
const switched = (entry) => !!entry?.getFlag?.(ID, "playersEdit") || ((entry?.ownership?.default ?? 0) >= 3 && entry?.getFlag?.(ID, "ownBefore") != null);

/** 0.5.2: the switch guards this page (or journal) from this player: never one the GM gave them by name (model.guarded). */
function guardedFor(doc, userId) {
  const isPage = doc?.documentName === "JournalEntryPage";
  return M.guarded({ opened: isPage && !!doc.getFlag?.(ID, "openEdit"), switched: switched(isPage ? doc.parent : doc), named: doc?.ownership?.[userId] ?? -1 });
}

/**
 * 0.5.2, once on the active GM's client: shop and encounter pages that 0.5.0 or 0.5.1 opened to players go back to
 * following their journal (read-only), so a player cannot rewrite a price. Returns how many closed.
 */
export async function lockShops() {
  if (!game.users.activeGM?.isSelf || game.settings.get(ID, "shopsLocked")) return 0;
  let n = 0;
  for (const j of game.journal) {
    const ups = j.pages.contents.filter((p) => p.getFlag(ID, "openEdit") && M.lockedKind(p.type, p.getFlag(ID, "kind")))
      .map((p) => ({ _id: p.id, "ownership.default": -1, [`flags.${ID}.-=openEdit`]: null }));
    if (ups.length) { await j.updateEmbeddedDocuments("JournalEntryPage", ups); n += ups.length; }
  }
  await game.settings.set(ID, "shopsLocked", true);
  if (n) ui.notifications.info(t("Edit.ShopsLocked", { n }));
  return n;
}

/**
 * A player may edit an opened page's text but not delete it (or, on a 0.3.0 journal, delete the journal). Foundry 13 has
 * no level that allows editing but not deleting: both need owner of the page (common/documents/journal-entry-page.mjs
 * permissions, abstract/document.mjs). So this refusal runs on the player's own client, and putBack below restores what
 * a player deletes anyway (from a macro or the console) while a GM is logged in.
 */
export function onPreDelete(doc) {
  if (game.user.isGM) return;
  if (!guardedFor(doc, game.user.id)) return;
  ui.notifications.warn(t(doc.documentName === "JournalEntryPage" ? "Edit.NoDeletePage" : "Edit.NoDeleteJournal"));
  return false;
}

/**
 * 0.5.1: a player deleted an opened page (or a 0.3.0 journal) anyway, past onPreDelete: the active GM's client puts it
 * back at once, with the same id, so links to it still work. A GM's own deletes are never touched.
 */
export async function putBack(doc, _options, userId) {
  if (!game.users.activeGM?.isSelf) return;
  const who = game.users.get(userId);
  if (!who || who.isGM) return;
  const isPage = doc?.documentName === "JournalEntryPage";
  if (!guardedFor(doc, who.id)) return;
  try {
    if (isPage) {
      const parent = doc.parent && game.journal.get(doc.parent.id);
      if (!parent) return; // the whole journal went (a GM did that)
      await doc.constructor.create(doc.toObject(), { parent, keepId: true });
    } else await doc.constructor.create(doc.toObject(), { keepId: true });
    ui.notifications.info(t(isPage ? "Edit.PutBackPage" : "Edit.PutBackJournal", { name: doc.name, who: who.name }));
  } catch (e) {
    console.warn(`${ID} | put back ${doc?.name}`, e);
    ui.notifications.error(t("Edit.PutBackFailed", { name: doc?.name ?? "", why: e?.message ?? e }));
  }
}
