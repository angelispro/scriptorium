// Pure logic for Scriptorium: no Foundry globals, so node --test can run it.

export const ID = "scriptorium";
export const THEMES = ["norse", "gothic", "lich", "scholar"];
export const KINDS = ["person", "place", "quest", "encounter", "loot"];
export const TAB_MAX = 8;
export const MARK_MAX = 8;

/** The campaign paper: the GM's choice, else Lorekeeper's theme, else scholar. */
export function themeOf(choice, lorekeeperTheme) {
  if (THEMES.includes(choice)) return choice;
  return THEMES.includes(lorekeeperTheme) ? lorekeeperTheme : "scholar";
}

/** The open journals with one more at the front of the reader, kept to TAB_MAX (the oldest inactive drops). */
export function openTab(tabs, entryId, pageId = null) {
  const list = (Array.isArray(tabs) ? tabs : []).filter((t) => t && t.e);
  const i = list.findIndex((t) => t.e === entryId);
  if (i >= 0) { if (pageId) list[i] = { ...list[i], p: pageId }; return { tabs: list, at: i }; }
  list.push({ e: entryId, p: pageId ?? null });
  while (list.length > TAB_MAX) list.shift();
  return { tabs: list, at: list.length - 1 };
}

/** The tabs with one closed; the tab to show next stays as near as it can. */
export function closeTab(tabs, at, index) {
  const list = (Array.isArray(tabs) ? tabs : []).slice();
  if (index < 0 || index >= list.length) return { tabs: list, at };
  list.splice(index, 1);
  let next = at;
  if (index < at) next = at - 1;
  else if (index === at) next = Math.min(at, list.length - 1);
  return { tabs: list, at: list.length ? Math.max(0, next) : -1 };
}

/** Bookmarks with one added or taken off (a toggle), newest last, kept to MARK_MAX. */
export function toggleMark(marks, mark) {
  const list = (Array.isArray(marks) ? marks : []).filter((m) => m && m.uuid);
  const i = list.findIndex((m) => m.uuid === mark.uuid);
  if (i >= 0) { list.splice(i, 1); return list; }
  list.push({ uuid: mark.uuid, name: String(mark.name ?? "").slice(0, 60) });
  return list.slice(-MARK_MAX);
}

export const stripHtml = (html) => String(html ?? "").replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, " ")
  .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, " ").trim();

/** Words of a search, lower case, accents kept apart from case. */
const words = (q) => String(q ?? "").toLowerCase().split(/\s+/).filter(Boolean);

/**
 * Search pages: rows {uuid, entry, page, text}. Name hits come first, then text hits, each with a short snippet.
 * Every word must appear (in the name or the text). Secrets are the caller's job: pass only text the reader may see.
 */
export function search(rows, query, limit = 40) {
  const ws = words(query);
  if (!ws.length) return [];
  const out = [];
  for (const r of rows) {
    const name = `${r.entry} ${r.page}`.toLowerCase(), text = String(r.text ?? "");
    const low = text.toLowerCase();
    if (!ws.every((w) => name.includes(w) || low.includes(w))) continue;
    const inName = ws.every((w) => name.includes(w));
    const hit = ws.map((w) => low.indexOf(w)).filter((i) => i >= 0).sort((a, b) => a - b)[0];
    const snippet = hit == null ? "" : (hit > 40 ? "…" : "") + text.slice(Math.max(0, hit - 40), hit + 80).trim() + (hit + 80 < text.length ? "…" : "");
    out.push({ ...r, score: inName ? 0 : 1, snippet });
  }
  return out.sort((a, b) => a.score - b.score || a.entry.localeCompare(b.entry)).slice(0, limit);
}

/* ---------- cards: data kept in a text page's flags, editable as plain lines ---------- */

/** "Label: value" lines to [{k, v}], and back. */
export function parsePairs(text) {
  return String(text ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
    const i = l.indexOf(":");
    return i > 0 ? { k: l.slice(0, i).trim(), v: l.slice(i + 1).trim() } : { k: "", v: l };
  });
}
export const pairsText = (list) => (Array.isArray(list) ? list : []).map((p) => (p.k ? `${p.k}: ${p.v}` : p.v)).join("\n");

/** "Name | price | how many" lines to stock rows, and back. */
export function parseStock(text) {
  return String(text ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
    const [name, price = "", qty = ""] = l.split("|").map((x) => x.trim());
    return { name, price, qty };
  }).filter((r) => r.name);
}
export const stockText = (list) => (Array.isArray(list) ? list : []).map((r) => [r.name, r.price, r.qty].filter((x, i) => i === 0 || x).join(" | ")).join("\n");

/**
 * Objective lines: "[x] text" is done, "(hidden)" anywhere keeps it from the players. Ids are kept by position
 * against the old list when the text matches, so a tick survives an edit of another line.
 */
export function parseObjectives(text, old = []) {
  const prev = Array.isArray(old) ? old : [];
  let n = 0;
  return String(text ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
    let done = false, hidden = false, t = l;
    const m = t.match(/^\[( |x|X)?\]\s*/);
    if (m) { done = /x/i.test(m[1] ?? ""); t = t.slice(m[0].length); }
    if (/\(hidden\)/i.test(t)) { hidden = true; t = t.replace(/\s*\(hidden\)\s*/ig, " ").trim(); }
    const same = prev.find((o) => o.text === t);
    return { id: same?.id ?? `o${Date.now().toString(36)}${n++}`, text: t, done, hidden };
  }).filter((o) => o.text);
}
export const objectivesText = (list) => (Array.isArray(list) ? list : []).map((o) => `${o.done ? "[x] " : "[ ] "}${o.text}${o.hidden ? " (hidden)" : ""}`).join("\n");

