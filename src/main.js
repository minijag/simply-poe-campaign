import {
  app,
  BrowserWindow,
  ipcMain,
  nativeImage,
  dialog,
  shell,
  screen,
} from "electron";
import { dataRoot } from "./data-root.js";
import { findGameLog, folderLog } from "./find-game.js";
import { join, dirname } from "node:path";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { callback, createPoeClient, registration } from "./poe-oauth.js";
import { fetchBuild } from "./character-sync.js";
import { fileURLToPath } from "node:url";
import { Monitor, evaluateObjective, zoneObjectives } from "./monitor.js";
const here = dirname(fileURLToPath(import.meta.url));
const dev = !app.isPackaged || process.defaultApp;
const test = process.env.EXILE_ATLAS_TEST === "1" && dev;
const root = test
  ? process.env.EXILE_ATLAS_TEMP
  : dataRoot(app.getPath("appData"));
app.setPath("userData", join(root, "window"));
app.setName("Simply Poe2 Campaign");
app.setAppUserModelId("SimplyPoeCampaign.Companion");
let win, monitor, interval;
async function chooseFolder() {
  while (!win.isDestroyed()) {
    const selection = await dialog.showOpenDialog(win, {
      title: "Choose the Path of Exile 2 installation or logs folder",
      properties: ["openDirectory"],
    });
    if (selection.canceled) return;
    const file = folderLog(selection.filePaths[0]);
    if (file) {
      monitor.choose(file);
      return;
    }
    const { response } = await dialog.showMessageBox(win, {
      message: "No game logs found in that folder",
      detail:
        "Start Path of Exile 2 once to create its logs. Then choose the game folder or the logs folder containing LatestClient.txt or Client.txt.",
      buttons: ["Choose another folder", "Cancel"],
      cancelId: 1,
    });
    if (response !== 0) return;
  }
}
let syncController;
const configFile = join(root, "oauth.json");
let poeClient = createPoeClient();
function readRegistration() {
  try {
    return registration(JSON.parse(readFileSync(configFile, "utf8")));
  } catch {
    return null;
  }
}
async function sync(name, source, input) {
  if (syncController) throw Error("A sync is already running.");
  if (!name || name !== monitor.s.active || monitor.s.guess)
    throw Error("Choose your character before syncing.");
  const controller = (syncController = new AbortController());
  try {
    let character, url;
    if (source === "ggg") {
      const config = readRegistration();
      if (!config)
        throw Error("GGG registration is required before signing in.");
      character = await poeClient(
        name,
        config,
        (url) => shell.openExternal(url),
        controller.signal,
      );
    } else if (source === "file") {
      const selection = await dialog.showOpenDialog(win, {
        title: "Import PoE2 character JSON",
        properties: ["openFile"],
        filters: [{ name: "Character JSON", extensions: ["json"] }],
      });
      if (selection.canceled) return { cancelled: true };
      const file = selection.filePaths[0];
      if (statSync(file).size > 8 * 1024 * 1024)
        throw Error("File exceeds 8 MB.");
      try {
        character = JSON.parse(
          readFileSync(file, "utf8").replace(/^\uFEFF/, ""),
        );
      } catch {
        throw Error("Could not read the character JSON.");
      }
    } else {
      ({ character, url } = await fetchBuild(
        input,
        monitor.profiles.get(name),
        controller.signal,
      ));
    }
    if (controller.signal.aborted) return { cancelled: true };
    const report = monitor.syncCharacter(
      name,
      character,
      source === "ggg"
        ? "Path of Exile API"
        : source === "file"
          ? "Character JSON"
          : "poe.ninja",
      url,
    );
    emit();
    return { report };
  } finally {
    syncController = null;
  }
}
let cards = [];
const exiting = new Set();
function show(review = false) {
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  if (review) win.webContents.send("review", review === true ? "" : review);
}
const width = 392,
  height = 152,
  gap = 10,
  margin = 18;
