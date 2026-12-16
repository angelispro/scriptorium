// The hero's book, the owner's pick 1: each hero's own journal as a bound book with their glyph on the cover. Inside,
// their Epic Background saga on the left leaf; on the right, carved tabs for Notes (their journal's pages, written by
// the player and the GM), Handouts and dreams, and People. Nothing is copied: the saga, the dreams, the handouts and
// the people are read where their modules keep them, so the book is always up to date and holds nothing new.
import * as M from "./model.js";
import { themeNow } from "./reader.js";
import { t } from "./i18n.js";
import { tell } from "./shop.js";
import { givenOf, pictureOf, HandoutSheet } from "./give.js";

const ID = M.ID;
const SUITE = "rotss-suite", RCJ = "raiders-campaign-journals", LK = "the-lorekeeper", RELICS = "relics-of-barovia";
export const HERO_SHEET = `${ID}.HeroBook`;
const esc = (s) => foundry.utils.escapeHTML(String(s ?? ""));
/** 0.13.0: which campaign this world plays, so the Binding picker lists its heroes first. */
const campaignKey = () => (game.modules.get(RELICS)?.active && !game.modules.get(RCJ)?.active ? "strahd" : "raiders");
const TE = () => foundry.applications.ux.TextEditor.implementation;
const canSee = (doc) => doc?.testUserPermission?.(game.user, "OBSERVER");
const day = (t) => (t ? new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "");

/** Share or hide one page of a hero's book: everyone may read a shared page (the book itself stays private) and it
 * shows in every hero's book under Shared by the party. GM side. 0.5.6: sharing names the book's own players as the
 * page's owners, so they can stop sharing it again (a shared page's default of observer would otherwise be their level). */
export async function setShared(page, shared) {
  const change = { "ownership.default": shared ? 2 : -1 };
  if (shared) for (const [id, lvl] of Object.entries(page.parent?.ownership ?? {})) if (id !== "default" && Number(lvl) >= 3) change[`ownership.${id}`] = 3;
  await page.update(change);
}

/**
 * The active GM shares or hides a page in a hero's book for that book's own player. 0.5.6: the player must own the
 * page itself, not only the book: a page the GM hid from them (its own level below owner) is refused, and only the two
 * states this button makes are ever switched (as the book, or shared), so a page the GM set otherwise is left alone and
 * nothing is ever shown to more people than the GM allowed. The player is told the outcome by the GM's client.
 */
export async function onShare(msg) {
  if (msg?.type !== "share" || !game.users.activeGM?.isSelf) return;
  const page = await foundry.utils.fromUuid(msg.page), user = game.users.get(msg.user);
  if (!user) return;
  const entry = page?.parent, shared = !!msg.shared;
  const ok = !!page && page.documentName === "JournalEntryPage" && !!entry?.getFlag(ID, "hero") && entry.testUserPermission(user, "OWNER")
    && M.mayShare({ ownsPage: page.testUserPermission(user, "OWNER"), level: page.ownership?.default, shared });
  if (!ok) {
    console.warn(`${ID} | ${user.name} asked to ${shared ? "share" : "hide"} a page that is not theirs to change. Nothing was done.`);
    return tell(user.id, false, t("Hero.NotYours"));
  }
  try { await setShared(page, shared); }
  catch (e) { console.warn(`${ID} | share`, e); return tell(user.id, false, t("Hero.ShareFailed")); }
  tell(user.id, true, t(shared ? "Hero.Shared" : "Hero.Unshared"));
}

/**
 * 0.5.2: another module's flag, read straight from the data. Foundry's getFlag throws for a scope whose module is not
 * active, which kept every hero's book from opening in a world without Raiders Campaign Journals or Lorekeeper (found live).
 */
const flagOf = (doc, scope, key) => doc?.flags?.[scope]?.[key];
export const heroOf = (entry) => game.actors.get(entry?.getFlag?.(ID, "hero")) ?? null;
const seenOf = (entry) => Number(game.user.getFlag(ID, "seen")?.[entry.id]) || 0;

