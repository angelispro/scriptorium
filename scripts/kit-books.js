// The kit's Books menu (the owner's look C for the Journal tab): one "Books" button under the Create row opens a short
// menu holding every kit module's book doors (a hero's book, the casebook, the reader, the quest log). The same file
// ships in Scriptorium, Raiders Campaign Journals and Relics of Barovia; whichever loads first, or alone, makes the
// menu, and the newest copy (VERSION) takes over the shared one on globalThis.KitBooks. Items stay with the menu
// whichever copy draws it. Each item: { id, order, icon, label, visible(), count(), run(), children() }.
// Keep this file the same in all three repos.

export const VERSION = 1;
const KEY = "KitBooks";

const tr = (k, d, data) => {
  const i = globalThis.game?.i18n;
  let s = i?.has?.(k) ? i.localize(k) : d;
  if (data) s = s.replace(/\{(\w+)\}/g, (m, n) => (n in data ? String(data[n]) : m));
  return s;
};
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const val = (f, d) => { try { return typeof f === "function" ? f() : f ?? d; } catch (e) { console.warn("kit-books |", e); return d; } };

const CSS = `
.kit-books { position: relative; margin: 0; }
.kit-books > button.kit-books-btn { flex: 1; display: inline-flex; align-items: center; justify-content: center; gap: 6px; }
.kit-books-btn .kit-books-new, .kit-books-menu .kit-books-new { font-size: 11px; line-height: 16px; height: 16px; min-width: 16px; padding: 0 6px; border-radius: 9px;
  background: #d8b46a; color: #1b140c; font-weight: 600; display: inline-flex; align-items: center; justify-content: center; }
.kit-books-btn .kit-books-caret { font-size: 11px; }
.kit-books-menu { position: fixed; z-index: 10000; background: #0f0c09; border: 1px solid rgba(239,230,210,.28); border-radius: 6px; padding: 4px;
  box-shadow: 0 8px 24px rgba(0,0,0,.6); color: #efe6d2; font-family: var(--font-body, Signika, sans-serif); min-width: 200px; }
.kit-books-menu [role="menuitem"] { display: flex; align-items: center; gap: 9px; padding: 7px 9px; border-radius: 4px; color: #efe6d2; font-size: 14px;
  cursor: pointer; text-decoration: none; outline: none; white-space: nowrap; }
.kit-books-menu [role="menuitem"] > i { width: 16px; text-align: center; color: #d8b46a; }
.kit-books-menu [role="menuitem"]:hover, .kit-books-menu [role="menuitem"]:focus-visible, .kit-books-menu [role="menuitem"]:focus { background: rgba(216,180,106,.14); }
.kit-books-menu [role="menuitem"] small { margin-left: auto; padding-left: 12px; color: #9c927f; font-size: 12px; }
.kit-books-menu .kit-books-head { padding: 6px 9px 2px; font-size: 11px; letter-spacing: .06em; text-transform: uppercase; color: #9c927f; }
.kit-books-menu .kit-books-sub { padding-left: 22px; }
.kit-books-menu hr { border: 0; border-top: 1px solid rgba(239,230,210,.14); margin: 4px 2px; }
body.theme-light .kit-books-menu { background: #f4ecd9; border-color: rgba(60,40,20,.35); color: #2b2118; box-shadow: 0 8px 24px rgba(40,25,10,.35); }
body.theme-light .kit-books-menu [role="menuitem"] { color: #2b2118; }
body.theme-light .kit-books-menu [role="menuitem"] > i { color: #8a6a2a; }
body.theme-light .kit-books-menu [role="menuitem"]:hover, body.theme-light .kit-books-menu [role="menuitem"]:focus { background: rgba(138,106,42,.16); }
body.theme-light .kit-books-menu [role="menuitem"] small, body.theme-light .kit-books-menu .kit-books-head { color: #6d5d48; }
body.theme-light .kit-books-menu hr { border-top-color: rgba(60,40,20,.18); }
body.theme-light .kit-books-btn .kit-books-new, body.theme-light .kit-books-menu .kit-books-new { background: #b08a3a; color: #fffaf0; }
`;

