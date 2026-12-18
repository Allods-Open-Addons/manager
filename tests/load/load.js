(() => {
  const wait = (n) => new Promise((r) => setTimeout(r, n));
  const all = (s) => Array.from(document.querySelectorAll(s));
  const get = (s) => document.querySelector(s);
  const mark = (label) =>
    window.__TAURI_INTERNALS__.invoke("ready", { success: true, label });
  async function until(fn) {
    for (let i = 0; i < 1800; i++) {
      if (fn()) return;
      await wait(40);
    }
    throw Error("timeout " + fn.toString().replace(/\s+/g, " ").slice(0, 75));
  }
  async function run() {
    await until(() => !!get('main[data-catalog="catalog-1"]'));
    for (const type of ["click", "keydown", "wheel", "pointerdown"])
      document.addEventListener(
        type,
        (e) => {
          if (e.isTrusted) {
            e.preventDefault();
            e.stopImmediatePropagation();
          }
        },
        { capture: true, passive: false },
      );
    await mark("empty-" + innerWidth + "x" + innerHeight);
    await wait(4000);
    const loaded = new Set();
    document.addEventListener(
      "load",
      (e) => {
        if (
          e.target instanceof HTMLImageElement &&
          e.target.matches(".tile .cover img") &&
          e.target.naturalWidth
        )
          loaded.add(e.target.src);
      },
      true,
    );
    await mark("loading");
    get(
      'button[aria-label="Refresh catalog"],button[aria-label="Обновить каталог"]',
    ).click();
    await until(
      () =>
        all(".tile").length === 24 &&
        loaded.size > 0 &&
        all(".tile .cover img")
          .filter((i) => i.getBoundingClientRect().top < innerHeight)
          .every((i) => i.naturalWidth > 0),
    );
    if (all(".tile .cover img[src]").length >= 24) throw Error("Eager images");
    await mark("first24");
    await wait(5000);
    await mark("scroll");
    for (let i = 0; i < 400; i++) {
      await until(() => all(".tile").length > i);
      const img = all(".tile .cover img")[i];
      if (
        img.getBoundingClientRect().bottom > innerHeight ||
        img.getBoundingClientRect().top < 0
      ) {
        img.scrollIntoView({ block: "center" });
        await wait(120);
      }
      for (let attempt = 0; !img.naturalWidth; attempt++) {
        if (attempt > 100 || img.classList.contains("failed"))
          throw Error(
            "cover " +
              i +
              " " +
              img.className +
              " y=" +
              img.getBoundingClientRect().top,
          );
        if (attempt % 10 === 0) img.scrollIntoView({ block: "center" });
        await wait(60);
      }
    }
    await until(() => loaded.size === 400);
    if (all(".tile .cover img[src]").length >= 24)
      throw Error("Offscreen images retained");
    await mark("all400");
    await wait(5000);
    for (const round of [1, 2]) {
      await mark("gallery" + round);
      for (let i = 0; i < 20; i++) {
        const tile = all(".tile .cover")[(i * 19 + 7) % 400];
        tile.scrollIntoView({ block: "center" });
        await wait(65);
        tile.click();
        await until(() => all(".film img").length === 3);
        for (const frame of all(".film button[aria-pressed]")) {
          frame.click();
          await wait(65);
          await get("img.hero").decode();
        }
        if (i === 19 && round === 1) {
          await mark("opened");
          await wait(4000);
          await mark("closing");
        }
        get('[aria-label="Close"],[aria-label="Закрыть"]').click();
        await until(() => !get("img.hero"));
        await wait(80);
      }
      await mark("after" + round);
      await wait(5000);
    }
    await mark("minimize");
  }
  run().catch((e) => mark("error-" + String(e).slice(0, 100)));
})();