/** Handouts the GM gave (Raiders Campaign Journals' books), newest first. */
function handouts(actor) {
  // 0.16.0: the pages given from the reader itself, to this hero or the party
  const out = [];
  for (const j of game.journal) for (const p of j.pages) {
    const given = givenOf(p), at = given ? M.givenAt(given, actor?.id) : null;
    if (at !== null && canSee(p)) out.push({ page: p, t: at, chapter: t(M.givenParty(given) ? "Give.ForParty" : "Give.ForHero"), own: true, img: pictureOf(p) });
  }
  if (rcj()) return out.sort((a, b) => b.t - a.t); // 0.12.0: Raiders Campaign Journals' casebook lists them (with dividers) instead
  for (const j of game.journal) {
    if (!flagOf(j, RCJ, "book")) continue;
    for (const p of j.pages) if (canSee(p)) out.push({ page: p, t: flagOf(p, RCJ, "given") ?? p._stats?.createdTime ?? 0, chapter: flagOf(p, RCJ, "chapter") ?? j.name.replace(/^Handouts:\s*/, "") });
  }
  return out.sort((a, b) => b.t - a.t);
}
/** 0.11.0: the handouts Relics of Barovia's casebook gave this hero or the party (Curse of Strahd), newest first. Read
 * through Relics' own API, so a player gets only what the casebook shows them; none without Relics. */
