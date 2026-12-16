// 0.2.0, the owner's pick 1 (the battle card): an Encounter page. Foes with their numbers and the difficulty for the
// party from dnd5e's own 2024 budgets; Place on scene (click the map, they land hidden, like Raiders Suite's Place on
// scene); Start the fight; checks that post a roll button to chat; loot to the Party Stash or to a hero.
import * as M from "./model.js";
import { cardOf } from "./cards.js";
import { fullCardOf } from "./gm-notes.js";
import { t } from "./i18n.js";

const ID = M.ID;
const esc = (s) => foundry.utils.escapeHTML(String(s ?? ""));

/** The party dnd5e knows (its primary party), else the heroes the players play: how many, at what level. */
export function partyNow() {
  const p = game.actors?.party?.system;
  if (p?.creatures?.length && p.level) return { heroes: p.creatures.length, level: p.level };
  const hs = game.users.filter((u) => !u.isGM && u.character).map((u) => u.character);
  if (!hs.length) return { heroes: 0, level: 0 };
  return { heroes: hs.length, level: Math.round(hs.reduce((t, a) => t + (Number(a.system?.details?.level) || 1), 0) / hs.length) };
}

/** Each foe with its actor read (world or compendium), and the total XP and difficulty. */
export async function encounterInfo(page) {
  const c = cardOf(page);
  const foes = await Promise.all((c.foes ?? []).map(async (f) => {
    const a = f.uuid ? await foundry.utils.fromUuid(f.uuid).catch(() => null) : null;
    const s = a?.system ?? {};
    const cr = s.details?.cr ?? null, xp = Number(s.details?.xp?.value) || (cr != null ? M.crXP(cr, CONFIG.DND5E?.CR_EXP_LEVELS) : 0);
    return { ...f, actor: a, name: f.name || a?.name || "?", img: a?.img ?? a?.prototypeToken?.texture?.src ?? null, cr, xp,
      ac: s.attributes?.ac?.value ?? null, hp: s.attributes?.hp?.max ?? null };
  }));
  const xp = foes.reduce((t, f) => t + f.xp * f.n, 0), party = partyNow();
  return { foes, xp, party, diff: M.difficulty(xp, party.heroes, party.level, CONFIG.DND5E?.ENCOUNTER_DIFFICULTY) };
}

const crText = (cr) => (cr == null ? "" : cr < 1 && cr > 0 ? ({ 0.125: "1/8", 0.25: "1/4", 0.5: "1/2" }[cr] ?? cr) : cr);

