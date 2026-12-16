// Person, place and quest pages. Each is an ordinary text page (its notes stay readable without this module)
// with its card in flags.scriptorium. 0.14.0: the GM note, dossier link and hidden objectives are kept in the GM vault
// (scripts/gm-notes.js), not in the flags, which reach every player's browser.
import * as M from "./model.js";
import { buyers } from "./shop.js";
import { encounterHTML } from "./encounter.js";
import { lootHTML } from "./loot.js";
import { t } from "./i18n.js";
import { fullCardOf, saveCard } from "./gm-notes.js";

const ID = M.ID;
const esc = (s) => foundry.utils.escapeHTML(String(s ?? ""));
const TE = () => foundry.applications.ux.TextEditor.implementation;

export const kindOf = (page) => (page?.type === "text" && M.KINDS.includes(page.getFlag?.(ID, "kind")) ? page.getFlag(ID, "kind") : null);
export const cardOf = (page) => foundry.utils.deepClone(page.getFlag(ID, "card") ?? {});
/** The kind's name, as the reader shows it (read when drawn, so the language file is loaded). */
export const KIND_LABEL = new Proxy({}, { get: (_o, k) => (["person", "place", "quest", "encounter", "loot"].includes(k) ? t(`Kind.${k}`) : undefined) });

/** Inline text that may hold @UUID links or [[rolls]]. */
const inline = async (s, page) => {
  if (!s) return "";
  const html = await TE().enrichHTML(esc(s), { relativeTo: page, secrets: M.seesSecrets(page, game.user) });
  return html;
};

async function notesHTML(page) {
  const c = page.text?.content ?? "";
  if (!M.stripHtml(c)) return "";
  return TE().enrichHTML(c, { relativeTo: page, secrets: M.seesSecrets(page, game.user) });
}