/** What a player may see of a quest: no hidden objectives, no GM note. */
export function questForPlayer(q) {
  const { secret, ...rest } = q ?? {};
  return { ...rest, objectives: (rest.objectives ?? []).filter((o) => !o.hidden) };
}

/**
 * 0.14.0: the GM-only part of a card, kept in the GM vault (scripts/kit-vault.js) instead of the page's flags, which
 * reach every player's browser. GM_FIELDS are plain fields only the GM sees (the GM note, the dossier link); hidden
 * objectives are kept with their place in the list (at) so they come back where they were.
 */
export const GM_FIELDS = ["secret", "face"];
/** A card as { open, gm }: open is what may sit in the flags (GM fields blanked, no hidden objectives); gm is null when nothing is GM only. */
export function splitCard(card) {
  const open = { ...(card ?? {}) }, gm = {};
  for (const k of GM_FIELDS) {
    if (!(k in open)) continue;
    if (open[k]) gm[k] = open[k];
    open[k] = "";
  }
  if (Array.isArray(open.objectives)) {
    const hidden = open.objectives.map((o, at) => ({ ...o, at })).filter((o) => o.hidden);
    if (hidden.length) gm.hidden = hidden;
    open.objectives = open.objectives.filter((o) => !o.hidden);
  }
  return { open, gm: Object.keys(gm).length ? gm : null };
}
/**
 * The whole card again from the flags' part and the vault's. A field already set in the flags wins (written there the
 * old way, so newer); a hidden objective whose id is already in the list is not added twice.
 */
export function mergeCard(open, gm) {
  const out = { ...(open ?? {}) };
  if (!gm) return out;
  for (const k of GM_FIELDS) if (!out[k] && gm[k]) out[k] = gm[k];
  if (Array.isArray(gm.hidden) && gm.hidden.length) {
    const list = Array.isArray(out.objectives) ? [...out.objectives] : [];
    const have = new Set(list.map((o) => o.id).filter((id) => id != null)); // an objective without an id is never "already there"
    for (const h of [...gm.hidden].sort((a, b) => (a.at ?? 0) - (b.at ?? 0))) {
      if (h.id != null && have.has(h.id)) continue;
      const { at, ...o } = h;
      list.splice(Math.max(0, Math.min(Number(at) || 0, list.length)), 0, o);
      have.add(o.id);
    }
    out.objectives = list;
  }
  return out;
}
/** A page some player owns by name: that player reads its GM note, so its card stays whole in the flags. users: [{ id, isGM }]. */
export const playerReads = (page, users = []) => users.some((u) => !u?.isGM && seesSecrets(page, u));

export const QUEST_STATES = ["open", "done", "failed"];
export const questState = (s) => (QUEST_STATES.includes(s) ? s : "open");

/** Quest rows sorted for the log: open first, then done, then failed; by name inside each. */
export function questOrder(rows) {
  const rank = { open: 0, done: 1, failed: 2 };
  return rows.slice().sort((a, b) => rank[questState(a.status)] - rank[questState(b.status)] || String(a.name).localeCompare(String(b.name)));
}

/* ---------- hero books ---------- */

/**
 * Which journal is a hero's own. journals: [{id, folderName, ownership, heroFlag}], users: [{id, isGM, character}].
 * A journal flagged for the hero wins; else one in Player's Journal whose only player owner is that hero's user,
 * hidden from everyone else (default below observer). Returns {actorId: journalId}.
 */
export function heroJournals(journals, users, folderName = "Player's Journal") {
  const out = {};
  const players = users.filter((u) => !u.isGM && u.character);
  for (const j of journals) if (j.heroFlag) out[j.heroFlag] ??= j.id;
  for (const u of players) {
    if (out[u.character]) continue;
    const mine = journals.filter((j) => {
      if (j.folderName !== folderName || j.heroFlag) return false;
      const own = j.ownership ?? {};
      if ((own.default ?? 0) >= 2) return false;
      const owners = players.filter((p) => (own[p.id] ?? 0) >= 3).map((p) => p.id);
      return owners.length === 1 && owners[0] === u.id;
    });
    if (mine.length === 1) out[u.character] = mine[0].id;
  }
  return out;
}

/** A page is shared with the party when everyone may at least observe it. */
/** 0.7.0: a hero's book can be bound in one of these painted looks (assets/looks/<key>); "" keeps the campaign's book. */
export const LOOKS = ["gilt", "burnbook", "bog", "starstone", "lamp", "sorrow", "obsidian", "serpent", "dragonscale", "marble", "abalone", "pewter"];
export const lookOf = (value) => (LOOKS.includes(value) ? value : "");
/** 0.13.0: "plain" kept in the flag means the campaign's book, chosen on purpose (it is not overridden by the hero's own). */
export const PLAIN = "plain";
/** 0.13.0: each hero's own binding by default, matched on a word of the hero actor's name (no world write). */
export const HERO_LOOKS = {};
const word = (w) => String(w ?? "").toLowerCase().normalize("NFKD").replace(/[^a-z]/g, "");
/** 0.13.0 (the owner: "the names of the person rather than the themes as well"): whose own binding each look is, for the picker. */
export const LOOK_HEROES = {};
/** The picker's groups: each campaign's heroes together. */
export const LOOK_GROUPS = [["raiders", ["obsidian", "serpent", "dragonscale", "marble", "abalone", "pewter"]], ["strahd", ["gilt", "burnbook", "bog", "starstone", "lamp", "sorrow"]]];
/** The binding a hero of this name wears by default, or "". */
export function heroLook(name) {
  const words = String(name ?? "").split(/[\s,]+/).map(word).filter(Boolean);
  for (const w of words) if (Object.hasOwn(HERO_LOOKS, w)) return HERO_LOOKS[w];
  return "";
}
/** The binding a book shows: the one picked (flag), the campaign's book when "plain" was picked, else the hero's own. */
export const bookLook = (flag, heroName) => (flag === PLAIN ? "" : lookOf(flag) || heroLook(heroName));
/** What the Binding picker has selected: "" (the default), "plain" or a look. */
export const pickedLook = (flag) => (flag === PLAIN ? PLAIN : lookOf(flag));

