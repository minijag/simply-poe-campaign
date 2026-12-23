import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Monitor, bootstrap, xpWarning } from "./monitor.js";
const rec = (s) =>
  "2026/12/19 10:15:32 21 abcd [" +
  (s.startsWith("Generating") ? "DEBUG" : "INFO") +
  " Client 101] " +
  s +
  "\r\n";
const zone = (code, name) =>
  rec('Generating level 3 area "' + code + '" with seed 33') +
  rec("[LOADING SCREEN] (" + name + ") Duration = 0.32 seconds");
const start =
  zone("G1_2", "Clearfell") + rec(": First (Warrior) is now level 5");
const next = zone("G1_4", "The Grelwood");
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "atlas-monitor-")),
    file = join(dir, "LatestClient.txt"),
    events = [];
  writeFileSync(file, start);
  const open = () => {
    const m = new Monitor(dir, file, (e) => events.push(e));
    m.tick();
    assert.equal(m.error, "");
    return m;
  };
  const m = open();
  const add = (text) => {
    appendFileSync(file, text);
    m.tick();
    assert.equal(m.error, "");
  };
  return { m, events, open, file, add };
}
test("character sync persists evidence, respects overrides and leaves other profiles alone", () => {
  const { m, open } = fixture();
  const payload = {
    name: "First",
    id: "a".repeat(64),
    level: 5,
    passives: { hashes: [22820] },
  };
  const result = m.syncCharacter("First", payload, "Path of Exile API");
  assert.equal(result.verified.length, 3);
  assert.equal(result.verified.filter((v) => v.direct).length, 1);
  const id = "2-ancient-vows";
  assert.equal(open().snapshot().profiles[0].assessments[id].state, 0);
  m.syncCharacter(
    "First",
    { ...payload, passives: { hashes: [] } },
    "Character JSON",
  );
  assert.equal(m.snapshot().profiles[0].assessments[id].state, 0);
  assert.deepEqual(open().snapshot().profiles[0].sync.snapshotIds, []);
  m.edit("First", id, "undo");
  assert.equal(
    m.syncCharacter("First", payload, "Path of Exile API").verified.length,
    0,
  );
  m.select("Second");
  assert.throws(
    () => m.syncCharacter("First", payload, "Character JSON"),
    /Select/,
  );
  assert.equal(m.displayed.sync, undefined);
});
test("XP range includes both endpoints in every character level bracket", () => {
  for (const [first, last, gap] of [
    [1, 15, 3],
    [16, 31, 4],
    [32, 47, 5],
    [48, 63, 6],
    [64, 79, 7],
    [80, 95, 8],
    [96, 100, 9],
  ]) {
    for (let level = first; level <= last; level++) {
      const warning = (areaLevel) =>
        xpWarning(level, { code: "G3_14", zone: "Utzaal", areaLevel });
      assert.equal(warning(level + gap), null);
      assert.equal(warning(Math.max(1, level - gap)), null);
      assert.equal(warning(level + gap + 1).direction, "underleveled");
      if (level > gap + 1)
        assert.equal(warning(level - gap - 1).direction, "overleveled");
    }
  }
});
test("XP toast uses the completed live load and ignores towns, hideouts, unknown levels and muted alerts", () => {
  const { m, events, add } = fixture();
  const area = zone("G3_14", "Utzaal").replace("level 3", "level 43");
  const split = area.indexOf("\n") + 1;
  add(rec(": First (Warrior) is now level 37") + area.slice(0, split));
  assert.equal(events.length, 0);
  add(area.slice(split));
  assert.deepEqual(events.at(-1).xp, {
    zone: "Utzaal",
    level: 37,
    areaLevel: 43,
    direction: "underleveled",
    min: 32,
    max: 42,
  });
  assert.ok(events.at(-1).arrival.length);
  add(rec(": First (Warrior) is now level 38"));
  assert.equal(m.currentXpWarning, null);
  add(zone("G3_town", "Ziggurat Encampment"));
  assert.equal(m.currentXpWarning, null);
  add(zone("HideoutCanal", "Canal Hideout"));
  assert.equal(m.currentXpWarning, null);
  m.select("New");
  add(area);
  assert.equal(m.currentXpWarning, null);
  m.s.enabled = false;
  events.length = 0;
  add(rec(": New (Warrior) is now level 58") + area);
  assert.equal(events.length, 0);
});
test("leveling past the limit triggers one warning even without quest alerts", () => {
  const { m, events, add } = fixture();
  m.edit("First", "1-beira-of-the-rotten-pack", "confirm");
  add(zone("MapCreek", "Creek"));
  add(rec(": First (Warrior) is now level 6"));
  assert.equal(events.length, 0);
  add(rec(": First (Warrior) is now level 7"));
  assert.equal(events[0].xp.direction, "overleveled");
  assert.equal(events[0].xp.zone, "Creek");
  add(rec(": First (Warrior) is now level 8"));
  assert.equal(events.length, 1);
});
test("Drowned City reminds until the Molten Vault loads, independently of Mektul", () => {
  const { m, add, events, open } = fixture();
  const city = zone("G3_8", "The Drowned City");
  const id = "3-find-molten-vault";
  add(city);
  assert.deepEqual(
    events.at(-1).arrival.map((q) => q.id),
    [id],
  );
  add(zone("G3_town", "Ziggurat Encampment"));
  assert.ok(events.at(-1).rows.some((q) => q.id === id));
  add(city);
  add(zone("G3_9", "The Molten Vault"));
  assert.ok(
    events.at(-1).arrival.some((q) => q.id === "3-treasures-of-utzaal"),
  );
  assert.ok(!events.at(-1).rows.some((q) => q.id === id));
  const saved = open().snapshot().profiles[0].assessments;
  assert.equal(saved[id].state, 0);
  assert.equal(saved[id].review, false);
  assert.notEqual(saved["3-treasures-of-utzaal"].state, 0);
  events.length = 0;
  add(city);
  assert.ok(!events.some((e) => e.arrival.some((q) => q.id === id)));
});
test("post-campaign checklist includes unseen and dismissed objectives and respects character progress", () => {
  const { m, add, open } = fixture();
  const beira = "1-beira-of-the-rotten-pack";
  add(next);
  m.edit("First", beira, "dismiss");
  add(zone("G_Endgame_Town", "The Ziggurat Refuge"));
  const profile = () => m.snapshot().profiles.find((p) => p.name === "First");
  assert.equal(profile().campaign.level, 5);
  assert.ok(profile().outstanding.includes(beira));
  assert.ok(profile().outstanding.includes("2-find-lightless-passage"));
  assert.ok(!profile().outstanding.includes("6-the-edge-of-oblivion"));
  assert.ok(!profile().outstanding.includes("1-reaching-clearfell"));
  m.edit("First", beira, "confirm");
  assert.ok(!profile().outstanding.includes(beira));
  add(rec(": First (Warrior) is now level 6"));
  assert.deepEqual(open().snapshot().profiles[0].campaign, profile().campaign);
  assert.equal(profile().campaign.level, 5);
  m.select("Second");
  assert.equal(m.displayed.campaign, undefined);
});
test("Act 2 travel reminders advance on entry and stay complete after restart", () => {
  const { m, add, events, open } = fixture();
  const badlands = zone("G2_5_1", "Mastodon Badlands");
  const passage = zone("Abyss_Intro", "Lightless Passage");
  const hub = zone("Abyss_Hub", "The Well of Souls");
  add(badlands);
  assert.deepEqual(
    events.at(-1).arrival.map((q) => q.name),
    ["Find Lightless Passage"],
  );
  add(passage);
  assert.equal(m.snapshot().profiles[0].currentAct, 2);
  assert.deepEqual(
    events.at(-1).arrival.map((q) => q.name),
    ["Find the Well of Souls"],
  );
  assert.equal(
    events.at(-1).rows.some((q) => q.travel),
    false,
  );
  events.length = 0;
  add(hub + passage + badlands);
  assert.equal(events.length, 0);
  const saved = open().snapshot().profiles[0].assessments;
  assert.equal(saved["2-find-lightless-passage"].state, 0);
  assert.equal(saved["2-find-well-of-souls"].state, 0);
  add(
    rec("Connected to xyz.login.example in 9ms.") +
      badlands +
      rec(": Second (Witch) is now level 23"),
  );
  m.select("Second");
  assert.equal(
    m.snapshot().profiles.find((p) => p.name === "Second").assessments[
      "2-find-lightless-passage"
    ].state,
    4,
  );
});
test("arrival lists important objectives together on each visit without recording a miss", () => {
  const { m, add, events } = fixture();
  const village = zone("G1_13_2", "Ogham Village");
  add(village);
  assert.deepEqual(
    events[0].arrival.map((q) => q.name),
    ["Renly's Workshop", "The Executioner"],
  );
  assert.equal(events[0].rows[0].name, "Beira of the Rotten Pack");
  assert.ok(!m.displayed.notified.includes("1-finding-the-forge"));
  m.edit("First", "1-finding-the-forge", "confirm");
  add(zone("G1_town", "Clearfell Encampment"));
  assert.equal(events.length, 1);
  add(village);
  assert.deepEqual(
    events[1].arrival.map((q) => q.name),
    ["The Executioner"],
  );
  m.edit("First", events[1].arrival[0].id, "confirm");
  add(zone("G1_town", "Clearfell Encampment") + village);
  assert.equal(events.length, 2);
  m.s.enabled = false;
  add(next);
  assert.equal(events.length, 2);
});
test("confirmed quest stays quiet across a restart", () => {
  const { m, events, open, add } = fixture();
  m.edit("First", "1-beira-of-the-rotten-pack", "confirm");
  add(next);
  assert.equal(open().snapshot().profiles[0].statuses[1], 0);
  assert.equal(events.length, 1);
  assert.deepEqual(events[0].rows, []);
  assert.deepEqual(
    events[0].arrival.map((q) => q.name),
    ["The Tree of Souls"],
  );
});
test("partial loads do not alert, dialogue still needs verification, no duplicate notices", () => {
  const { m, events, add } = fixture();
  add(rec("Beira of the Rotten Pack: Invader!") + next.slice(0, -4));
  assert.equal(events.length, 0);
  add(next.slice(-4));
  assert.equal(events[0].rows[0].id, "1-beira-of-the-rotten-pack");
  assert.equal(m.snapshot().profiles[0].statuses[1], 2);
  add(next + zone("G1_6", "The Grim Tangle"));
  assert.equal(events.length, 1);
  add(zone("G2_4_1", "Keth"));
  assert.deepEqual(
    events.at(-1).arrival.map((q) => q.name),
    ["Kabala, Constrictor Queen", "Find the Kabala Clan Relic"],
  );
});
test("No evidence allows missed reminders without listing future zones", () => {
  const { m, add, events } = fixture();
  const id = "1-ominous-altars";
  const king = m.snapshot().profiles[0].assessments[id];
  assert.equal(king.state, 4);
  assert.equal(king.canRemind, true);
  assert.equal(king.review, false);
  add(next);
  assert.ok(!events.flatMap((e) => e.rows).some((q) => q.id === id));
  add(zone("G1_12", "Freythorn"));
  add(next);
  assert.ok(events.at(-1).rows.some((q) => q.id === id));
});
test("missed side area triggers while points and duplicate weapon message do not", () => {
  const { m, events, add } = fixture();
  add(zone("G1_11", "Hunting Grounds"));
  add(
    rec(": You have received 2 Passive Skill Points.") +
      rec(": You have received 2 Weapon Set Passive Skill Points.") +
      zone("G1_13_1", "Ogham Farmlands"),
  );
  const p = m.snapshot().profiles[0];
  assert.equal(p.points, 2);
  assert.equal(p.assessments["1-the-crowbell"].state, 1);
  assert.equal(p.assessments["1-ominous-altars"].state, 3);
  assert.deepEqual(
    events.at(-1).rows.map((q) => q.id),
    ["1-ominous-altars"],
  );
});
test("relogin buffers until chosen, isolates characters, survives truncation", () => {
  const { m, events, add, file } = fixture();
  add(
    rec("Connected to abc.login.example in 23ms.") +
      start
        .replace("seed 33", "seed 88")
        .split("\r\n")
        .slice(0, 2)
        .join("\r\n") +
      "\r\n" +
      next,
  );
  assert.equal(m.s.active, null);
  assert.ok(m.snapshot().provisional);
  assert.equal(events[0].rows[0].id, "1-beira-of-the-rotten-pack");
  m.select("Other");
  assert.equal(events.at(-1).name, "Other");
  assert.equal(m.profiles.get("First").zone, "Clearfell");
  writeFileSync(file, "");
  m.tick();
  assert.equal(m.s.active, null);
  assert.equal(m.profiles.size, 2);
});
test("replaying the end of an existing log silently records review items", () => {
  const { open, file, events } = fixture();
  appendFileSync(file, next);
  assert.equal(open().snapshot().profiles[0].statuses[1], 3);
  assert.equal(events.length, 0);
});
const login = rec("Connected to xyz.login.example in 7ms.");
test("exact instance reconnect continues without prompting", () => {
  const { m, add, events } = fixture();
  add(login + zone("G1_2", "Clearfell"));
  assert.equal(m.s.active, "First");
  assert.match(m.s.reason, /instance/);
  assert.equal(events.length, 1);
  assert.equal(events[0].prompt, undefined);
  assert.equal(events[0].arrival[0].name, "Beira of the Rotten Pack");
});
test("provisional session transfers only to the named owner and only once", () => {
  const { m, add, open } = fixture();
  m.select("Second");
  m.select("First");
  add(
    login +
      zone("G1_2", "Clearfell").replace("seed 33", "seed 98") +
      rec(": You have received 2 Passive Skill Points."),
  );
  assert.equal(m.profiles.get("First").points, 0);
  assert.equal(open().displayed.points, 2);
  add(
    rec(": Guest has joined the area.") +
      rec(": Guest (Oracle) is now level 44") +
      rec(": Second (Witch) is now level 10"),
  );
  assert.equal(m.s.active, "Second");
  assert.equal(m.profiles.get("First").points, 0);
  assert.equal(open().profiles.get("Second").points, 2);
  assert.equal(m.profiles.has("Guest"), false);
});
test("ignore chat and visitors, recognize known death and new starter level", () => {
  const { m, add } = fixture();
  add(
    login +
      zone("G1_town", "Clearfell Encampment") +
      rec("#Foo: First has been slain.") +
      rec(": Friend has joined the area.") +
      rec(": Friend has been slain."),
  );
  assert.equal(m.s.active, null);
  add(rec(": First has been slain."));
  assert.equal(m.s.active, "First");
  add(
    login +
      zone("G1_1", "The Riverbank") +
      rec(": NewHero (Ranger) is now level 2"),
  );
  assert.equal(m.s.active, "NewHero");
});
test("unidentified sessions remain recoverable across a login", () => {
  const { m, add } = fixture();
  add(
    login + next + rec(": You have received 2 Passive Skill Points.") + login,
  );
  assert.equal(m.snapshot().unassigned.length, 1);
  m.assign(0, "First");
  m.assign(0, "First");
  assert.equal(m.profiles.get("First").points, 2);
  assert.equal(m.profiles.get("First").zone, "Clearfell");
});
test("unidentified sessions still notify on departure without changing a profile", () => {
  const { m, add, events } = fixture();
  add(login + zone("G2_4_1", "Keth") + zone("G2_town", "The Ardura Caravan"));
  assert.equal(m.s.active, null);
  assert.equal(events.at(-1).rows[0].id, "2-kabala-constrictor-queen");
  assert.equal(m.profiles.get("First").zone, "Clearfell");
});

