// 0.5.3: with every journal in the reader, other packages' hooks on Foundry's journal window never fire for journals open
// in the reader (the reader is not that window). At ready the GM's client counts those hooks (Hooks.events) and names the
// packages whose own code names them (their scripts, read once per set of package versions). The GM is told once, in a
// notification, and the list stays under the reader setting. Hooks.on is no longer patched. 0.5.5: modules on the
// leave-alone list are never named, and the notification is one short line that goes by itself.
import * as M from "./model.js";
import { t } from "./i18n.js";

const ID = M.ID;
const MAX_FILES = 400;
const get = (k) => { try { return game.settings.get(ID, k); } catch { return undefined; } };
const put = (k, v) => { try { return Promise.resolve(game.settings.set(ID, k, v)).catch(() => {}); } catch { return Promise.resolve(); } };

/** A file's text; null when it could not be read (a busy server, a dropped connection). 0.5.4: a file that is not there
 *  (404) names nothing, so one module listing a missing file no longer makes every load read everything again. */
export async function fetchText(url) {
  try { const r = await fetch(url); return r.ok ? await r.text() : r.status === 404 ? "" : null; } catch { return null; }
}
const routeOf = (path) => (foundry.utils?.getRoute ? foundry.utils.getRoute(path) : `/${path}`);

/** The hooks other code has on Foundry's journal window right now. */
export const journalHooks = () => M.WATCHED_HOOKS.flatMap((h) => Hooks.events?.[h] ?? []);

/**
 * Which packages' code names a watched hook: each package's listed scripts, then the files they import inside the same
 * package, at most MAX_FILES files in all. read(url) returns the file's text, or null when it could not be read.
 * Returns the package ids; .failed counts the files that could not be read (found live under load: a read that failed was
 * kept as "names nothing" until the next update).
 */
export async function packagesNaming(pkgs, { read = fetchText, base = globalThis.location?.origin ?? "http://localhost" } = {}) {
  const found = [];
  let budget = MAX_FILES, failed = 0;
  for (const pkg of pkgs) {
    if (!pkg?.id || budget <= 0) continue;
    const root = `${pkg.type === "system" ? "systems" : "modules"}/${pkg.id}/`;
    const rootUrl = new URL(routeOf(root), `${base}/`).href;
    const start = [...(pkg.esmodules ?? []), ...(pkg.scripts ?? [])].map((f) => String(f).replace(/^\//, "")).map((f) => new URL(f.startsWith(root) ? routeOf(f) : f, f.startsWith(root) ? `${base}/` : rootUrl).href);
    const seen = new Set(), queue = [...start];
    let hit = false;
    while (queue.length && budget > 0 && !hit) {
      const url = queue.shift();
      if (seen.has(url) || !url.startsWith(rootUrl)) continue;
      seen.add(url); budget--;
      const text = await read(url);
      if (text == null) { failed++; continue; }
      if (M.mentionsHook(text)) { hit = true; break; }
      for (const rel of M.importsOf(text)) queue.push(new URL(rel, url).href);
    }
    if (hit) found.push(pkg.id);
  }
  return Object.assign(found, { failed });
}

/**
 * The GM's note. Returns the list told (or "" when nothing hooks the window, null when it does not apply). The packages
 * are read again only when one is added, removed or updated.
 */
export async function noteHooks({ read } = {}) {
  if (!game.user?.isGM || get("takeOver") === "marked") return null;
  const hooked = journalHooks();
  if (!hooked.length) { if (get("hookNote")) await put("hookNote", ""); return ""; }
  const pkgs = [game.system, ...(game.modules?.filter?.((m) => m.active && m.id !== ID) ?? [])].filter(Boolean);
  const key = pkgs.map((p) => `${p.id}@${p.version ?? ""}`).join(",");
  let scan = get("hookScan");
  if (scan?.key !== key) {
    const ids = await packagesNaming(pkgs, read ? { read } : {});
    scan = { key, ids: [...ids] };
    // kept only when every file was read, so a read that failed is tried again on the next load
    if (!ids.failed) await put("hookScan", scan);
  }
  // 0.5.4: the game system is left out. Its hook styles its own journal window (dnd5e's only acts when the journal uses
  // dnd5e's sheet), which the reader takes the place of anyway, so nothing is lost and a GM need not be told.
  // 0.5.5: nor a module on the leave-alone list. Its own journals stay in Foundry's window, where its hooks work, so telling
  // the GM about it (Raiders Campaign Journals in the owner's kit) only warned about something that does not happen.
  const leave = new Set(String(get("leaveAlone") ?? "").split(/[\s,]+/).filter(Boolean));
  const ids = scan.ids ?? [], mods = ids.filter((id) => id !== game.system?.id && !leave.has(id));
  const titles = mods.map((id) => game.modules.get(id)?.title ?? id);
  if (!titles.length && ids.length) { if (get("hookNote")) await put("hookNote", ""); return ""; }
  const list = titles.length ? titles.join(", ")
    : t("HookNoteMore", { names: [...new Set(hooked.map((h) => h?.fn?.name || "?"))].join(", ") });
  if (list !== get("hookNote")) {
    // 0.5.5: one short line that goes by itself (a click closes it sooner); the how-to stays in Scriptorium's settings
    ui.notifications?.info(t(titles.length > 1 ? "HookNote" : "HookNoteOne", { list }));
    await put("hookNote", list);
  }
  return list;
}

/** The list stays under the reader setting in Scriptorium's settings (GM). */
export function onRenderSettings(app, html) {
  if (!game.user?.isGM || get("takeOver") === "marked") return;
  const list = get("hookNote");
  const root = html instanceof HTMLElement ? html : html?.[0] ?? app?.element;
  const field = root?.querySelector?.(`[name="${ID}.takeOver"]`);
  const group = field?.closest?.(".form-group");
  if (!list || !group || group.querySelector(".scr-hooknote")) return;
  const p = document.createElement("p");
  p.className = "hint scr-hooknote";
  p.textContent = t("HookNoteSetting", { list });
  group.append(p);
}