/* ---------- 0.13.0: the Books menu's hero books ---------- */

/** The user's own hero book: the journal flagged for their character that they may see. entries: JournalEntry-likes. */
export function yourBook(entries, user) {
  const a = user?.character?.id ?? user?.character ?? null;
  if (!a) return null;
  return entries.find((j) => j?.flags?.[ID]?.hero === a && (j.visible ?? j.testUserPermission?.(user, "OBSERVER") ?? true)) ?? null;
}
/** Every hero book, as { entry, name } sorted by the hero's name (the GM's list). actorOf(id) finds the hero. */
export function heroBooks(entries, actorOf = () => null) {
  return entries.filter((j) => j?.flags?.[ID]?.hero).map((entry) => ({ entry, name: actorOf(entry.flags[ID].hero)?.name ?? entry.name }))
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

export const isShared = (ownership) => (ownership?.default ?? -1) >= 2;

/**
 * 0.5.6: may a player's Share button switch this page of their hero's book? ownsPage: the player's own level on the page
 * is owner (Foundry's check, which follows the book only while the page's level is "as the journal"). level: the page's
 * default. Share only a page at "as the journal" (-1); stop sharing only a page shared to the party (observer, 2). Any
 * other level is one the GM set, and is left as the GM set it.
 */
export function mayShare({ ownsPage, level, shared }) {
  if (!ownsPage) return false;
  const lv = Number(level ?? -1);
  return shared ? lv === -1 : lv === 2;
}

/** Items newer than when the reader last opened the book. */
/**
 * 0.11.0: Relics of Barovia's casebook handouts in a hero's book, under a divider per arc (the owner's look A): groups
 * { k, name, items, days } newest arc first, handouts newest first, days given oldest first; k null for handouts from no
 * arc. `only` keeps one arc ("-" = no arc). arcKeys lists the arcs for the Show line, A to Z, no arc last.
 */
export function arcGroups(list, only = null, dayKey = (t) => new Date(t).toDateString()) {
  const by = new Map();
  for (const e of list ?? []) {
    const k = e?.arc?.k ?? null;
    if (only && (k ?? "-") !== only) continue;
    if (!by.has(k)) by.set(k, { k, name: e.arc?.name ?? "", items: [] });
    by.get(k).items.push(e);
  }
  const groups = [...by.values()];
  for (const g of groups) {
    g.items.sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
    const seen = new Map(); for (const e of [...g.items].reverse()) if (e.at) { const d = dayKey(e.at); if (!seen.has(d)) seen.set(d, e.at); }
    g.days = [...seen.values()];
  }
  return groups.sort((a, b) => (b.items[0]?.at ?? 0) - (a.items[0]?.at ?? 0));
}
export const arcKeys = (list) => [...new Set((list ?? []).map((e) => e?.arc?.k ?? "-"))].sort((a, b) => (a === "-") - (b === "-") || a.localeCompare(b, undefined, { numeric: true }));

export const newSince = (items, seen) => items.filter((i) => (Number(i.t) || 0) > (Number(seen) || 0)).length;

/** The saga card's lit runes (drawn ones). */
export const litRunes = (card) => (Array.isArray(card?.runes) ? card.runes : []).map((r) => ({ glyph: r?.glyph ?? "", lit: !!r?.drawn, slot: r?.slot ?? "", reversed: !!r?.reversed }));

/* ---------- 0.2.0: shops that sell (the owner's pick 1, buy on the line) ---------- */

export const COIN = { pp: 1000, gp: 100, ep: 50, sp: 10, cp: 1 };
const COIN_ORDER = ["pp", "gp", "ep", "sp", "cp"];

/** "12 gp", "1 gp 5 sp", "5sp", "free" or "" to copper. Null when it names no coin at all (and is not free). */
export function priceCp(text) {
  const s = String(text ?? "").toLowerCase().trim();
  if (!s || /^(free|–|-|—)$/.test(s)) return 0;
  let total = 0, any = false;
  for (const m of s.matchAll(/(\d+(?:\.\d+)?)\s*(pp|gp|ep|sp|cp)\b/g)) { total += Math.round(Number(m[1]) * COIN[m[2]]); any = true; }
  if (!any && /^\d+(?:\.\d+)?$/.test(s)) return Math.round(Number(s) * COIN.gp);
  return any ? total : null;
}
/** Copper as coins the way a shop says it: "2 gp 7 sp" (no electrum, no platinum). */
export function formatCp(cp) {
  let n = Math.max(0, Math.round(Number(cp) || 0));
  if (!n) return "0 gp";
  const parts = [];
  for (const k of ["gp", "sp", "cp"]) { const c = Math.floor(n / COIN[k]); if (c) { parts.push(`${c} ${k}`); n -= c * COIN[k]; } }
  return parts.join(" ");
}
/** A purse with copper added as gold, silver and copper (loot given to a hero). */
export function addCoins(purse, cp) {
  const out = { ...(purse ?? {}) };
  let n = Math.max(0, Math.round(Number(cp) || 0));
  for (const k of ["gp", "sp", "cp"]) { const q = Math.floor(n / COIN[k]); out[k] = (Number(out[k]) || 0) + q; n -= q * COIN[k]; }
  return out;
}
export const purseCp = (purse) => COIN_ORDER.reduce((t, k) => t + (Math.max(0, Number(purse?.[k]) || 0) * COIN[k]), 0);

/**
 * Pay a cost from a purse {pp, gp, ep, sp, cp}: the smallest coins go first, and the first coin that overpays is broken,
 * its change given back in gold, silver and copper. Null when the purse is short. Coins not spent stay as they were.
 */
export function payFrom(purse, cost) {
  const p = Object.fromEntries(COIN_ORDER.map((k) => [k, Math.max(0, Math.floor(Number(purse?.[k]) || 0))]));
  let left = Math.max(0, Math.round(Number(cost) || 0));
  if (purseCp(p) < left) return null;
  for (const k of ["cp", "sp", "ep", "gp", "pp"]) {
    if (!left) break;
    const v = COIN[k], need = Math.ceil(left / v), use = Math.min(p[k], need);
    p[k] -= use; left -= use * v;
    if (left < 0) { let change = -left; left = 0; for (const c of ["gp", "sp", "cp"]) { if (COIN[c] >= v) continue; const n = Math.floor(change / COIN[c]); p[c] += n; change -= n * COIN[c]; } }
  }
  return left > 0 ? null : p;
}

/** The uuid a line names (@UUID[...]) and its plain name. */
export function linkOf(text) {
  const m = String(text ?? "").match(/@UUID\[([^\]]+)\](?:\{([^}]*)\})?/);
  return m ? { uuid: m[1], name: (m[2] ?? "").trim() || String(text).replace(m[0], "").trim() || m[1].split(".").pop() } : { uuid: null, name: String(text ?? "").trim() };
}
/** How many are left on a stock line: a number, or Infinity for "–" / empty. */
export const stockLeft = (qty) => (/^\s*\d+\s*$/.test(String(qty ?? "")) ? Number(qty) : Infinity);
/** The stock line with n fewer left (never below 0); unlimited lines stay unlimited. */
export const stockAfter = (row, n) => (stockLeft(row.qty) === Infinity ? row : { ...row, qty: String(Math.max(0, stockLeft(row.qty) - n)) });