const grant = rec(": You have received 2 Passive Skill Points.");
test("history can overlap live events and repeat without resetting progress or notifying", async () => {
  const { m, events, add, open } = fixture();
  const history = m.s.historyFile;
  writeFileSync(
    history,
    start.replace("First", "Second").replaceAll("101]", "102]") +
      grant.replace("101]", "102]") +
      start +
      grant,
  );
  m.tick();
  assert.equal(m.profiles.size, 1);
  const job = m.analyzeHistory();
  assert.equal(m.scanning, true);
  await assert.rejects(m.analyzeHistory(), /Already/);
  m.edit("First", "1-beira-of-the-rotten-pack", "confirm");
  add(grant + next);
  assert.equal(events.length, 1);
  assert.deepEqual(events[0].rows, []);
  events.length = 0;
  await job;
  await m.analyzeHistory();
  const after = open();
  assert.equal(after.s.active, "First");
  assert.equal(after.profiles.get("First").zone, "The Grelwood");
  assert.equal(after.profiles.get("First").points, 2);
  assert.equal(after.profiles.get("Second").points, 2);
  assert.equal(after.profiles.get("First").confirmed.length, 1);
  assert.equal(events.length, 0);
});
test("a new game may overwrite and regrow the same file between ticks", () => {
  const { m, file } = fixture();
  writeFileSync(
    file,
    (start + next).replaceAll("101]", "222]").replace("First", "Second"),
  );
  m.tick();
  assert.equal(m.s.active, "Second");
  assert.equal(m.profiles.get("First").zone, "Clearfell");
});
test("missing live log never starts a full import, and missing history can be retried", async () => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-monitor-"));
  const file = join(dir, "Client.txt");
  const m = new Monitor(dir, file, () => {});
  await assert.rejects(m.analyzeHistory(), /ENOENT/);
  assert.equal(m.scanning, false);
  writeFileSync(file, start + grant);
  m.tick();
  assert.match(m.error, /LatestClient/);
  assert.equal(m.profiles.size, 0);
  await m.analyzeHistory();
  writeFileSync(m.s.file, start + grant);
  m.tick();
  assert.equal(m.error, "");
  assert.equal(m.profiles.get("First").points, 2);
});

