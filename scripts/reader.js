// The reader, the owner's pick A: one book open on its board for every journal. The left leaf holds search, the
// journal's pages and every journal by folder; the right leaf the page. Open journals are carved tabs at the edge,
// bookmarks are ribbons over the top. One reader per client; each journal's sheet only turns it to that journal.
import * as M from "./model.js";
import { kindOf, cardHTML, questHTML, tickObjective, newCardPage, CardEditor, cardOf } from "./cards.js";
import { fullCardOf } from "./gm-notes.js";
import { requestBuy, buyers } from "./shop.js";
import { placeFoes, startFight, askCheck, giveLoot } from "./encounter.js";
import { stashApi, stashActor, emporium } from "./loot.js";
import { isOpen, setPlayersEdit } from "./edit.js";
import { canGive, toggleGive, slipHTML, givenOf, givenNames, HandoutSheet } from "./give.js";
import { t } from "./i18n.js";

const ID = M.ID;
const esc = (s) => foundry.utils.escapeHTML(String(s ?? ""));
const TE = () => foundry.applications.ux.TextEditor.implementation;
const QUESTS = "quests";
const setting = (k) => { try { return game.settings.get(ID, k); } catch { return undefined; } };
/** 0.5.0: one press at a time for buttons that write (Give the loot, Place on scene, Buy it, the edit switch...). */
const busy = M.busyGuard();
/** A press that can fail tells the GM or player in plain words. */
const tryIt = async (key, job) => { try { return await busy(key, job); } catch (e) { console.warn(`${ID} | ${key}`, e); ui.notifications.error(t("Reader.Failed", { why: e?.message ?? e })); } };

export function themeNow() {
  let lk; try { lk = game.modules.get("the-lorekeeper")?.active ? game.modules.get("the-lorekeeper").api?.theme?.() : null; } catch { lk = null; }
  return M.themeOf(setting("paper"), lk);
}
const canSee = (doc) => doc?.testUserPermission?.(game.user, "OBSERVER");
const pagesOf = (entry) => entry.pages.contents.filter(canSee).sort((a, b) => a.sort - b.sort);
const coreSheet = (doc) => new foundry.applications.sheets.journal.JournalEntrySheet({ document: doc });

/** Journals another module draws into Foundry's own window (Tonight, Lorekeeper's pages, Emporium's books) stay there. */
export function leftAlone(entry) {
  const ids = String(setting("leaveAlone") ?? "").split(/[\s,]+/).filter(Boolean);
  return ids.some((id) => entry?.flags?.[id] && Object.keys(entry.flags[id]).length && game.modules.get(id)?.active);
}

/** Every quest page this reader may see, in any world journal. */
export function questPages() {
  const out = [];
  for (const j of game.journal) for (const p of j.pages) if (kindOf(p) === "quest" && canSee(p)) out.push(p);
  return M.questOrder(out.map((p) => ({ p, name: p.name, status: cardOf(p).status }))).map((r) => r.p);
}