/* ---------- 0.2.0: the encounter page (the owner's pick 1, the battle card) ---------- */

/** "@UUID[Actor.x]{Drowned sailor} x 4" (or "× 4", "4 x ...", nothing for one) to {uuid, name, n}. */
export function parseFoes(text) {
  return String(text ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
    let n = 1, rest = l;
    const after = rest.match(/\s*[x×]\s*(\d+)\s*$/i), before = rest.match(/^(\d+)\s*[x×]\s*/i);
    if (after) { n = Number(after[1]); rest = rest.slice(0, after.index); } else if (before) { n = Number(before[1]); rest = rest.slice(before[0].length); }
    const { uuid, name } = linkOf(rest);
    return { uuid, name, n: Math.max(1, Math.min(50, n)) };
  }).filter((f) => f.name || f.uuid);
}
export const foesText = (list) => (Array.isArray(list) ? list : []).map((f) => `${f.uuid ? `@UUID[${f.uuid}]{${f.name}}` : f.name}${f.n > 1 ? ` x ${f.n}` : ""}`).join("\n");

/** XP for a challenge rating (dnd5e's table; the fractions by hand). */
export function crXP(cr, table) {
  const c = Number(cr) || 0;
  if (c <= 0) return 10;
  if (c < 1) return { 0.125: 25, 0.25: 50, 0.5: 100 }[c] ?? Math.round(200 * c);
  return table?.[Math.floor(c)] ?? 0;
}
/** The 2024 budget: Low, Moderate, High per hero at the party's level; past High is Beyond. */
export function difficulty(xp, heroes, level, budgets) {
  const row = budgets?.[Math.max(1, Math.min(20, Math.round(Number(level) || 1)))];
  if (!row || !heroes) return { label: "", low: 0, moderate: 0, high: 0 };
  const [low, moderate, high] = row.map((t) => t * heroes);
  const label = xp <= low ? "Low" : xp <= moderate ? "Moderate" : xp <= high ? "High" : "Beyond";
  return { label, low, moderate, high };
}

/** "Perception 14", "Strength save 13", "Dex check 12" to a dnd5e roll: {kind: skill|check|save, key, dc, label}. */
export function parseChecks(text, skills = {}, abilities = {}) {
  const norm = (s) => s.toLowerCase().replace(/[^a-z]/g, "");
  const skillBy = Object.entries(skills).map(([k, l]) => [k, norm(l)]), abBy = Object.entries(abilities).map(([k, l]) => [k, norm(l)]);
  return String(text ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
    const dc = Number(l.match(/(\d+)\s*$/)?.[1]) || null;
    const words = l.replace(/(dc)?\s*\d+\s*$/i, "").trim();
    const isSave = /\bsav(e|ing)/i.test(words), w = norm(words.replace(/\b(save|saving throw|check)\b/gi, ""));
    const sk = !isSave && skillBy.find(([k, n]) => n === w || k === w || (w.length >= 3 && n.startsWith(w)));
    if (sk) return { kind: "skill", key: sk[0], dc, label: skills[sk[0]] };
    const ab = abBy.find(([k, n]) => n === w || k === w || (w.length >= 3 && n.startsWith(w)));
    if (ab) return { kind: isSave ? "save" : "check", key: ab[0], dc, label: `${abilities[ab[0]]} ${isSave ? "save" : "check"}` };
    return { kind: "none", key: null, dc, label: words || l };
  });
}
export const checksText = (list) => (Array.isArray(list) ? list : []).map((c) => `${c.label}${c.dc ? ` ${c.dc}` : ""}`).join("\n");
/** The dnd5e inline roll a check posts to chat. */
export function checkRoll(c) {
  if (!c?.key) return "";
  const dc = c.dc ? ` dc=${c.dc}` : "";
  if (c.kind === "skill") return `[[/skill skill=${c.key}${dc}]]`;
  if (c.kind === "save") return `[[/save ability=${c.key}${dc}]]`;
  return `[[/check ability=${c.key}${dc}]]`;
}

