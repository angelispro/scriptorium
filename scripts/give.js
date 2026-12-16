// 0.16.0: handouts without another module (the owner's pick: the slip at the reader's foot for the GM, the whole handout
// on one large loose sheet for the player). Giving a page lets the party, or one hero's players, read that page and lists
// it under Handouts in their hero's book. The page stays where it is, in the GM's journal; nothing is copied.
import * as M from "./model.js";
import { t } from "./i18n.js";
import { kindOf } from "./cards.js";

const ID = M.ID;
const esc = (s) => foundry.utils.escapeHTML(String(s ?? ""));
const TE = () => foundry.applications.ux.TextEditor.implementation;
const canSee = (doc) => !!doc?.testUserPermission?.(game.user, "OBSERVER");
export const givenOf = (page) => page?.flags?.[ID]?.given ?? null;

/** A module with a casebook of its own gives handouts its own way: one way to give per world. */
const otherCasebook = () => ["relics-of-barovia", "raiders-campaign-journals"].some((id) => { const m = game.modules.get(id); return m?.active && typeof m.api?.casebook?.entriesFor === "function"; });
export const canGive = (page) => game.user.isGM && !otherCasebook()
  && M.giveable({ type: page?.type, kind: kindOf(page), hero: page?.parent?.flags?.[ID]?.hero, pack: page?.pack ?? page?.parent?.pack });

const players = () => game.users.filter((u) => !u.isGM);
/** The heroes a page can go to: each player's own character. */
export const heroes = () => [...new Map(players().filter((u) => u.character).map((u) => [u.character.id, u.character])).values()].sort((a, b) => a.name.localeCompare(b.name));
const playersOf = (actorId) => players().filter((u) => u.character?.id === actorId || (game.actors.get(actorId)?.ownership?.[u.id] ?? 0) >= 3).map((u) => u.id);
const nameOf = (who) => (who === "party" ? t("Give.Party") : game.actors.get(who)?.name ?? t("Give.Gone"));
export const givenNames = (page) => (givenOf(page)?.to ?? []).map(([who]) => nameOf(who)).join(", ");

/**
 * The page's update. Foundry 14 refuses any removal inside a page's ownership ("-=" key or deletion object, found live) and
 * takes the whole list replaced; 13 knows only the "-=" keys.
 */
export function updateFor(plan, to) {
  const ops = foundry.data?.operators, given = { to, before: plan.before };
  if (ops?.ForcedReplacement) return { ownership: new ops.ForcedReplacement(plan.levels), [`flags.${ID}.given`]: to.length ? given : new ops.ForcedDeletion() };
  return { ...plan.changes, ...(to.length ? { [`flags.${ID}.given`]: given } : { [`flags.${ID}.-=given`]: null }) };
}

/** Give the page to the party or a hero, or take it back from them (GM). show: open it on their screens now. */
export async function toggleGive(page, who, { show = false } = {}) {
  if (!canGive(page)) return null;
  const given = givenOf(page), to = M.toggleGiven(given, who, Date.now()), on = to.some(([w]) => w === who);
  const plan = M.givePlan({ ownership: page.ownership, given, to, playersOf, players: players().map((u) => u.id) });
  await page.update(updateFor(plan, to));
  if (on) game.socket.emit(`module.${ID}`, { type: "handout", page: page.uuid, to: who === "party" ? players().map((u) => u.id) : playersOf(who), show: !!show });
  ui.notifications.info(t(on ? "Give.Done" : "Give.Back", { name: page.name, who: nameOf(who) }));
  return on;
}

