import areaLevels from "./area-levels.json" with { type: "json" };
import { _electron as electron } from "playwright";
import {
  mkdtempSync,
  writeFileSync,
  appendFileSync,
  readFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
const dir = mkdtempSync(join(tmpdir(), "atlas-")),
  log = join(dir, "LatestClient.txt");
const record = (s) =>
  "2026/12/19 10:15:32 21 abcd [" +
  (s.startsWith("Generating") ? "DEBUG" : "INFO") +
  " Client 101] " +
  s +
  "\r\n";
const zone = (code, name) =>
  record('Generating level 3 area "' + code + '" with seed 33') +
  record("[LOADING SCREEN] (" + name + ") Duration = 0.32 seconds");
writeFileSync(
  log,
  zone("G1_2", "Clearfell") + record(": TestOne (Warrior) is now level 5"),
);
writeFileSync(join(dir, "Client.txt"), readFileSync(log));
const app = await electron.launch({
  args: ["src"],
  timeout: 12000,
  env: {
    ...process.env,
    EXILE_ATLAS_TEST: "1",
    EXILE_ATLAS_TEMP: dir,
    EXILE_ATLAS_LOG: "",
  },
});
try {
  const w = await app.firstWindow();
  w.setDefaultTimeout(4500);
  w.on("pageerror", console.error);
  await w.waitForSelector("dialog[open] #pickGame");
  await app.evaluate(({ dialog }) => {
    dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] });
  });
  await w.click("#pickGame");
  await w.click("#close");
  await w.click("#settings");
  await app.evaluate(({ dialog }, dir) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] });
  }, dir);
  await w.click("#pickGame");
  await w.waitForSelector("dialog", { state: "hidden" });
  await w.waitForSelector("article");
  await w.click("#settings");
  await w.click("#poeSettings");
  assert.match(await w.innerText("#panel"), /Direct sync needs/);
  assert.equal(await w.locator("#poeLogin").count(), 0);
  await w.click("#close");
  await w.click("#settings");
  assert.doesNotMatch(
    await w.innerText("#panel"),
    /preview alert|system tray/i,
  );
  assert.equal(await w.locator("header #history").count(), 0);
  assert.match(
    await w.innerText("dialog #history"),
    /Scan Full Log for All Characters/,
  );
  await w.click("#history");
  await w.getByText("History analyzed").waitFor();
  await w.waitForSelector("dialog[open] #panel");
  assert.match(await w.innerText("#panel"), /Merged progress for TestOne/);
  await w.click("#close");
  await w.fill("#search", "test");
  await w.click("header #toggle-rewards");
  assert.equal(await w.inputValue("#scope"), "outstanding");
  assert.equal(await w.inputValue("#search"), "");
  assert.equal(await w.locator("article.optional").count(), 0);
  await w.click("#toggle-rewards");
  assert.equal(await w.inputValue("#scope"), "all");
  console.log(await w.innerText("#hero"));
  assert.equal(await w.innerText("#profile"), "TestOne");
  assert.equal(await w.innerText("#xpRange b"), "2–8");
  assert.match(
    await w.innerText("#detail"),
    /Warrior · Level 5 · 0 passive points logged · Clearfell/,
  );
  assert.doesNotMatch(
    await w.innerText("#hero"),
    /monitoring|message|session/i,
  );
  const selector = await w.locator("#profile").boundingBox();
  assert.ok(selector.x < 60 && selector.width >= 300 && selector.height >= 54);
  await w.selectOption("#scope", "all");
  const headers = w.locator(".act-header h3");
  assert.deepEqual(
    await headers.allTextContents(),
    [1, 2, 3, 4, 5, 6].map((n) => "Act " + n),
  );
  const opened = w.locator(".act-header [aria-expanded=true]");
  assert.deepEqual(await opened.allTextContents(), ["Act 1"]);
  await w.click(".act-header [data-act='2']");
  assert.deepEqual(await opened.allTextContents(), ["Act 1", "Act 2"]);
  await w.click(".act-header [data-act='1']");
  assert.deepEqual(await opened.allTextContents(), ["Act 2"]);
  await w.click(".act-header [data-act='2']");
  assert.equal(await w.locator("article:visible").count(), 0);
  await w.click(".act-header [data-act='1']");
  await w.selectOption("#act", "3");
  assert.deepEqual(await opened.allTextContents(), ["Act 3"]);
  assert.deepEqual(await headers.allTextContents(), ["Act 3"]);
  await w.selectOption("#act", "");
  for (const act of [1, 2, 3, 4, 5, 6]) {
    await w.selectOption("#act", String(act));
    const labels = await w
      .locator(".zone-group article:first-child .zone-name")
      .allTextContents();
    assert.doesNotMatch(await w.innerText("#rows"), /\b(?:Lv|Level) \d+/i);
    const levels = labels.map((label) => areaLevels[label]);
    assert.ok(levels.every((n) => n > 0 && n < 100));
    assert.deepEqual(
      levels,
      [...levels].sort((a, b) => a - b),
    );
    if (act === 2) assert.equal(labels[1], "Mawdun Quarry");
  }
  await w.selectOption("#act", "");
  const clearfell = w.locator(".zone-group[aria-label='Clearfell']");
  const current = w.locator(".zone-group[aria-current=location]");
  assert.equal(await current.getAttribute("aria-label"), "Clearfell");
  assert.equal(await w.locator(".zone-group").count(), 89);
  assert.equal(await clearfell.locator("article:visible").count(), 2);
  const backgrounds = (group) =>
    group
      .locator("article")
      .evaluateAll((rows) =>
        rows.map((row) => getComputedStyle(row).backgroundImage),
      );
  const [important, optional] = await backgrounds(clearfell);
  assert.match(important, /linear-gradient/);
  assert.match(optional, /linear-gradient/);
  assert.notEqual(important, optional);
  const border = (group) =>
    group.evaluate((el) => getComputedStyle(el, "::after").borderTopWidth);
  assert.equal(await border(clearfell), "2px");
  assert.deepEqual(
    await clearfell
      .locator("article")
      .evaluateAll((rows) =>
        rows.map((row) => getComputedStyle(row).outlineStyle),
      ),
    ["none", "none"],
  );
  assert.equal(await w.locator(".zone-toggle").count(), 0);
  const rowShadows = await w
    .locator(".zone-group article")
    .evaluateAll((rows) => rows.map((row) => getComputedStyle(row).boxShadow));
  assert.deepEqual(new Set(rowShadows), new Set(["none"]));
  await w.click("[data-id='1-reaching-clearfell'] .row");
  assert.match(await w.innerText(".expanded"), /Miller guards/);
  await w.click("[data-action='undo']");
  await w.waitForSelector("[data-action='restore']");
  await w.click("[data-action='restore']");
  await w.waitForSelector("[data-action='undo']");
  await w.click("[data-id='1-reaching-clearfell'] .row");
  const markers = w.locator("article .marker");
  assert.equal(await markers.count(), 220);
  await markers.evaluateAll((imgs) => Promise.all(imgs.map((i) => i.decode())));
  assert.equal(await w.locator("article.optional").count(), 137);
  assert.equal(
    await w
      .locator("article.optional .row b")
      .first()
      .evaluate((el) => getComputedStyle(el).color),
    "rgb(150, 150, 150)",
  );
  assert.equal(await w.locator("article.important").count(), 83);
  assert.equal(
    await w.locator("article.important[data-id='4-dark-mists-tome']").count(),
    1,
  );
  assert.equal(
    await w.locator("[data-id='1-treacherous-ground'] .priority").count(),
    0,
  );
  assert.equal(
    await w
      .locator("article.important[data-id='1-finding-the-forge'] .priority")
      .innerText(),
    "IMPORTANT · UNLOCK",
  );
  assert.equal(
    await w.locator("article.optional[data-id='1-the-hunt-begins']").count(),
    0,
  );
  await w.fill("#search", "Medium Mana Flask");
  assert.deepEqual(await w.locator("article .row b").allTextContents(), [
    "Witch Hut",
  ]);
  await w.click("article .row");
  assert.match(await w.innerText(".expanded"), /cauldron/);
  await w.fill("#search", "Lapis Amulet");
  assert.deepEqual(await w.locator("article .row b").allTextContents(), [
    "The Prisoner",
  ]);
  await w.fill("#search", "tree of souls");
  assert.deepEqual(await w.locator("article .row b").allTextContents(), [
    "The Tree of Souls",
  ]);
  await w.click("article .row");
  assert.match(await w.innerText(".expanded"), /Secrets in the Dark/);
  await w.fill("#search", "Cracks in the Earth");
  assert.equal(await w.locator("article").count(), 0);
  await w.fill("#search", "Una's Hut");
  assert.equal(await w.locator("article").count(), 1);
  await w.fill("#search", "");
  await w.selectOption("#scope", "unlock");
  assert.equal(await w.locator("article").count(), 17);
  await w.selectOption("#scope", "optional");
  assert.equal(await w.locator("article").count(), 137);
  await w.selectOption("#scope", "story");
  assert.equal(await w.locator("article").count(), 39);
  await w.selectOption("#scope", "permanent");
  assert.equal(await w.locator("article").count(), 29);
  await w.selectOption("#scope", "important");
  assert.equal(await w.locator("article").count(), 83);
  await w
    .locator(".marker")
    .first()
    .evaluate((i) => i.decode());
  await w.selectOption("#scope", "all");
  await w.screenshot({ path: "companion-preview.jpg" });
  const notification = (title) =>
    app.waitForEvent("window", {
      timeout: 5000,
      predicate: async (page) => {
        await page.waitForSelector("strong:not(:empty)", { timeout: 3000 });
        return (await page.innerText("strong")) === title;
      },
    });
  const popup = notification("Beira of the Rotten Pack");
  const tree = notification("The Tree of Souls");
  await w.click(".act-header [data-act='1']");
  assert.equal(await current.isVisible(), false);
  await w.evaluate(() => {
    window.arrivalScrollEnded = new Promise((resolve) =>
      document.addEventListener("scrollend", () => resolve(true), {
        once: true,
      }),
    );
  });
  appendFileSync(log, zone("G1_4", "The Grelwood"));
  const [t, arrivalCard] = await Promise.all([popup, tree]);
  await w.waitForSelector(
    '.zone-group[aria-current=location][aria-label="The Grelwood"]',
  );
  assert.equal(await current.count(), 1);
  assert.deepEqual(await backgrounds(clearfell), ["none", "none"]);
  assert.equal(await border(clearfell), "0px");
  assert.equal(await border(current), "2px");
  const waitForCenteredZone = () =>
    w.waitForFunction(() => {
      const group = document.querySelector(
        '.zone-group[aria-current="location"]',
      );
      if (!group || group.hidden) return false;
      const rect = group.getBoundingClientRect();
      return Math.abs(rect.top + rect.height / 2 - innerHeight / 2) < 2;
    });
  await waitForCenteredZone();
  await w.waitForFunction(() => window.arrivalScrollEnded);
  // Scroll away without relying on wheel delivery to a background test window.
  await w.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await w.waitForFunction(() => window.scrollY < 2);
  appendFileSync(log, record(": TestOne (Warrior) is now level 6"));
  await w.getByText("Warrior · Level 6", { exact: false }).waitFor();
  assert.equal(await w.innerText("#xpRange b"), "3–9");
  assert.ok(await w.evaluate(() => window.scrollY < 2));
  for (const [page, stripe] of [
    [t, "rgb(170, 170, 170)"],
    [arrivalCard, "rgb(255, 157, 80)"],
  ]) {
    const toast = page.locator(".toast");
    await toast.evaluate((el) =>
      Promise.all(el.getAnimations().map((a) => a.finished)),
    );
    assert.deepEqual(
      await toast.evaluate((el) => {
        const css = getComputedStyle(el);
        return [css.borderLeftColor, css.animationName, css.opacity];
      }),
      [stripe, "slide-in", "1"],
    );
  }
  await arrivalCard.screenshot({ path: "companion-arrival.png" });
  assert.match(await arrivalCard.innerText("body"), /The Grelwood/);
  assert.doesNotMatch(await arrivalCard.innerText("body"), /Witch Hut|Beira/);
  assert.doesNotMatch(await t.innerText("body"), /Tree of Souls/);
  await t.locator("#marker").evaluate((i) => i.decode());
  assert.match(
    await t.locator("#marker").getAttribute("src"),
    /WorldMapContentBossUpgrade.webp/,
  );
  await t.screenshot({ path: "companion-alert.jpg" });
  await t.click("#open");
  await w.click("[data-id='1-beira-of-the-rotten-pack'] .row");
  await w.click("[data-action=confirm]");
  await w.waitForSelector(".empty");
  appendFileSync(
    log,
    record("Connected to xyz.login.pathofexile2.com in 9ms.") +
      zone("G1_2", "Clearfell"),
  );
  await w.waitForSelector("[data-do=profile]");
  await w.click("#profile");
  await w.fill("#name", "TestTwo");
  await w.click("form button");
  await w.waitForSelector("[data-id='1-beira-of-the-rotten-pack'] .s4");
  assert.equal(await w.locator("article .s2").count(), 0);
  appendFileSync(log, record("Beira of the Rotten Pack: Invader!"));
  await w.waitForSelector("[data-id='1-beira-of-the-rotten-pack'] .s2");
  assert.equal(await w.locator("article .s2").count(), 1);
  await w.selectOption("#scope", "checks");
  assert.deepEqual(await w.locator("article .row b").allTextContents(), [
    "Beira of the Rotten Pack",
  ]);
  await w.selectOption("#scope", "all");
  assert.match(await w.innerText("#hero"), /TestTwo/);
  await w.click("#profile");
  await w.click(".choice");
  await w.waitForSelector("article .s0");
  appendFileSync(
    log,
    record("Connected to xyz.login.example in 10ms.") +
      zone("G1_town", "Clearfell Encampment") +
      record(": TestTwo (Witch) is now level 9"),
  );
  await w.locator("#detail").filter({ hasText: "Witch · Level 9" }).waitFor();
  assert.equal(await w.innerText("#xpRange b"), "6–12");
  assert.match(await w.innerText("#hero"), /TestTwo/);
  const arrival = notification("Rathbreaker");
  appendFileSync(log, zone("G2_1", "Vastiri Outskirts"));
  await w.waitForSelector(".act-header [data-act='2'][aria-expanded=true]");
  assert.deepEqual(await opened.allTextContents(), ["Act 2"]);
  const reminder = await arrival;
  await reminder.waitForSelector("#open strong");
  assert.match(await reminder.innerText("#open"), /Rathbreaker/);
  await Promise.all([reminder.waitForEvent("close"), reminder.click("#open")]);
  await w.waitForFunction(
    () => document.querySelector("#search").value === "Vastiri Outskirts",
  );
  assert.deepEqual(await w.locator("article .row b").allTextContents(), [
    "Rathbreaker",
  ]);
  const sisters = notification("Sisters of Garukhan");
  const torGul = notification("Tor Gul, the Defiler");
  const warning = notification("Underleveled · Reduced XP");
  appendFileSync(
    log,
    zone("G2_9_2", "The Spires of Deshar").replace("level 3", "level 30"),
  );
  const [upper, lower, red] = await Promise.all([sisters, torGul, warning]);
  await waitForCenteredZone();
  const bounds = (page) =>
    page.evaluate(() => ({ x: screenX, y: screenY, height: outerHeight }));
  const a = await bounds(upper),
    b = await bounds(lower);
  const xpBounds = await bounds(red);
  assert.ok(xpBounds.y + xpBounds.height < a.y);
  assert.match(await red.innerText("#open"), /Your level 9.*Zone level 30/);
  assert.match(await red.innerText("#open"), /6–12/);
  assert.equal(
    await red
      .locator(".xp-warning")
      .evaluate((el) => getComputedStyle(el).borderLeftColor),
    "rgb(255, 80, 91)",
  );
  await red
    .locator(".xp-warning")
    .evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  await red.screenshot({ path: "xp-warning.png" });
  assert.equal(a.x, b.x);
  assert.ok(a.y + a.height < b.y);
  const display = await app.evaluate(
    ({ screen }) => screen.getPrimaryDisplay().bounds,
  );
  console.log("Toast placement", display, b);
  assert.equal(b.y + b.height, display.y + Math.round(display.height * 0.735));
  for (const page of [upper, lower]) {
    await page
      .locator(".toast")
      .evaluate((el) =>
        Promise.all(el.getAnimations().map((animation) => animation.finished)),
      );
    assert.equal(await page.locator("strong").count(), 1);
    assert.ok(
      await page.evaluate(() => document.body.scrollHeight <= innerHeight),
    );
    await page.locator("#marker").evaluate((i) => i.decode());
  }
  await upper.screenshot({ path: "spires-sisters.png" });
  await lower.screenshot({ path: "spires-tor-gul.png" });
  await lower.click("#close");
  await lower.waitForFunction(
    () =>
      getComputedStyle(document.querySelector(".toast")).animationName ===
      "slide-away",
  );
  await upper.waitForFunction((y) => screenY === y, b.y, { timeout: 2000 });
  assert.ok(await upper.isVisible("#open"));
  await upper.click("#open");
  await w.waitForFunction(
    () => document.querySelector("#search").value === "The Spires of Deshar",
  );
  await w.click("#sound");
  await w.waitForSelector("#sound:not(.gold)");
  appendFileSync(log, zone("G_Endgame_Town", "The Ziggurat Refuge"));
  await w.waitForSelector("#campaign:visible");
  assert.match(await w.innerText("#finish"), /2026-12-19 · Level 9/);
  assert.equal(await w.inputValue("#scope"), "outstanding");
  assert.equal(
    await w.locator("article.optional, article .s0, article .s1").count(),
    0,
  );
  const pickup = w.locator("[data-id='1-beira-of-the-rotten-pack']");
  await w.screenshot({ path: "campaign-checklist.png" });
  await pickup.locator(".row").click();
  await pickup.locator("[data-action=confirm]").click();
  await pickup.waitFor({ state: "detached" });
  await w.click("#toggle-rewards");
  assert.equal(await w.locator("article").count(), 220);
  await w.click("#toggle-rewards");
  assert.equal(await pickup.count(), 0);
  const exportFile = join(dir, "character.json");
  writeFileSync(
    exportFile,
    JSON.stringify({
      character: {
        name: "TestTwo",
        id: "a".repeat(64),
        level: 9,
        passives: { hashes: [22820] },
      },
    }),
  );
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [file],
    });
  }, exportFile);
  await w.click("#sync");
  await w.waitForSelector("#profileUrl");
  assert.equal(await w.isVisible("#ninjaAccount"), true);
  assert.match(await w.innerText("#ninjaGuide"), /\/character\/TestTwo/);
  await app.evaluate(({ shell }) => {
    shell.openExternal = async (url) => {
      globalThis.openedAccount = url;
    };
  });
  await w.click("#ninjaAccount");
  assert.equal(
    await app.evaluate(() => globalThis.openedAccount),
    "https://poe.ninja/account",
  );
  await w.locator("dialog").screenshot({ path: "sync-setup.png" });
  await w.fill(
    "#profileUrl",
    "https://poe.ninja/poe2/profile/account-1234/league/character/TestOne",
  );
  await w.click("#connect");
  await w.getByText(/different character/).waitFor();

  await w.click("details:has(#importCharacter) summary");
  await w.click("#importCharacter");
  await w.getByText("Character synced").waitFor();
  assert.match(await w.innerText("#panel"), /3 newly verified/);
  await w.click("#close");
  assert.equal(await w.locator("[data-id='2-ancient-vows']").count(), 0);
  await w.click("#syncStatus");
  assert.match(await w.innerText("#panel"), /Medallion/);
  await w.click("#close");
  const exited = app.waitForEvent("close", { timeout: 4000 });
  await app
    .evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()
        .find((win) => win.getTitle() === "Simply Poe2 Campaign")
        .close();
    })
    .catch((error) => {
      if (!w.isClosed()) throw error;
    });
  await exited;
  console.log("Desktop flow and exit on close passed");
} finally {
  await app.evaluate(({ app }) => app.quit()).catch(() => {});
  await app.close().catch(() => {});
}