export class Reader extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "scriptorium-reader", tag: "div", classes: ["scr-app", "scr-reader-app"],
    position: { width: 1120, height: 720 },
    window: { title: "SCRIPTORIUM.Title", icon: "fa-solid fa-book-open", resizable: true },
    actions: {
      openTab: Reader.#tab, closeTab: Reader.#closeTab, quests: Reader.#quests, go: Reader.#go, goto: Reader.#goto, turn: Reader.#turn,
      mark: Reader.#mark, edit: Reader.#edit, show: Reader.#show, add: Reader.#add, core: Reader.#core, tick: Reader.#tick,
      folder: Reader.#folder, clear: Reader.#clear, dossier: Reader.#dossier, shop: Reader.#shop, contents: Reader.#contents,
      stashOpen: Reader.#stashOpen, stashText: Reader.#stashText, stashShare: Reader.#stashShare, playersEdit: Reader.#playersEdit, keepCore: Reader.#keepCore,
      toContents: Reader.#toContents, back: Reader.#back, fwd: Reader.#fwd, section: Reader.#section, keys: Reader.#keys,
      buy: Reader.#buy, qty: Reader.#qty, buyGo: Reader.#buyGo, buyNo: Reader.#buyNo, place: Reader.#place, fight: Reader.#fight, ask: Reader.#ask, loot: Reader.#loot, actor: Reader.#actor,
      give: Reader.#give, giveTo: Reader.#giveTo, givePreview: Reader.#givePreview,
    },
  };

  static #instance = null;
  static get instance() { return (Reader.#instance ??= new Reader()); }

  /** Open the reader at a journal (and a page). */
  static async show(entry, { pageId = null, anchor = null } = {}) {
    const r = Reader.instance;
    r.docs.set(entry.uuid, entry);
    r.loadState();
    const had = r.tabs.some((x) => x.e === entry.uuid);
    // 0.6.0: a journal of several pages opened fresh, with no page asked for, opens on its contents
    // 0.10.0: a journal opened again, with no page asked for, opens on the page last read in it
    const last = !pageId && !had && !entry.pack ? r.lastPages[entry.id] : null;
    const lastOk = last && (last === M.CONTENTS || pagesOf(entry).some((p) => p.id === last));
    const first = pageId ?? (lastOk ? last : !had && M.opensOnContents(pagesOf(entry).length) ? M.CONTENTS : null);
    const { tabs, at } = M.openTab(r.tabs, entry.uuid, first);
    r.tabs = tabs; r.at = at; r.anchor = anchor; r.questsOn = false; r.query = ""; r.results = null;
    r.saveState();
    await r.render({ force: true });
    r.bringToFront?.();
    return r;
  }
  /** 0.10.0 (1B): the quick jump, Shift+J anywhere or / in the reader: the reader opens with its search box ready. */
  static jump() {
    if (!game.user.isGM && setting("playersToo") === false) return false;
    const r = Reader.instance; r.loadState(); r.questsOn = false; r._focusSearch = true;
    r.render({ force: true }).then(() => r.bringToFront?.());
    return true;
  }
  static showQuests() { const r = Reader.instance; r.loadState(); r.questsOn = true; r.render({ force: true }); }

  docs = new Map();
  tabs = [];
  at = -1;
  questsOn = false;
  query = "";
  results = null;
  anchor = null;
  folders = new Set();
  contentsOpen = false;
  slip = null;
  giving = false;
  giveShow = true;
  buyerId = null;
  hist = [];
  hAt = -1;
  sel = 0;
  keysOpen = false;
  #walking = false;
  #lastTimer = null;
  /** The page last read in each world journal, by journal id (kept as a list: a flag's object keys may not hold dots). */
  get lastPages() { return this._lastPages ?? Object.fromEntries((game.user.getFlag(ID, "lastRead") ?? []).filter((x) => Array.isArray(x) && x.length === 2)); }
  #loaded = false;
  #saveTimer = null;

  loadState() {
    if (this.#loaded) return;
    this.#loaded = true;
    const s = game.user.getFlag(ID, "tabs");
    this.tabs = (s?.list ?? []).filter((t) => t?.e && foundry.utils.fromUuidSync(t.e)?.documentName === "JournalEntry");
    this.at = Math.min(Number(s?.at) || 0, this.tabs.length - 1);
  }
  saveState() {
    clearTimeout(this.#saveTimer);
    const list = this.tabs.filter((t) => t.e.startsWith("JournalEntry."));
    this.#saveTimer = setTimeout(() => game.user.setFlag(ID, "tabs", { list, at: Math.max(0, list.findIndex((t) => t === this.tabs[this.at])) }).catch((e) => console.warn(`${ID} | could not keep your tabs`, e)), 1200);
  }
  get marks() { return game.user.getFlag(ID, "marks") ?? []; }

  entryOf(tab) {
    if (!tab) return null;
    const d = this.docs.get(tab.e) ?? foundry.utils.fromUuidSync(tab.e);
    return d?.documentName === "JournalEntry" ? d : null;
  }

  get title() { return this.questsOn ? t("Quests.Title") : (this.entryOf(this.tabs[this.at])?.name ?? t("Title")); }

  _onFirstRender(context, options) {
    super._onFirstRender?.(context, options);
    try { this.setPosition({ width: Math.min(1180, window.innerWidth - 80), height: Math.min(780, window.innerHeight - 60) }); } catch { /* headless */ }
    this.element.addEventListener("keydown", (ev) => {
      if (ev.target.closest?.("input, textarea, select, [contenteditable]")) return;
      if ((ev.key === "ArrowRight" || ev.key === "ArrowLeft") && ev.altKey) { ev.preventDefault(); this.#walk(ev.key === "ArrowRight" ? 1 : -1); return; }
      if (ev.key === "ArrowRight" || ev.key === "ArrowLeft") { ev.preventDefault(); this.#step(ev.key === "ArrowRight" ? 1 : -1); }
      else if (ev.key === "Home") { ev.preventDefault(); Reader.#toContents.call(this); }
      else if (ev.key === "/") { ev.preventDefault(); const q = this.element.querySelector(".scr-search input"); q?.focus(); q?.select(); }
      else if (ev.key === "?") { ev.preventDefault(); this.keysOpen = !this.keysOpen; this.render(); }
      else if (ev.key === "Escape" && this.keysOpen) { ev.preventDefault(); ev.stopPropagation(); this.keysOpen = false; this.render(); }
    });
  }

  async _prepareContext() {
    const gm = game.user.isGM;
    const tabs = this.tabs.map((t, i) => ({ i, e: this.entryOf(t), on: !this.questsOn && i === this.at })).filter((t) => t.e);
    const entry = this.questsOn ? null : this.entryOf(this.tabs[this.at]);
    const pages = entry ? pagesOf(entry) : [];
    let page = null, contents = false;
    if (entry) {
      const want = this.tabs[this.at]?.p;
      // 0.6.0: the journal's contents page, drawn here (a journal with no pages shows its name as before)
      contents = want === M.CONTENTS && pages.length > 0;
      page = contents ? null : pages.find((p) => p.id === want) ?? pages[0] ?? null;
      if (page && this.tabs[this.at]) this.tabs[this.at].p = page.id;
      const here = contents ? M.CONTENTS : page?.id ?? null;
      if (here) {
        // 0.10.0: where the reader has been (back and forward), and the page last read in this journal
        if (!this.#walking) ({ list: this.hist, at: this.hAt } = M.historyPush(this.hist, this.hAt, { e: entry.uuid, p: here }));
        if (!entry.pack && this.lastPages[entry.id] !== here) this.#keepLast(entry.id, here);
      }
    }
    this.#walking = false;
    // 0.5.2: what is shown, so world changes elsewhere do not redraw the reader (cares)
    this.shown = { entryId: entry?.id ?? null, kind: page ? kindOf(page) : null, quests: this.questsOn };
    return { gm, tabs, entry, pages, page, contents, theme: themeNow(), marks: this.marks };
  }

  /**
   * 0.5.2: does this world change touch what the reader shows? what = { kind, doc }. The folder tree lists every journal,
   * so journal and folder changes always count; a page counts only in the journal shown (or a quest while the quest log
   * is up); purses only on a shop or loot page; tokens only on an encounter; the stash only on the loot page.
   */
  cares({ kind, doc } = {}) {
    const s = this.shown ?? {};
    if (kind === "journal" || kind === "marks") return true;
    if (kind === "page") return (!!s.entryId && doc?.parent?.id === s.entryId) || (!!s.quests && kindOf(doc) === "quest");
    if (kind === "currency") return !s.quests && (s.kind === "place" || s.kind === "loot");
    if (kind === "scene") return !s.quests && s.kind === "encounter";
    if (kind === "stash") return !s.quests && s.kind === "loot";
    return false;
  }

  /** 0.5.2: the journal shown now (null on the quest log or with no tab), without making a reader if none exists. */
  static shownEntryId() { const r = Reader.#instance; return r?.rendered && !r.questsOn ? r.entryOf(r.tabs[r.at])?.id ?? null : null; }

  async _renderHTML(c) {
    const left = this.results ? this.#resultsHTML() : `${c.entry ? this.#pagesHTML(c) : ""}${this.#foldersHTML(c)}`;
    const tabs = c.tabs.map((tb) => `<span class="scr-tab${tb.on ? " on" : ""}"><a data-action="openTab" data-i="${tb.i}" data-tooltip="${esc(tb.e.name)}">${esc(tb.e.name)}</a><button type="button" data-action="closeTab" data-i="${tb.i}" aria-label="${esc(t("Reader.CloseTab"))}" data-tooltip="${esc(t("Reader.Close"))}">×</button></span>`).join("")
      + `<span class="scr-tab scr-tab-q${this.questsOn ? " on" : ""}"><a data-action="quests">${t("Quests.Title")}</a></span>`;
    const ribbons = c.marks.map((m, i) => `<a class="scr-ribbon r${i % 3}" data-action="goto" data-uuid="${esc(m.uuid)}" data-tooltip="${esc(m.name)}">${esc(m.name)}</a>`).join("");
    const body = (this.questsOn ? await this.#questsHTML(c) : c.contents ? this.#contentsHTML(c) : `${this.#crumbHTML(c)}${await this.#pageHTML(c)}${this.#mentionsHTML(c)}`) + (this.keysOpen ? this.#keysHTML() : "");
    const marked = c.page && c.marks.some((m) => m.uuid === c.page.uuid);
    // a player who owns the page edits its text (P0, the owner 2026-11-30); the GM's Edit sits on the left leaf
    const ownEdit = c.page && !c.gm && c.page.isOwner && ["text", "image"].includes(c.page.type) ? `<a data-action="edit"><i class="fa-solid fa-pen"></i> ${t("Reader.Edit")}</a>` : "";
    const foot = c.page ? `<span class="scr-foot-l"><a data-action="mark"><i class="fa-${marked ? "solid" : "regular"} fa-bookmark"></i> ${t(marked ? "Reader.Marked" : "Reader.Mark")}</a>${ownEdit}</span>` : "";
    // 0.3.0, the owner's pick: a switch per journal that lets the players edit it. 0.5.0: it opens the journal's pages
    // to them, never the journal itself (edit.js)
    const open = c.entry && isOpen(c.entry);
    const editSwitch = c.gm && c.entry && c.entry.documentName === "JournalEntry" && !c.entry.pack ? `<a data-action="playersEdit" class="${open ? "on" : ""}" data-tooltip="${esc(t(open ? "Edit.OnTip" : "Edit.OffTip"))}"><i class="fa-solid fa-${open ? "lock-open" : "lock"}"></i> ${t(open ? "Edit.On" : "Edit.Off")}</a>` : "";
    const gmFoot = c.gm && c.entry ? `${editSwitch}<a data-action="add"><i class="fa-solid fa-plus"></i> ${t("Reader.NewPage")}</a>${c.page ? `<a data-action="edit"><i class="fa-solid fa-pen"></i> ${t("Reader.Edit")}</a><a data-action="show"><i class="fa-solid fa-eye"></i> ${t("Reader.Show")}</a>${canGive(c.page) ? `<a data-action="give" class="${this.giving ? "on" : ""}" data-tooltip="${esc(t("Give.Tip"))}"><i class="fa-solid fa-hand-holding"></i> ${t("Give.Give")}</a>` : ""}` : ""}<a data-action="core" data-tooltip="${esc(t("Reader.CoreTip"))}"><i class="fa-solid fa-up-right-from-square"></i></a>${c.entry.documentName === "JournalEntry" && !c.entry.pack ? `<a data-action="keepCore" data-tooltip="${esc(t("Reader.KeepCoreTip"))}"><i class="fa-solid fa-window-restore"></i></a>` : ""}` : "";
    return `<div class="scr-board" data-theme="${c.theme}"><div class="scr-book${this.contentsOpen ? " contents-open" : ""}">
      <div class="scr-ribbons">${ribbons}</div>
      <section class="scr-leaf scr-l"><div class="scr-rune"></div>
        <label class="scr-search"><i class="fa-solid fa-magnifying-glass"></i><input type="search" name="q" placeholder="${esc(t("Reader.Search"))}" value="${esc(this.query)}" autocomplete="off">${this.query ? `<button type="button" data-action="clear" aria-label="${esc(t("Reader.ClearSearch"))}">×</button>` : ""}</label>
        <nav class="scr-toc">${left}</nav>
        <div class="scr-foot">${gmFoot}</div></section>
      <section class="scr-leaf scr-r"><div class="scr-rune"></div><button type="button" class="scr-contents-btn" data-action="contents"><i class="fa-solid fa-list"></i> ${t("Reader.Contents")}</button>
        <div class="scr-tabs">${tabs}</div>
        <div class="scr-page">${body}</div>${this.giving && c.page && canGive(c.page) ? slipHTML(c.page, this.giveShow) : ""}
        <div class="scr-foot scr-foot-r">${foot}${this.#turnHTML(c)}</div></section>
    </div></div>`;
  }

  _replaceHTML(result, content) {
    const toc = content.querySelector(".scr-toc"), pg = content.querySelector(".scr-page");
    const keep = { toc: toc?.scrollTop ?? 0, pg: pg?.scrollTop ?? 0, page: this._lastPage };
    content.innerHTML = result;
    const page = this.tabs[this.at]?.p ?? null;
    if (toc) content.querySelector(".scr-toc").scrollTop = keep.toc;
    if (pg && page === keep.page && !this.questsOn) content.querySelector(".scr-page").scrollTop = keep.pg;
    this._lastPage = this.questsOn ? QUESTS : page;
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    if (this.window?.title) this.window.title.textContent = this.title;
    const q = this.element.querySelector(".scr-search input");
    q?.addEventListener("input", foundry.utils.debounce(() => { this.query = q.value; this.#runSearch(); }, 250));
    q?.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape" && q.value) { ev.stopPropagation(); this.query = ""; this.results = null; this.render(); return; }
      // 0.10.0 (1B): the arrows pick a result, Enter opens it
      const hits = [...this.element.querySelectorAll(".scr-toc .scr-hit")];
      if (!hits.length || !["ArrowDown", "ArrowUp", "Enter"].includes(ev.key)) return;
      ev.preventDefault(); ev.stopPropagation();
      if (ev.key === "Enter") return hits[Math.min(this.sel, hits.length - 1)]?.click();
      this.sel = Math.max(0, Math.min(hits.length - 1, this.sel + (ev.key === "ArrowDown" ? 1 : -1)));
      hits.forEach((h, i) => h.classList.toggle("sel", i === this.sel));
      hits[this.sel].scrollIntoView({ block: "nearest" });
    });
    this.element.querySelector('select[name="scr-buyer"]')?.addEventListener("change", (ev) => { this.buyerId = ev.target.value; this.render(); });
    this.element.querySelector('input[name="scr-show"]')?.addEventListener("change", (ev) => { this.giveShow = ev.target.checked; });
    if (this._focusSearch) { this._focusSearch = false; q?.focus(); q?.setSelectionRange(q.value.length, q.value.length); }
    if (this.anchor) { const el = this.element.querySelector(`.scr-page [id="${CSS.escape(this.anchor)}"]`) ?? [...this.element.querySelectorAll(".scr-page :is(h1,h2,h3,h4)")].find((h) => h.textContent.trim().slugify?.() === this.anchor || (this._sectionText && h.textContent.trim() === this._sectionText)); el?.scrollIntoView({ block: "start" }); this.anchor = null; this._sectionText = null; }
    // links inside a page open here (the core handler does that through the sheet), pictures open large
    // 0.14.3: the picture carries its page (uuid), as Foundry's own sheet does, so its Show to Players reaches the modules
    // that keep what was shown (Raiders Campaign Journals' and Relics of Barovia's casebooks); an image page's picture opens large too
    const from = context?.page?.uuid ?? null;
    for (const img of this.element.querySelectorAll(".scr-page :is(.scr-text, .scr-figure) img")) img.addEventListener("click", () => new foundry.applications.apps.ImagePopout({ src: img.src, uuid: from, window: { title: img.alt || this.title } }).render(true));
  }

  #pagesHTML(c) {
    const items = c.pages.map((p, i) => `<a class="scr-pg${p.id === c.page?.id ? " on" : ""}" data-action="go" data-id="${p.id}"><span class="nm">${esc(p.name)}</span><span class="dots"></span><small>${c.gm && givenOf(p) ? t("Give.Row", { who: esc(givenNames(p)) }) : kindOf(p) ? t(`Kind.Short.${kindOf(p)}`) : (p.type === "text" ? i + 1 : esc(p.type))}</small></a>${p.id === c.page?.id ? this.#secsHTML(p, "scr-pg-secs") : ""}`).join("");
    // 0.6.0: the journal's name opens its contents page
    return `<h5 class="scr-here"><a data-action="toContents" class="${c.contents ? "on" : ""}" data-tooltip="${esc(t("Reader.ToContents"))}">${esc(c.entry.name)}</a></h5>${items || `<p class="scr-none">${t("Reader.OnlyName")}</p>`}`;
  }

  #foldersHTML(c) {
    const all = game.journal.filter((j) => j.visible);
    const byFolder = new Map();
    for (const j of all) { const k = j.folder?.id ?? ""; if (!byFolder.has(k)) byFolder.set(k, []); byFolder.get(k).push(j); }
    const current = c.entry?.folder;
    const path = new Set(); for (let f = current; f; f = f.folder) path.add(f.id);
    const sortName = (a, b) => (a.sort - b.sort) || a.name.localeCompare(b.name);
    const has = (f) => (byFolder.get(f.id)?.length) || f.children?.some((ch) => has(ch.folder ?? ch));
    const folderHTML = (f) => {
      if (!has(f)) return "";
      const open = this.folders.has(f.id) || path.has(f.id);
      const kids = (f.children ?? []).map((ch) => ch.folder ?? ch).sort(sortName).map(folderHTML).join("");
      const js = (byFolder.get(f.id) ?? []).sort(sortName).map((j) => `<a class="scr-j${j === c.entry ? " on" : ""}" data-action="goto" data-uuid="${j.uuid}"><span class="nm">${esc(j.name)}</span></a>`).join("");
      return `<div class="scr-f${open ? " open" : ""}"><a class="scr-fh" data-action="folder" data-id="${f.id}" style="--fc:${esc(f.color?.css ?? f.color ?? "transparent")}"><i class="fa-solid fa-caret-${open ? "down" : "right"}"></i>${esc(f.name)}</a>${open ? `<div class="scr-fb">${kids}${js}</div>` : ""}</div>`;
    };
    const roots = game.folders.filter((f) => f.type === "JournalEntry" && !f.folder).sort(sortName).map(folderHTML).join("");
    const loose = (byFolder.get("") ?? []).sort(sortName).map((j) => `<a class="scr-j${j === c.entry ? " on" : ""}" data-action="goto" data-uuid="${j.uuid}"><span class="nm">${esc(j.name)}</span></a>`).join("");
    return `<h5>${t("Reader.AllJournals")}</h5>${roots}${loose}`;
  }

  #resultsHTML() {
    const r = this.results ?? [];
    if (!r.length) return `<p class="scr-none">${t("Reader.NothingFound", { q: esc(this.query) })}</p>`;
    // 0.10.0 (1B): grouped by journal; the arrows pick one, Enter opens it
    let i = 0;
    const sel = Math.min(this.sel, r.length - 1);
    const groups = M.groupResults(r).map((g) => `<h6 class="scr-hit-j">${esc(g.entry)}</h6>${g.rows.map((x) => `<a class="scr-hit${i++ === sel ? " sel" : ""}" data-action="goto" data-uuid="${x.uuid}"><b>${esc(x.page)}</b>${x.snippet ? `<span>${esc(x.snippet)}</span>` : ""}</a>`).join("")}`).join("");
    return `<h5>${t("Reader.Found", { n: `${r.length}${r.length >= 40 ? "+" : ""}` })} <small class="scr-hit-how">${t("Reader.JumpHow")}</small></h5>${groups}`;
  }

  #runSearch() {
    if (!this.query.trim()) { this.results = null; this._focusSearch = true; return this.render(); }
    // 0.5.2: each page's text is stripped once and kept (searchRow); page and journal changes drop it (dropSearch)
    const rows = [];
    for (const j of game.journal) {
      if (!j.visible) continue;
      for (const p of j.pages) if (canSee(p)) rows.push(searchRow(p, j));
    }
    this.results = M.search(rows, this.query);
    this.sel = 0;
    this._focusSearch = true;
    this.render();
  }

  async #pageHTML(c) {
    if (!c.entry) return `<div class="scr-empty"><p>${t("Reader.Empty")}</p></div>`;
    const p = c.page;
    if (!p) return `<h2>${esc(c.entry.name)}</h2><p class="scr-none">${t("Reader.OnlyName")}</p>`;
    const head = (sub = "") => `<header class="scr-ph"><h2>${esc(p.name)}</h2>${sub}</header>`;
    if (kindOf(p)) return cardHTML(p, { gm: c.gm, slip: this.slip, buyerId: this.buyerId });
    if (p.type === "text") {
      const html = await TE().enrichHTML(p.text?.content ?? "", { relativeTo: p, secrets: M.seesSecrets(p, game.user) });
      return `${p.title?.show === false ? "" : head()}<div class="scr-text">${html || `<p class="scr-none">${t("Reader.PageEmpty")}</p>`}</div>`;
    }
    if (p.type === "image" && p.src) return `${p.title?.show === false ? "" : head()}<figure class="scr-figure"><img src="${esc(p.src)}" alt="${esc(p.image?.caption || p.name)}">${p.image?.caption ? `<figcaption>${esc(p.image.caption)}</figcaption>` : ""}</figure>`;
    if (p.type === "video" && p.src) return `${head()}<video class="scr-video" src="${esc(p.src)}" controls></video>`;
    const open = `<p><a data-action="core" data-page="${p.id}"><i class="fa-solid fa-up-right-from-square"></i> ${t("Reader.OpenCore")}</a></p>`;
    // 0.5.1: a PDF reads in the page; a system's own page (a dnd5e class, spell list or rule) shows its text, if it has any
    if (p.type === "pdf" && p.src) return `${head()}<iframe class="scr-pdf" src="${esc(p.src)}" title="${esc(p.name)}"></iframe>${open}`;
    const body = p.text?.content || p.system?.description?.value || "";
    if (M.stripHtml(body)) {
      const html = await TE().enrichHTML(body, { relativeTo: p, secrets: M.seesSecrets(p, game.user) });
      return `${head(`<p class="scr-role">${t("Reader.TypePage", { type: esc(p.type) })}</p>`)}<div class="scr-text">${html}</div>${open}`;
    }
    return `${head(`<p class="scr-role">${t("Reader.TypePage", { type: esc(p.type) })}</p>`)}${open}`;
  }

  async #questsHTML(c) {
    const qs = questPages();
    if (!qs.length) return `<header class="scr-ph"><h2>${t("Quests.Title")}</h2></header><p class="scr-none">${t(c.gm ? "Quests.NoneGM" : "Quests.None")}</p>`;
    const parts = await Promise.all(qs.map((p) => questHTML(p, { gm: c.gm })));
    return `<header class="scr-ph"><h2>${t("Quests.Title")}</h2><p class="scr-role">${t(c.gm ? "Quests.UnderGM" : "Quests.Under")}</p></header><div class="scr-qlist">${parts.join("")}</div>`;
  }

  /** 0.6.0: the turn names where it goes (the page before and after, the contents before the first page). */
  #turnHTML(c) {
    if (!c.entry || this.questsOn || (!c.page && !c.contents) || (c.pages.length < 2 && !c.contents)) return "";
    const ids = c.pages.map((p) => p.id), here = c.contents ? M.CONTENTS : c.page.id;
    const { prev, next } = M.turnTargets(ids, here);
    const nameOf = (id) => (id === M.CONTENTS ? t("Reader.Contents") : c.pages.find((p) => p.id === id)?.name ?? "");
    const side = (id, d) => (id ? `<a data-action="turn" data-d="${d}" class="scr-turn-to" data-tooltip="${esc(nameOf(id))}">${d < 0 ? "‹ " : ""}<span>${esc(nameOf(id))}</span>${d > 0 ? " ›" : ""}</a>` : `<span class="scr-turn-to off"></span>`);
    const where = c.contents ? t("Reader.Contents") : t("Reader.PageOf", { i: ids.indexOf(here) + 1, n: ids.length });
    return `<span class="scr-turn">${side(prev, -1)}<span class="scr-turn-at">${where}</span>${side(next, 1)}</span>`;
  }

  #step(d) {
    const entry = this.entryOf(this.tabs[this.at]); if (!entry || this.questsOn) return;
    const ids = pagesOf(entry).map((p) => p.id), { prev, next } = M.turnTargets(ids, this.tabs[this.at].p);
    const n = d < 0 ? prev : next;
    if (n) { this.tabs[this.at].p = n; this.saveState(); this.render(); }
  }

  /** 0.6.0: where the page sits (folder, journal) over every page; the journal's name goes back to its contents. */
  #crumbHTML(c) {
    if (!c.entry || !c.page) return "";
    const path = []; for (let f = c.entry.folder; f; f = f.folder) path.unshift(f.name);
    const parts = [...path.map((n) => `<span>${esc(n)}</span>`), `<a data-action="toContents" data-tooltip="${esc(t("Reader.ToContents"))}">${esc(c.entry.name)}</a>`];
    return `<nav class="scr-crumb">${this.#histHTML()}<i class="fa-solid fa-list"></i> ${parts.join(`<span class="sep">›</span>`)}</nav>`;
  }

  /** 0.6.0: the journal's contents page: what it holds, every page in its order with its kind and opening words. */
  #contentsHTML(c) {
    const path = []; for (let f = c.entry.folder; f; f = f.folder) path.unshift(f.name);
    const counts = new Map();
    for (const p of c.pages) { const k = kindOf(p) ?? "text"; counts.set(k, (counts.get(k) ?? 0) + 1); }
    const holds = [...counts].map(([k, n]) => `${n} ${t(`Kind.${n === 1 ? "Short" : "Many"}.${k}`)}`).join(" · ");
    const sees = (p) => M.seesSecrets(p, game.user);
    const opening = (p) => {
      if (p.type !== "text") return "";
      // 0.10.0: headings left out (they show as the page's sections)
      const txt = M.stripHtml((sees(p) ? p.text?.content ?? "" : M.stripSecrets(p.text?.content ?? "")).replace(/<h([1-6])\b[^>]*>[\s\S]*?<\/h\1>/gi, " ")).replace(/@\w+\[[^\]]*\](\{([^}]*)\})?/g, (m, a, b) => b ?? "").trim();
      return txt.length > 110 ? `${txt.slice(0, 110).replace(/\s+\S*$/, "")}…` : txt;
    };
    const rows = c.pages.map((p, i) => {
      const k = kindOf(p);
      return `<li><a data-action="go" data-id="${p.id}"><span class="n">${i + 1}</span><span class="nm">${esc(p.name)}</span>${k ? `<small>${t(`Kind.Short.${k}`)}</small>` : ""}</a>${this.#secsHTML(p, "scr-contents-secs")}${opening(p) ? `<p>${esc(opening(p))}</p>` : ""}</li>`;
    }).join("");
    return `<header class="scr-ph scr-contents-ph"><p class="scr-role">${this.#histHTML()}${path.map(esc).join(" › ")}</p><h2>${esc(c.entry.name)}</h2><p class="scr-role">${t("Reader.Holds", { what: holds })}</p></header>
      <p class="scr-contents-how">${t("Reader.ContentsHow")}</p><ol class="scr-contents">${rows}</ol>`;
  }

  /** 0.10.0 (2A): a page's own headings, each a jump into the page. */
  #secsHTML(p, cls) {
    const hs = sectionsOf(p);
    if (!hs.length) return "";
    return `<div class="${cls}">${hs.map((h) => `<a data-action="section" data-id="${p.id}" data-text="${esc(h.text)}">${esc(h.text)}</a>`).join(`<span class="sep">·</span>`)}</div>`;
  }

  /** 0.10.0 (4A): back and forward, at the start of the trail; each names where it goes. */
  #histHTML() {
    const nameOf = (st) => {
      if (!st) return "";
      const e = this.docs.get(st.e) ?? foundry.utils.fromUuidSync(st.e);
      if (!e) return "";
      return st.p === M.CONTENTS ? `${e.name}: ${t("Reader.Contents")}` : e.pages?.get?.(st.p)?.name ?? e.name;
    };
    const arrow = (d) => {
      const to = M.historyTarget(this.hist, this.hAt, d);
      const tip = to ? t(d < 0 ? "Reader.BackTo" : "Reader.FwdTo", { name: nameOf(to) }) : t(d < 0 ? "Reader.Back" : "Reader.Fwd");
      return `<a class="scr-hist${to ? "" : " off"}" data-action="${d < 0 ? "back" : "fwd"}" data-tooltip="${esc(tip)}" aria-label="${esc(tip)}"><i class="fa-solid fa-caret-${d < 0 ? "left" : "right"}"></i></a>`;
    };
    return `<span class="scr-hists">${arrow(-1)}${arrow(1)}</span>`;
  }

  #walk(d) {
    const to = M.historyTarget(this.hist, this.hAt, d);
    if (!to) return;
    const entry = this.docs.get(to.e) ?? foundry.utils.fromUuidSync(to.e);
    if (!entry || (to.p !== M.CONTENTS && !entry.pages?.get?.(to.p))) { this.hist = this.hist.filter((s) => s !== to); this.hAt = Math.min(this.hAt, this.hist.length - 1); return this.render(); }
    this.hAt += d; this.#walking = true;
    const { tabs, at } = M.openTab(this.tabs, to.e, to.p);
    this.tabs = tabs; this.at = at; this.questsOn = false; this.contentsOpen = false; this.results = null; this.query = "";
    if (this.tabs[this.at]) this.tabs[this.at].p = to.p;
    this.saveState(); this.render();
  }

  #keepLast(entryId, here) {
    this._lastPages = M.rememberPage(this.lastPages, entryId, here);
    clearTimeout(this.#lastTimer);
    this.#lastTimer = setTimeout(() => Promise.resolve().then(() => game.user.setFlag(ID, "lastRead", Object.entries(this._lastPages))).catch((e) => console.warn(`${ID} | could not keep your place`, e)), 1500);
  }

  /** 0.10.0: the keys the reader knows, on ? */
  #keysHTML() {
    const rows = [["←  →", "Keys.Turn"], ["Alt + ←  →", "Keys.Walk"], ["Home", "Keys.Contents"], ["/", "Keys.Search"], ["↑  ↓  Enter", "Keys.Pick"], ["Shift + J", "Keys.Jump"], ["?", "Keys.Keys"]];
    return `<aside class="scr-keys" role="dialog" aria-label="${esc(t("Keys.Title"))}"><h4>${t("Keys.Title")}</h4><dl>${rows.map(([k, w]) => `<dt>${k.split("  ").map((x) => `<kbd>${esc(x)}</kbd>`).join(" ")}</dt><dd>${t(w)}</dd>`).join("")}</dl><a data-action="keys">${t("Reader.Close")}</a></aside>`;
  }

  /** 0.6.0: the pages this reader may see that link to this one, at its foot. */
  #mentionsHTML(c) {
    if (!c.page) return "";
    const list = M.mentionsOf(mentionRows(), c.page.uuid, c.entry?.name ?? "").slice(0, 24);
    if (!list.length) return "";
    return `<aside class="scr-mentions"><h4>${t("Reader.Mentioned")}</h4><ul>${list.map((m) => `<li><a data-action="goto" data-uuid="${esc(m.uuid)}">${esc(m.name)}</a>${m.entry !== c.entry?.name ? ` <small>${esc(m.entry)}</small>` : ""}</li>`).join("")}</ul></aside>`;
  }

  /** Re-draw when something it shows changes (a page edited, a quest ticked, a journal shared). */
  refreshSoon = foundry.utils.debounce(() => { if (this.rendered) this.render(); }, 150);

  static #tab(ev, el) { this.at = Number(el.dataset.i); this.questsOn = false; this.results = null; this.query = ""; this.saveState(); this.render(); }
  static #closeTab(ev, el) {
    const { tabs, at } = M.closeTab(this.tabs, this.at, Number(el.dataset.i));
    this.tabs = tabs; this.at = at; this.saveState();
    if (!tabs.length && !this.questsOn) return this.close();
    this.render();
  }
  static #quests() { this.questsOn = true; this.render(); }
  static #go(ev, el) { const tab = this.tabs[this.at]; if (tab) { tab.p = el.dataset.id; this.saveState(); this.contentsOpen = false; this.render(); } }
  static async #goto(ev, el) {
    const doc = await foundry.utils.fromUuid(el.dataset.uuid);
    if (!doc) return ui.notifications.warn(t("Reader.Gone"));
    const entry = doc.documentName === "JournalEntryPage" ? doc.parent : doc;
    // through the journal's own sheet: a Handouts book, a hero's book or a journal left alone opens in its window
    this.contentsOpen = false;
    entry.sheet.render(true, doc.documentName === "JournalEntryPage" ? { pageId: doc.id } : {});
  }
  static #turn(ev, el) { this.#step(Number(el.dataset.d)); }
  static #back() { this.#walk(-1); }
  static #fwd() { this.#walk(1); }
  static #keys() { this.keysOpen = !this.keysOpen; this.render(); }
  static #section(ev, el) {
    const tab = this.tabs[this.at]; if (!tab) return;
    tab.p = el.dataset.id; this.anchor = String(el.dataset.text ?? "").slugify?.() ?? ""; this._sectionText = el.dataset.text;
    this.contentsOpen = false; this.saveState(); this.render();
  }
  static async #mark() {
    const entry = this.entryOf(this.tabs[this.at]), page = entry && pagesOf(entry).find((p) => p.id === this.tabs[this.at].p);
    if (!page) return;
    await game.user.setFlag(ID, "marks", M.toggleMark(this.marks, { uuid: page.uuid, name: page.name }));
    this.render();
  }
  static #edit() {
    const entry = this.entryOf(this.tabs[this.at]), page = entry?.pages.get(this.tabs[this.at].p);
    if (!page) return;
    if (!page.isOwner) return;
    if (kindOf(page) && game.user.isGM) new CardEditor({ document: page }).render({ force: true });
    else page.sheet.render(true, { mode: "edit" });
  }
  static #show() {
    const entry = this.entryOf(this.tabs[this.at]), page = entry?.pages.get(this.tabs[this.at].p);
    if (page) foundry.documents.collections.Journal.showDialog(page);
  }
  // 0.16.0 (the owner's pick A): give this page as a handout, from a slip over the foot
  #pageNow() { const entry = this.entryOf(this.tabs[this.at]); return entry?.pages.get(this.tabs[this.at].p) ?? null; }
  static #give() { this.giving = !this.giving; this.render(); }
  static #giveTo(ev, el) { const page = this.#pageNow(); if (page) return tryIt(`give ${page.uuid}`, () => toggleGive(page, el.dataset.who, { show: this.giveShow })); }
  static #givePreview() { const page = this.#pageNow(); if (page) return HandoutSheet.show(page); }
  static #add() {
    const entry = this.entryOf(this.tabs[this.at]); if (!entry) return;
    return tryIt("add", async () => {
      const kind = await foundry.applications.api.DialogV2.wait({
        window: { title: t("Reader.NewPage") }, content: `<p>${t("Reader.WhatKind")}</p>`,
        buttons: [{ action: "text", label: t("Kind.text"), icon: "fa-solid fa-file-lines", default: true }, { action: "person", label: t("Kind.person"), icon: "fa-solid fa-user" }, { action: "place", label: t("Kind.place"), icon: "fa-solid fa-store" }, { action: "quest", label: t("Kind.quest"), icon: "fa-solid fa-scroll" }, { action: "encounter", label: t("Kind.encounter"), icon: "fa-solid fa-swords" }, { action: "loot", label: t("Kind.loot"), icon: "fa-solid fa-sack" }],
        rejectClose: false,
      });
      if (!kind) return;
      const page = await newCardPage(entry, kind);
      if (this.tabs[this.at]) { this.tabs[this.at].p = page.id; this.saveState(); }
      this.render();
    });
  }
  static #core(ev, el) {
    const entry = this.entryOf(this.tabs[this.at]); if (!entry) return;
    const page = el.dataset.page ? entry.pages.get(el.dataset.page) : null;
    if (page) return page.sheet.render(true);
    coreSheet(entry).render(true);
  }
  static #tick(ev, el) { return tryIt(`tick ${el.dataset.page} ${el.dataset.obj}`, async () => { const page = await foundry.utils.fromUuid(el.dataset.page); if (page?.isOwner) await tickObjective(page, el.dataset.obj); }); }
  static #folder(ev, el) { const id = el.dataset.id; if (this.folders.has(id)) this.folders.delete(id); else this.folders.add(id); this.render(); }
  static #clear() { this.query = ""; this.results = null; this._focusSearch = true; this.render(); }
  static #dossier(ev, el) { try { game.modules.get("the-lorekeeper")?.api?.openDossier?.({ actorUuid: el.dataset.uuid }); } catch (e) { console.warn(`${ID} | dossier`, e); } }
  static async #shop(ev, el) { const a = await foundry.utils.fromUuid(el.dataset.uuid); if (!a) return ui.notifications.warn(t("Shop.Gone")); a.sheet.render(true); }
  static #contents() { this.contentsOpen = !this.contentsOpen; this.render(); }
  static #toContents() { const tab = this.tabs[this.at]; if (!tab || this.questsOn) return; tab.p = M.CONTENTS; this.saveState(); this.contentsOpen = false; this.results = null; this.query = ""; this.render(); }
  static #stashOpen() { try { stashApi()?.open?.(); } catch (e) { console.warn(`${ID} | stash`, e); } }
  static #stashText() { const a = stashActor(); if (a && emporium()?.openImport) emporium().openImport(a); }
  static #stashShare() { try { stashApi()?.share?.(); } catch (e) { console.warn(`${ID} | share`, e); } }
  static #playersEdit() {
    const entry = this.entryOf(this.tabs[this.at]); if (!entry || !game.user.isGM) return;
    return tryIt(`edit ${entry.uuid}`, async () => {
      const on = !isOpen(entry), done = await setPlayersEdit(entry, on);
      if (!done) return;
      if (!on) return ui.notifications.info(t("Edit.Closed", { name: entry.name }));
      ui.notifications.info(t(done.kept ? "Edit.OpenedKept" : "Edit.Opened", { name: entry.name, n: done.opened, kept: done.kept }));
    });
  }
  /** 0.5.1: one journal stays in Foundry's own window from now on (its sheet set to Foundry's). Undo: that window's Configure Sheet. */
  static #keepCore() {
    const entry = this.entryOf(this.tabs[this.at]); if (!entry || !game.user.isGM || entry.pack) return;
    return tryIt(`keep ${entry.uuid}`, async () => {
      await entry.update({ "flags.core.sheetClass": "core.JournalEntrySheet" });
      const { tabs, at } = M.closeTab(this.tabs, this.at, this.at);
      this.tabs = tabs; this.at = at; this.saveState();
      if (!tabs.length && !this.questsOn) await this.close(); else this.render();
      ui.notifications.info(t("Reader.KeptCore", { name: entry.name }));
      entry.sheet.render(true);
    });
  }
  static #buy(ev, el) { this.slip = { page: el.dataset.page, i: Number(el.dataset.i), qty: 1 }; this.render(); }
  static #qty(ev, el) { if (this.slip) { this.slip.qty = Math.max(1, this.slip.qty + Number(el.dataset.d)); this.render(); } }
  static #buyNo() { this.slip = null; this.render(); }
  // 0.5.0: the slip closes before anything is awaited, so a double click on Buy it buys once
  static async #buyGo() {
    const s = this.slip; if (!s) return;
    this.slip = null; this.render();
    return tryIt("buy", async () => {
      const page = await foundry.utils.fromUuid(s.page), list = buyers(), actor = list.find((a) => a.id === this.buyerId) ?? list[0];
      if (!page) return ui.notifications.warn(t("Shop.Gone"));
      await requestBuy({ page, index: s.i, qty: s.qty, actor });
    });
  }
  static #place(ev, el) { return tryIt(`place ${el.dataset.page}`, async () => { const page = await foundry.utils.fromUuid(el.dataset.page); if (page) await placeFoes(page, this); }); }
  static #fight(ev, el) { return tryIt(`fight ${el.dataset.page}`, async () => { const page = await foundry.utils.fromUuid(el.dataset.page); if (page) await startFight(page); }); }
  static #ask(ev, el) { return tryIt(`ask ${el.dataset.page} ${el.dataset.i}`, async () => { const page = await foundry.utils.fromUuid(el.dataset.page); if (page) await askCheck(page, Number(el.dataset.i)); }); }
  static #loot(ev, el) {
    return busy(`loot ${el.dataset.page}`, async () => {
      const page = await foundry.utils.fromUuid(el.dataset.page); if (!page) return;
      try { await giveLoot(page); } catch (e) { console.warn(`${ID} | loot`, e); ui.notifications.error(t("Enc.LootFailed", { why: e?.message ?? e })); }
    });
  }
  static async #actor(ev, el) { const a = await foundry.utils.fromUuid(el.dataset.uuid); a?.sheet?.render(true); }
}