const relics = () => { const m = game.modules.get(RELICS); return m?.active ? m.api?.casebook ?? null : null; };
/** 0.12.0: Raiders Campaign Journals' casebook (1.27.0+), the same for Raiders of the Serpent Sea, chapters for arcs. */
const rcj = () => { const m = game.modules.get(RCJ); const api = m?.active ? m.api?.casebook ?? null : null; return typeof api?.entriesFor === "function" ? api : null; };
const books = () => [relics(), rcj()].filter((api) => typeof api?.entriesFor === "function");
function casebook(actor) {
  if (!actor) return [];
  return books().flatMap((api) => {
    try { return (api.entriesFor(actor.id) ?? []).map((e) => ({ ...e, sec: sectionOf(api, e.kind), open: (id) => api.open?.(id) })); } catch (e) { console.warn(`${ID} | casebook`, e); return []; }
  });
}
const sectionOf = (api, k) => { try { return api?.sectionName?.(k) ?? k; } catch { return k; } };
const longDay = (t) => (t ? new Date(t).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" }) : "");
/** The hero's dreams (Raiders Suite keeps only what the player's card showed), newest first. */
/** 0.5.4: the hero's portrait; a picture that does not load falls back to the silhouette, not the broken-image icon. */
const SILHOUETTE = `modules/${ID}/assets/silhouette.svg`;
const portrait = (actor) => `<img src="${esc(actor?.img || SILHOUETTE)}" alt="" onerror="this.onerror=null;this.src='${SILHOUETTE}'">`;
const dreams = (actor) => (Array.isArray(actor?.flags?.[SUITE]?.dreamJournal) ? actor.flags[SUITE].dreamJournal : []).filter((d) => d?.title).slice().sort((a, b) => (b.at || 0) - (a.at || 0));
/** People and places the party has learned (Lorekeeper's players' journal). */
function people() {
  const lore = game.journal.find((j) => flagOf(j, LK, "lore") && canSee(j));
  if (!lore) return [];
  return lore.pages.contents.filter((p) => flagOf(p, LK, "subjectKey") && canSee(p)).sort((a, b) => a.name.localeCompare(b.name));
}
const notesOf = (entry) => entry.pages.contents.filter(canSee).sort((a, b) => a.sort - b.sort);
/** Pages the other heroes share with the party, newest first. */
const partyNotes = (entry) => game.journal.filter((j) => j !== entry && j.getFlag?.(ID, "hero")).flatMap((j) => j.pages.contents.filter((p) => M.isShared(p.ownership) && canSee(p)))
  .sort((a, b) => (b._stats?.modifiedTime ?? 0) - (a._stats?.modifiedTime ?? 0));

const isOn = (id) => !!game.modules.get(id)?.active;
/** 0.15.1: which tabs this world can fill. Dreams and people come from other modules: a tab shows when one that fills it is
 * on, or when something is already in it. 0.16.0: handouts are given from the reader, so their tab is always there. */
const tabsFor = ({ dr = [], pp = [] }) => {
  const dreams = isOn(SUITE) || dr.length > 0;
  return { dreams, handouts: true, people: isOn(LK) || pp.length > 0 };
};

/** 0.5.6: the left leaf before a saga: one row per tab, what it holds, how many, and the newest one. */
export function guideHTML(c) {
  const newestNote = c.notes.at(-1)?.name, newestHo = M.newestGiven(c.cb)?.title ?? c.ho[0]?.page?.name ?? c.dr[0]?.title, people = c.pp.slice(0, 3).map((p) => p.name).join(", ");
  const row = (sec, label, n, line, latest, key = "Hero.Latest") => `<li><a data-action="sec" data-sec="${sec}"><b>${label}</b><span class="scr-n">${n}</span></a><span>${line}</span>${latest ? `<em>${t(key, { name: esc(latest) })}</em>` : ""}</li>`;
  const has = c.has ?? { dreams: true, handouts: true, people: true };
  return `<ul class="scr-guide">${row("notes", t("Hero.Notes"), c.notes.length, t("Hero.GuideNotes"), newestNote)}`
    + `${!has.handouts ? "" : row("handouts", t(has.dreams ? "Hero.Handouts" : "Hero.HandoutsHead"), (c.cb?.length ?? 0) + c.ho.length + c.dr.length, t(has.dreams ? "Hero.GuideHandouts" : "Hero.GuideHandoutsOnly"), newestHo)}`
    + `${!has.people ? "" : row("people", t("Hero.People"), c.pp.length, t("Hero.GuidePeople"), people, "Hero.Among")}</ul>`;
}

export class HeroBook extends foundry.applications.api.DocumentSheetV2 {
  static DEFAULT_OPTIONS = {
    tag: "div", classes: ["scr-app", "scr-hero-app"], position: { width: 1010, height: 664 },
    window: { resizable: true, icon: "fa-solid fa-book" },
    actions: { openBook: HeroBook.#openBook, shut: HeroBook.#shut, sec: HeroBook.#sec, write: HeroBook.#write, editNote: HeroBook.#editNote, share: HeroBook.#share,
      handout: HeroBook.#handout, casebook: HeroBook.#casebook, arc: HeroBook.#arc, person: HeroBook.#person, card: HeroBook.#card },
  };
  _open = false;
  _sec = "notes";
  _arc = null;
  _seen = null;
  get title() { return this.document.name; }

  _configureRenderOptions(options) {
    super._configureRenderOptions(options);
    if (options.pageId) { this._open = true; this._sec = "notes"; }
  }

  async _prepareContext(options) {
    const ctx = await super._prepareContext(options), entry = this.document, actor = heroOf(entry);
    if (this._seen == null) this._seen = seenOf(entry);
    // another player sees only the pages this hero shares: no saga, dreams, handouts or people
    const mine = entry.isOwner;
    const card = mine ? actor?.flags?.[SUITE]?.card ?? null : null;
    const notes = notesOf(entry), party = partyNotes(entry), ho = (this._ho = mine ? handouts(actor) : []), cb = (this._cb = mine ? casebook(actor) : []), dr = mine ? dreams(actor) : [], pp = mine ? people() : [];
    const has = tabsFor({ dr, pp });
    if (!mine || (this._sec !== "notes" && !has[this._sec])) this._sec = "notes";
    const items = [...party.map((p) => ({ t: p._stats?.modifiedTime })), ...notes.filter((p) => (p.getFlag(ID, "by") ?? p._stats?.lastModifiedBy) !== game.user.id).map((p) => ({ t: p._stats?.modifiedTime })), ...ho.map((h) => ({ t: h.t })), ...cb.map((e) => ({ t: e.at })), ...dr.map((d) => ({ t: d.at }))];
    return { ...ctx, entry, actor, card, notes, party, ho, cb, dr, pp, has, mine, fresh: M.newSince(items, this._seen), theme: themeNow(), look: M.bookLook(entry.getFlag(ID, "look"), actor?.name), picked: M.pickedLook(entry.getFlag(ID, "look")), own: M.heroLook(actor?.name), owner: entry.isOwner };
  }

  async _renderHTML(c) {
    // 0.5.5: the head's round glyph only with a saga card; without one the portrait below is the hero's one picture
    const glyph = c.card?.glyph || (c.actor?.name ?? c.entry.name).trim()[0] || "?";
    const name = c.card?.name || c.actor?.name || c.entry.name;
    const tabs = (c.mine ? [["notes", t("Hero.Notes")], c.has.handouts && ["handouts", t(c.has.dreams ? "Hero.Handouts" : "Hero.HandoutsHead")], c.has.people && ["people", t("Hero.People")]].filter(Boolean) : [["notes", t("Hero.SharedTab")]]).map(([k, l]) => `<button type="button" data-action="sec" data-sec="${k}" class="${k === this._sec ? "on" : ""}">${l}</button>`).join("");
    const right = this._sec === "notes" ? await this.#notesHTML(c) : this._sec === "handouts" ? await this.#handoutsHTML(c) : this.#peopleHTML(c);
    return `<div class="scr-board scr-hb${this._open ? " open" : ""}" data-theme="${c.theme}"${c.look ? ` data-look="${c.look}"` : ""}><div class="scr-book">
      <section class="scr-leaf scr-l"><div class="scr-hb-head">${c.card ? `<span class="scr-glyph">${esc(glyph)}</span>` : ""}<h3>${esc(name)}</h3></div>${this.#sagaHTML(c)}
        <div class="scr-foot"><a data-action="shut"><i class="fa-solid fa-book"></i> ${t("Hero.Shut")}</a>${c.owner ? this.#lookHTML(c) : ""}</div></section>
      <section class="scr-leaf scr-r"><div class="scr-tabs scr-hb-tabs">${tabs}</div><div class="scr-page">${right}</div></section></div>
      <div class="scr-cover" data-action="openBook" role="button" tabindex="0" aria-label="${esc(t("Hero.Open"))}"><span class="scr-glyph big">${esc(glyph)}</span><b>${esc(name)}</b>${c.card?.epithet ? `<i>${esc(c.card.epithet)}</i>` : ""}${c.fresh ? `<small>${t("Hero.Fresh", { n: c.fresh })}</small>` : ""}</div></div>`;
  }

  /** 0.7.0: the book's owner (the player or the GM) picks its binding. */
  #lookHTML(c) {
    // 0.13.0: with no pick the book wears its hero's own binding ("Their own: Pewter and rope"); "The campaign's book" is
    // then kept as an explicit "plain" so it stays chosen
    const opt = (k, label) => `<option value="${k}"${k === c.picked ? " selected" : ""}>${esc(label)}</option>`;
    const first = c.own ? `${opt("", t("Hero.LookOwn", { name: t(`Hero.Look.${c.own}`) }))}${opt(M.PLAIN, t("Hero.LookCampaign"))}` : opt("", t("Hero.LookCampaign"));
    // 0.13.0: each look named by whose it is as well ("Torvin: Dragon scale"), this world's campaign first
    const named = (k) => opt(k, M.LOOK_HEROES[k] ? t("Hero.LookNamed", { hero: M.LOOK_HEROES[k], look: t(`Hero.Look.${k}`) }) : t(`Hero.Look.${k}`));
    const groups = [...M.LOOK_GROUPS].sort(([a], [b]) => (b === campaignKey()) - (a === campaignKey()));
    return `<label class="scr-look">${t("Hero.Binding")} <select name="look">${first}${groups.map(([g, ks]) => `<optgroup label="${esc(t(`Hero.LookGroup.${g}`))}">${ks.map(named).join("")}</optgroup>`).join("")}</select></label>`;
  }

  #sagaHTML(c) {
    if (!c.mine) return `<div class="scr-saga"><figure class="scr-portrait">${portrait(c.actor)}</figure><p class="scr-none">${c.actor ? t("Hero.Shares", { who: esc(c.actor.name) }) : t("Hero.SharesNone")}</p></div>`;
    const k = c.card;
    // 0.5.4: "not read yet" is the Epic Background's words; with Raiders Suite off the book just says what it holds
    // 0.5.6: with no saga yet the leaf says what each tab holds, with its count and newest entry, and opens it on a click
    if (!k) return `<div class="scr-saga"><figure class="scr-portrait">${portrait(c.actor)}</figure><p class="scr-none">${t(!c.actor ? "Hero.NoHero" : game.modules.get(SUITE)?.active ? "Hero.NoSaga" : c.has.dreams ? "Hero.NoSagaPlain" : c.has.handouts ? "Hero.NoSagaHandouts" : "Hero.NoSagaNotes")}</p>
      ${guideHTML(c)}</div>`;
    const runes = M.litRunes(k).map((r) => `<span class="${r.lit ? "lit" : ""}${r.reversed ? " rev" : ""}" data-tooltip="${esc(r.slot)}">${esc(r.lit ? r.glyph : "·")}</span>`).join("");
    const done = (k.done ?? []).map((i) => `<li class="y"><span class="scr-box"></span><span>${esc(i.name ?? i.text ?? "")}</span></li>`).join("");
    const open = (k.open ?? []).map((i) => i.locked ? `<li class="locked"><span class="scr-box"></span><span>${esc(i.name ?? "")} <em>${t("Hero.AtGlory", { n: esc(i.gate) })}</em></span></li>` : `<li><span class="scr-box"></span><span>${esc(i.name ?? i.text ?? "")}</span></li>`).join("");
    return `<div class="scr-saga"><h4>${t("Hero.Epic")}</h4>${k.epithet ? `<p class="scr-ep">${esc(k.epithet)}</p>` : ""}${k.tagline ? `<p class="scr-tagline">${esc(k.tagline)}</p>` : ""}
      ${runes ? `<div class="scr-runes">${runes}</div>` : ""}
      ${k.wants ? `<div class="scr-goal"><b>${t("Hero.Wants")}</b>${esc(k.wants)}</div>` : ""}${k.epicGoal ? `<div class="scr-goal"><b>${t("Hero.Goal")}</b>${esc(k.epicGoal?.text ?? k.epicGoal?.name ?? k.epicGoal)}</div>` : ""}
      ${done || open ? `<ul class="scr-obj">${done}${open}</ul>` : ""}${k.showGlory ? `<p class="scr-role">${t("Hero.Glory", { n: esc(k.glory ?? 0) })}</p>` : ""}
      ${k.question ? `<p class="scr-question">${esc(k.question)}</p>` : ""}
      ${game.modules.get(SUITE)?.api?.epicBackgrounds?.openPlayerApp ? `<a class="scr-link" data-action="card"><i class="fa-solid fa-scroll"></i> ${t("Hero.Card")}</a>` : ""}</div>`;
  }

  async #notesHTML(c) {
    const rows = await Promise.all(c.notes.slice().reverse().map(async (p) => {
      const by = p.getFlag(ID, "by") ?? p._stats?.lastModifiedBy, who = M.byline(game.users.get(by)?.name, p.name);
      const body = p.type === "text" ? await TE().enrichHTML(p.text?.content ?? "", { relativeTo: p, secrets: p.isOwner }) : p.type === "image" && p.src ? `<img src="${esc(p.src)}" alt="">` : "";
      const shared = M.isShared(p.ownership);
      const isNew = (p._stats?.modifiedTime ?? 0) > this._seen && by !== game.user.id;
      const when = /\d{4}/.test(p.name) ? "" : day(p._stats?.modifiedTime);
      return `<article class="scr-entry"><div class="scr-meta"><b>${esc(p.name)}</b>${when ? `<span>${when}</span>` : ""}${who ? `<span class="scr-who">${esc(who)}</span>` : ""}${isNew ? `<span class="scr-new">${t("Hero.New")}</span>` : ""}${shared ? `<span class="scr-seal">${t("Hero.SharedTab")}</span>` : ""}
        ${p.isOwner ? `<span class="scr-acts"><a data-action="share" data-id="${p.id}" data-tooltip="${esc(t(shared ? "Hero.UnshareTip" : "Hero.ShareTip"))}"><i class="fa-solid fa-${shared ? "lock" : "users"}"></i></a><a data-action="editNote" data-id="${p.id}" data-tooltip="${esc(t("Reader.Edit"))}"><i class="fa-solid fa-pen"></i></a></span>` : ""}</div>
        <div class="scr-text">${body || `<p class="scr-none">${t("Hero.EmptyNote")}</p>`}</div></article>`;
    }));
    const write = c.owner ? `<div class="scr-write"><textarea name="note" rows="3" placeholder="${esc(t("Hero.Write"))}"></textarea><button type="button" data-action="write"><i class="fa-solid fa-feather"></i> ${t("Hero.Keep")}</button></div>` : "";
    const party = await Promise.all(c.party.map(async (p) => {
      const hero = M.byline(heroOf(p.parent)?.name ?? p.parent.name, p.name), isNew = (p._stats?.modifiedTime ?? 0) > this._seen;
      const body = p.type === "text" ? await TE().enrichHTML(p.text?.content ?? "", { relativeTo: p, secrets: false }) : p.type === "image" && p.src ? `<img src="${esc(p.src)}" alt="">` : "";
      return `<article class="scr-entry"><div class="scr-meta"><b>${esc(p.name)}</b>${hero ? `<span class="scr-who">${esc(hero)}</span>` : ""}<span>${day(p._stats?.modifiedTime)}</span>${isNew ? `<span class="scr-new">${t("Hero.New")}</span>` : ""}</div><div class="scr-text">${body}</div></article>`;
    }));
    return `${write}${rows.join("") || `<p class="scr-none">${t("Hero.NoNotes")}</p>`}${party.length ? `<h3>${t("Hero.ByParty")}</h3>${party.join("")}` : ""}`;
  }

  async #handoutsHTML(c) {
    const ho = c.ho.map((h) => `<a class="scr-entry scr-row" data-action="handout" data-uuid="${h.page.uuid}">${h.img ? `<img class="scr-thumb" src="${esc(h.img)}" alt="">` : '<span class="scr-kind h"><i class="fa-solid fa-envelope-open-text"></i></span>'}<span><b>${esc(h.page.name)}</b><span class="scr-meta"><span>${esc(h.chapter)}</span><span>${day(h.t)}</span>${h.t > this._seen ? `<span class="scr-new">${t("Hero.New")}</span>` : ""}</span></span></a>`).join("");
    const dr = c.dr.map((d) => `<article class="scr-entry scr-row"><span class="scr-kind d"><i class="fa-solid fa-moon"></i></span><span><b>${esc(d.title)}</b><span class="scr-meta">${d.stamp ? `<span>${esc(d.stamp)}</span>` : ""}${d.tierLabel ? `<span>${esc(d.tierLabel)}</span>` : ""}${(d.at || 0) > this._seen ? `<span class="scr-new">${t("Hero.New")}</span>` : ""}</span>${d.text ? `<p class="scr-dream">${esc(d.text)}</p>` : ""}${d.left ? `<p class="scr-role">${esc(d.left)}</p>` : ""}</span></article>`).join("");
    const cb = this.#casebookHTML(c);
    return `${cb}${cb && !ho ? "" : `<h3>${t("Hero.HandoutsHead")}</h3>${ho || `<p class="scr-none">${t("Hero.NoHandouts")}</p>`}`}${c.has.dreams ? `<h3>${t("Hero.Dreams")}</h3>${dr || `<p class="scr-none">${t("Hero.NoDreams")}</p>`}` : ""}`;
  }

  /** 0.11.0 (look A): the casebook's handouts under a divider per arc with the days given, the day on each, and Show to keep one arc. */
  #casebookHTML(c) {
    if (!c.cb.length) return "";
    const keys = M.arcKeys(c.cb); if (this._arc && !keys.includes(this._arc)) this._arc = null;
    const show = keys.length > 1 ? `<div class="scr-arcs"><span>${t("Hero.Show")}</span><button type="button" data-action="arc" data-k="" aria-pressed="${!this._arc}">${t(c.cb.some((e) => e.arc?.label) ? "Hero.EveryChapter" : "Hero.EveryArc")}</button>${keys.map((k) => `<button type="button" data-action="arc" data-k="${esc(k)}" aria-pressed="${this._arc === k}">${esc(k === "-" ? t("Hero.NoArc") : k)}</button>`).join("")}</div>` : "";
    const days = (ds) => (ds.length > 3 ? t("Hero.DayRun", { from: day(ds[0]), to: day(ds.at(-1)) }) : ds.map(day).join(", "));
    const groups = M.arcGroups(c.cb, this._arc).map((g) => `<div class="scr-arc"><b>${esc(g.items[0]?.arc?.label ?? (g.k ? t("Hero.ArcName", { k: g.k, name: g.name }) : t("Hero.NoArcLong")))}</b><i></i>${g.days.length ? `<em>${t("Hero.GivenOn", { days: esc(days(g.days)) })}</em>` : ""}</div>`
      + g.items.map((e) => `<a class="scr-entry scr-row scr-cb" data-action="casebook" data-id="${esc(e.id)}">${e.img ? `<img class="scr-thumb" src="${esc(e.img)}" alt="">` : `<span class="scr-kind h"><i class="fa-solid fa-envelope-open-text"></i></span>`}<span><b>${esc(e.title)}</b><span class="scr-meta"><span>${esc(e.sec ?? e.kind)}</span><span title="${esc(longDay(e.at))}">${day(e.at)}</span>${(e.at || 0) > this._seen ? `<span class="scr-new">${t("Hero.New")}</span>` : ""}</span></span></a>`).join("")).join("");
    return `<h3>${t("Hero.CasebookHead")}</h3>${show}${groups}`;
  }

  #peopleHTML(c) {
    const rows = c.pp.map((p) => `<a class="scr-entry scr-row" data-action="person" data-uuid="${p.uuid}">${p.src ? `<img class="scr-face" src="${esc(p.src)}" alt="">` : '<span class="scr-kind p"><i class="fa-solid fa-user"></i></span>'}<span><b>${esc(p.name)}</b></span></a>`).join("");
    return `<h3>${t("Hero.PeopleHead")}</h3><p class="scr-role">${t("Hero.PeopleUnder")}</p>${rows || `<p class="scr-none">${t("Hero.NoPeople")}</p>`}`;
  }

  _replaceHTML(result, content) {
    const pg = content.querySelector(".scr-page"), keep = pg?.scrollTop ?? 0, draft = content.querySelector('textarea[name="note"]')?.value ?? "";
    content.innerHTML = result;
    if (pg) content.querySelector(".scr-page").scrollTop = keep;
    const ta = content.querySelector('textarea[name="note"]'); if (ta && draft) ta.value = draft;
  }

  _onFirstRender(context, options) {
    super._onFirstRender?.(context, options);
    try { this.setPosition({ width: Math.min(1010, window.innerWidth - 80), height: Math.min(680, window.innerHeight - 60) }); } catch { /* headless */ }
    this.element.addEventListener("keydown", (ev) => {
      if (!this._open && (ev.key === "Enter" || ev.key === " ") && ev.target.closest?.(".scr-cover")) { ev.preventDefault(); HeroBook.#openBook.call(this); }
    });
  }
  _onRender(context, options) {
    super._onRender?.(context, options);
    if (this.window?.title) this.window.title.textContent = this.title;
    if (!this._open) this.element.querySelector(".scr-cover")?.focus({ preventScroll: true });
    this.element.querySelector('select[name="look"]')?.addEventListener("change", async (ev) => {
      const look = M.pickedLook(ev.target.value);
      try { await (look ? this.document.setFlag(ID, "look", look) : this.document.unsetFlag(ID, "look")); }
      catch (e) { console.warn(`${ID} | binding`, e); ui.notifications?.warn(t("Hero.LookFailed")); }
    });
  }

  /** The New marks start from this reading the next time it opens. */
  async _onClose(options) {
    super._onClose?.(options);
    if (this._open) { try { await game.user.update({ [`flags.${ID}.seen.${this.document.id}`]: Date.now() }); } catch (e) { console.warn(`${ID} | could not keep when the book was read`, e); } }
    this._open = false; this._seen = null;
  }

  refreshSoon = foundry.utils.debounce(() => { if (this.rendered) this.render(); }, 150);

  /**
   * 0.5.2: does this world change touch the book? Its own journal, the other heroes' books (shared pages), Raiders
   * Campaign Journals' handout books and Lorekeeper's lore journal; its hero's actor (saga and dreams). Purses, tokens,
   * the stash and bookmarks never show here.
   */
  cares({ kind, doc } = {}) {
    if (kind === "actor") return !!doc && doc === heroOf(this.document);
    if (kind === "casebook") return true;
    if (kind !== "page" && kind !== "journal") return false;
    const j = doc?.documentName === "JournalEntryPage" ? doc.parent : doc;
    if (!j || doc?.documentName === "Folder") return false;
    return j === this.document || j.id === this.document?.id || !!j.getFlag?.(ID, "hero") || (doc !== j && (!!givenOf(doc) || !!this._ho?.some((h) => h.page === doc))) || !!flagOf(j, RCJ, "book") || !!flagOf(j, LK, "lore");
  }

  static #openBook() { this._open = true; this.render(); }
  static #shut() { this._open = false; this.render(); }
  static #sec(ev, el) { this._sec = el.dataset.sec; this.render(); }
  static #arc(ev, el) { this._arc = el.dataset.k || null; this.render(); }
  /** 0.11.0: a casebook handout opens in the casebook itself, at that page. */
  static #casebook(ev, el) { const e = this._cb?.find((x) => x.id === el.dataset.id); (e?.open ?? ((id) => relics()?.open?.(id)))(el.dataset.id); }
  // 0.5.0: the box empties before the note is written, so a double press keeps one note (it comes back if writing fails)
  static async #write() {
    const ta = this.element.querySelector('textarea[name="note"]'), text = ta?.value.trim();
    if (!text) return;
    ta.value = "";
    const html = text.split(/\n{2,}/).map((para) => `<p>${esc(para).replace(/\n/g, "<br>")}</p>`).join("");
    const name = `${new Date().toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })}`;
    const sort = Math.max(0, ...this.document.pages.contents.map((p) => p.sort)) + 1000;
    try { await this.document.createEmbeddedDocuments("JournalEntryPage", [{ name, type: "text", text: { content: html, format: 1 }, sort, flags: { [ID]: { by: game.user.id } } }]); }
    catch (e) { console.warn(`${ID} | note`, e); if (!ta.value) ta.value = text; ui.notifications.warn(t("Hero.NotKept")); }
  }
  static #editNote(ev, el) { this.document.pages.get(el.dataset.id)?.sheet.render({ force: true }); }
  static async #share(ev, el) {
    const p = this.document.pages.get(el.dataset.id); if (!p) return;
    const shared = !M.isShared(p.ownership);
    if (game.user.isGM) return setShared(p, shared);
    // Foundry lets only a GM change who may see a page: the GM's client does it for the book's own player
    if (!game.users.activeGM) return ui.notifications.warn(t("Hero.NeedGM"));
    // 0.5.6: the GM's client says whether it was done (before, this said Shared before anything had happened)
    game.socket.emit(`module.${ID}`, { type: "share", page: p.uuid, shared, user: game.user.id });
  }
  // 0.16.0: a page given from the reader opens whole, on its own large sheet (a player cannot open the GM's journal it is in)
  static async #handout(ev, el) {
    const p = await foundry.utils.fromUuid(el.dataset.uuid), own = (this._ho ?? []).filter((h) => h.own).map((h) => h.page.uuid);
    if (p && own.includes(p.uuid)) return HandoutSheet.show(p, own);
    if (p) p.parent.sheet.render({ force: true, pageId: p.id });
  }
  static async #person(ev, el) { const p = await foundry.utils.fromUuid(el.dataset.uuid); if (p) p.parent.sheet.render({ force: true, pageId: p.id }); }
  static #card() { try { game.modules.get(SUITE).api.epicBackgrounds.openPlayerApp(heroOf(this.document)); } catch (e) { console.warn(`${ID} | saga card`, e); } }
}