/** Loot lines: an item ("@UUID[Item.x]{Horn} | 2"), coin ("40 gp") or plain words. */
export function parseLoot(text) {
  return String(text ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
    const [what, q = ""] = l.split("|").map((x) => x.trim());
    const coin = /^\s*\d/.test(what) ? priceCp(what) : null;
    if (coin != null && coin > 0 && !/@UUID/.test(what)) return { coin, name: what };
    const { uuid, name } = linkOf(what);
    return { uuid, name, qty: Math.max(1, Number(q) || 1) };
  });
}
export const lootText = (list) => (Array.isArray(list) ? list : []).map((r) => (r.coin ? r.name : `${r.uuid ? `@UUID[${r.uuid}]{${r.name}}` : r.name}${r.qty > 1 ? ` | ${r.qty}` : ""}`)).join("\n");

/** Spots for tokens around a point, one grid square apart in rings, each token's own width kept. */
export function slots(sizes, { cx, cy, grid }) {
  const out = [], taken = new Set();
  const free = (gx, gy, w) => { for (let i = 0; i < w; i++) for (let j = 0; j < w; j++) if (taken.has(`${gx + i},${gy + j}`)) return false; return true; };
  const take = (gx, gy, w) => { for (let i = 0; i < w; i++) for (let j = 0; j < w; j++) taken.add(`${gx + i},${gy + j}`); };
  const ox = Math.round(cx / grid), oy = Math.round(cy / grid);
  for (const size of sizes) {
    const w = Math.max(1, Math.round(size || 1));
    let placed = null;
    for (let r = 0; r < 40 && !placed; r++) for (let dy = -r; dy <= r && !placed; dy++) for (let dx = -r; dx <= r && !placed; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      if (free(ox + dx, oy + dy, w)) { take(ox + dx, oy + dy, w); placed = { x: (ox + dx) * grid, y: (oy + dy) * grid }; }
    }
    out.push(placed ?? { x: ox * grid, y: oy * grid });
  }
  return out;
}

/* ---------- 0.3.0: the party loot page (from the Party Stash) ---------- */

/** Who last put each thing in the stash, from Party Stash's log: {name: {who, at, verb}}. */
export function lastPut(moves) {
  const out = {};
  for (const m of Array.isArray(moves) ? moves : []) {
    if (!m?.what || !["put", "shared", "bought"].includes(m.verb)) continue;
    if (!out[m.what] || (m.at ?? 0) >= (out[m.what].at ?? 0)) out[m.what] = { who: m.who ?? "", at: m.at ?? 0, verb: m.verb };
  }
  return out;
}

/**
 * The players-edit switch on the journal (0.5.0): on keeps the old default to give back and lifts the journal to observer
 * (so players see it); off gives the old default back. Players are never owners of the journal itself any more: only
 * its pages are opened (editPlan), so they cannot delete or rename the journal.
 */
export function editSwitch(defaultLevel, kept, on) {
  const now = Number(defaultLevel ?? 0);
  if (on) return { ownership: 2, keep: Math.min(now, 2) };
  return { ownership: Number.isFinite(kept) && kept < 3 ? kept : now >= 3 ? 2 : now, keep: null };
}