function arrangeCards() {
  if (app.quitting || exiting.size) return;
  const { bounds: display, workArea: bounds } = screen.getPrimaryDisplay();
  // The controller HUD's mana label starts about 76% down the display.
  const bottom = Math.min(
    bounds.y + bounds.height - margin,
    Math.max(
      bounds.y + margin + height,
      display.y + Math.round(display.height * 0.735),
    ),
  );
  const capacity = Math.max(
    1,
    Math.floor((bottom - bounds.y - margin + gap) / (height + gap)),
  );
  const visible = cards.slice(0, capacity);
  visible.forEach((card, i) => {
    const x = bounds.x + bounds.width - width - margin;
    const y = bottom - height - (visible.length - i - 1) * (height + gap);
    if (card.win) {
      card.win.setPosition(x, y);
      return;
    }
    const t = (card.win = new BrowserWindow({
      width,
      height,
      x,
      y,
      frame: false,
      resizable: false,
      focusable: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      show: false,
      transparent: true,
      backgroundColor: "#00000000",
      webPreferences: { preload: join(here, "bridge.cjs"), sandbox: true },
    }));
    t.setAlwaysOnTop(true, "screen-saver");
    t.once("closed", () => {
      clearTimeout(card.timer);
      exiting.delete(card);
      cards = cards.filter((c) => c !== card);
      arrangeCards();
    });
    t.webContents.once("did-finish-load", () => {
      if (t.isDestroyed()) return;
      t.webContents.send("toast", card.data);
      t.showInactive();
      card.timer = setTimeout(() => removeCards((c) => c === card), 15000);
    });
    t.loadFile(join(here, "toast.html"));
  });
}
function removeCards(matches) {
  const removed = cards.filter(matches);
  if (!removed.length) return;
  cards = cards.filter((c) => !removed.includes(c));
  for (const card of removed) {
    const t = card.win;
    if (!t || t.isDestroyed()) continue;
    clearTimeout(card.timer);
    exiting.add(card);
    if (!t.isVisible()) {
      t.destroy();
      continue;
    }
    t.setIgnoreMouseEvents(true);
    t.webContents.send("leave");
    // A stalled renderer must not hold up the next stack.
    card.timer = setTimeout(() => {
      if (!t.isDestroyed()) t.destroy();
    }, 650);
  }
  arrangeCards();
}
function toast({
  prompt,
  name,
  provisional,
  xp,
  entered,
  arrival = [],
  rows = [],
}) {
  // A level-up warning can arrive while quest cards are still on screen.
  if (entered || prompt || !xp) removeCards(() => true);
  else removeCards((c) => c.data.xp || c.data.name !== name);
  const entries = arrival.map((q) => ({ q, here: true }));
  const missed = rows.map((q) => ({ q, here: false }));
  const stack = prompt ? [{}] : [...entries, ...missed];
  if (xp) stack.unshift({ xp });
  cards.push(
    ...stack.map((item) => ({
      data: { ...item, prompt, name, provisional },
    })),
  );
  arrangeCards();
}
function emit() {
  if (!monitor.changed) return;
  monitor.changed = false;
  if (cards.length) {
    const p = monitor.displayed;
    const pending = p ? zoneObjectives(p) : [];
    removeCards(({ data }) => {
      if (!monitor.s.enabled) return true;
      if (data.prompt) return !!p;
      if (!p || p.name !== data.name) return true;
      if (data.xp) {
        const current = monitor.currentXpWarning;
        return (
          !current ||
          current.zone !== data.xp.zone ||
          current.level !== data.xp.level ||
          current.areaLevel !== data.xp.areaLevel
        );
      }
      const q = data.q;
      if (data.here) return !pending.includes(q);
      return (
        p.zone === q.zone ||
        p.dismissed.includes(q.id) ||
        !evaluateObjective(p, q).review
      );
    });
  }
  win.webContents.send("update", monitor.snapshot());
}
const quitRequested = process.argv.includes("--quit");
if (!app.requestSingleInstanceLock({ quitRequested }) || quitRequested)
  app.quit();
