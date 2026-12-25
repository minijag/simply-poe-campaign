import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  renameSync,
} from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { findGameLog, folderLog } from "./find-game.js";
import { Monitor } from "./monitor.js";

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "poe2-locate-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  function file(name, text = "") {
    const path = join(dir, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
    return path;
  }
  return { dir, file };
}

test("saved live log wins without querying Windows", async (t) => {
  const { file } = fixture(t);
  const saved = file("custom/LatestClient.txt");
  assert.equal(
    await findGameLog(saved, () => assert.fail("unnecessary lookup")),
    saved,
  );
});

test("running POE2 wins over Steam, ignoring the original game", async (t) => {
  const { dir, file } = fixture(t);
  file("Path of Exile/logs/LatestClient.txt");
  const live = file("Path of Exile 2/logs/LatestClient.txt");
  file("steamapps/common/Path of Exile 2/logs/LatestClient.txt");
  const running = ["Path of Exile", "Path of Exile 2"].map((name) => ({
    Path: join(dir, name, "PathOfExile_x64.exe"),
  }));
  assert.equal(
    await findGameLog(null, async () => ({ running, steam: [dir] }), {}),
    live,
  );
});

test("Steam library on another path with escaped separators and a custom manifest", async (t) => {
  const { dir, file } = fixture(t);
  const lib = join(dir, "Other games");
  file(
    "steamapps/libraryfolders.vdf",
    '"libraryfolders" { "1" { "path" ' + JSON.stringify(lib) + " } }",
  );
  file(
    "Other games/steamapps/appmanifest_2694490.acf",
    '"installdir" "My POE2"',
  );
  const live = file(
    "Other games/steamapps/common/My POE2/logs/LatestClient.txt",
  );
  assert.equal(
    await findGameLog(null, async () => ({ steam: [dir] }), {}),
    live,
  );
});

test("Epic skips unrelated games and incomplete manifests", async (t) => {
  const { dir, file } = fixture(t);
  const manifests = "Epic/EpicGamesLauncher/Data/Manifests/";
  file(manifests + "bad.item", "{");
  file("other/logs/LatestClient.txt");
  file(
    manifests + "other.item",
    JSON.stringify({
      DisplayName: "Other",
      InstallLocation: join(dir, "other"),
    }),
  );
  const find = () => findGameLog(null, async () => ({}), { ProgramData: dir });
  assert.equal(await find(), null);
  const live = file("EpicPOE/logs/LatestClient.txt");
  file(
    manifests + "game.item",
    JSON.stringify({
      DisplayName: "Path of Exile 2",
      InstallLocation: join(dir, "EpicPOE"),
    }),
  );
  assert.equal(await find(), live);
});

test("manual folder, logs subfolder, archive-only fallback and missing logs", async (t) => {
  const { dir, file } = fixture(t);
  assert.equal(folderLog(dir), null);
  file("logs/Client.txt");
  const expected = join(dir, "logs", "LatestClient.txt");
  assert.equal(folderLog(dir), expected);
  assert.equal(folderLog(join(dir, "logs")), expected);
  assert.equal(
    await findGameLog(null, async () => ({ installed: [dir] }), {}),
    expected,
  );
  const live = file(
    "Grinding Gear Games/Path of Exile 2/logs/LatestClient.txt",
  );
  assert.equal(
    await findGameLog(expected, async () => ({}), { ProgramFiles: dir }),
    live,
  );
});

test("a moved standalone install updates both paths and preserves profiles", async (t) => {
  const { dir, file } = fixture(t);
  const profiles = join(dir, "profiles");
  const m = new Monitor(profiles, "", () => {});
  m.tick();
  assert.ok(m.error);
  m.choose(file("original/logs/LatestClient.txt"));
  m.select("Example");
  m.edit("Example", "1-beira-of-the-rotten-pack", "confirm");
  renameSync(join(dir, "original"), join(dir, "moved"));
  const moved = join(dir, "moved");
  m.choose(
    await findGameLog(m.s.file, async () => ({ installed: [moved] }), {}),
  );
  const reopened = new Monitor(profiles, "", () => {});
  assert.equal(reopened.s.file, join(moved, "logs", "LatestClient.txt"));
  assert.equal(reopened.s.historyFile, join(moved, "logs", "Client.txt"));
  assert.ok(
    reopened.profiles
      .get("Example")
      .confirmed.includes("1-beira-of-the-rotten-pack"),
  );
});