export async function encounterHTML(page, { gm }) {
  const c = cardOf(page), info = await encounterInfo(page);
  const TE = foundry.applications.ux.TextEditor.implementation;
  const notes = M.stripHtml(page.text?.content ?? "") ? await TE.enrichHTML(page.text.content, { relativeTo: page, secrets: M.seesSecrets(page, game.user) }) : "";
  const seal = gm && info.diff.label ? `<span class="scr-diff" data-tooltip="${esc(t("Enc.Budget", { n: info.party.heroes, level: info.party.level, low: info.diff.low, moderate: info.diff.moderate, high: info.diff.high }))}"><b>${t(`Enc.Diff.${info.diff.label}`)}</b><small>${t("Enc.XP", { xp: info.xp.toLocaleString() })}</small></span>` : "";
  const placed = c.placed?.scene && c.placed.scene === canvas?.scene?.id ? (c.placed.ids ?? []).filter((id) => canvas.scene.tokens.has(id)).length : 0;
  const actions = gm ? `<div class="scr-actions"><button type="button" class="scr-btn go" data-action="place" data-page="${page.uuid}"><i class="fa-solid fa-location-crosshairs"></i> ${t("Enc.Place")}</button>
      <button type="button" class="scr-btn" data-action="fight" data-page="${page.uuid}" ${placed ? "" : `disabled data-tooltip="${esc(t("Enc.PlaceFirst"))}"`}><i class="fa-solid fa-swords"></i> ${t("Enc.Fight")}</button>
      <button type="button" class="scr-btn" data-action="show"><i class="fa-solid fa-eye"></i> ${t("Reader.Show")}</button>${placed ? `<span class="scr-role">${t("Enc.OnScene", { n: placed })}</span>` : ""}</div>` : "";
  const foes = info.foes.map((f) => `<div class="scr-foe"><img class="scr-face" src="${esc(f.img ?? `modules/${ID}/assets/silhouette.svg`)}" alt="">
      <div><b>${f.actor ? `<a data-action="actor" data-uuid="${esc(f.actor.uuid)}">${esc(f.name)}</a>` : esc(f.name)}</b>${gm ? `<div class="scr-stat">${[f.cr != null && t("Enc.CR", { cr: crText(f.cr) }), f.ac != null && t("Enc.AC", { ac: f.ac }), f.hp != null && t("Enc.HP", { hp: f.hp }), f.xp && t(f.n > 1 ? "Enc.XPEach" : "Enc.XP", { xp: f.xp.toLocaleString() })].filter(Boolean).join(" · ") || (f.uuid ? "" : t("Enc.NoLink"))}</div>` : ""}</div>
      <span class="scr-cnt">× ${f.n}</span></div>`).join("");
  const checks = (c.checks ?? []).map((k, i) => `<span class="scr-chip">${esc(k.label)}${k.dc ? ` <b>${t("Enc.DC", { dc: k.dc })}</b>` : ""}${gm && k.key ? ` <a data-action="ask" data-page="${page.uuid}" data-i="${i}" data-tooltip="${esc(t("Enc.AskTip"))}">${t("Enc.Ask")}</a>` : ""}</span>`).join("");
  const loot = await Promise.all((c.loot ?? []).map(async (r) => (r.coin ? esc(r.name) : `${await TE.enrichHTML(r.uuid ? `@UUID[${r.uuid}]{${esc(r.name)}}` : esc(r.name), { relativeTo: page })}${r.qty > 1 ? ` × ${r.qty}` : ""}`)));
  const given = c.lootGiven ? `<span class="scr-role">${t("Enc.Given", { to: esc(c.lootGiven) })}</span>` : "";
  const stash = game.modules.get("party-stash")?.active && game.modules.get("party-stash")?.api?.stash?.();
  const lootBtn = gm && loot.length && !c.lootGiven ? `<button type="button" class="scr-btn" data-action="loot" data-page="${page.uuid}">${stash ? `<i class="fa-solid fa-sack"></i> ${t("Enc.ToStash")}` : `<i class="fa-solid fa-hand-holding"></i> ${t("Enc.GiveIt")}`}</button>` : "";
  const note = M.seesSecrets(page, game.user) ? fullCardOf(page).secret : "";
  const secret = note ? `<p class="scr-secret">${esc(note)}</p>` : "";
  return `<article class="scr-card scr-encounter"><header class="scr-enc-head"><div><h2>${esc(page.name)}</h2>${c.role ? `<div class="scr-role">${esc(c.role)}</div>` : ""}</div>${seal}</header>
    ${actions}${foes || `<p class="scr-none">${t("Enc.NoFoes")}</p>`}
    ${checks || loot.length ? `<div class="scr-cols"><div>${checks ? `<h3>${t("Enc.Checks")}</h3><div class="scr-chips2">${checks}</div>` : ""}</div><div>${loot.length ? `<h3>${t("Enc.Loot")}</h3><p>${loot.join(" · ")}</p>${lootBtn}${given}` : ""}</div></div>` : ""}
    ${notes ? `<section class="scr-notes"><h3>${t("Card.Notes")}</h3>${notes}</section>` : ""}${secret}</article>`;
}

let placing = false;

/** Click the map: the foes land there hidden. Their token ids are kept on the page for Start the fight. */
export async function placeFoes(page, app) {
  if (!game.user.isGM) return;
  if (!canvas?.ready || !canvas.scene) return ui.notifications.warn(t("Enc.NoScene"));
  // 0.5.0: one placing at a time (a second press used to add a second ring, and the click placed them twice)
  if (placing) return ui.notifications.info(t("Enc.Placing"));
  const info = await encounterInfo(page);
  let actors = [];
  for (const f of info.foes) {
    let a = f.actor;
    if (a && a.pack) a = await importOnce(a, page, f); // a compendium creature comes into the world once
    if (a) for (let i = 0; i < f.n; i++) actors.push(a);
  }
  if (!actors.length) return ui.notifications.warn(t("Enc.NoCreatures"));
  placing = true;
  const grid = canvas.grid.size, sizes = actors.map((a) => a.prototypeToken?.width ?? 1);
  try { await app?.minimize?.(); } catch { /* a window that will not fold */ }
  ui.notifications.info(t(actors.length === 1 ? "Enc.ClickOne" : "Enc.ClickMany", { n: actors.length }));
  const ring = new PIXI.Graphics(), radius = Math.max(1.5, Math.sqrt(sizes.reduce((t, s) => t + s * s, 0))) * grid * 0.75;
  ring.lineStyle(3, 0x8f1a1f, 0.9).drawCircle(0, 0, radius).beginFill(0x8f1a1f, 0.08).drawCircle(0, 0, radius).endFill();
  canvas.controls.addChild(ring);
  return new Promise((resolve) => {
    const stage = canvas.stage;
    let done = false, teardown = null;
    // 0.5.1: runs once, however placing ends (a click, Escape, or the scene changing under the ring)
    const end = () => {
      if (done) return; done = true; placing = false;
      stage?.off?.("pointermove", move); stage?.off?.("pointerdown", down); document.removeEventListener("keydown", key);
      if (teardown !== null) Hooks.off("canvasTearDown", teardown);
      try { if (!ring.destroyed) ring.destroy(); } catch { /* the canvas took it with it */ }
      app?.maximize?.();
    };
    const move = (ev) => { const p = ev.getLocalPosition(stage); ring.position.set(p.x, p.y); };
    const key = (ev) => { if (ev.key === "Escape") { end(); resolve(null); } };
    teardown = Hooks.once("canvasTearDown", () => { end(); resolve(null); ui.notifications.info(t("Enc.PlaceStopped")); });
    const down = async (ev) => {
      if (ev.button !== 0) return;
      const p = ev.getLocalPosition(stage); end();
      try { resolve(await dropFoes(page, actors, p)); } catch (e) { ui.notifications.error(e.message); resolve(null); }
    };
    stage.on("pointermove", move); stage.on("pointerdown", down); document.addEventListener("keydown", key);
  });
}