else {
  app.on("second-instance", (_event, _argv, _cwd, request) => {
    if (request?.quitRequested) return app.quit();
    if (win) show();
  });
  app.whenReady().then(async () => {
    const icon = nativeImage.createFromPath(join(here, "icon.png"));
    monitor = new Monitor(
      join(root, "profiles"),
      test ? process.env.EXILE_ATLAS_LOG : "",
      toast,
    );
    const detected = test ? monitor.s.file : await findGameLog(monitor.s.file);
    monitor.needsLocation = !detected;
    if (app.quitting) return;
    if (detected && detected !== monitor.s.file) monitor.choose(detected);
    else monitor.tick();
    win = new BrowserWindow({
      width: 1100,
      height: 828,
      minWidth: 760,
      minHeight: 560,
      backgroundColor: "#101216",
      title: "Simply Poe2 Campaign",
      icon,
      show: false,
      webPreferences: { preload: join(here, "bridge.cjs"), sandbox: true },
    });
    win.removeMenu();
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (e) => e.preventDefault());
    win.once("closed", () => {
      if (!app.quitting) app.quit();
    });
    app.on("before-quit", () => {
      syncController?.abort();
      app.quitting = true;
      clearInterval(interval);
    });
    ipcMain.handle("command", async (e, cmd, ...args) => {
      const card = cards.find((c) => c.win?.webContents === e.sender);
      if (card) {
        if (cmd === "open")
          show(card.data.xp ? false : card.data.here ? card.data.q.zone : true);
        removeCards((c) => c === card);
        return;
      }
      if (e.sender !== win.webContents) return;
      try {
        switch (cmd) {
          case "poeInfo":
            return { callback, configured: !!readRegistration() };
          case "poeConfigure":
            if (syncController)
              throw Error("Wait for the current sync to finish.");
            writeFileSync(
              configFile,
              JSON.stringify(registration(args[0]), null, 2),
            );
            poeClient = createPoeClient();
            return { configured: true };
          case "ninjaAccount":
            await shell.openExternal("https://poe.ninja/account");
            return { opened: true };
          case "sync":
            return await sync(...args);
          case "cancelSync":
            syncController?.abort();
            return;
          case "history":
            await monitor.analyzeHistory();
            break;
          case "assign":
            monitor.assign(...args);
            break;
          case "select":
            monitor.select(args[0]);
            break;
          case "edit":
            monitor.edit(...args);
            break;
          case "toggle":
            monitor.s.enabled = !monitor.s.enabled;
            monitor.save();
            break;
          case "folder":
            await shell.openPath(monitor.dir);
            break;
          case "chooseFolder":
            await chooseFolder();
            break;
          case "quit":
            app.quit();
            return;
          case "choose": {
            const r = await dialog.showOpenDialog(win, {
              title: "Choose LatestClient.txt or Client.txt",
              properties: ["openFile"],
              filters: [{ name: "Game log", extensions: ["txt"] }],
            });
            if (!r.canceled) monitor.choose(r.filePaths[0]);
            break;
          }
        }
        emit();
        return monitor.snapshot();
      } catch (err) {
        return { problem: err.message };
      }
    });
    win.once("ready-to-show", () => win.show());
    win.loadFile(join(here, "index.html"));
    let failures = 0;
    interval = setInterval(async () => {
      monitor.tick();
      emit();
      // Allow brief log rotations. Search once per outage, never every tick.
      if (!monitor.error) failures = 0;
      else if (
        !test &&
        !monitor.scanning &&
        !monitor.needsLocation &&
        ++failures === 5
      ) {
        const previous = monitor.s.file;
        const found = await findGameLog(previous);
        if (
          win.isDestroyed() ||
          monitor.scanning ||
          previous !== monitor.s.file ||
          !monitor.error
        )
          return;
        if (!found) {
          monitor.needsLocation = true;
          monitor.changed = true;
        } else if (found !== previous) monitor.choose(found);
        emit();
      }
    }, 1000);
  });
}
