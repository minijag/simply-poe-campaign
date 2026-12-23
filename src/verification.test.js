import test from "node:test";
import assert from "node:assert/strict";
import { analyze } from "./analyze.js";
import { bootstrap, parseLine, apply, status } from "./monitor.js";
import { assessment, methodFor } from "./verification.js";
import items from "./objectives.json" with { type: "json" };
import rules from "./verification.json" with { type: "json" };
import zones from "./zones.js";
const row = (body, t = 0, kind = "INFO") =>
  "2026/12/19 12:" +
  String(Math.floor(t / 60)).padStart(2, "0") +
  ":" +
  String(t % 60).padStart(2, "0") +
  " 21 abcd [" +
  kind +
  " Client 101] " +
  body +
  "\r\n";
const enter = (code, time = 0, zone = zones[code]) =>
  row('Generating level 12 area "' + code + '" with seed 123', time, "DEBUG") +
  row("[LOADING SCREEN] (" + zone + ") Duration = 1s", time);
const start = row(": First (Warrior) is now level 15");
const die = row(": First has been slain.", 54);
const login = row("Connected to xyz.login.example in 9ms.", 90);
const beira = row("Beira of the Rotten Pack: Invader!", 2);
const history = (text) =>
  bootstrap(
    analyze(start + text).profiles.find((p) => p.character === "First"),
  );