export async function cardHTML(page, { gm, slip = null, buyerId = null } = {}) {
  const kind = kindOf(page), c = fullCardOf(page), owner = M.seesSecrets(page, game.user);
  const secret = owner && c.secret ? `<p class="scr-secret">${await inline(c.secret, page)}</p>` : "";
  const notes = await notesHTML(page);
  const img = c.img ? `<figure class="scr-portrait"><img src="${esc(c.img)}" alt=""></figure>` : "";
  if (kind === "person") {
    const chips = [c.attitude && `<li class="on">${esc(c.attitude)}</li>`, c.faction && `<li>${c.crest ? `<img src="${esc(c.crest)}" alt="">` : ""}${esc(c.faction)}</li>`].filter(Boolean).join("");
    const facts = (c.facts ?? []).length ? `<dl class="scr-facts">${(await Promise.all(c.facts.map(async (f) => `<dt>${esc(f.k)}</dt><dd>${await inline(f.v, page)}</dd>`))).join("")}</dl>` : "";
    const knows = (c.knows ?? []).length ? `<section class="scr-ties"><h3>${t("Card.Knows")}</h3><ul>${(await Promise.all(c.knows.map(async (k) => `<li><span><b>${await inline(k.k || k.v, page)}</b>${k.k ? `, ${await inline(k.v, page)}` : ""}</span></li>`))).join("")}</ul></section>` : "";
    const face = c.face && gm ? `<a class="scr-link" data-action="dossier" data-uuid="${esc(c.face)}"><i class="fa-solid fa-masks-theater"></i> ${t("Card.Dossier")}</a>` : "";
    return `<article class="scr-card scr-person"><header class="scr-npc-head ${img ? "" : "no-img"}">${img || `<figure class="scr-portrait"><img src="modules/${ID}/assets/silhouette.svg" alt=""></figure>`}
      <div><h2>${esc(page.name)}</h2>${c.role ? `<div class="scr-role">${esc(c.role)}</div>` : ""}${chips ? `<ul class="scr-chips">${chips}</ul>` : ""}${face}</div></header>
      ${facts || knows ? `<div class="scr-cols">${facts}${knows}</div>` : ""}
      ${notes || secret ? `<section class="scr-notes"><h3>${t("Card.Notes")}</h3>${notes}${secret}</section>` : ""}</article>`;
  }
  if (kind === "place") {
    // 0.2.0, the owner's pick 1: buy on the line. A slip opens under the line pressed: how many, the cost, whose purse.
    const list = buyers(), buyer = list.find((a) => a.id === buyerId) ?? list[0] ?? null;
    const have = buyer ? M.purseCp(buyer.system?.currency) : 0;
    const purse = buyer ? `<div class="scr-purse">${list.length > 1 ? `<select name="scr-buyer" aria-label="${esc(t("Shop.WhosePurse"))}">${list.map((a) => `<option value="${a.id}" ${a === buyer ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select>` : `<span>${t("Shop.Purse", { who: esc(buyer.name) })}</span>`}<b>${M.formatCp(have)}</b></div>` : "";
    const rows = await Promise.all((c.stock ?? []).map(async (r, i) => {
      const left = M.stockLeft(r.qty), each = M.priceCp(r.price), link = M.linkOf(r.name);
      const img = link.uuid ? foundry.utils.fromUuidSync(link.uuid)?.img : null;
      const can = buyer && left > 0 && each != null;
      const why = !buyer ? t("Shop.NoBuyer") : left <= 0 ? t("Shop.SoldOut") : each == null ? t("Shop.NoPriceShort") : "";
      const line = `<tr class="${left <= 0 ? "out" : ""}"><td>${img ? `<img class="scr-ico" src="${esc(img)}" alt="">` : '<span class="scr-ico"></span>'}${gm ? await inline(r.name, page) : esc(link.name)}</td><td class="n">${esc(r.price)}</td><td class="n">${left === Infinity ? "–" : left}</td>
        <td class="n">${can ? `<button type="button" class="scr-btn" data-action="buy" data-page="${page.uuid}" data-i="${i}">${t("Shop.Buy")}</button>` : left <= 0 ? "" : `<span class="scr-role" data-tooltip="${esc(why)}">–</span>`}</td></tr>`;
      if (!(slip && slip.page === page.uuid && slip.i === i && can)) return line;
      const qty = Math.max(1, Math.min(slip.qty, left === Infinity ? 99 : left)), cost = each * qty, after = have - cost;
      return `${line}<tr class="scr-slip-row"><td colspan="4"><div class="scr-slip"><b>${esc(link.name)}</b>
        <span class="scr-qty"><button type="button" data-action="qty" data-d="-1" aria-label="${esc(t("Shop.Fewer"))}">−</button><span>${qty}</span><button type="button" data-action="qty" data-d="1" aria-label="${esc(t("Shop.More"))}">+</button></span>
        <span>${t("Shop.SlipFrom", { cost: M.formatCp(cost), who: `<b>${t("Shop.Purse", { who: esc(buyer.name) })}</b>` })} ${after >= 0 ? t("Shop.SlipLeft", { left: M.formatCp(after) }) : `<em class="scr-short">${t("Shop.SlipShort", { short: M.formatCp(-after) })}</em>`}</span>
        <button type="button" class="scr-btn go" data-action="buyGo" ${after < 0 ? "disabled" : ""}>${t("Shop.BuyIt")}</button><button type="button" class="scr-btn" data-action="buyNo">${t("Shop.NotNow")}</button></div></td></tr>`;
    }));
    const stock = rows.length ? `<table class="scr-stock"><thead><tr><th>${t("Shop.ForSale")}</th><th class="n">${t("Shop.Price")}</th><th class="n">${t("Shop.Left")}</th><th></th></tr></thead><tbody>${rows.join("")}</tbody></table>` : "";
    const shop = c.shop ? `<a class="scr-link" data-action="shop" data-uuid="${esc(c.shop)}"><i class="fa-solid fa-store"></i> ${t("Shop.Open")}</a>` : "";
    return `<article class="scr-card scr-place"><header class="scr-place-head">${img}<div><h2>${esc(page.name)}</h2>${c.role || c.keeper ? `<div class="scr-role">${esc(c.role ?? "")}${c.role && c.keeper ? " · " : ""}${c.keeper ? t("Card.KeptBy", { who: await inline(c.keeper, page) }) : ""}</div>` : ""}</div></header>
      ${notes}${purse}${stock}${shop ? `<p class="scr-keeper">${shop}</p>` : ""}${secret}</article>`;
  }
  if (kind === "encounter") return encounterHTML(page, { gm });
  if (kind === "loot") return lootHTML(page, { gm });
  if (kind === "quest") return `<article class="scr-card scr-quest">${await questHTML(page, { gm, full: true })}${notes ? `<section class="scr-notes">${notes}</section>` : ""}${secret}</article>`;
  return notes;
}

/** One quest: its name, state, giver, objectives (the GM can tick them here) and reward. */
export async function questHTML(page, { gm, full = false }) {
  const c0 = fullCardOf(page), c = M.seesSecrets(page, game.user) ? c0 : M.questForPlayer(c0), st = M.questState(c.status);
  const label = t(`Quests.State.${st}`);
  const obj = (c.objectives ?? []).map((o) => `<li class="${o.done ? "y" : ""}${o.hidden ? " hid" : ""}">${gm ? `<button type="button" class="scr-box" data-action="tick" data-page="${page.uuid}" data-obj="${esc(o.id)}" aria-label="${esc(t("Quests.Tick"))}"></button>` : '<span class="scr-box"></span>'}<span>${esc(o.text)}${o.hidden ? ` <i class="fa-solid fa-eye-slash" data-tooltip="${esc(t("Quests.HiddenTip"))}"></i>` : ""}</span></li>`).join("");
  const title = full ? `<h2>${esc(page.name)}</h2>` : `<h4><a data-action="goto" data-uuid="${page.uuid}">${esc(page.name)}</a></h4>`;
  return `<section class="scr-q"><div class="scr-q-top">${title}<span class="scr-st ${st}">${label}</span></div>
    ${c.giver ? `<div class="scr-by">${t("Quests.GivenBy", { who: await inline(c.giver, page) })}</div>` : ""}
    ${obj ? `<ul class="scr-obj">${obj}</ul>` : ""}${c.reward ? `<div class="scr-reward">${await inline(c.reward, page)}</div>` : ""}</section>`;
}

export async function tickObjective(page, objId) {
  const c = fullCardOf(page);
  const o = (c.objectives ?? []).find((x) => x.id === objId);
  if (!o) return;
  o.done = !o.done;
  await saveCard(page, c);
}

/** A new card page in a journal, then its editor. */
export async function newCardPage(entry, kind) {
  const data = { name: t(`Kind.New.${["person", "place", "quest", "encounter", "loot"].includes(kind) ? kind : "text"}`), type: "text", text: { content: "", format: 1 } };
  if (M.KINDS.includes(kind)) data.flags = { [ID]: { kind, card: kind === "quest" ? { status: "open", objectives: [] } : kind === "encounter" ? { foes: [], checks: [], loot: [] } : {} } };
  const [page] = await entry.createEmbeddedDocuments("JournalEntryPage", [data]);
  if (M.KINDS.includes(kind)) new CardEditor({ document: page }).render({ force: true });
  else page.sheet.render(true);
  return page;
}

/** The card's fields as a form. Lists are plain lines, so any field can be anything the GM likes. */
export class CardEditor extends foundry.applications.api.HandlebarsApplicationMixin(foundry.applications.api.DocumentSheetV2) {
  static DEFAULT_OPTIONS = {
    classes: ["scr-editor"], tag: "form", position: { width: 520, height: "auto" },
    window: { icon: "fa-solid fa-feather", resizable: true },
    form: { handler: CardEditor.#save, submitOnChange: false, closeOnSubmit: true },
    actions: { notes: CardEditor.#notes, pick: CardEditor.#pick },
  };
  static PARTS = { form: { template: `modules/${ID}/templates/card-editor.hbs` } };
  get title() { return `${KIND_LABEL[kindOf(this.document)] ?? t("Kind.text")}: ${this.document.name}`; }

  async _prepareContext(options) {
    const p = this.document, c = fullCardOf(p), kind = kindOf(p);
    return { kind, name: p.name, c, person: kind === "person", place: kind === "place", quest: kind === "quest", encounter: kind === "encounter",
      foes: M.foesText(c.foes), checks: M.checksText(c.checks), loot: M.lootText(c.loot),
      facts: M.pairsText(c.facts), knows: M.pairsText(c.knows), stock: M.stockText(c.stock), objectives: M.objectivesText(c.objectives),
      states: M.QUEST_STATES.map((s) => ({ s, label: t(`Quests.State.${s}`), on: M.questState(c.status) === s })) };
  }

  static async #save(event, form, formData) {
    const d = formData.object, p = this.document, kind = kindOf(p), old = fullCardOf(p);
    const c = { img: d.img?.trim() || "", secret: d.secret?.trim() || "" };
    if (kind === "person") Object.assign(c, { role: d.role, attitude: d.attitude, faction: d.faction, crest: d.crest, face: d.face, facts: M.parsePairs(d.facts), knows: M.parsePairs(d.knows) });
    if (kind === "place") Object.assign(c, { role: d.role, keeper: d.keeper, shop: d.shop, stock: M.parseStock(d.stock) });
    if (kind === "quest") Object.assign(c, { giver: d.giver, status: M.questState(d.status), reward: d.reward, objectives: M.parseObjectives(d.objectives, old.objectives) });
    if (kind === "encounter") {
      const skills = Object.fromEntries(Object.entries(CONFIG.DND5E?.skills ?? {}).map(([k, v]) => [k, v.label])), abilities = Object.fromEntries(Object.entries(CONFIG.DND5E?.abilities ?? {}).map(([k, v]) => [k, v.label]));
      Object.assign(c, { role: d.role, foes: M.parseFoes(d.foes), checks: M.parseChecks(d.checks, skills, abilities), loot: M.parseLoot(d.loot), placed: old.placed, lootGiven: old.lootGiven });
    }
    await saveCard(p, c, { name: d.name?.trim() || p.name });
  }
  _onRender(context, options) {
    super._onRender?.(context, options);
    // drop an Item or Actor on a list: a linked line is added (stock gets the item's own price)
    for (const ta of this.element.querySelectorAll("textarea[data-drop]")) {
      ta.addEventListener("dragover", (ev) => ev.preventDefault());
      ta.addEventListener("drop", async (ev) => {
        ev.preventDefault();
        const data = TE().getDragEventData(ev);
        if (!data?.uuid || data.type !== ta.dataset.drop) return;
        const doc = await foundry.utils.fromUuid(data.uuid); if (!doc) return;
        const link = `@UUID[${doc.uuid}]{${doc.name}}`, pr = doc.system?.price;
        const line = ta.name === "stock" ? `${link} | ${pr?.value ? `${pr.value} ${pr.denomination ?? "gp"}` : "1 gp"} | 1` : ta.name === "foes" ? `${link} x 1` : link;
        ta.value = `${ta.value.trim()}${ta.value.trim() ? "\n" : ""}${line}`;
      });
    }
    for (const input of this.element.querySelectorAll("input[data-drop]")) {
      input.addEventListener("dragover", (ev) => ev.preventDefault());
      input.addEventListener("drop", (ev) => {
        ev.preventDefault();
        const data = TE().getDragEventData(ev);
        if (data?.uuid && (!input.dataset.drop || data.type === input.dataset.drop)) input.value = data.uuid;
      });
    }
  }
  static #notes() { this.document.sheet.render(true); }
  static #pick(event, target) {
    const input = this.element.querySelector(`[name="${target.dataset.field}"]`);
    new foundry.applications.apps.FilePicker.implementation({ type: "image", current: input.value, callback: (path) => { input.value = path; } }).browse();
  }
}
