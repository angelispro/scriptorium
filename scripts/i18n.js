// 0.5.0: every word a player or GM reads comes from lang/en.json. t("Shop.Bought", { what }) reads SCRIPTORIUM.Shop.Bought.
export const t = (key, data) => (data ? game.i18n.format(`SCRIPTORIUM.${key}`, data) : game.i18n.localize(`SCRIPTORIUM.${key}`));