/** Builds one copy of the menu; `prev` (an older copy) hands over its items. */
function make(prev) {
  const items = prev?.items instanceof Map ? prev.items : new Map();
  let open = null; // { menu, btn, off }

  const visible = () => [...items.values()].filter((it) => val(it.visible, true)).sort((a, b) => (a.order ?? 50) - (b.order ?? 50) || String(a.id).localeCompare(String(b.id)));
  const total = () => visible().reduce((n, it) => n + (Number(val(it.count, 0)) || 0), 0);

  /** The rows of the open menu: [{ head } | { item, sub }]. */
  function rows() {
    const out = [];
    for (const it of visible()) {
      const kids = val(it.children, null);
      if (Array.isArray(kids)) { if (!kids.length) continue; out.push({ head: val(it.label, "") }); for (const k of kids) out.push({ item: k, sub: true }); }
      else out.push({ item: it });
    }
    return out;
  }

  function close(focus = false) {
    if (!open) return;
    const { menu, btn, off } = open; open = null;
    off(); menu.remove();
    btn?.setAttribute("aria-expanded", "false");
    if (focus) btn?.focus?.();
  }

  function itemHTML(r, i) {
    if (r.head != null) return `<div class="kit-books-head" role="presentation">${esc(r.head)}</div>`;
    const it = r.item, n = Number(val(it.count, 0)) || 0;
    return `<a role="menuitem" tabindex="-1" data-i="${i}" class="${r.sub ? "kit-books-sub" : ""}"><i class="${esc(val(it.icon, "fa-solid fa-book"))}"></i> <span>${esc(val(it.label, ""))}</span>${n ? `<small>${esc(tr("KITBOOKS.New", "{n} new", { n }))}</small>` : ""}</a>`;
  }

  function show(btn, { focusFirst = false } = {}) {
    close();
    const list = rows();
    const menu = document.createElement("div");
    menu.className = "kit-books-menu"; menu.setAttribute("role", "menu"); menu.setAttribute("aria-label", tr("KITBOOKS.Books", "Books"));
    menu.innerHTML = list.length ? list.map(itemHTML).join("") : `<div class="kit-books-head">${esc(tr("KITBOOKS.Empty", "Nothing here yet"))}</div>`;
    document.body.append(menu);
    const r = btn.getBoundingClientRect();
    menu.style.left = `${Math.round(r.left)}px`; menu.style.top = `${Math.round(r.bottom + 4)}px`; menu.style.minWidth = `${Math.round(r.width)}px`;
    const mr = menu.getBoundingClientRect();
    if (mr.right > window.innerWidth - 4) menu.style.left = `${Math.max(4, Math.round(window.innerWidth - mr.width - 4))}px`;
    if (mr.bottom > window.innerHeight - 4) menu.style.top = `${Math.max(4, Math.round(r.top - mr.height - 4))}px`;
    const links = () => [...menu.querySelectorAll('[role="menuitem"]')];
    const go = (a) => { const row = list[Number(a.dataset.i)]; close(); try { row?.item?.run?.(); } catch (e) { console.error("kit-books |", e); } };
    menu.addEventListener("click", (ev) => { const a = ev.target.closest('[role="menuitem"]'); if (a) { ev.preventDefault(); go(a); } });
    menu.addEventListener("keydown", (ev) => {
      const ls = links(), at = ls.indexOf(document.activeElement);
      if (ev.key === "ArrowDown") { ev.preventDefault(); ls[(at + 1) % ls.length]?.focus(); }
      else if (ev.key === "ArrowUp") { ev.preventDefault(); ls[(at - 1 + ls.length) % ls.length]?.focus(); }
      else if (ev.key === "Home") { ev.preventDefault(); ls[0]?.focus(); }
      else if (ev.key === "End") { ev.preventDefault(); ls.at(-1)?.focus(); }
      else if (ev.key === "Enter" || ev.key === " ") { if (at >= 0) { ev.preventDefault(); go(ls[at]); } }
      else if (ev.key === "Tab") close();
    });
    const outside = (ev) => { if (!menu.contains(ev.target) && !btn.contains(ev.target)) close(); };
    const esc_ = (ev) => { if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); close(true); } };
    const away = () => close();
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", esc_, true);
    window.addEventListener("resize", away);
    open = { menu, btn, off: () => { document.removeEventListener("pointerdown", outside, true); document.removeEventListener("keydown", esc_, true); window.removeEventListener("resize", away); } };
    btn.setAttribute("aria-expanded", "true");
    if (focusFirst) links()[0]?.focus();
  }

  function badge(row) {
    const btn = row.querySelector(".kit-books-btn"); if (!btn) return;
    const n = total();
    let b = btn.querySelector(".kit-books-new");
    if (!n) { b?.remove(); return; }
    if (!b) { b = document.createElement("span"); b.className = "kit-books-new"; btn.querySelector(".kit-books-caret")?.before(b); }
    b.textContent = String(n);
    btn.setAttribute("aria-label", `${tr("KITBOOKS.Books", "Books")}, ${tr("KITBOOKS.New", "{n} new", { n })}`);
  }

  function style() {
    let s = document.getElementById("kit-books-style");
    if (!s) { s = document.createElement("style"); s.id = "kit-books-style"; document.head.append(s); }
    if (s.dataset.v !== String(VERSION)) { s.textContent = CSS; s.dataset.v = String(VERSION); }
  }

  /** Puts the one Books row in a Journal tab (root), or freshens the one there. Safe to call any number of times. */
  function mount(root) {
    if (!root?.querySelector) return null;
    style();
    const all = [...root.querySelectorAll(".kit-books")];
    for (const extra of all.slice(1)) extra.remove();
    let row = all[0];
    if (row && !row.querySelector(".kit-books-btn")) { row.remove(); row = null; }
    if (!row) {
      const bar = root.querySelector(".header-actions");
      const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
      row = el("div", "kit-books action-buttons flexrow");
      const b = el("button", "kit-books-btn");
      b.type = "button"; b.setAttribute("aria-haspopup", "menu"); b.setAttribute("aria-expanded", "false");
      b.append(el("i", "fa-solid fa-book-open"), el("span", null, tr("KITBOOKS.Books", "Books")), el("i", "fa-solid fa-caret-down kit-books-caret"));
      row.append(b);
      if (bar) bar.after(row); else (root.querySelector(".directory-header") ?? root).prepend(row);
    }
    row.dataset.v = String(VERSION);
    const btn = row.querySelector(".kit-books-btn");
    // the newest copy wires the button (an older copy's listener is dropped by swapping the button for a clone)
    if (btn.dataset.v !== String(VERSION)) {
      const fresh = btn.cloneNode(true); fresh.dataset.v = String(VERSION); btn.replaceWith(fresh);
      fresh.addEventListener("click", (ev) => { ev.preventDefault(); if (open?.btn === fresh) close(); else show(fresh, { focusFirst: ev.detail === 0 }); });
      fresh.addEventListener("keydown", (ev) => { if (ev.key === "ArrowDown") { ev.preventDefault(); show(fresh, { focusFirst: true }); } });
    }
    badge(row);
    return row;
  }

  /** Adds or replaces one item (by id), then redraws. */
  function add(item) { if (!item?.id) return; items.set(item.id, item); refresh(); }
  function remove(id) { items.delete(id); refresh(); }
  /** Freshens the badge in every Journal tab; an open menu is drawn again. */
  function refresh() {
    if (typeof document === "undefined") return;
    for (const row of document.querySelectorAll(".kit-books")) badge(row);
    if (open) { const b = open.btn; const had = open.menu.contains(document.activeElement); show(b, { focusFirst: had }); }
  }

  return { version: VERSION, items, add, remove, mount, refresh, close, total, rows, isOpen: () => !!open };
}

/** The shared menu: this copy's, unless a newer one is already in place. */
export function kitBooks() {
  const cur = globalThis[KEY];
  if (!cur || !(Number(cur.version) >= VERSION)) { const was = cur; globalThis[KEY] = make(was); if (was?.close) was.close(); }
  return globalThis[KEY];
}
