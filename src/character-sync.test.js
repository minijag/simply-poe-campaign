import test from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import {
  fetchBuild,
  profileLink,
  decodeBuild,
  matchCharacter,
} from "./character-sync.js";
import rewards from "./reward-passives.json" with { type: "json" };
import objectives from "./objectives.json" with { type: "json" };
const profile = { name: "TestOne" };
const character = {
  id: "a".repeat(64),
  name: "TestOne",
  level: 60,
  passives: { hashes: [17386, 22820, 30762, 61559] },
};
test("reward node coverage uses only known objectives and requires all three tattoos", () => {
  for (const id of Object.keys(rewards))
    assert.equal(objectives.find((q) => q.id === id)?.priority, "Permanent");
  const r = matchCharacter(profile, { character }, "Character JSON");
  assert.deepEqual(Object.keys(r.matched), [
    "1-candlemass-the-living-rite",
    "2-ancient-vows",
  ]);
  const all = matchCharacter(profile, {
    ...character,
    passives: { hashes: Object.values(rewards).flat(2) },
  });
  assert.equal(Object.keys(all.matched).length, 14);
  assert.deepEqual(
    matchCharacter(profile, {
      ...character,
      passives: { hashes: [], skill_overrides: { 22820: null } },
    }).matched,
    {},
  );
});
test("sync rejects wrong character, reused name, missing passives", () => {
  assert.throws(() => matchCharacter({ name: "TestTwo" }, character), /name/);
  assert.throws(
    () =>
      matchCharacter({ ...profile, sync: { id: "b".repeat(64) } }, character),
    /different/,
  );
  assert.throws(
    () => matchCharacter(profile, { ...character, passives: null }),
    /passive/,
  );
});
const url =
  "https://poe.ninja/poe2/profile/example-1234/league/character/TestOne";
const code = (nodes = "17386,22820") =>
  deflateSync(
    '<PathOfBuilding2><Build ascendClassName="Titan" className="Warrior" level="61"></Build><Tree activeSpec="1"><Spec nodes="' +
      nodes +
      '"><Overrides><VariantOverride nodeId="52660" effectId="23584"/></Overrides></Spec></Tree></PathOfBuilding2>',
  ).toString("base64url");
test("public profile export omits credentials, ignores overrides and stores only recognized rewards", async () => {
  const r = await fetchBuild(
    url + "?foo=x",
    profile,
    new AbortController().signal,
    async (target, options) => {
      assert.equal(
        target,
        "https://poe.ninja/poe2/pob/raw/profile/code/example-1234/league/TestOne",
      );
      assert.equal(options.credentials, "omit");
      assert.equal(options.redirect, "error");
      return new Response(code());
    },
  );
  const result = matchCharacter(profile, r.character, "poe.ninja", r.url);
  assert.equal(result.url, url);
  assert.equal(result.level, 61);
  assert.deepEqual(Object.keys(result.matched), [
    "1-candlemass-the-living-rite",
    "2-ancient-vows",
  ]);
});
test("rejects misdirected links, switched profile, stale class or level, and bad exports", async () => {
  for (const link of [
    url + "Other",
    url.replace("poe.ninja", "poe.ninja.example"),
    url.replace("league", "%2E%2E"),
    url.replace("league", "x%2Fy"),
  ])
    assert.throws(() => profileLink(link, profile.name));
  await assert.rejects(
    fetchBuild(
      url,
      { ...profile, sync: { url: "other" } },
      new AbortController().signal,
    ),
    /already linked/,
  );
  assert.throws(() => decodeBuild(code(), { className: "Monk" }), /class/);
  assert.throws(() => decodeBuild(code(), { level: 62 }), /older/);
  assert.throws(() => decodeBuild(code(""), profile));
  assert.throws(() => decodeBuild("<html>", profile));
  await assert.rejects(
    fetchBuild(
      url,
      profile,
      new AbortController().signal,
      async () => new Response("", { status: 403 }),
    ),
    /403/,
  );
});

test("Ultimatum counts spent Titan nodes once and ignores the free start", () => {
  const result = (nodes) =>
    matchCharacter(profile, decodeBuild(code(nodes), profile), "poe.ninja", url)
      .matched["3-the-trials-of-chaos"];
  assert.equal(result("32534,19424,19424,17386"), undefined);
  assert.deepEqual(result("32534,19424,60634").nodes, [19424, 60634]);
});