test("Utzaal heart pickup follows Blood Sacrifice for the same character only", () => {
  const { m, add, events, open } = fixture();
  const heart = "3-find-sacrificial-heart";
  const sacrifice = "3-sacrificial-heart";
  const check = (id) =>
    m.snapshot().profiles.find((p) => p.name === m.displayed.name).assessments[
      id
    ];
  const utzaal = zone("G3_14", "Utzaal");
  add(utzaal);
  assert.ok(events.at(-1).arrival.some((q) => q.id === heart));
  m.edit("First", heart, "confirm");
  assert.equal(check(sacrifice).state, 4);
  m.edit("First", heart, "undo");
  add(zone("G3_16", "Aggorat"));
  assert.ok(events.at(-1).rows.some((q) => q.id === heart));
  assert.ok(events.at(-1).arrival.some((q) => q.id === sacrifice));
  m.edit("First", sacrifice, "confirm");
  assert.equal(check(heart).state, 0);
  assert.equal(check(heart).review, false);
  m.edit("First", sacrifice, "undo");
  assert.equal(check(heart).state, 3);
  add(rec(": You have received 2 Passive Skill Points."));
  assert.equal(check(sacrifice).state, 1);
  assert.equal(check(heart).state, 1);
  assert.equal(check(heart).review, false);
  assert.equal(m.displayed.points, 2);
  events.length = 0;
  add(utzaal);
  assert.ok(!events.some((e) => e.arrival.some((q) => q.id === heart)));
  assert.equal(open().snapshot().profiles[0].assessments[heart].state, 1);
  m.select("Second");
  assert.equal(check(heart).state, 4);
});
for (const [clan, code, area, boss, other] of [
  ["Sun", "G2_5_2", "The Bone Pits", "2-a-theft-of-ivory", "kabala"],
  ["Kabala", "G2_4_1", "Keth", "2-kabala-constrictor-queen", "sun"],
]) {
  test(
    clan + " Clan Relic has independent reminders and follows the Medallion",
    () => {
      const { m, add, events } = fixture();
      const id = "2-find-" + clan.toLowerCase() + "-clan-relic";
      const check = () => m.snapshot().profiles[0].assessments[id];
      const source = zone(code, area);
      add(source);
      assert.ok(events.at(-1).arrival.some((q) => q.id === id));
      m.edit("First", boss, "confirm");
      assert.equal(check().state, 4);
      add(zone("G2_6", "Valley of the Titans"));
      assert.ok(events.at(-1).rows.some((q) => q.id === id));
      m.edit("First", "2-ancient-vows", "confirm");
      assert.equal(check().state, 0);
      assert.equal(check().review, false);
      m.edit("First", "2-ancient-vows", "undo");
      assert.equal(check().state, 3);
      m.edit("First", id, "confirm");
      assert.equal(
        m.snapshot().profiles[0].assessments["2-ancient-vows"].state,
        4,
      );
      assert.notEqual(
        m.snapshot().profiles[0].assessments["2-find-" + other + "-clan-relic"]
          .state,
        0,
      );
      events.length = 0;
      add(source);
      assert.ok(!events.some((e) => e.arrival.some((q) => q.id === id)));
    },
  );
}
test("map and travel objectives stay separate, and changed labels share completion", () => {
  const { m, open } = fixture();
  const items = m.snapshot().quests;
  assert.equal(items.length, 220);
  assert.equal(items.filter((q) => q.travel).length, 3);
  assert.ok(!items.find((q) => q.name === "Cracks in the Earth"));
  const pieces = items.filter((q) => q.name === "Torn Map Piece");
  assert.equal(pieces.length, 4);
  const bridge = items.find((q) => q.name === "Cooled Bridge");
  m.edit("First", bridge.id, "confirm");
  m.edit("First", pieces[0].id, "confirm");
  const check = (monitor, q) =>
    monitor.snapshot().profiles[0].statuses[items.indexOf(q)];
  const reopened = open();
  const flow = items.find((q) => q.name === "Molten Flow");
  assert.equal(check(reopened, flow), 0);
  assert.equal(check(reopened, bridge), 0);
  assert.equal(check(reopened, pieces[0]), 0);
  assert.notEqual(check(reopened, pieces[1]), 0);
  reopened.edit("First", flow.id, "undo");
  assert.notEqual(check(reopened, bridge), 0);
});
test("leaving the workshop zone reminds about the salvage bench using the map name", () => {
  const { add, events } = fixture();
  add(zone("G1_13_2", "Ogham Village"));
  add(zone("G1_14", "The Manor Ramparts"));
  const rows = events.at(-1).rows;
  assert.ok(
    rows.some(
      (q) => q.name === "Renly's Workshop" && q.reward === "Salvage Bench",
    ),
  );
  assert.ok(
    rows.every((q) => q.priority === "Permanent" || q.priority === "Unlock"),
  );
});