/** A page's text holds a GM secret block. */
export const hasSecret = (html) => /<section[^>]*class=["'][^"']*\bsecret\b/i.test(String(html ?? ""));

/**
 * 0.5.0: which pages Let players edit opens, or closes again. pages: [{id, level, opened, secret}] where level is the
 * page's own default (-1 follows the journal) and opened marks a page this switch opened. On: every page that follows
 * the journal becomes owner by default, except pages holding a GM secret (players editing a page see its whole text);
 * pages with a level of their own are left as the GM set them; 0.5.2: shop and encounter pages (locked) stay read-only
 * too. Off: the pages it opened follow the journal again.
 * Returns { updates, kept } (kept: ids left read-only because of a secret, a shop or an encounter).
 */
export function editPlan(pages, on) {
  const list = Array.isArray(pages) ? pages : [];
  const close = (p) => ({ _id: p.id, "ownership.default": -1, [`flags.${ID}.-=openEdit`]: null });
  if (!on) return { updates: list.filter((p) => p.opened).map(close), kept: [] };
  const follows = list.filter((p) => Number(p.level ?? -1) === -1 && !p.opened);
  const shut = (p) => p.secret || p.locked;
  return {
    // 0.5.2: a shop or encounter page an older version opened closes again
    updates: [...follows.filter((p) => !shut(p)).map((p) => ({ _id: p.id, "ownership.default": 3, [`flags.${ID}.openEdit`]: true })), ...list.filter((p) => p.opened && p.locked).map(close)],
    kept: [...follows.filter(shut), ...list.filter((p) => p.opened && p.locked)].map((p) => p.id),
  };
}

/**
 * 0.5.2: card kinds the game acts on stay read-only for players under Let players edit. A shop's prices and stock and an
 * encounter's foes live in the page's flags, and an owner of a page can rewrite its flags from the console, so a player
 * owner could set a price to 0 and buy, or empty the GM's encounter.
 */
export const LOCKED_KINDS = ["place", "encounter"];
export const lockedKind = (type, kind) => type === "text" && LOCKED_KINDS.includes(kind);

/**
 * 0.5.2: may the switch stop this player deleting this page (or journal)? Only what the switch opened: a page it opened,
 * or any page of a switched journal, but never one the GM gave that player as owner by name.
 */
export function guarded({ opened = false, switched = false, named = -1 } = {}) {
  return (!!opened || !!switched) && !(Number(named) >= 3);
}

/** The journal's switch reads on: the 0.5.0 flag, or a default of owner (the 0.3.0 switch, or the GM's own choice). */
export const editOn = (playersEditFlag, defaultLevel) => !!playersEditFlag || Number(defaultLevel ?? 0) >= 3;

/**
 * 0.4.0: who sees GM secrets (secret blocks, a card's GM note, hidden objectives). A GM always; a player only when they
 * own the page (or its journal) by name. The journal's or page's default never counts, so "Let players edit", which
 * sets the default to owner, does not show players the GM's secrets. `user` is { id, isGM }; `page` has ownership and
 * parent.ownership.
 */
export function seesSecrets(page, user) {
  if (user?.isGM) return true;
  const named = (own) => { const v = Number(own?.[user?.id]); return Number.isFinite(v) && v >= 0 ? v : null; }; // -1 is "as the journal"
  return (named(page?.ownership) ?? named(page?.parent?.ownership) ?? 0) >= 3;
}

/**
 * 0.4.0: a socket message as the active GM acts on it: its user is Foundry's sender id (the listener's second
 * argument), whatever the message itself says. Null with no sender.
 */
export const fromSender = (msg, senderId) => (msg && typeof msg === "object" && senderId ? { ...msg, user: String(senderId) } : null);

/** 0.4.0: one at a time. Each job waits for the one before it, so two purchases cannot both pass the stock check. */
export function oneAtATime() {
  let last = Promise.resolve();
  return (job) => { const run = last.then(job); last = run.catch(() => {}); return run; };
}

/**
 * 0.5.0: one press at a time. busy(key, job) runs the job unless one with the same key is still running (then it
 * returns undefined at once), so a double click on Give the loot, Place on scene or Buy it does the thing once.
 */
export function busyGuard() {
  const running = new Set();
  return async (key, job) => {
    if (running.has(key)) return undefined;
    running.add(key);
    try { return await job(); } finally { running.delete(key); }
  };
}

/** 0.5.0: two writes that must both happen (the purse paid, the thing given). When the second fails the first is undone. */
export async function bothOrNeither(first, second, undo) {
  await first();
  try { return await second(); } catch (e) {
    try { await undo(); } catch (e2) { console.error(`${ID} | undoing a half-made purchase failed`, e2); }
    throw e;
  }
}

/* ---------- 0.5.1: the first-run question ---------- */

/** Settings whose stored value means this world has met Scriptorium before. */
export const USED_KEYS = ["takeOver", "heroBooks", "makeMissing", "made", "lootPageMade", "narrowAsked", "heroFolder"];

/**
 * Has this world used Scriptorium before 0.5.1 (so it keeps what it has, with no question)? storedKeys: the setting keys
 * this world has stored (without the module id); journals and users: raw data, as game.data holds it at init.
 */
export function usedBefore({ storedKeys = [], journals = [], users = [] } = {}) {
  const keys = new Set(storedKeys);
  if (USED_KEYS.some((k) => keys.has(k))) return true;
  const ours = (flags) => !!flags && typeof flags === "object" && Object.keys(flags[ID] ?? {}).length > 0;
  const sheet = (flags) => String(flags?.core?.sheetClass ?? "").startsWith(`${ID}.`);
  if (journals.some((j) => ours(j?.flags) || sheet(j?.flags) || (j?.pages ?? []).some((p) => ours(p?.flags)))) return true;
  return users.some((u) => ours(u?.flags));
}

/**
 * What the first-run question means right now. A world that stored either answer is decided. A world that used
 * Scriptorium before keeps the old defaults (every journal in the reader, hero books on) without a question. A new world
 * waits for the GM's answer: until then the reader is not the default and no hero book is made.
 */
export function firstRun({ storedKeys = [], journals = [], users = [] } = {}) {
  const keys = new Set(storedKeys);
  if (keys.has("takeOver") || keys.has("heroBooks")) return { state: "decided" };
  if (usedBefore({ storedKeys, journals, users })) return { state: "keep", takeOver: "all", heroBooks: true };
  return { state: "ask", takeOver: "marked", heroBooks: false };
}

/* ---------- 0.5.3: the hook note, read from the packages' own code (Hooks.on is no longer patched) ---------- */

/** The hooks on Foundry's journal window that the reader stands in for. */
export const WATCHED_HOOKS = ["renderJournalEntrySheet", "renderJournalEntryPageSheet", "renderJournalEntryPageTextSheet", "renderJournalEntryPageProseMirrorSheet"];
/** Does this code name one of those hooks (Hooks.on("renderJournalEntrySheet", ...) or a bundle's string)? */
export const mentionsHook = (text, hooks = WATCHED_HOOKS) => hooks.some((h) => String(text ?? "").includes(h));
/** The relative files a script imports (static, re-export and dynamic), to follow inside one package. */
export function importsOf(text) {
  const out = new Set();
  for (const m of String(text ?? "").matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["'](\.{1,2}\/[^"'\s]+)["']/g)) out.add(m[1]);
  return [...out];
}
/**
 * 0.5.3: a page's text with its GM secrets taken out, for players' search rows. Nested sections are counted, so a secret
 * that holds a section of its own is removed to its own close (a lazy match stopped at the inner one and let the rest of
 * the secret into the snippet). An unclosed secret is removed to the end.
 */
