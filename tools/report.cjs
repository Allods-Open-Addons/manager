const fs = require("node:fs");
const base = "work/load/";
const lines = (f) =>
  fs
    .readFileSync(base + f, "utf8")
    .trim()
    .split(/\r?\n/);
function read(name) {
  const events = lines(name + ".txt").map((l) => l.split(" "));
  if (events.at(-1)[1] !== "done") throw Error("Incomplete test");
  const samples = lines(name + ".csv")
    .slice(1)
    .map((l) => l.split(",").map(Number));
  const out = {};
  for (let i = 0; i < events.length - 1; i++) {
    const [start, key] = events[i],
      end = +events[i + 1][0];
    const rows = samples.filter((s) => s[0] >= start && s[0] < end);
    if (!rows.length) continue;
    const tail = rows
      .filter((s) => s[0] > end - 1000)
      .map((s) => s[1])
      .sort((a, b) => a - b);
    const peak = Math.max(...rows.map((s) => s[1]));
    out[key.split("-")[0]] = {
      peak: Math.round(peak / 2 ** 20),
      end: Math.round(tail[Math.floor(tail.length / 2)] / 2 ** 20),
      time: ((end - start) / 1000).toFixed(1),
    };
  }
  return out;
}
const runs = ["cached", "full-cache"].map(read);
const titles = {
  empty: "Пустой каталог",
  loading: "Загрузка",
  first24: "Первые 24 карточки",
  scroll: "Прокрутка",
  all400: "Все 400 карточек",
  gallery1: "Галереи · проход 1",
  opened: "Открытая карточка",
  after1: "После закрытия",
  gallery2: "Галереи · проход 2",
  after2: "После закрытия",
  minimized: "Свёрнуто",
  restored: "После восстановления",
};
const max = Math.max(
  ...runs.flatMap((r) => Object.values(r).map((x) => x.peak)),
);
let html = `<!DOCTYPE html><html lang=ru><meta charset=utf-8><title>Manager · 400 аддонов</title><style>body{margin:5vh auto;max-width:960px;background:#19191f;color:#eee;font:16px/1.6 "Segoe UI",sans-serif;padding:1em}p{color:#babac9} table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}td,th{padding:9px;border-bottom:1px solid #41414a;text-align:right}td:first-child,th:first-child{text-align:left}th{color:#dcbaff}i{display:block;background:#b596ff;height:4px}td:nth-child(5) i{background:#44cbcb}</style><h1>Manager · 400 аддонов</h1><p>Память Manager и дочерних процессов WebView2 в МиБ (WorkingSetPrivate). Остаток — медиана за последнюю секунду этапа. Два прохода по 20 карточкам с тремя кадрами в каждой.</p><table><tr><th>Этап</th><th colspan=3>Миниатюры</th><th colspan=3>Оригиналы</th></tr><tr><th></th>${"<th>Пик</th><th>Остаток</th><th>Сек.</th>".repeat(2)}</tr>`;
for (const [key, title] of Object.entries(titles)) {
  html +=
    "<tr><td>" +
    title +
    "</td>" +
    runs
      .map((r) => {
        const x = r[key];
        return `<td>${x.peak}<i style="width:${(100 * x.peak) / max}%"></i></td><td>${x.end}</td><td>${x.time}</td>`;
      })
      .join("") +
    "</tr>";
}
fs.writeFileSync(
  base + "report-cache.html",
  html +
    "</table><p>По одному прогону на локальных данных. Использованы 25 исходных изображений для миниатюр и 5 повторяющихся оригиналов. Сеть и проверка подписей исключены.</p></html>",
);