test("zone visits alone never request verification, even after restart or re-entry", () => {
  const { m, events, add, open } = fixture();
  const statuses = () => m.snapshot().profiles[0].statuses;
  assert.ok(!statuses().includes(2));
  add(next);
  assert.equal(statuses()[1], 3);
  assert.equal(events[0].rows[0].name, "Beira of the Rotten Pack");
  assert.ok(!statuses().includes(2));
  assert.ok(!open().snapshot().profiles[0].statuses.includes(2));
  add(zone("G1_2", "Clearfell"));
  assert.equal(statuses()[1], 4);
  add(rec("Beira of the Rotten Pack: Invader!"));
  assert.equal(statuses()[1], 2);
  assert.equal(statuses()[2], 4);
  assert.equal(statuses().filter((x) => x === 2).length, 1);
});
test("passive point inference still requests verification without overwriting dialogue", () => {
  const id = "2-tradition-s-toll";
  const data = {
    character: "First",
    visits: [],
    achievements: [],
    levels: [],
    dialogue: [],
    grants: [
      {
        amount: 2,
        suggestion: id,
        basis: "Weak inference by elimination within act",
      },
    ],
  };
  assert.equal(bootstrap(data).signals[id], data.grants[0].basis);
  data.dialogue.push({ id, signal: "Direct clue" });
  assert.equal(bootstrap(data).signals[id], "Direct clue");
  const { m, open } = fixture();
  const p = m.profiles.get("First");
  p.signals[id] = data.grants[0].basis;
  p.signals["2-ascent-to-power"] = "Balbala encounter";
  m.save(p);
  const restored = open().profiles.get("First");
  assert.equal(restored.signals[id], data.grants[0].basis);
  assert.equal(restored.signals["2-ascent-to-power"], undefined);
  assert.equal(
    restored.signals["2-map-traitor-s-passage-balbala-the-traitor"],
    "Balbala encounter",
  );
});

