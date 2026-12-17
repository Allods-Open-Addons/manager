import type { AddonData } from "./bridge";
const pages = ["Мои аддоны", "Каталог", "Настройки"];
const stamp = (a: AddonData, today = new Date().toISOString().slice(0, 10)) => {
  const recent = (d: string) => {
    const age = (Date.parse(today) - Date.parse(d)) / 86400000;
    return age >= 0 && age < 14;
  };
  if (recent(a.addedAt)) return "Новинка";
  if (recent(a.updatedAt) && a.updatedAt > a.addedAt) return "Обновлено";
  return "";
};
const defaults = {
  query: "",
  author: "",
  selected: [] as string[],
  sort: "downloads",
  any: false,
};
export type FiltersState = typeof defaults;
function filterItems(
  source: AddonData[],
  { query, author, selected, sort, any }: FiltersState,
) {
  const q = query.trim().toLowerCase();
  return source
    .filter(
      (a) =>
        (!author || author === a.author) &&
        (!selected.length ||
          selected[any ? "some" : "every"]((t) => a.tags.includes(t))) &&
        [a.name, a.author, a.desc, ...a.tags]
          .join(" ")
          .toLowerCase()
          .includes(q),
    )
    .sort((a, b) =>
      sort === "downloads"
        ? (b.downloads ?? 0) - (a.downloads ?? 0)
        : sort === "addedAt"
          ? b.addedAt.localeCompare(a.addedAt)
          : b.updatedAt.localeCompare(a.updatedAt),
    );
}
const frames = (a: AddonData) => [
  ...new Set([a.preview, ...a.showreel].filter((x): x is string => !!x)),
];
const fmt = (n: number | null | undefined) =>
  n == null || !Number.isSafeInteger(n) || n < 0
    ? "—"
    : n > 99999
      ? "100к+"
      : String(n);
export { pages, stamp, defaults, filterItems, frames, fmt };