/** On a player's screen: the GM gave them a page. The page's new sharing can land a moment after this word. */
export async function onHandout(msg) {
  if (game.user.isGM || !Array.isArray(msg?.to) || !msg.to.includes(game.user.id)) return false;
  let page = null;
  for (let i = 0; i < 20; i++) {
    page = await foundry.utils.fromUuid(msg.page);
    if (canSee(page)) break;
    await new Promise((r) => setTimeout(r, 150));
  }
  if (!canSee(page) || page.documentName !== "JournalEntryPage") return false;
  const book = M.yourBook(game.journal.contents, game.user);
  ui.notifications.info(t(book ? "Give.YouGotBook" : "Give.YouGot", { name: page.name }));
  if (msg.show) await HandoutSheet.show(page);
  return true;
}

/** The slip over the reader's foot: who gets this page, who has it, and what to know before giving it. */
export function slipHTML(page, show) {
  const given = givenOf(page), has = new Set((given?.to ?? []).map(([w]) => w));
  const chip = (who, name) => `<button type="button" class="scr-btn${has.has(who) ? " go" : ""}" data-action="giveTo" data-who="${who}" aria-pressed="${has.has(who)}">${esc(name)}</button>`;
  const level = (page.ownership?.default ?? -1) === -1 ? page.parent?.ownership?.default ?? 0 : page.ownership.default;
  const notes = [has.size ? t("Give.Has", { who: esc(givenNames(page)) }) : "", level >= 2 && !M.givenParty(given) ? t("Give.Open") : "", page.type === "text" && M.hasSecret(page.text?.content) ? t("Give.Secrets") : ""].filter(Boolean);
  return `<div class="scr-slip scr-give"><b>${t("Give.To")}</b>${chip("party", t("Give.Party"))}${heroes().map((a) => chip(a.id, a.name)).join("")}
    <label><input type="checkbox" name="scr-show"${show ? " checked" : ""}> ${t("Give.ShowNow")}</label><a data-action="givePreview"><i class="fa-solid fa-eye"></i> ${t("Give.Preview")}</a><a class="scr-give-x" data-action="give" aria-label="${esc(t("Reader.Close"))}"><i class="fa-solid fa-xmark"></i></a>
    ${notes.length ? `<p>${notes.join(" ")}</p>` : ""}</div>`;
}

/** The picture shown for a page in a list: its own, or the first in its text (never one inside a GM secret). */
export function pictureOf(page) {
  if (page?.type === "image") return page.src || "";
  const src = /<img\b[^>]*?\ssrc=["']([^"']+)["']/i.exec(M.stripSecrets(page?.text?.content ?? ""))?.[1] ?? "";
  return src.replaceAll("&amp;", "&");
}

