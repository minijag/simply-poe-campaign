import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import pins from "../quest-icons/objectives.json" with { type: "json" };
import items from "./objectives.json" with { type: "json" };
import { clues } from "./analyze.js";
const mapItems = items.filter((q) => !q.travel && !q.questItem);
test("every map label has a sourced reward description and shared labels never grant twice", () => {
  const kinds = new Set([
    "fixed",
    "choice",
    "variable",
    "progress",
    "unverified",
    "shared",
  ]);
  for (const q of mapItems) {
    assert.ok(kinds.has(q.rewardType), q.id);
    assert.ok(q.rewardSources.length > 0, q.id);
    for (const link of q.rewardSources)
      assert.equal(new URL(link).protocol, "https:");
    assert.equal(q.rewardType === "shared", Boolean(q.completionOf), q.id);
    if (q.rewardType === "unverified")
      assert.match(q.guide, /No fixed reward has been verified/);
    if (q.leagueRecruits) assert.ok(q.leagueRecruits.length > 0, q.id);
  }
});
test("separate chest, encounter, prerequisite and hand-in rewards", () => {
  const find = (name) => items.find((q) => q.name === name);
  assert.equal(
    find("Witch Hut").reward,
    "Medium Life Flask + Medium Mana Flask",
  );
  assert.equal(
    find("Areagne, Forgotten Witch").reward,
    "Level 1 Uncut Support Gem",
  );
  assert.equal(find("The Admiral").reward, "Seafarer’s Key");
  assert.equal(find("The Fair Marylene").reward, "3 rare jewels");
  assert.match(find("The Devourer").guide, /Return to Renly.*100 gold/);
  assert.equal(find("The Prisoner").rewardType, "choice");
  assert.equal(find("Captain Hartlin").rewards.passive, undefined);
});
test("map names, zones, images and progress keys cover all six acts", () => {
  const ids = new Set(items.map((q) => q.id));
  assert.equal(ids.size, 220);
  // The icon catalogue retains both game labels for The Slithering Dead.
  const distinctPins = pins.filter(([, , name]) => name !== "Orok Poison");
  assert.equal(mapItems.length, distinctPins.length);
  assert.deepEqual(
    items
      .filter((q) => q.questName === "The Slithering Dead")
      .map((q) => q.name),
    ["Venom Draught"],
  );
  for (const [i, q] of mapItems.entries()) {
    const [act, area, name, file] = distinctPins[i];
    assert.deepEqual(
      [q.act, q.zone + (q.alternateZone ?? ""), q.name, q.marker.file],
      [act, area, name, file],
    );
    assert.equal(q.marker.match, "objective");
    assert.equal(q.marker.area, q.zone);
    assert.equal(q.marker.objective, q.name);
    assert.deepEqual(
      readFileSync(new URL("../public/markers/" + file, import.meta.url)),
      readFileSync(new URL("../quest-icons/" + file, import.meta.url)),
    );
    assert.ok(q.reward && q.guide && Object.keys(q.rewards).length);
    assert.ok(
      [
        "Main Story",
        "Unlock",
        "Permanent",
        "Side Activity",
        "Skippable",
      ].includes(q.priority),
    );
    if (q.completionOf)
      assert.ok(
        items.some(
          (base) =>
            base.id === q.completionOf &&
            base.zone === q.zone &&
            !base.completionOf,
        ),
      );
  }
  for (const [, , id] of clues) assert.ok(ids.has(id), id);
});

import audit from "./reports/map-availability.json" with { type: "json" };
test("every original map label has one availability decision", () => {
  const rows = audit.objectives;
  assert.equal(new Set(rows.map((r) => r.id)).size, 233);
  assert.deepEqual(
    rows
      .filter((r) => r.decision === "keep" && r.name !== "Orok Poison")
      .map((r) => r.id)
      .sort(),
    mapItems.map((q) => q.id).sort(),
  );
  assert.equal(rows.filter((r) => r.decision === "remove").length, 19);
  for (const r of rows) {
    assert.ok(r.gamePin && r.variants.length, r.name);
    if (r.reason === "disabled")
      for (const v of r.variants) {
        assert.deepEqual(v.showFlags, ["NEVER_SET"]);
        assert.deepEqual(v.alternateFlags, ["NEVER_SET"]);
      }
  }
  assert.equal(
    rows.filter((r) => r.reason === "conquerors" && r.decision === "keep")
      .length,
    6,
  );
  assert.ok(items.some((q) => q.act === 4 && q.questName === "The Runeseeker"));
});