test("scaled area levels stay with the character and survive older history imports", async () => {
  const { m, open, add } = fixture();
  const valley = zone("G2_6", "Valley of the Titans").replace(
    "level 3",
    "level 21",
  );
  writeFileSync(m.s.historyFile, start + valley);
  await m.analyzeHistory();
  const level = (monitor, name) =>
    monitor.profiles.get(name).areaLevels["Valley of the Titans"].areaLevel;
  assert.equal(level(m, "First"), 21);
  add(
    valley.replace("level 21", "level 26").replaceAll("10:15:32", "10:20:00"),
  );
  await m.analyzeHistory();
  assert.equal(level(open(), "First"), 26);
  m.select("Second");
  add(
    valley.replace("level 21", "level 23") +
      zone("G4_2_1", "Kedge Bay").replace("level 3", "level 49"),
  );
  assert.equal(level(m, "Second"), 23);
  assert.equal(m.profiles.get("Second").areaLevels["Kedge Bay"].areaLevel, 49);
  assert.equal(level(m, "First"), 26);
});

test("automatic results can be set aside or restored across restarts and rescans", async () => {
  const { m, open } = fixture();
  const miller = "1-reaching-clearfell";
  m.edit("First", miller, "undo");
  writeFileSync(m.s.historyFile, start);
  await m.analyzeHistory();
  const m2 = open();
  assert.equal(m2.snapshot().profiles[0].statuses[0], 2);
  m2.edit("First", miller, "restore");
  assert.equal(open().snapshot().profiles[0].statuses[0], 0);
});
test("likely boss kills suppress reward alerts even without a logged pickup", () => {
  const { m, add, events } = fixture();
  add(rec("Beira of the Rotten Pack: Invader!"));
  add(next.replaceAll("10:15:32", "10:18:32"));
  const profile = m.snapshot().profiles[0];
  assert.equal(profile.statuses[1], 1);
  assert.equal(profile.assessments["1-beira-of-the-rotten-pack"].review, false);
  assert.deepEqual(events.at(-1).rows, []);
  m.edit("First", "1-beira-of-the-rotten-pack", "confirm");
  assert.equal(
    m.snapshot().profiles[0].assessments["1-beira-of-the-rotten-pack"].review,
    false,
  );
});
test("the King's departure silences missed and arrival reminders across restarts", () => {
  const { m, add, events, open } = fixture();
  const id = "1-ominous-altars";
  const freythorn = zone("G1_12", "Freythorn");
  add(freythorn);
  assert.ok(events.at(-1).arrival.some((q) => q.id === id));
  events.length = 0;
  add(rec("The King in the Mists: We will meet again...") + next);
  const result = m.snapshot().profiles[0].assessments[id];
  assert.equal(result.state, 1);
  assert.equal(result.review, false);
  open().send([id]);
  add(freythorn);
  for (const event of events)
    assert.ok(![...event.rows, ...event.arrival].some((q) => q.id === id));
});