export function stripSecrets(html) {
  const s = String(html ?? "");
  const tag = /<(\/?)section\b([^>]*)>/gi;
  let out = "", from = 0, depth = 0, secretAt = -1, m;
  while ((m = tag.exec(s))) {
    const closing = m[1] === "/";
    if (secretAt < 0) {
      if (!closing && /\bclass\s*=\s*["'][^"']*\bsecret\b/i.test(m[2])) { out += s.slice(from, m.index) + " "; secretAt = m.index; depth = 1; }
      continue;
    }
    depth += closing ? -1 : 1;
    if (depth === 0) { secretAt = -1; from = tag.lastIndex; }
  }
  return secretAt >= 0 ? out : out + s.slice(from);
}

/* ---------- 0.5.3: a stock line without a link is still the real thing ---------- */

/** The first entry whose name is the line's name (case and spacing ignored). Entries keep their order (the caller ranks). */
export function pickByName(entries, name) {
  const want = String(name ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  if (!want) return null;
  return (entries ?? []).find((e) => String(e?.name ?? "").trim().toLowerCase().replace(/\s+/g, " ") === want) ?? null;
}
/** Item packs to search, best first: the world's own, then the game system's (its current rules first), then the rest. */
export function packOrder(packs, { system = "dnd5e", modern = true } = {}) {
  const rank = (p) => {
    const id = String(p?.collection ?? p?.id ?? "");
    if ((p?.packageType ?? p?.metadata?.packageType) === "world") return 0;
    if (id.startsWith(`${system}.`)) return /24$/.test(id) === modern ? 1 : 2;
    return 3;
  };
  return (packs ?? []).map((p, i) => ({ p, i, r: rank(p) })).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.p);
}
/** A price in copper as a dnd5e price field, in the largest coin it divides into. */
export function priceField(cp) {
  const n = Math.max(0, Math.round(Number(cp) || 0));
  if (n % 100 === 0) return { value: n / 100, denomination: "gp" };
  if (n % 10 === 0) return { value: n / 10, denomination: "sp" };
  return { value: n, denomination: "cp" };
}

/** 0.5.5: a note's byline, or "" when it only repeats the note's title ("Erling Luta" over a note named Erling Luta). */
export function byline(who, title) {
  const w = String(who ?? "").trim(), norm = (s) => String(s ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  return w && norm(w) !== norm(title) ? w : "";
}

/* ---------- 0.6.0: finding your way (a contents page per journal, named turns, pages that mention this one) ---------- */

/** The tab's page id for a journal's contents page: drawn by the reader, never a page of the journal. */
export const CONTENTS = "@contents";
/** A journal of this many pages or more opens on its contents when it is opened without a page. */
export const CONTENTS_AT = 4;
export const opensOnContents = (count) => Number(count) >= CONTENTS_AT;

/**
 * The page before and after the one shown, in the journal's own order: the first page's "before" is the contents, and the
 * contents' "after" is the first page. ids are the pages' ids in order; null where there is nothing.
 */
export function turnTargets(ids, current) {
  const list = Array.isArray(ids) ? ids : [];
  if (!list.length) return { prev: null, next: null };
  if (current === CONTENTS) return { prev: null, next: list[0] };
  const i = list.indexOf(current);
  if (i < 0) return { prev: CONTENTS, next: list[1] ?? null };
  return { prev: i === 0 ? CONTENTS : list[i - 1], next: list[i + 1] ?? null };
}

/**
 * Every page a page's text links to, as page uuids: @UUID[...] links (a relative ".id" read inside its own journal) and
 * drawn content links (data-uuid). Links to a whole journal or to anything else are left out. Pure.
 */
export function linkTargets(html, entryUuid = "") {
  const out = new Set();
  const add = (raw) => {
    let u = String(raw ?? "").split("#")[0].trim();
    if (!u) return;
    if (u.startsWith(".")) { if (!entryUuid) return; u = `${entryUuid}.JournalEntryPage.${u.slice(1)}`; }
    if (/\.JournalEntryPage\.[^.]+$/.test(u)) out.add(u);
  };
  const s = String(html ?? "");
  for (const m of s.matchAll(/@UUID\[([^\]]+)\]/g)) add(m[1]);
  for (const m of s.matchAll(/data-uuid="([^"]+)"/g)) add(m[1]);
  return out;
}

/**
 * The pages that mention one page, from rows { uuid, name, entry, targets:Set }: never the page itself, its own journal's
 * pages first, then by journal and name. Pure.
 */
export function mentionsOf(rows, uuid, entryName = "") {
  return (rows ?? []).filter((r) => r && r.uuid !== uuid && r.targets?.has?.(uuid))
    .sort((a, b) => ((b.entry === entryName) - (a.entry === entryName)) || String(a.entry).localeCompare(String(b.entry)) || String(a.name).localeCompare(String(b.name)))
    .map(({ uuid: u, name, entry }) => ({ uuid: u, name, entry }));
}

/* ---------- 0.10.0: more ways around (the owner's picks 1B 2A 3A 4A) ---------- */

/**
 * The headings a page's text is cut into, for the Contents and the left list (2A). Its shallowest level with at least
 * two headings (a lone title heading, or one that only repeats the page's name, does not count). At most 20.
 */
export function headingsOf(html, pageName = "") {
  const all = [];
  for (const m of String(html ?? "").matchAll(/<h([1-4])\b[^>]*>([\s\S]*?)<\/h\1>/gi)) {
    const text = stripHtml(m[2]).trim();
    if (text && text.toLowerCase() !== String(pageName).trim().toLowerCase()) all.push({ level: Number(m[1]), text });
  }
  for (let lv = 1; lv <= 4; lv++) {
    const at = all.filter((h) => h.level === lv);
    if (at.length >= 2) return at.slice(0, 20);
  }
  return [];
}

/** Search results grouped by journal, in the order the journals first come up (1B). */
export function groupResults(rows) {
  const groups = new Map();
  for (const r of rows ?? []) { if (!groups.has(r.entry)) groups.set(r.entry, []); groups.get(r.entry).push(r); }
  return [...groups].map(([entry, list]) => ({ entry, rows: list }));
}

/** Where the reader has been, like a browser's back and forward (4A). A new step drops whatever was ahead. */
export const HIST_MAX = 40;
export function historyPush(list, at, step) {
  const cur = list[at];
  if (!step?.e || (cur && cur.e === step.e && cur.p === step.p)) return { list, at };
  const out = [...list.slice(0, at + 1), { e: step.e, p: step.p ?? null }];
  const over = Math.max(0, out.length - HIST_MAX);
  return { list: out.slice(over), at: out.length - 1 - over };
}
export const historyTarget = (list, at, d) => (at + d >= 0 && at + d < list.length ? list[at + d] : null);

/** The page last read in each journal, newest first, at most 60 journals (the reader picks up where you left off). */
export function rememberPage(map, entryUuid, pageId, max = 60) {
  const out = { [entryUuid]: pageId };
  for (const [k, v] of Object.entries(map ?? {})) if (k !== entryUuid && Object.keys(out).length < max) out[k] = v;
  return out;
}

/** Actors a page's text links to (3A: where this appears), beside the pages linkTargets keeps. */
export function actorTargets(html) {
  const out = new Set();
  const s = String(html ?? "");
  for (const m of [...s.matchAll(/@UUID\[([^\]]+)\]/g), ...s.matchAll(/data-uuid="([^"]+)"/g)]) {
    const u = String(m[1]).split("#")[0].trim();
    if (/(^|\.)Actor\.[^.]+$/.test(u)) out.add(u);
  }
  return out;
}

/** 0.13.0: the handout given last (the casebook lists by chapter, so its first entry is not the newest); ties keep list order. */
export const newestGiven = (list) => [...(list ?? [])].reduce((best, e) => (!best || (Number(e?.at) || 0) > (Number(best?.at) || 0) ? e : best), null);

/* ---------- 0.16.0: handouts given from the reader ---------- */

/** Can this page be handed out from the reader? Plain text and picture pages in the world; cards have their own ways. */
export const giveable = ({ type, kind = null, hero = null, pack = null } = {}) => (type === "text" || type === "image") && !kind && !hero && !pack;

/** Who has it: given.to is a list of [who, when], who being "party" or a hero's actor id. When this hero got it, or null. */
export function givenAt(given, actorId) {
  const row = (Array.isArray(given?.to) ? given.to : []).find(([who]) => who === "party" || who === actorId);
  return row ? Number(row[1]) || 0 : null;
}
export const givenParty = (given) => (Array.isArray(given?.to) ? given.to : []).some(([who]) => who === "party");

/** A press on a name: gives to it, or takes it back when it has the page already. The party replaces single heroes and back. */
export function toggleGiven(given, who, now) {
  const to = Array.isArray(given?.to) ? given.to : [], had = to.some(([w]) => w === who);
  if (had) return to.filter(([w]) => w !== who);
  return who === "party" ? [["party", now]] : [...to.filter(([w]) => w !== "party"), [who, now]];
}

/**
 * The page's ownership for these recipients. Only levels are raised (to observer), never lowered, and each one raised is
 * kept in `before` so taking the page back puts exactly that back; a level the GM changed by hand since is left alone.
 * Returns { levels, before, changes }: changes is ready for page.update.
 */
export function givePlan({ ownership = {}, given = null, to = [], playersOf = () => [], players = [] } = {}) {
  const levels = { ...ownership }, before = [];
  for (const [k, was] of given?.before ?? []) if (levels[k] === 2) { if (was == null) delete levels[k]; else levels[k] = was; }
  const raise = (k) => { if ((levels[k] ?? -1) < 2) { before.push([k, levels[k] ?? null]); levels[k] = 2; } };
  if (to.some(([who]) => who === "party")) { raise("default"); for (const id of players) if (levels[id] != null) raise(id); }
  else for (const [who] of to) for (const id of playersOf(who)) if (levels[id] != null || (levels.default ?? -1) < 2) raise(id);
  const changes = {};
  for (const k of new Set([...Object.keys(ownership), ...Object.keys(levels)])) {
    if (levels[k] === ownership[k]) continue;
    if (levels[k] == null) changes[`ownership.-=${k}`] = null; else changes[`ownership.${k}`] = levels[k];
  }
  return { levels, before, changes };
}

/** How wide a handout's sheet opens: its picture as large as the screen lets it be, whole, with room for its words. less:
 * pixels to take off the picture's height when a long title, a caption or the arrows need them. */
export function handoutSize(pic, view, words = false, less = 0) {
  const maxW = Math.max(320, view.w - 60), picH = Math.max(180, view.h - (words ? 230 : 140) - less), pad = 72;
  if (!pic?.w || !pic?.h) return { width: Math.min(780, maxW), picH };
  const scale = Math.min(picH / pic.h, (maxW - pad) / pic.w, 2.5);
  return { width: Math.round(Math.min(maxW, Math.max(words ? 620 : 420, pic.w * scale + pad))), picH };
}