/** One handout, whole, on a loose sheet as large as the screen lets it be. One sheet per screen. */
export class HandoutSheet extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "scriptorium-handout", tag: "div", classes: ["scr-app", "scr-ho-app"], position: { width: 780, height: "auto" },
    window: { title: "SCRIPTORIUM.Give.Handout", icon: "fa-solid fa-envelope-open-text", resizable: false },
    actions: { hoTurn: HandoutSheet.#turn },
  };
  static #one = null;
  static theme = () => "scholar";
  page = null;
  list = [];

  /** list: the other handouts to leaf through, as uuids. */
  static async show(page, list = []) {
    const s = (HandoutSheet.#one ??= new HandoutSheet());
    s.page = page; s.list = list.includes(page.uuid) ? list : [];
    await s.render({ force: true });
    s.bringToFront?.();
    return s;
  }
  get title() { return this.page?.name ?? t("Give.Handout"); }
  cares({ kind, doc } = {}) { return kind === "page" && doc?.uuid === this.page?.uuid; }
  refreshSoon = foundry.utils.debounce(() => {
    if (!this.rendered) return;
    const now = foundry.utils.fromUuidSync(this.page.uuid);
    if (canSee(now)) this.render(); else this.close(); // taken back, or deleted
  }, 100);

  async _renderHTML() {
    const p = this.page, i = this.list.indexOf(p.uuid);
    // what the players read, on the GM's own preview too: Foundry leaves out every secret the GM has not revealed
    const body = p.type === "image" ? `<img class="scr-ho-pic" src="${esc(p.src)}" alt="${esc(p.name)}">${p.image?.caption ? `<p class="scr-ho-cap">${esc(p.image.caption)}</p>` : ""}`
      : await TE().enrichHTML(p.text?.content ?? "", { relativeTo: p, secrets: false });
    const turn = this.list.length > 1 ? `<nav class="scr-ho-turn"><a data-action="hoTurn" data-d="-1" class="${i ? "" : "off"}" aria-label="${esc(t("Give.Prev"))}"><i class="fa-solid fa-caret-left"></i></a><span>${t("Give.Of", { i: i + 1, n: this.list.length })}</span><a data-action="hoTurn" data-d="1" class="${i < this.list.length - 1 ? "" : "off"}" aria-label="${esc(t("Give.Next"))}"><i class="fa-solid fa-caret-right"></i></a></nav>` : "";
    return `<div class="scr-board" data-theme="${HandoutSheet.theme()}"><div class="scr-leaf">${p.title?.show === false ? "" : `<h2>${esc(p.name)}</h2>`}<div class="scr-text scr-ho-body">${body || `<p class="scr-none">${t("Hero.EmptyNote")}</p>`}</div>${turn}</div></div>`;
  }
  _replaceHTML(result, content) { content.innerHTML = result; }
  _onFirstRender(context, options) {
    super._onFirstRender?.(context, options);
    this.element.addEventListener("keydown", (ev) => { if (ev.key === "ArrowLeft" || ev.key === "ArrowRight") { ev.preventDefault(); this.#step(ev.key === "ArrowRight" ? 1 : -1); } });
  }
  _onRender(context, options) {
    super._onRender?.(context, options);
    if (this.window?.title) this.window.title.textContent = this.title;
    const imgs = [...this.element.querySelectorAll(".scr-ho-body img")], words = !!this.element.querySelector(".scr-ho-body")?.textContent.trim();
    this.#fit(null, words);
    for (const img of imgs) img.addEventListener("click", () => new foundry.applications.apps.ImagePopout({ src: img.src, uuid: this.page.uuid, window: { title: this.title } }).render(true));
    const first = imgs[0]; if (!first) return;
    const ready = () => {
      // a small drawing in the words (an icon, a seal) stays its own size; the handout's picture fills the sheet
      if (this.page.type !== "image" && first.naturalWidth < 240) return;
      first.classList.add("scr-ho-pic");
      this.#fit({ w: first.naturalWidth, h: first.naturalHeight }, words);
    };
    if (first.complete && first.naturalWidth) ready(); else first.addEventListener("load", ready, { once: true });
    first.addEventListener("error", () => first.replaceWith(Object.assign(document.createElement("p"), { className: "scr-none", textContent: t("Give.NoPicture") })), { once: true });
  }
  #fit(pic, words, less = 0) {
    const { width, picH } = M.handoutSize(pic, { w: window.innerWidth, h: window.innerHeight }, words, less);
    this.element.style.setProperty("--ho-h", `${picH}px`);
    try { this.setPosition({ width, height: "auto" }); const h = this.element.offsetHeight; this.setPosition({ left: Math.max(0, (window.innerWidth - width) / 2), top: Math.max(0, (window.innerHeight - h) / 2) }); } catch { /* headless */ }
    // a little too tall (a two-line title, a caption, the arrows): the picture gives way once; long words scroll
    const leaf = this.element.querySelector(".scr-leaf"), over = pic && !less && leaf ? leaf.scrollHeight - leaf.clientHeight : 0;
    if (over > 0 && over < 200) this.#fit(pic, words, over + 4);
  }
  async #step(d) {
    const uuid = this.list[this.list.indexOf(this.page.uuid) + d], page = uuid && await foundry.utils.fromUuid(uuid);
    if (canSee(page)) { this.page = page; this.render(); }
  }
  static #turn(ev, el) { return this.#step(Number(el.dataset.d)); }
}