/** Put the tokens down at a point (also for macros and tests). */
export async function dropFoes(page, actors, { x, y }) {
  const grid = canvas.grid.size, spots = M.slots(actors.map((a) => a.prototypeToken?.width ?? 1), { cx: x, cy: y, grid });
  const data = [];
  for (let i = 0; i < actors.length; i++) data.push((await actors[i].getTokenDocument({ x: spots[i].x, y: spots[i].y, hidden: true })).toObject());
  const made = await canvas.scene.createEmbeddedDocuments("Token", data);
  const c = cardOf(page), keep = c.placed?.scene && c.placed.scene === canvas.scene.id ? (c.placed.ids ?? []).filter((id) => canvas.scene.tokens.has(id)) : [];
  c.placed = { scene: canvas.scene.id, ids: [...keep, ...made.map((t) => t.id)] };
  await page.setFlag(ID, "card", c);
  ui.notifications.info(t("Enc.Placed", { n: made.length }));
  return made;
}

async function importOnce(packActor, page, foe) {
  const have = game.actors.find((a) => a._stats?.compendiumSource === packActor.uuid);
  if (have) return have;
  const made = await game.actors.importFromCompendium(packActor.compendium, packActor.id, {}, { keepId: false });
  const c = cardOf(page);
  for (const f of c.foes ?? []) if (f.uuid === foe.uuid) f.uuid = made.uuid;
  await page.setFlag(ID, "card", c);
  return made;
}

/** The placed foes join the combat tracker (made if none) and roll initiative. */
export async function startFight(page) {
  const c = cardOf(page);
  const tokens = c.placed?.scene && c.placed.scene === canvas.scene?.id ? (c.placed.ids ?? []).map((id) => canvas.scene.tokens.get(id)).filter(Boolean) : [];
  if (!tokens.length) return ui.notifications.warn(t("Enc.PlaceHere"));
  const fresh = tokens.filter((t) => !t.inCombat);
  if (fresh.length) await foundry.documents.TokenDocument.implementation.createCombatants(fresh);
  const combat = game.combat;
  const ids = combat?.combatants.filter((cb) => tokens.some((t) => t.id === cb.tokenId) && cb.initiative == null).map((cb) => cb.id) ?? [];
  if (ids.length) await combat.rollInitiative(ids);
  ui.notifications.info(t("Enc.InFight", { n: tokens.length }));
}

/** A check's roll button in chat, for the players. */
export async function askCheck(page, i) {
  const k = cardOf(page).checks?.[i];
  if (!k?.key) return;
  await ChatMessage.create({ content: `<div class="scr-chat"><p><b>${esc(k.label)}</b>${k.dc ? ` (${t("Enc.DC", { dc: k.dc })})` : ""}</p><p>${M.checkRoll(k)}</p></div>`, speaker: { alias: page.name } });
}

/**
 * The loot to the Party Stash (Item Piles), else to a hero the GM picks. 0.5.0: given once. The reader lets one press
 * through at a time (busyGuard). 0.13.1: the handing over itself runs on the active GM's client, one at a time, and
 * reads the card again first, so two GMs pressing together give it once. The page is marked given before anything
 * moves and unmarked if the things cannot be handed over. When the coin fails after the things went, the page still
 * says given and the GM is told to add the coin by hand.
 */
