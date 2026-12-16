// 0.14.0: a card's GM note, dossier link and hidden objectives live in the GM vault (scripts/kit-vault.js), not in the
// page's flags: every flag reaches every player's browser. One vault key holds them all, by page uuid. A GM's screen
// loads it at ready and draws from memory. A page some player owns by name keeps its card whole in the flags, as that
// player reads its GM note. With no vault (a GM without file rights), cards are kept the old way and the GM is told once.
import * as M from "./model.js";
import { t } from "./i18n.js";

const ID = M.ID;
export const VAULT_KEY = `${ID}.gm-notes`;
const vault = () => globalThis.KitVault;
let notes = null; // uuid -> gm part, once loaded on a GM screen
let warned = false;
const queue = M.oneAtATime(); // this screen's vault changes, one after another, so a quick second save keeps the first

const usable = () => !!vault()?.usable?.();
const players = () => (game.users?.contents ?? []).filter((u) => !u.isGM).map((u) => ({ id: u.id, isGM: false }));
const keepsWhole = (page) => M.playerReads(page, players());
const rawCard = (page) => foundry.utils.deepClone(page.getFlag(ID, "card") ?? {});

function warnOnce() {
  if (warned || !game.user?.isGM) return;
  warned = true;
  ui.notifications.warn(t("Vault.Off"), { permanent: true });
}

/** The whole card as this screen may see it: a GM's with the vault's part put back; a player's as the flags hold it. */
export function fullCardOf(page) {
  const c = rawCard(page);
  return game.user?.isGM && notes ? M.mergeCard(c, notes.get(page.uuid)) : c;
}

/** On a GM screen at ready: read the vault into memory. */
export async function loadNotes() {
  if (!game.user?.isGM) return;
  if (!usable()) return;
  try { notes = new Map(Object.entries((await vault().read(VAULT_KEY)) ?? {})); }
  catch (e) { notes = null; console.error(`${ID} | GM vault read`, e); warnOnce(); }
}

/** The vault as stored right now, with one change made to it, written back. */
const writeOne = (uuid, gm) => queue(async () => {
  vault().forget();
  const all = (await vault().read(VAULT_KEY)) ?? {};
  if (gm) all[uuid] = gm; else delete all[uuid];
  await vault().write(VAULT_KEY, all);
  notes = new Map(Object.entries(all));
});

/**
 * Saves a card (the whole card, as fullCardOf gives it). The vault is written first; only then the flags, with the
 * GM-only part taken out. `extra` is more of the page's update (its name). Without the vault, the old way.
 */
export async function saveCard(page, card, extra = {}) {
  if (!game.user?.isGM || !notes || !usable() || keepsWhole(page)) {
    if (game.user?.isGM && !notes && !keepsWhole(page) && M.splitCard(card).gm) warnOnce();
    await page.update({ ...extra, [`flags.${ID}.card`]: card });
    // the flags hold it all now: an old vault entry would only come back over it
    if (notes?.has(page.uuid) && usable()) await writeOne(page.uuid, null).catch((e) => console.error(`${ID} | GM vault`, e));
    return;
  }
  const { open, gm } = M.splitCard(card);
  if (gm || notes.has(page.uuid)) await writeOne(page.uuid, gm);
  await page.update({ ...extra, [`flags.${ID}.card`]: open });
}

/** Every world card page whose flags still hold GM-only data no player needs. */
export function pagesToMove() {
  const out = [];
  for (const j of game.journal ?? []) for (const p of j.pages ?? []) {
    if (!p.getFlag?.(ID, "kind")) continue;
    if (M.splitCard(rawCard(p)).gm && !keepsWhole(p)) out.push(p);
  }
  return out;
}

/**
 * The first GM load (active GM only): GM notes and hidden objectives move from the flags to the vault. The vault is
 * written and read back first; only pages whose part came back whole lose it from their flags. Nothing is lost: a
 * failure leaves the flags as they were.
 */
export async function moveNotes() {
  if (!game.user?.isGM || !game.users.activeGM?.isSelf) return 0;
  const pages = pagesToMove();
  if (!pages.length) return 0;
  if (!usable() || !notes) { warnOnce(); return 0; }
  return queue(() => moveNow(pages));
}
async function moveNow(pages) {
  vault().forget();
  const all = (await vault().read(VAULT_KEY)) ?? {};
  const moves = pages.map((p) => {
    const full = M.mergeCard(rawCard(p), all[p.uuid]);
    const { open, gm } = M.splitCard(full);
    all[p.uuid] = gm;
    return { p, open, gm };
  });
  await vault().write(VAULT_KEY, all);
  vault().forget();
  const back = (await vault().read(VAULT_KEY)) ?? {};
  notes = new Map(Object.entries(back));
  let moved = 0;
  for (const { p, open, gm } of moves) {
    if (JSON.stringify(back[p.uuid]) !== JSON.stringify(gm)) { console.error(`${ID} | GM vault: ${p.uuid} did not come back whole; its card stays in the flags`); continue; }
    await p.update({ [`flags.${ID}.card`]: open });
    moved++;
  }
  if (moved) console.log(`${ID} | moved the GM notes of ${moved} card page(s) into the GM vault`);
  return moved;
}
