// 0.10.0, the owner's pick 3A: where this appears. A book button with a count in an actor sheet's title bar lists
// every journal page this user may read that links to the actor (or to the actor its token stands for); each line
// opens the page in the reader. No button when no page names it.
import * as M from "./model.js";
import { mentionRows, themeNow } from "./reader.js";
import { t } from "./i18n.js";

const ID = M.ID;
const esc = (s) => foundry.utils.escapeHTML(String(s ?? ""));

/** The uuids a link to this actor may use: itself, the world actor behind a token, the compendium it came from. */
export function actorKeys(actor) {
  const keys = new Set([actor?.uuid]);
  if (actor?.isToken && actor.baseActor) keys.add(actor.baseActor.uuid);
  const src = actor?._stats?.compendiumSource ?? actor?.flags?.core?.sourceId;
  if (src) keys.add(src);
  keys.delete(undefined); keys.delete(null);
  return [...keys];
}

/** Pages naming the actor, each once, the way the reader's Mentioned on sorts them. */
export function appearsOn(actor) {
  const seen = new Set(), out = [];
  for (const k of actorKeys(actor)) for (const m of M.mentionsOf(mentionRows(), k)) if (!seen.has(m.uuid)) { seen.add(m.uuid); out.push(m); }
  return out.sort((a, b) => String(a.entry).localeCompare(String(b.entry)) || String(a.name).localeCompare(String(b.name)));
}

let slip = null;
function closeSlip() { slip?.remove(); slip = null; document.removeEventListener("pointerdown", outside, true); document.removeEventListener("keydown", onKey, true); }
function outside(ev) { if (slip && !slip.contains(ev.target) && !ev.target.closest?.(".scr-appears")) closeSlip(); }
function onKey(ev) { if (ev.key === "Escape") { ev.stopPropagation(); closeSlip(); } }

function openSlip(btn, actor) {
  if (slip) { const same = slip.dataset.actor === actor.uuid; closeSlip(); if (same) return; }
  const list = appearsOn(actor);
  slip = document.createElement("div");
  slip.className = "scr-ap-slip";
  slip.dataset.actor = actor.uuid;
  slip.innerHTML = `<div class="scr-board scr-ap-in" data-theme="${themeNow()}"><p class="scr-ap-h">${esc(t("Appears.On", { name: actor.name }))}</p><ul>${list.map((m) => `<li><a data-uuid="${esc(m.uuid)}">${esc(m.name)}</a> <small>${esc(m.entry)}</small></li>`).join("")}</ul></div>`;
  document.body.append(slip);
  const r = btn.getBoundingClientRect(), w = slip.offsetWidth;
  slip.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w))}px`;
  slip.style.top = `${r.bottom + 6}px`;
  slip.addEventListener("click", async (ev) => {
    const a = ev.target.closest("a[data-uuid]"); if (!a) return;
    ev.preventDefault(); closeSlip();
    const page = await foundry.utils.fromUuid(a.dataset.uuid);
    if (page?.parent) page.parent.sheet.render(true, { pageId: page.id });
  });
  document.addEventListener("pointerdown", outside, true);
  document.addEventListener("keydown", onKey, true);
}

/** Put the button in an actor sheet's title bar (ApplicationV2 sheets and the older ones). */
export function onRenderActorSheet(app, html) {
  const actor = app?.document ?? app?.actor;
  if (!actor || actor.documentName !== "Actor") return;
  const root = app.element instanceof HTMLElement ? app.element : app.element?.[0] ?? (html instanceof HTMLElement ? html : html?.[0]);
  const header = root?.querySelector?.(".window-header");
  if (!header) return;
  header.querySelector(".scr-appears")?.remove();
  const n = appearsOn(actor).length;
  if (!n) return;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "header-control scr-appears";
  btn.dataset.tooltip = t("Appears.Tip", { name: actor.name, n });
  btn.setAttribute("aria-label", btn.dataset.tooltip);
  btn.innerHTML = `<i class="fa-solid fa-book-open"></i><span>${n}</span>`;
  btn.addEventListener("click", (ev) => { ev.preventDefault(); ev.stopPropagation(); openSlip(btn, actor); });
  const before = header.querySelector('[data-action=toggleControls], [data-action=close], .close');
  if (before) header.insertBefore(btn, before); else header.append(btn);
}
