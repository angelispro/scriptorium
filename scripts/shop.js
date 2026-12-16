// 0.2.0, the owner's pick 1 (buy on the line): a shop page sells. Buy opens a slip under the line (how many, the cost,
// whose purse); Buy it pays from the hero's purse with change, puts the thing on their sheet and counts the stock down.
// No GM step for the human GM, but the purchase itself runs on the active GM's client, one at a time, so a player never
// writes the shop page and two players cannot both buy the last one.
import * as M from "./model.js";
import { kindOf, cardOf } from "./cards.js";
import { t } from "./i18n.js";

const ID = M.ID;
const esc = (s) => foundry.utils.escapeHTML(String(s ?? ""));

/** Who may buy: a player's own characters; the GM, every hero at the table (and a selected token's actor). */
export function buyers() {
  const own = game.actors.filter((a) => a.type === "character" && a.isOwner && (!game.user.isGM || game.users.some((u) => !u.isGM && u.character === a)));
  const sel = game.user.isGM ? canvas?.tokens?.controlled?.map((t) => t.actor).filter((a) => a && !own.includes(a)) ?? [] : [];
  const mine = game.user.character && own.includes(game.user.character) ? [game.user.character, ...own.filter((a) => a !== game.user.character)] : own;
  return [...mine, ...sel];
}

const PHYSICAL = new Set(["weapon", "equipment", "consumable", "tool", "loot", "container", "backpack"]);
const itemData = (src) => { const data = src.toObject(); delete data._id; data._stats = { compendiumSource: src.uuid }; return data; };

/** 0.5.3: an item of this name: the world's own first, then the game system's packs (its current rules first), then others. */
export async function itemByName(name) {
  const physical = (e) => !e?.type || PHYSICAL.has(e.type);
  let src = M.pickByName((game.items?.contents ?? []).filter(physical), name);
  if (!src) {
    let modern = true; try { modern = game.settings.get("dnd5e", "rulesVersion") !== "legacy"; } catch { /* another system */ }
    const packs = M.packOrder((game.packs?.contents ?? []).filter((p) => p.documentName === "Item"), { system: game.system?.id, modern });
    for (const pack of packs) {
      const index = await Promise.resolve(pack.getIndex()).catch(() => null);
      const hit = M.pickByName([...(index ?? [])].filter(physical), name);
      if (hit) { src = await Promise.resolve(pack.getDocument(hit._id)).catch(() => null); if (src) break; }
    }
  }
  return src?.documentName === "Item" ? itemData(src) : null;
}

/** Ask for a purchase: the active GM's client does it. */
export async function requestBuy({ page, index, qty, actor }) {
  const row = cardOf(page).stock?.[index];
  if (!row || !actor) return;
  const msg = { type: "buy", page: page.uuid, index, name: row.name, qty, actor: actor.id, user: game.user.id };
  if (game.users.activeGM?.isSelf) return doBuy(msg);
  if (!game.users.activeGM) return ui.notifications.warn(t("Shop.NeedGM"));
  game.socket.emit(`module.${ID}`, msg);
}

export const tell = (userId, ok, text) => {
  if (userId === game.user.id) return ok ? ui.notifications.info(text) : ui.notifications.warn(text);
  game.socket.emit(`module.${ID}`, { type: "told", user: userId, ok, text });
};
export function onTold(msg) { if (msg?.type === "told" && msg.user === game.user.id) (msg.ok ? ui.notifications.info : ui.notifications.warn).call(ui.notifications, msg.text); }

/** 0.13.1: the shop's card read now, and the bought line in it (at its index, or moved, by its name); null when gone. */
function rowNow(page, msg) {
  const card = cardOf(page), stock = card.stock ?? [];
  const index = stock[msg.index]?.name === msg.name ? msg.index : stock.findIndex((r) => r?.name === msg.name);
  return index >= 0 ? { card, index, row: stock[index] } : null;
}

/** The purchase itself, on the active GM's client: every check again, then coin, thing, stock, a line in chat. */
// 0.4.0: purchases run one at a time. Each one awaits the hero's purse before it writes the stock, so two arriving
// together both passed the stock check and both bought the last one.
const queue = M.oneAtATime();
// 0.5.0: anything that goes wrong is told to the buyer in plain words, never only in the GM's console.
export function doBuy(msg) {
  return queue(() => buyNow(msg).catch((e) => {
    console.warn(`${ID} | buy`, e);
    if (game.users.get(msg?.user)) tell(msg.user, false, t("Shop.Failed"));
  }));
}

/** 0.5.2: some player could have rewritten this page's prices: they own it. */
export const playerOwned = (page) => game.users.some((u) => !u.isGM && page.testUserPermission(u, "OWNER"));