const live = (text) => {
  const reader = { peers: [] },
    p = history("");
  for (const line of (start + text).split(/\r?\n/)) {
    const events = parseLine(line, reader);
    for (const event of events) apply(p, event);
  }
  return p;
};
const byId = new Map(items.map((item) => [item.id, item]));
const check = (p, id) => status(p, byId.get(id));
for (const replay of [history, live]) {
  test(
    replay.name +
      " · each campaign signal records the first finish and its level",
    () => {
      const nexus = enter("G6_6_2");
      const refuge = enter("G_Endgame_Town", 18);
      const dialogue = row("The Hooded One: And so at last... it is done!", 6);
      assert.equal(replay(nexus).campaign, undefined);
      assert.equal(
        replay(enter("G_Endgame_Town", 1, "Failed load")).campaign,
        undefined,
      );
      assert.equal(replay(enter("G3_town") + dialogue).campaign, undefined);
      assert.equal(
        replay(nexus + row("Achievement stored: FRAct6Complete", 4)).campaign
          .time,
        "2026/12/19 12:00:04",
      );
      assert.equal(
        replay(refuge).campaign.source,
        "Entered The Ziggurat Refuge",
      );
      const finished = replay(
        nexus +
          dialogue +
          row(": First (Warrior) is now level 16", 10) +
          refuge,
      );
      assert.equal(finished.campaign.time, "2026/12/19 12:00:06");
      assert.equal(finished.campaign.level, 15);
      assert.equal(finished.level, 16);
    },
  );
  test(
    replay.name + " · Molten Vault requires a completed campaign load",
    () => {
      const id = "3-find-molten-vault";
      const city = enter("G3_8");
      const pending = row(
        'Generating level 41 area "G3_9" with seed 123',
        1,
        "DEBUG",
      );
      assert.equal(check(replay(city + pending), id), 4);
      assert.notEqual(
        check(replay(city + enter("G3_9", 2, "Failed load")), id),
        0,
      );
      assert.equal(check(replay(city + enter("G3_9", 2)), id), 0);
    },
  );
  test(
    replay.name + " · Act 2 travel requires the correct loaded destination",
    () => {
      const passage = "2-find-lightless-passage";
      const well = "2-find-well-of-souls";
      const badlands = enter("G2_5_1");
      const inside = badlands + enter("Abyss_Intro", 2);
      const complete = replay(inside + enter("Abyss_Hub", 4));
      assert.equal(check(replay(badlands), passage), 4);
      assert.equal(check(replay(inside), passage), 0);
      assert.equal(check(replay(inside), well), 4);
      assert.equal(check(complete, passage), 0);
      assert.equal(check(complete, well), 0);
      assert.notEqual(
        check(
          replay(inside + enter("Abyss_Pinnacle", 4, "The Well of Souls")),
          well,
        ),
        0,
      );
      assert.notEqual(
        check(replay(inside + enter("Abyss_Hub", 4, "Failed load")), well),
        0,
      );
    },
  );
  test(
    replay.name +
      " · Miller, tree stages, tomb keys and optional encounters are independent",
    () => {
      const tree = enter("G1_4") + row("Una: Good. Now the others!", 2);
      const early = replay(tree);
      assert.equal(check(early, "1-reaching-clearfell"), 0);
      assert.equal(check(early, "1-secrets-in-the-dark"), 2);
      assert.equal(check(early, "1-map-the-red-vale-the-rust-king"), 0);
      assert.equal(check(early, "1-map-the-grelwood-the-brambleghast"), 4);
      const later = replay(
        tree +
          enter("G1_6", 6) +
          row(
            "Una: The old magicks still thrive! The way is open. Please, hurry.",
            7,
          ),
      );
      assert.equal(check(later, "1-secrets-in-the-dark"), 0);
      assert.equal(check(later, "1-map-the-grelwood-the-brambleghast"), 4);
      assert.equal(
        check(later, "1-map-the-grim-tangle-ervig-the-rotten-druid"),
        4,
      );
      const gate = replay(
        enter("G1_7") +
          row(
            "Lachlann the Lost: At last! It's open! Praise the First Ones!",
            8,
          ),
      );
      assert.equal(
        check(
          gate,
          "1-map-mausoleum-of-the-praetor-draven-the-eternal-praetor",
        ),
        0,
      );
      assert.equal(
        check(gate, "1-map-tomb-of-the-consort-asinia-the-praetor-s-consort"),
        0,
      );
      assert.notEqual(check(gate, "1-sorrow-among-stones"), 0);
    },
  );
  test(
    replay.name +
      " · two-minute inference requires activity and resets on retries",
    () => {
      const fight = enter("G1_2") + beira;
      for (const after of [
        "",
        enter("G1_town", 121),
        die + enter("G1_town", 180),
        row("@From Fake: You won!", 130),
        row("Disconnected from instance server", 77) + enter("G1_town", 155),
        enter("G1_town", 611),
        row(": AFK mode is now ON.", 80) + enter("G1_town", 160),
      ]) {
        assert.equal(
          check(replay(fight + after), "1-beira-of-the-rotten-pack"),
          2,
          after,
        );
      }
      const retry = replay(
        fight +
          die +
          enter("G1_2", 57) +
          row("Beira of the Rotten Pack: Swell!", 60) +
          enter("G1_4", 180),
      );
      assert.equal(check(retry, "1-beira-of-the-rotten-pack"), 1);
      assert.ok(
        assessment(retry, byId.get("1-beira-of-the-rotten-pack")).checkReward,
      );
      assert.equal(check(retry, "1-map-clearfell-mysterious-campsite"), 4);
      assert.equal(
        check(
          replay(
            fight +
              row("Beira of the Rotten Pack: Feed!", 117) +
              enter("G1_4", 141),
          ),
          "1-beira-of-the-rotten-pack",
        ),
        2,
      );
    },
  );
  test(
    replay.name +
      " · later acts clear the act boss and preserve optional reward reminders",
    () => {
      for (const [idx, code] of [
        ["1-the-mad-wolf-of-ogham", "G2_1"],
        ["2-the-trail-of-corruption", "G3_1"],
        ["3-legacy-of-the-vaal", "G4_town"],
        ["4-map-heart-of-the-tribe-tavakai-tukohama-chieftain", "G5_1"],
        ["5-map-square-of-the-saviour-lumerius-bringer-of-utopia", "G6_town"],
      ]) {
        assert.equal(check(replay(enter(code)), idx), 0);
      }
      const end = replay(
        enter("G6_6_2") + row("Achivement stored: FRAct6Complete"),
      );
      for (const i of [
        "1-the-mad-wolf-of-ogham",
        "2-the-trail-of-corruption",
        "3-legacy-of-the-vaal",
        "4-map-heart-of-the-tribe-tavakai-tukohama-chieftain",
        "5-map-square-of-the-saviour-lumerius-bringer-of-utopia",
        "6-the-edge-of-oblivion",
      ])
        assert.equal(check(end, i), 0);
      for (const i of [
        "1-beira-of-the-rotten-pack",
        "1-candlemass-the-living-rite",
        "2-sisters-of-garukhan",
        "4-the-blind-beast",
        "5-the-blighted",
      ])
        assert.equal(check(end, i), 3);
      assert.ok(
        assessment(end, byId.get("6-the-edge-of-oblivion")).checkReward,
      );
    },
  );
  test(
    replay.name +
      " · untrusted chat, duplicate names and unrelated areas cannot clear objectives",
    () => {
      const p = replay(
        enter("G1_7") +
          row("#Other: Una: The old magicks still thrive! The way is open") +
          row("Beira of the Rotten Pack: Invader!") +
          enter("G3_3", 2) +
          row("Gwendolyn Albright: We live to see another day.", 4),
      );
      assert.equal(check(p, "3-map-jungle-ruins-troubled-camp"), 0);
      assert.equal(check(p, "3-map-infested-barrens-troubled-camp"), 4);
      assert.equal(check(p, "1-beira-of-the-rotten-pack"), 3);
      assert.equal(check(p, "1-map-the-grelwood-the-brambleghast"), 4);
      assert.equal(
        check(
          replay(
            enter("G1_2") + row("@From Other: Renly: You found my tools!"),
          ),
          "1-finding-the-forge",
        ),
        4,
      );
      assert.equal(
        check(
          replay(enter("G1_town") + row("Renly: You found my tools!")),
          "1-finding-the-forge",
        ),
        0,
      );
    },
  );
  test(
    replay.name +
      " · three separate tattoo tests, contested rewards and linked side areas",
    () => {
      const hall =
        enter("G4_4_2") +
        row("Hinekora: The warrior emerges from the caldera, born anew.") +
        row("Hinekora: The cycle of life continues.");
      assert.equal(
        check(replay(hall), "4-map-halls-of-the-dead-ancestral-tattoos"),
        2,
      );
      const all = replay(
        hall + row("Hinekora: The sea holds many secrets for those who seek."),
      );
      assert.equal(check(all, "4-map-halls-of-the-dead-ancestral-tattoos"), 1);
      assert.ok(
        assessment(all, byId.get("4-map-halls-of-the-dead-ancestral-tattoos"))
          .checkReward,
      );
      assert.equal(
        check(
          replay(enter("G2_6") + enter("Abyss_Depths1", 4, "Abyssal Depths")),
          "2-map-valley-of-the-titans-abyss",
        ),
        2,
      );
      assert.equal(
        check(
          replay(
            enter("G3_6_1") + enter("HideoutShoreline", 4, "Shoreline Hideout"),
          ),
          "4-hostile-takeover",
        ),
        4,
      );
      assert.equal(
        check(
          replay(enter("G3_10") + row("Achivement stored: FRAscend1")),
          "3-the-trials-of-chaos",
        ),
        0,
      );
      assert.notEqual(
        check(
          replay(enter("G3_10") + row("Achivement stored: FRAscend1")),
          "2-ascent-to-power",
        ),
        0,
      );
    },
  );
}
test("no encounter timer crosses a character or login boundary", () => {
  const text =
    enter("G1_2") +
    beira +
    login +
    enter("G1_town", 180) +
    row(": Second (Ranger) is now level 9", 192);
  assert.equal(check(history(text), "1-beira-of-the-rotten-pack"), 2);
  assert.equal(check(live(text), "1-beira-of-the-rotten-pack"), 2);
  const second = bootstrap(
    analyze(start + text).profiles.find((p) => p.character === "Second"),
  );
  assert.equal(check(second, "1-beira-of-the-rotten-pack"), 4);
});
test("every pin has an explicit rule or limitation, with real area links", () => {
  assert.deepEqual(Object.keys(rules).sort(), items.map((q) => q.id).sort());
  for (const [i, q] of items.entries()) {
    const r = rules[q.id];
    assert.equal(r.name, q.name);
    if (r.completedBy) {
      assert.ok(rules[r.completedBy], q.name);
      assert.ok(!rules[r.completedBy].completedBy, q.name);
    }
    assert.ok(methodFor(q).length > 12, q.name);
    if (r.verifyReward) assert.ok(r.rewardCheck);
    for (const route of r.routes ?? [])
      for (const code of route.areas) {
        assert.ok(zones[code] || items.some((x) => x.zone === code), code);
        assert.notEqual(zones[code] ?? code, q.zone, q.name);
      }
    for (const cue of r.lines ?? []) {
      assert.ok(zones[cue.area], cue.area);
      const p = live(
        (cue.requiresVisit
          ? enter(Object.keys(zones).find((k) => zones[k] === q.zone))
          : "") +
          enter(cue.area) +
          row(cue.prefix),
      );
      assert.ok(p.records?.[q.id]?.[cue.confidence], q.name + " " + cue.prefix);
    }
    if (r.speakers) {
      const code = Object.keys(zones).find((k) => zones[k] === q.zone);
      const p = live(enter(code) + row(r.speakers[0] + ": test"));
      assert.ok(p.records?.[q.id]?.signal, i + " " + q.name);
    }
  }
});

