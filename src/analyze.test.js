import { test } from "node:test";
import assert from "node:assert/strict";
import { analyze } from "./analyze.js";
function scan(...rows) {
  return analyze(
    rows
      .map(
        (row) =>
          "2026/12/18 14:32:01 12 abcd [" +
          (row.startsWith("Generating") ? "DEBUG" : "INFO") +
          " Client 11] " +
          row,
      )
      .join("\r\n"),
  );
}
const login = "Connected to xyz.login.pathofexile2.com in 9ms.";
const enter = [
  'Generating level 10 area "G1_11" with seed 111',
  "[LOADING SCREEN] (Hunting Grounds) Duration = 2 seconds",
];
const points = [
  ": You have received 2 Passive Skill Points.",
  ": You have received 2 Weapon Set Passive Skill Points.",
];
test("exclude visitors, pair grants, retain achievements and split characters", () => {
  const r = scan(
    login,
    ...enter,
    ...points,
    ": One (Duelist) is now level 12",
    ": Guest (Oracle) is now level 21",
    ": Guest has left the area.",
    "Achivement stored: FRAct1Complete",
    login,
    ": Two (Warrior) is now level 2",
    "Achievement stored: FRAct2Complete",
    "#Guest: You have received 2 Passive Skill Points.",
  );
  const [a, b] = r.profiles;
  assert.equal(a.character, "One");
  assert.equal(b.character, "Two");
  assert.equal(a.grants.length, 1);
  assert.ok(a.grants[0].weaponLine);
  assert.equal(a.grants[0].suggestion, "1-the-crowbell");
  assert.equal(b.grants.length, 0);
  assert.equal(a.achievements.length, 1);
  assert.equal(b.achievements.length, 1);
  assert.ok(!JSON.stringify(r).includes("Guest"));
});
test("ambiguous level ups and a failed load do not identify the owner or quest", () => {
  const r = scan(
    login,
    enter[0],
    ": A (Duelist) is now level 12",
    ": B (Ranger) is now level 9",
    ...points,
  );
  assert.equal(r.matched, 0);
  assert.equal(r.ambiguousLevels, 2);
  assert.equal(r.profiles[0].character, null);
  assert.equal(r.profiles[0].grants[0].suggestion, null);
});
test("same instance reconnect is tentative and never crosses two unknown logins", () => {
  const r = scan(
    login,
    ...enter,
    ": A (Duelist) is now level 12",
    login,
    ...enter,
    login,
    ...enter,
    ...points,
  );
  assert.equal(r.profiles[0].visits.length, 2);
  assert.match(r.profiles[0].visits[1].attribution, /reconnect/);
  assert.equal(r.profiles[1].grants.length, 1);
});