async function buyNow(msg) {
  if (msg?.type !== "buy" || !game.users.activeGM?.isSelf) return;
  const user = game.users.get(msg.user), actor = game.actors.get(msg.actor), page = await foundry.utils.fromUuid(msg.page);
  if (!user) return;
  if (!actor || !page || kindOf(page) !== "place") return tell(user.id, false, t("Shop.Gone"));
  if (!actor.testUserPermission(user, "OWNER") || !page.testUserPermission(user, "OBSERVER")) return tell(user.id, false, t("Shop.NotYours"));
  // 0.5.2: the prices and stock are the page's flags, which any owner of the page can rewrite from the console. A shop
  // page a player owns (by name or by default) does not sell until the GM makes it read-only for players again.
  if (playerOwned(page)) {
    if (user.id !== game.user.id) ui.notifications.warn(t("Shop.PlayerOwnedGM", { name: page.name }));
    return tell(user.id, false, t(user.isGM ? "Shop.PlayerOwnedGM" : "Shop.PlayerOwned", { name: page.name }));
  }
  const card = cardOf(page), row = card.stock?.[msg.index], qty = Math.max(1, Math.floor(Number(msg.qty) || 1));
  if (!row || row.name !== msg.name) return tell(user.id, false, t("Shop.Changed"));
  if (M.stockLeft(row.qty) < qty) return tell(user.id, false, t("Shop.OnlyLeft", { n: M.stockLeft(row.qty) }));
  const each = M.priceCp(row.price);
  if (each == null) return tell(user.id, false, t("Shop.NoPrice"));
  const cost = each * qty, purse = M.payFrom(actor.system.currency, cost);
  if (!purse) return tell(user.id, false, t("Shop.Short", { who: actor.name, has: M.formatCp(M.purseCp(actor.system.currency)), cost: M.formatCp(cost) }));
  const { uuid, name } = M.linkOf(row.name);
  let data = null;
  if (uuid) { const src = await foundry.utils.fromUuid(uuid).catch(() => null); if (src?.documentName === "Item") data = itemData(src); }
  // 0.5.3: a line without a link is the real thing when the world or the game system has it by that name (Rope is gear
  // with its weight); otherwise a plain thing that keeps the price paid
  if (!uuid) data = await itemByName(name).catch(() => null);
  data ??= { name, type: "loot", img: "icons/svg/item-bag.svg", system: { price: M.priceField(each) } };
  // 0.13.1: the awaits above give the GM time to edit the shop. Read the card again: the line must still be there with
  // enough left, or nothing is sold.
  const now = rowNow(page, msg);
  if (!now) return tell(user.id, false, t("Shop.Changed"));
  if (M.stockLeft(now.row.qty) < qty) return tell(user.id, false, t("Shop.OnlyLeft", { n: M.stockLeft(now.row.qty) }));
  // the same thing already carried stacks; otherwise a new one with the count
  const same = actor.items.find((i) => i.name === data.name && i.type === data.type && "quantity" in (i.system ?? {}));
  // 0.5.0: the purse and the thing go together. If the thing cannot be given, the coin goes back to the purse.
  const before = foundry.utils.deepClone(actor.system.currency);
  await M.bothOrNeither(() => actor.update({ "system.currency": purse }),
    () => (same ? same.update({ "system.quantity": (Number(same.system.quantity) || 0) + qty }) : actor.createEmbeddedDocuments("Item", [data.system ? { ...data, system: { ...data.system, quantity: qty } } : data])),
    () => actor.update({ "system.currency": before }));
  // 0.5.4: the coin and the thing have moved; if the stock cannot be counted down, the GM is told on screen to fix it
  // 0.13.1: counted down on the card as it is now, that one line only, so a GM edit made during the purchase stays
  try {
    const after = rowNow(page, msg);
    if (after) { after.card.stock[after.index] = M.stockAfter(after.row, qty); await page.setFlag(ID, "card", after.card); }
  } catch (e) { console.warn(`${ID} | the shop's stock was not counted down`, e); ui.notifications?.warn(t("Shop.StockNotCounted", { what: name, where: page.name })); }
  const many = qty > 1 ? `${qty} × ` : "";
  const line = `<p>${t("Shop.ChatBought", { who: `<b>${esc(actor.name)}</b>`, what: `${many}<b>${esc(name)}</b>`, where: esc(page.name), cost: M.formatCp(cost) })}</p>`;
  const left = `<p class="scr-chat-dim">${t("Shop.ChatLeft", { who: esc(actor.name), left: M.formatCp(M.purseCp(purse)) })}</p>`;
  await ChatMessage.create({ content: `<div class="scr-chat">${line}${left}</div>`, speaker: { alias: page.name }, whisper: [user.id, ...game.users.filter((u) => u.isGM).map((u) => u.id)] });
  tell(user.id, true, t("Shop.Bought", { what: `${many}${name}` }));
}