test("collection gates need named portal and expedition evidence for the same character", () => {
  const sites = ["G3_2_1", "G3_2_2", "G3_3", "G3_4", "G3_6_2", "G3_5"]
    .map((code, i) => enter(code, i * 5))
    .join("");
  const islands = ["G4_1_1", "G4_2_1", "G4_3_1", "G4_7"]
    .map((code, i) => enter(code, i * 5))
    .join("");
  for (const replay of [live, history]) {
    const before = replay(sites);
    const after = replay(sites + enter("IncursionHub", 40, "Vaal Ruins"));
    for (const i of [
      "3-map-infested-barrens-vaal-beacon",
      "3-map-the-matlan-waterways-vaal-beacon",
      "3-map-jungle-ruins-vaal-beacon",
      "3-map-the-venom-crypts-vaal-beacon",
      "3-map-chimeral-wetlands-vaal-beacon",
      "3-map-jiquani-s-sanctum-vaal-beacon",
    ]) {
      assert.equal(check(before, i), 4);
      assert.equal(check(after, i), 1);
    }
    const visit = enter("G4_13", 40);
    assert.equal(check(replay(visit), "4-map-isle-of-kin-torn-map-piece"), 4);
    const later = replay(
      islands +
        visit +
        row("Achivement stored: FRKalguuranTombAct4Entered", 43) +
        row("Farrow: We can definitely use this...", 50),
    );
    for (const i of [
      "4-map-isle-of-kin-torn-map-piece",
      "4-map-kedge-bay-torn-map-piece",
      "4-map-whakapanu-island-torn-map-piece",
      "4-map-shrike-island-torn-map-piece",
    ])
      assert.equal(check(later, i), 0);
    assert.equal(check(later, "4-map-plunder-s-point-remote-station"), 1);
  }
});
test("generic combat and trading never establish a named objective alone", () => {
  for (const replay of [live, history]) {
    const p = replay(
      enter("G1_4") +
        row(
          "No NPC found for CharacterAudioEvents response: Squire_RareKillResponse_Random",
          23,
          "WARN",
        ) +
        row("Renly: Deal.", 45) +
        enter("G1_town", 190),
    );
    for (const n of [
      "1-map-the-grelwood-the-brambleghast",
      "1-secrets-in-the-dark",
      "1-map-the-grelwood-witch-hut",
      "1-map-the-grelwood-areagne-forgotten-witch",
      "1-map-the-grelwood-dead-courier",
    ])
      assert.equal(check(p, n), 4);
  }
});

