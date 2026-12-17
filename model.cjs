const pages = ["Мои аддоны", "Каталог", "Журнал", "Настройки"];
const stamp = (a, today = new Date().toISOString().slice(0, 10)) => {
  const recent = (d) => {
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
  selected: [],
  sort: "downloads",
  any: false,
};
function filterItems(source, { query, author, selected, sort, any }) {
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
        ? b.downloads - a.downloads
        : b[sort].localeCompare(a[sort]),
    );
}
const frames = (a) => [...new Set([a.preview, ...a.showreel].filter(Boolean))];
const fmt = (n) =>
  !Number.isSafeInteger(n) || n < 0 ? "—" : n > 99999 ? "100к+" : String(n);
module.exports = { pages, stamp, defaults, filterItems, frames, fmt };