/** Each journal's sheet: it turns the one reader to that journal instead of opening a window of its own. */
export class ReaderSheet extends foundry.applications.api.DocumentSheetV2 {
  /** Foundry's own sheet for this journal (left-alone journals, players when the reader is GM only), one per journal. */
  #coreApp = null;
  render(options = {}, _options = {}) {
    if (typeof options === "boolean") options = { ..._options, force: options };
    if ((!game.user.isGM && setting("playersToo") === false) || leftAlone(this.document)) {
      this.#coreApp ??= coreSheet(this.document);
      return this.#coreApp.render(options);
    }
    // a module refreshing an open sheet (render without force) only re-draws the reader if it is already open
    if (!options.force) { if (Reader.instance.rendered) Reader.instance.refreshSoon(); return Promise.resolve(this); }
    Reader.show(this.document, { pageId: options.pageId ?? null, anchor: options.anchor ?? null });
    return Promise.resolve(this);
  }
  /**
   * 0.5.2: rendered while the reader shows this journal, so a module that refreshes only a rendered sheet refreshes it.
   * Foundry then sends some calls here: submit (a sort in the sidebar) writes the change itself, and close (the hotbar's
   * second press) closes the reader when it shows this journal.
   */
  get rendered() { return !!this.#coreApp?.rendered || (Reader.shownEntryId() === this.document?.id && !!this.document?.id); }
  close(options) {
    if (this.#coreApp?.rendered) return this.#coreApp.close(options);
    if (Reader.shownEntryId() === this.document?.id && game.journal?.has?.(this.document.id)) return Reader.instance.close(options).then(() => this);
    return Promise.resolve(this);
  }
  async submit({ updateData = null } = {}) { if (updateData && Object.keys(updateData).length) await this.document.update(updateData); return this; }
}

/* ---------- 0.5.2: the search index ---------- */

const index = new Map();
/** One page's search row; its stripped text is kept until the page or its journal changes. */
export function searchRow(p, j = p.parent) {
  let row = index.get(p.uuid);
  if (!row) {
    let text = p.type === "text" ? (p.text?.content ?? "") : (p.image?.caption ?? "");
    const sees = M.seesSecrets(p, game.user);
    // 0.5.3: nested sections counted (a lazy match let the rest of a secret into players' snippets)
    if (!sees) text = M.stripSecrets(text);
    const card = kindOf(p) ? fullCardOf(p) : null;
    const extra = card ? [card.role, card.faction, card.giver, card.keeper, ...(card.facts ?? []).map((f) => `${f.k} ${f.v}`), ...(card.knows ?? []).map((f) => `${f.k} ${f.v}`), ...(card.stock ?? []).map((s) => s.name), ...(sees ? card.objectives ?? [] : (card.objectives ?? []).filter((o) => !o.hidden)).map((o) => o.text)].filter(Boolean).join(" ") : "";
    row = { uuid: p.uuid, page: p.name, text: `${M.stripHtml(text)} ${extra}`.trim() };
    index.set(p.uuid, row);
  }
  return { ...row, entry: j?.name ?? "" };
}
/* ---------- 0.10.0 (2A): each text page's own headings, kept until the page changes ---------- */
const secs = new Map();
function sectionsOf(p) {
  if (p?.type !== "text") return [];
  let hs = secs.get(p.uuid);
  if (!hs) {
    const html = M.seesSecrets(p, game.user) ? p.text?.content ?? "" : M.stripSecrets(p.text?.content ?? "");
    hs = M.headingsOf(html, p.name);
    secs.set(p.uuid, hs);
  }
  return hs;
}
/* ---------- 0.6.0: which pages link to which, made once and again after any page or journal changes ---------- */
let mentions = null;
export function mentionRows() {
  if (mentions) return mentions;
  mentions = [];
  for (const j of game.journal) {
    if (!j.visible) continue;
    for (const p of j.pages) {
      if (p.type !== "text" || !canSee(p)) continue;
      const html = M.seesSecrets(p, game.user) ? p.text?.content ?? "" : M.stripSecrets(p.text?.content ?? "");
      const linked = html.includes("@UUID[") || html.includes("data-uuid=");
      const targets = linked ? new Set([...M.linkTargets(html, j.uuid), ...M.actorTargets(html)]) : null;
      if (targets?.size) mentions.push({ uuid: p.uuid, name: p.name, entry: j.name, targets });
    }
  }
  return mentions;
}

/** A page changed (or every page of a journal whose sharing changed): its row is made again on the next search. */
export function dropSearch(doc) {
  if (!doc) return;
  mentions = null;
  secs.clear();
  if (doc.documentName === "JournalEntry") { for (const p of doc.pages ?? []) index.delete(p.uuid); return; }
  index.delete(doc.uuid);
}
export const searchIndexSize = () => index.size;
