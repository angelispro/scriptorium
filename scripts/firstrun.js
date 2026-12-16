// 0.5.1: a new world is asked once, on the active GM's first load, before Scriptorium writes anything: open journals in
// the reader, and make each hero a book. Closing the window is not an answer; it asks again next load. A world that used
// Scriptorium before keeps what it has, with no question (model.firstRun).
import * as M from "./model.js";
import { t } from "./i18n.js";

const ID = M.ID;
const esc = (s) => foundry.utils.escapeHTML(String(s ?? ""));

/** The setting keys this world has stored (read at init, before anything is written). */
export function storedKeys() {
  const world = game.settings.storage?.get?.("world");
  return M.USED_KEYS.filter((k) => !!world?.getSetting?.(`${ID}.${k}`));
}

const choice = (name, yes) => `<div class="form-fields">
  <label class="checkbox"><input type="radio" name="${name}" value="yes" ${yes ? "checked" : ""}> ${t("First.Yes")}</label>
  <label class="checkbox"><input type="radio" name="${name}" value="no" ${yes ? "" : "checked"}> ${t("First.No")}</label></div>`;

/** Ask the GM. Returns { reader, heroes } on Save, or null when the window was closed (nothing is stored then). */
export async function askFirstRun() {
  const folder = game.settings.get(ID, "heroFolder") || "Player's Journal";
  const content = `<p>${t("First.Intro")}</p>
    <div class="form-group stacked"><label>${t("First.Reader")}</label>${choice("reader", true)}<p class="hint">${t("First.ReaderHint")}</p></div>
    <div class="form-group stacked"><label>${t("First.Heroes")}</label>${choice("heroes", true)}<p class="hint">${t("First.HeroesHint", { folder: esc(folder) })}</p></div>
    <p class="hint">${t("First.Later")}</p>`;
  const read = (button) => {
    const f = button?.form?.elements;
    return { reader: f?.reader?.value === "yes", heroes: f?.heroes?.value === "yes" };
  };
  const answer = await foundry.applications.api.DialogV2.wait({
    window: { title: t("First.Title"), icon: "fa-solid fa-book-open" }, position: { width: 480 }, content, rejectClose: false,
    buttons: [{ action: "save", label: t("First.Save"), icon: "fa-solid fa-check", default: true, callback: (_ev, button) => read(button) }],
  });
  return answer && typeof answer === "object" ? answer : null;
}

/** Store the answer. 0.13.1: no reload follows; main.js applies the reader default live (applyTakeOver). */
export async function storeAnswer({ reader, heroes }) {
  await game.settings.set(ID, "takeOver", reader ? "all" : "marked");
  await game.settings.set(ID, "heroBooks", !!heroes);
  await game.settings.set(ID, "makeMissing", !!heroes);
}
