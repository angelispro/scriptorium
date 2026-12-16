// 0.3.0, the owner's answer: "a loot page from the stash and also the ability to create items from text with the help
// of emporium". A Party loot page shows the Party Stash as it is now (its things, who put each in, the coin), opens the
// stash for Take and Put in, and the GM's Add from text opens Angel's Emporium's import window aimed at the stash:
// type or paste lines, see what each matched, and the things land in the stash. The page's own text stays the party's
// notes, editable by whoever owns the journal.
import * as M from "./model.js";
import { t } from "./i18n.js";

const ID = M.ID;
const esc = (s) => foundry.utils.escapeHTML(String(s ?? ""));
const PS = "party-stash";

export const stashApi = () => (game.modules.get(PS)?.active ? game.modules.get(PS).api ?? null : null);
export const stashActor = () => { try { return stashApi()?.stash?.() ?? null; } catch { return null; } };
export const emporium = () => (game.modules.get("grand-bazaar")?.active ? globalThis.GrandBazaar?.api ?? null : null);
const PHYSICAL = new Set(["weapon", "equipment", "consumable", "tool", "loot", "container", "backpack"]);

export async function lootHTML(page, { gm }) {
  const TE = foundry.applications.ux.TextEditor.implementation;
  const notes = M.stripHtml(page.text?.content ?? "") ? await TE.enrichHTML(page.text.content, { relativeTo: page, secrets: M.seesSecrets(page, game.user) }) : "";
  const stash = stashActor();
  const head = `<header class="scr-place-head"><div><h2>${esc(page.name)}</h2><div class="scr-role">${t("Loot.From")}</div></div></header>`;
  if (!stash) return `<article class="scr-card scr-loot">${head}<p class="scr-none">${t(stashApi() ? (gm ? "Loot.NoStashGM" : "Loot.NoStash") : "Loot.NeedModule")}</p>${notes}</article>`;
  const see = stash.testUserPermission(game.user, "OBSERVER");
  if (!see) return `<article class="scr-card scr-loot">${head}<p class="scr-none">${t("Loot.CannotSee")}</p>${notes}</article>`;
  let put = {};
  try { put = M.lastPut(stashApi().moves?.(0) ?? []); } catch { put = {}; }
  const items = stash.items.filter((i) => PHYSICAL.has(i.type)).sort((a, b) => a.name.localeCompare(b.name));
  const coin = M.purseCp(stash.system?.currency);
  const rows = items.map((i) => {
    const by = put[i.name];
    return `<tr><td><img class="scr-ico" src="${esc(i.img)}" alt="">${esc(i.name)}</td><td class="n">${Number(i.system?.quantity) || 1}</td><td class="scr-role">${by ? `${esc(by.who)}${by.at ? `, ${new Date(by.at).toLocaleDateString(undefined, { day: "numeric", month: "short" })}` : ""}` : ""}</td></tr>`;
  }).join("");
  const table = rows ? `<table class="scr-stock"><thead><tr><th>${t("Loot.In")}</th><th class="n">${t("Loot.HowMany")}</th><th>${t("Loot.PutBy")}</th></tr></thead><tbody>${rows}</tbody></table>` : `<p class="scr-none">${t("Loot.Empty")}</p>`;
  const emp = gm && emporium()?.openImport;
  const actions = `<div class="scr-actions"><button type="button" class="scr-btn go" data-action="stashOpen"><i class="fa-solid fa-sack"></i> ${t("Loot.Open")}</button>
    ${emp ? `<button type="button" class="scr-btn" data-action="stashText" data-tooltip="${esc(t("Loot.TextTip"))}"><i class="fa-solid fa-feather"></i> ${t("Loot.Text")}</button>` : ""}
    ${gm && stashApi()?.share ? `<button type="button" class="scr-btn" data-action="stashShare"><i class="fa-solid fa-scale-balanced"></i> ${t("Loot.Share")}</button>` : ""}</div>`;
  return `<article class="scr-card scr-loot">${head}<div class="scr-purse"><span>${t("Loot.Coin")}</span><b>${M.formatCp(coin)}</b></div>${actions}${table}
    ${notes ? `<section class="scr-notes"><h3>${t("Card.Notes")}</h3>${notes}</section>` : ""}</article>`;
}

/** The Party loot page in the Party journal, made once when there is a stash to show (active GM). */
export async function ensureLootPage() {
  if (!stashActor() || game.settings.get(ID, "lootPageMade")) return;
  const folder = game.settings.get(ID, "heroFolder") || "Player's Journal";
  const party = game.journal.find((j) => j.name === "Party" && j.folder?.name === folder) ?? game.journal.getName("Party");
  if (!party) return;
  if (!party.pages.some((p) => p.getFlag(ID, "kind") === "loot")) {
    await party.createEmbeddedDocuments("JournalEntryPage", [{ name: t("Kind.New.loot"), type: "text", text: { content: "", format: 1 }, sort: -1000, flags: { [ID]: { kind: "loot", card: {} } } }]);
  }
  await game.settings.set(ID, "lootPageMade", true);
}