export async function giveLoot(page) {
  const c = cardOf(page);
  if (!(c.loot ?? []).length || c.lootGiven) return;
  let target;
  if (stashNow()) target = { stash: true };
  else {
    const heroes = game.users.filter((u) => !u.isGM && u.character).map((u) => u.character);
    if (!heroes.length) return ui.notifications.warn(t("Enc.NoHero"));
    const pick = await foundry.applications.api.DialogV2.wait({ window: { title: t("Enc.GiveTitle") }, content: `<p>${t("Enc.GiveWho")}</p>`, rejectClose: false,
      buttons: heroes.map((a, i) => ({ action: a.id, label: a.name, default: i === 0 })) });
    if (!game.actors.get(pick)) return;
    target = { hero: pick };
  }
  const gm = game.users.activeGM;
  if (!gm) return ui.notifications.warn(t("Enc.NeedGM"));
  if (gm.isSelf) return handLoot(page, target, game.user.id);
  game.socket.emit(`module.${ID}`, { type: "loot", page: page.uuid, target });
  ui.notifications.info(t("Enc.LootSent", { gm: esc(gm.name) }));
}

/** 0.13.1: a GM's Give the loot, on the active GM's client (main.js checks the sender is a GM). */
export async function onLoot(msg) {
  if (msg?.type !== "loot" || !game.users.activeGM?.isSelf) return;
  try {
    const page = await foundry.utils.fromUuid(msg.page);
    if (page) await handLoot(page, msg.target ?? {}, msg.user);
  } catch (e) { console.warn(`${ID} | loot`, e); say(msg.user, "error", t("Enc.LootFailed", { why: e?.message ?? e })); }
}

const stashNow = () => {
  const ps = game.modules.get("party-stash");
  const stash = ps?.active ? ps.api?.stash?.() : null, ip = game.itempiles?.API;
  return stash && ip ? { stash, ip } : null;
};
/** A word to whoever pressed: on this screen, or sent to theirs. */
function say(userId, level, text) {
  if (!userId || userId === game.user.id) return ui.notifications[level](text);
  game.socket.emit(`module.${ID}`, { type: "told", user: userId, ok: level === "info", text });
}
const lootQueue = M.oneAtATime();
export const handLoot = (page, target, userId) => lootQueue(() => handNow(page, target, userId));

async function handNow(page, target, userId) {
  const c = cardOf(page), rows = c.loot ?? [];
  if (!rows.length) return;
  if (c.lootGiven) return say(userId, "warn", t("Enc.LootAlready"));
  const items = [];
  let coin = 0;
  for (const r of rows) {
    if (r.coin) { coin += r.coin; continue; }
    const src = r.uuid ? await foundry.utils.fromUuid(r.uuid).catch(() => null) : null;
    const d = src?.documentName === "Item" ? src.toObject() : { name: r.name, type: "loot", img: "icons/svg/item-bag.svg", system: {} };
    delete d._id; if (d.system) d.system.quantity = r.qty || 1; items.push(d);
  }
  const s = target?.stash ? stashNow() : null;
  let to, giveItems, giveCoin;
  if (s) {
    to = t("Enc.ToStashName");
    giveItems = () => s.ip.addItems(s.stash, items);
    giveCoin = () => s.ip.addCurrencies(s.stash, M.formatCp(coin).replace(/ (gp|sp|cp)/g, "$1"));
  } else {
    const hero = game.actors.get(target?.hero);
    if (!hero) return say(userId, "warn", t("Enc.NoHero"));
    to = hero.name;
    giveItems = () => hero.createEmbeddedDocuments("Item", items);
    giveCoin = () => hero.update({ "system.currency": M.addCoins(hero.system.currency, coin) });
  }
  // marked given first, from the card as it is now (the awaits above gave time for another press or an edit)
  const now = cardOf(page);
  if (now.lootGiven) return say(userId, "warn", t("Enc.LootAlready"));
  now.lootGiven = t("Enc.GivenTo", { to, day: new Date().toLocaleDateString(undefined, { day: "numeric", month: "short" }) });
  await page.setFlag(ID, "card", now);
  const unmark = async () => { const back = cardOf(page); back.lootGiven = null; await page.setFlag(ID, "card", back); };
  if (items.length) {
    try { await giveItems(); } catch (e) { await unmark().catch((u) => console.warn(`${ID} | loot unmark`, u)); throw e; }
  }
  if (coin) {
    try { await giveCoin(); } catch (e) {
      if (!items.length) { await unmark().catch((u) => console.warn(`${ID} | loot unmark`, u)); throw e; }
      console.warn(`${ID} | loot coin`, e);
      return say(userId, "error", t("Enc.CoinFailed", { to, coin: M.formatCp(coin) }));
    }
  }
  say(userId, "info", t("Enc.LootWent", { to }));
}
