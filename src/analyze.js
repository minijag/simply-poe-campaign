import { observe } from "./verification.js";
import { createHash } from "node:crypto";
// Both logs contain the same timestamp, tick and process ID for a grant.
export const grantId = (line) =>
  createHash("sha256").update(line).digest("hex").slice(0, 32);
import quests from "./objectives.json" with { type: "json" };
import zones from "./zones.js";

const permanent = quests.filter((q) => q.priority === "Permanent");
export const clues = [
  [
    "G1_2",
    /^Beira of the Rotten Pack:/,
    "1-beira-of-the-rotten-pack",
    "Beira encounter",
  ],
  ["G1_12", /^The King in the Mists:/, "1-ominous-altars", "King encounter"],
  [
    "G2_2",
    /^Balbala, the Traitor:/,
    "2-map-traitor-s-passage-balbala-the-traitor",
    "Balbala encounter",
  ],
  [
    "G2_4_1",
    /^Kabala, Constrictor Queen:/,
    "2-kabala-constrictor-queen",
    "Kabala encounter",
  ],
  ["G3_6_1", /^BlackJaw:/, "3-blackjaw-the-remnant", "Blackjaw encounter"],
  [
    "G3_7",
    /^Ignagduk, the Bog Witch:/,
    "3-tribal-vengeance",
    "Ignagduk encounter",
  ],
  [
    "G4_4_1",
    /^Kaom: Ngamahu smiles/,
    "4-map-halls-of-the-dead-ancestral-tattoos",
    "Test dialogue recorded for Ngamahu. Check all three tattoo choices.",
  ],
  [
    "G4_4_1",
    /^Maata: The forest smiles/,
    "4-map-halls-of-the-dead-ancestral-tattoos",
    "Test dialogue recorded for Tawhoa. Check all three tattoo choices.",
  ],
  [
    "G4_4_1",
    /^Rakiata: Tasalio smiles/,
    "4-map-halls-of-the-dead-ancestral-tattoos",
    "Test dialogue recorded for Tasalio. Check all three tattoo choices.",
  ],
  [
    "G5_6",
    /^Thrax, Cyclops of Trarthus:/,
    "5-dear-veronica",
    "Thrax encounter",
  ],
  [
    "G5_town",
    /^Cedrus: Oh, how I've missed you, Veronica/,
    "5-dear-veronica",
    "Veronica reunion",
  ],
  [
    "G5_4",
    /^Armando, the Showman:/,
    "5-pleasure-and-pain",
    "Armando encounter",
  ],
  [
    "G5_8_2",
    /^Elwynian: I've read about this! Cursed blight/,
    "5-the-blighted",
    "Blight dialogue",
  ],
  [
    "G6_5",
    /^The Hooded One: Now, all that remains/,
    "6-oriana-the-fractured",
    "Post-Oriana dialogue",
  ],
];
function location(code) {
  return (
    zones[code] ??
    (/^Sanctum_\d+_Foyer_/.test(code)
      ? "Trial of the Sekhemas"
      : "Outside mapped areas")
  );
}
export function analyze(text) {
  const lines = text.split(/\r\n|\r|\n/);
  if (lines.at(-1) === "") lines.pop();
  const observations = [],
    visits = [],
    achievements = [],
    grants = [],
    dialogue = [],
    levels = [],
    unpairedWeapon = [],
    unknownAreas = new Set();
  const sessions = new Map();
  const peers = new Set();
  const instances = new Map();
  let seed;
  let pid,
    area,
    previous,
    pending,
    areaLevel,
    login = 0,
    start,
    end,
    generations = 0,
    matched = 0,
    otherPoints = 0;
  function reset() {
    area = previous = pending = undefined;
    login++;
  }
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(
      /^(\d{4}\/\d\d\/\d\d \d\d:\d\d:\d\d) \d+ [\da-f]+ \[(DEBUG|INFO|WARN) Client (\d+)\] (.*)$/i,
    );
    if (!m) continue;
    const [, time, kind, processId, body] = m;
    start ??= time;
    end = time;
    if (pid !== processId || /^Connected to \S+\.login\./.test(body)) {
      reset();
      pid = processId;
    }
    const ref = { line: i + 1, time, login };
    if (!sessions.has(login))
      sessions.set(login, { login, names: new Set(), first: i + 1 });
    const session = sessions.get(login);
    if (kind === "INFO") {
      const peer = body.match(/^: ([^\s:]+) has (?:joined|left) the area\.$/);
      if (peer) peers.add(peer[1]);
    }
    const source = body.startsWith("[LOADING SCREEN] (")
      ? pending
      : pending
        ? undefined
        : area;
    for (const e of observe(session, source, body, time, kind))
      observations.push({ ...ref, ...e });
    const gen = body.match(/^Generating level (\d+) area "(\w+)"/);
    if (kind === "DEBUG" && gen) {
      pending = gen[2];
      areaLevel = Number(gen[1]);
      seed = body.match(/with seed (\d+)/)?.[1];
      if (zones[pending] || /^G[1-6]_/.test(pending)) {
        generations++;
        if (!zones[pending]) unknownAreas.add(pending);
      }
      continue;
    }
    if (kind !== "INFO") continue;
    const load = body.match(/^\[LOADING SCREEN\] \((.+)\) Duration = /);
    if (load) {
      previous = area;
      area = pending && location(pending) === load[1] ? pending : undefined;
      pending = undefined;
      if (zones[area]) {
        matched++;
        const key =
          seed && seed !== "1" && !area.endsWith("_town")
            ? area + "-" + seed
            : null;
        const old = instances.get(key);
        const stamp = Date.parse(
          time.replaceAll("/", "-").replace(" ", "T") + "Z",
        );
        if (
          !session.started &&
          old &&
          old.login === login - 1 &&
          stamp >= old.stamp &&
          stamp - old.stamp < 600000
        )
          session.resume = old.login;
        if (key) instances.set(key, { login, stamp });
        visits.push({ ...ref, code: area, zone: load[1], areaLevel });
      }
      session.started = true;
      continue;
    }
    const level = body.match(/^: (.+) \(([^()]+)\) is now level (\d+)$/);
    if (level) {
      session.names.add(level[1]);
      levels.push({
        ...ref,
        name: level[1],
        className: level[2],
        level: Number(level[3]),
      });
      continue;
    }
    const zone = location(pending ? undefined : area);
    const ach = body.match(/^Achi(?:eve|ve)ment stored: (FR\w+)$/);
    if (ach) achievements.push({ ...ref, zone, id: ach[1] });
    if (/^: You have received a Genesis Tree .* Skill Point\.$/.test(body))
      otherPoints++;
    const pts = body.match(
      /^: You have received (\d+) (Weapon Set )?Passive Skill Points?\.$/,
    );
    if (pts) {
      const amount = Number(pts[1]);
      if (pts[2]) {
        const last = grants.at(-1);
        if (
          last &&
          last.line === i &&
          last.time === time &&
          last.login === login &&
          last.amount === amount
        )
          last.weaponLine = i + 1;
        else unpairedWeapon.push({ ...ref, amount });
      } else {
        const options = permanent.filter((q) => q.rewards.passive === amount);
        const local = options.find((q) => q.zone === zone);
        const prior =
          !pending && area && options.find((q) => q.zone === zones[previous]);
        const candidate = local || prior;
        grants.push({
          eventId: grantId(lines[i]),
          ...ref,
          amount,
          zone,
          previous: location(previous),
          suggestion: candidate?.id ?? null,
          basis: local
            ? "Grant in reward zone"
            : prior
              ? "Previous zone only"
              : "Unresolved",
        });
      }
    }
    if (area && !pending) {
      for (const [code, regex, id, signal] of clues) {
        if (
          code === area &&
          regex.test(body) &&
          !dialogue.some(
            (d) =>
              d.visit === visits.length && d.id === id && d.signal === signal,
          )
        )
          dialogue.push({ ...ref, visit: visits.length, id, signal });
      }
    }
  }
  for (const session of sessions.values()) {
    const names = [...session.names].filter((n) => !peers.has(n));
    const resume = sessions.get(session.resume);
    if (names.length === 1) {
      session.owner = names[0];
      session.reason = "Single non-visitor name in level messages";
    } else if (!session.names.size && resume?.owner && !resume.inferred) {
      session.owner = resume.owner;
      session.inferred = true;
      session.reason = "Same instance after reconnect within ten minutes";
    }
  }
  for (const events of [
    visits,
    observations,
    dialogue,
    achievements,
    grants,
    unpairedWeapon,
  ]) {
    for (const e of events) {
      const session = sessions.get(e.login);
      e.character = session.owner ?? null;
      e.attribution = session.reason ?? "Unassigned";
    }
  }
  const ownLevels = levels.filter(
    (l) => l.name === sessions.get(l.login).owner,
  );
  const characters = [...new Set(ownLevels.map((l) => l.name))];
  const profiles = [...characters, null].map((character) => {
    const group = (arr) => arr.filter((e) => e.character === character);
    const evidence = group(dialogue),
      points = group(grants),
      areas = group(visits),
      badges = group(achievements);
    const history = ownLevels.filter((l) => l.name === character);
    // Only suggest a delayed turn-in when a matching clue precedes the grant.
    // Never use another profile's events to fill gaps.
    const used = new Set(points.map((g) => g.suggestion).filter(Boolean));
    for (const g of points) {
      if (g.suggestion || !character) continue;
      const act =
        g.zone === zones.G2_town ? 2 : g.zone === zones.G6_town ? 6 : null;
      if (!act) continue;
      const candidates = permanent.filter(
        (q) =>
          q.act === act && q.rewards.passive === g.amount && !used.has(q.id),
      );
      const clues = evidence.filter(
        (e) =>
          e.login === g.login &&
          e.line < g.line &&
          candidates.some((q) => q.id === e.id),
      );
      const nearby = clues.findLast((e) => g.line - e.line < 350);
      if (nearby) {
        g.suggestion = nearby.id;
        g.basis = "Earlier dialogue at line " + nearby.line + " in this login";
      } else if (
        candidates.length === 1 &&
        areas.some((a) => a.line < g.line && a.zone === candidates[0].zone)
      ) {
        g.suggestion = candidates[0].id;
        g.basis = "Weak inference by elimination within act";
      }
      if (g.suggestion) used.add(g.suggestion);
    }
    const coverage = quests.map((q) => {
      const arrivals = areas.filter((v) => v.zone === q.zone);
      return {
        id: q.id,
        name: q.name,
        priority: q.priority,
        zone: q.zone,
        visits: arrivals.length,
        lastVisit: arrivals.at(-1)?.line ?? null,
        signals: evidence.filter((d) => d.id === q.id).map((d) => d.line),
        possibleGrants: points
          .filter((g) => g.suggestion === q.id)
          .map((g) => g.line),
      };
    });
    return {
      character,
      levels: history,
      coverage,
      grants: points,
      achievements: badges,
      dialogue: evidence,
      visits: areas,
      observations: group(observations),
      unpairedWeapon: group(unpairedWeapon),
    };
  });
  return {
    scope:
      "Whole log across characters. Suggestions are not quest completions.",
    start,
    end,
    lines: lines.length,
    generations,
    matched,
    distinctZones: new Set(visits.map((v) => v.code)).size,
    unknownAreas: [...unknownAreas],
    otherPoints,
    profiles,
    excludedVisitorLevels: levels.filter((l) => peers.has(l.name)).length,
    ambiguousLevels: levels.filter(
      (l) => !peers.has(l.name) && !sessions.get(l.login).owner,
    ).length,
  };
}
