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
    throw Error("timeout " + fn.toString().slice(0, 40));
  }
  async function run() {
    await until(() => !!get('main[data-catalog="catalog-1"]'));
    await mark("empty-" + innerWidth + "x" + innerHeight);
    await wait(4000);
    await mark("loading");
    get('button[aria-label="Обновить каталог"]').click();
    await until(() => all(".tile").length === 24);
    await Promise.all(
      Array.from(document.images)
        .filter(
          (i) =>
            i.loading !== "lazy" || i.getBoundingClientRect().top < innerHeight,
        )
        .map((i) => i.decode()),
    );
    await mark("first24");
    await wait(5000);
    await mark("scroll");
    let seen = 0;
    while (seen < 400) {
      const tiles = all(".tile");
      for (let i = seen; i < tiles.length; i += 3) {
        tiles[i].scrollIntoView({ block: "center" });
        await wait(85);
      }
      seen = tiles.length;
      if (seen === 400) break;
      get(".empty button").click();
      await until(() => all(".tile").length > seen);
    }
    await until(
      () =>
        all(".tile .cover img").filter(
          (img) => img.complete && img.naturalWidth > 0,
        ).length === 400,
    );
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
        get('[aria-label="Закрыть"]').click();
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