test("Act 4 weapon pieces and rescue evidence follow the island, not its order", () => {
  for (const replay of [history, live]) {
    const entrance = enter("G4_4_1") + row("Matiki: Ahh! There you are!");
    assert.notEqual(check(replay(entrance), "4-land-of-the-kin"), 0);
    for (const [code, i] of [
      ["G4_1_2", "4-land-of-the-kin"],
      ["G4_3_2", "4-whakapanu-island"],
      ["G4_5_2", "4-abandoned-prison"],
      ["G4_7", "4-shrike-island"],
    ]) {
      const p = replay(
        enter(code) + row("The Hooded One: Look for the last piece.", 20),
      );
      for (const other of [
        "4-land-of-the-kin",
        "4-whakapanu-island",
        "4-abandoned-prison",
        "4-shrike-island",
      ])
        assert.equal(check(p, other) === 0, i === other);
    }
  }
});

for (const replay of [history, live])
  test(
    replay.name +
      " · Ultimatum counts two unlocked or spent Ascendancy points from any trial",
    () => {
      const id = "3-the-trials-of-chaos";
      const allocated = row(
        "Successfully allocated passive skill id: AscendancyWarrior1Small5, name: Strength",
      );
      const refunded = row(
        "Successfully unallocated passive skill id: AscendancyWarrior1Small5, name: Strength",
      );
      const second = row(
        "Successfully allocated passive skill id: AscendancyWarrior1Notable6, name: Colossal Capacity",
      );
      assert.equal(
        check(
          replay(enter("G2_13") + row("Achievement stored: FRAscend1")),
          id,
        ),
        0,
      );
      assert.equal(
        check(
          replay(row(": You have received 2 Ascendancy Skill Points.")),
          id,
        ),
        0,
      );
      assert.equal(check(replay(allocated + second), id), 0);
      for (const lines of [
        allocated + allocated,
        allocated + refunded + second,
        allocated + login + second,
        row(": You have received 2 Passive Skill Points."),
      ])
        assert.notEqual(check(replay(lines), id), 0);
    },
  );