test("retired pins in a saved profile cannot trigger alerts or assessments", () => {
  const { m, open, events } = fixture();
  const retired = "1-map-the-grim-tangle-decrepit-runestones";
  m.displayed.confirmed.push(retired);
  m.displayed.notified.push(retired);
  m.edit("First", "1-beira-of-the-rotten-pack", "confirm");
  const restored = open();
  restored.send([retired]);
  assert.equal(events.length, 0);
  const profile = restored.snapshot().profiles[0];
  assert.ok(profile.confirmed.includes(retired));
  assert.ok(profile.confirmed.includes("1-beira-of-the-rotten-pack"));
  assert.equal(profile.assessments[retired], undefined);
  assert.equal(profile.statuses.length, 220);
});

test("all 12 paired grants confirm campaign points across reads and history, preserving overrides", async () => {
  const { m, add, open } = fixture();
  const pair = (i) =>
    (
      grant + rec(": You have received 2 Weapon Set Passive Skill Points.")
    ).replaceAll(" 21 abcd", " " + (100 + i) + " abcd");
  const first = Array.from({ length: 11 }, (_, i) => pair(i)).join("");
  const last = pair(11).split("\r\n");
  add(first + pair(0) + last[0] + "\r\n");
  const id = "4-dark-mists-tome";
  const snap = () => m.snapshot().profiles[0];
  assert.equal(snap().points, 24);
  assert.notEqual(snap().assessments[id].state, 0);
  add(last[1] + "\r\n");
  const rewards = m.snapshot().quests.filter((q) => q.rewards.passive === 2);
  assert.equal(rewards.length, 12);
  assert.equal(rewards.find((q) => q.id === id).zone, "Journey's End");
  assert.notEqual(snap().assessments["4-dark-mists"].state, 0);
  for (const q of rewards) {
    const a = snap().assessments[q.id];
    assert.equal(a.state, 0);
    assert.equal(a.checkReward, false);
    assert.equal(a.canRemind, false);
  }
  writeFileSync(m.s.historyFile, start + first + pair(11));
  await m.analyzeHistory();
  assert.equal(snap().points, 24);
  assert.equal(Object.keys(snap().pairedGrants).length, 12);
  m.edit("First", id, "undo");
  assert.equal(open().snapshot().profiles[0].assessments[id].state, 2);
});
test("inner Sekhemas trial between base and ascended levels is character-specific", async () => {
  const inner = zone("Sanctum_1_Foyer_1", "Trial of the Sekhemas");
  const titan = rec(": First (Titan) is now level 6");
  const id = "2-ascent-to-power";
  for (const [lines, expected] of [
    [inner + titan, true],
    [zone("G2_13", "Trial of the Sekhemas") + titan, false],
    [inner + titan.replace("First", "Other"), false],
    [inner + zone("G3_10", "The Trial of Chaos") + titan, false],
    [inner + titan.replace("Titan", "Invoker"), false],
    [inner + rec("Connected to x.login.game") + titan, false],
    [inner + titan.replace("10:15:32", "15:15:32"), false],
  ]) {
    const { m, add } = fixture();
    add(lines);
    assert.equal(
      m.profiles.get("First").records?.[id]?.likely != null,
      expected,
    );
  }
  const { m } = fixture();
  writeFileSync(m.s.historyFile, start + inner + titan);
  await m.analyzeHistory();
  const p = m.snapshot().profiles[0];
  assert.equal(p.assessments[id].state, 1);
  assert.equal(p.assessments[id].canRemind, false);
  assert.ok(p.outstanding.includes("3-the-trials-of-chaos"));
});
