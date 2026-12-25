import {
  observe,
  resetEvidence,
  recordArrival,
  addEvidence,
  mergeEvidence,
  assessment,
  methodFor,
} from "./verification.js";
import fs from "node:fs";
import { matchCharacter } from "./character-sync.js";
import { Worker } from "node:worker_threads";
import { join, dirname, basename } from "node:path";
import { createHash } from "node:crypto";
import { analyze, clues, grantId } from "./analyze.js";
import objectives from "./objectives.json" with { type: "json" };
import baseLevels from "./area-levels.json" with { type: "json" };
import zones, { zoneActs } from "./zones.js";

const quests = objectives.map((q) => ({
  ...q,
  baseLevel: baseLevels[q.zone],
  method: methodFor(q),
}));
const important = quests.filter(
  (q) =>
    q.priority === "Permanent" || (q.priority === "Unlock" && !q.prerequisite),
);
const known = new Map(quests.map((q) => [q.id, q]));

// Keep the row order stable. The UI uses each row's index as its status ID.
// prettier-ignore
const notificationRules = [
  { status: "Confirmed",          onArrival: false, whenMissed: false },
  { status: "Likely completed",   onArrival: false, whenMissed: false },
  { status: "Needs verification", onArrival: true,  whenMissed: true  },
  { status: "Potentially missed", onArrival: true,  whenMissed: true  },
  { status: "No evidence",        onArrival: true,  whenMissed: true  },
];
export const states = notificationRules.map((rule) => rule.status);
const potentiallyMissed = states.indexOf("Potentially missed");
const noEvidence = states.indexOf("No evidence");

// Estimated level-gap penalty. The safe range is inclusive and based on
// character level, not the area's campaign baseline.
function xpRange(level) {
  if (!Number.isInteger(level) || level < 1) return null;
  const gap = Math.min(9, 3 + Math.floor(level / 16));
  return { min: Math.max(1, level - gap), max: level + gap };
}
export function xpWarning(level, area) {
  const range = xpRange(level);
  if (!range || !area) return null;
  const { code, areaLevel, zone, loadedName } = area;
  if (!Number.isInteger(areaLevel) || areaLevel < 1 || !code) return null;
  if (/_town$|^Hideout|Hub/i.test(code)) return null;
  if (zones[code] && zones[code] !== zone) return null;
  const name = zone || loadedName;
  if (!name) return null;
  if (areaLevel >= range.min && areaLevel <= range.max) return null;
  return {
    zone: name,
    level,
    areaLevel,
    direction: level < areaLevel ? "underleveled" : "overleveled",
    ...range,
  };
}

// Arrival tips also cover story objectives and prerequisite steps.
export function zoneObjectives(character) {
  if (!character.zone) return [];
  return quests.filter((quest) => {
    if (quest.zone !== character.zone) return false;
    if (!["Permanent", "Unlock", "Main Story"].includes(quest.priority))
      return false;
    const { state } = evaluateObjective(character, quest);
    return notificationRules[state].onArrival;
  });
}
const achievementQuest = {
  FRGemSkull1: "1-ominous-altars",
  FRGemSkull2: "3-tribal-vengeance",
  FRAscend1: "2-ascent-to-power",
  FRAscend2: "3-the-trials-of-chaos",
};
// Keep the earliest evidence, even if a later replay reaches the refuge again.
function rememberFinish(p, finish) {
  if (!finish) return;
  const old = p.campaign;
  if (!old || (finish.time && (!old.time || finish.time < old.time))) {
    p.campaign = { ...finish };
  } else if (finish.time === old.time && !old.level && finish.level) {
    p.campaign = { ...old, level: finish.level };
  }
}
function campaignEvent(p, e, level) {
  let source;
  if (e.type === "badge" && e.id === "FRAct6Complete")
    source = "Act 6 achievement";
  else if (e.type === "zone" && e.zone === zones.G_Endgame_Town)
    source = "Entered The Ziggurat Refuge";
  else if (
    e.type === "evidence" &&
    e.id === "6-the-edge-of-oblivion" &&
    e.confidence === "confirmed"
  )
    source = "The Hooded One confirmed The Beast’s defeat";
  if (source)
    rememberFinish(p, { source, time: e.time || null, level: level || null });
}
function blank(name) {
  return {
    name,
    zone: "",
    previous: "",
    visited: [],
    signals: {},
    likely: {},
    confirmed: [],
    notified: [],
    dismissed: [],
    achievements: [],
    points: 0,
    grants: {},
    level: 0,
    className: "",
  };
}
function achievement(p, id, zone) {
  if (!p.achievements.includes(id)) p.achievements.push(id);
  if (zone) (p.badgeZones ??= {})[id] = zone;
  const q = achievementQuest[id];
  if (
    q &&
    (id !== "FRAscend1" || zone === "Trial of the Sekhemas") &&
    (id !== "FRAscend2" || zone === "The Trial of Chaos")
  )
    p.likely[q] = "Achievement recorded • " + id;
}
export function evaluateObjective(p, q) {
  const result = assessment(p, q);
  const tracked = important.some((item) => item.id === q.id);
  const passed =
    p.zone !== q.zone &&
    tracked &&
    (p.visited.includes(q.zone) ||
      q.reviewAt?.some((code) => p.visited.includes(zones[code])) ||
      p.visited.some((z) => zoneActs.get(z) > q.act) ||
      p.achievements.includes("FRAct" + q.act + "Complete"));
  result.state ??= passed ? potentiallyMissed : noEvidence;
  // Only permanent rewards and unlocks can trigger missed-reward reminders.
  result.canRemind = tracked && notificationRules[result.state].whenMissed;
  // Future zones also have no evidence. Wait for a missed-zone trigger
  // before putting those objectives in Check rewards.
  result.review =
    result.canRemind &&
    (result.state !== noEvidence || p.notified.includes(q.id));
  return result;
}
export function status(p, q) {
  return evaluateObjective(p, q).state;
}
// Only route-dependent campaign areas use observed levels. Repeatable
// ascendancy trials have their own scaling and keep their campaign position.
function rememberLevel(p, { zone, areaLevel, time }) {
  const act = zoneActs.get(zone);
  if (
    ![2, 4].includes(act) ||
    zone === "Trial of the Sekhemas" ||
    !baseLevels[zone] ||
    !areaLevel ||
    !time
  )
    return;
  p.areaLevels ??= {};
  if (!p.areaLevels[zone] || time >= p.areaLevels[zone].time)
    p.areaLevels[zone] = { areaLevel, time };
}
function mergeLevels(p, other) {
  for (const [zone, info] of Object.entries(other.areaLevels ?? {}))
    rememberLevel(p, { zone, ...info });
}
function visit(p, zone) {
  if (zone === p.zone) return;
  p.previous = p.zone;
  p.zone = zone;
  if (zone && !p.visited.includes(zone)) p.visited.push(zone);
}
function recordGrant(p, id, amount) {
  p.grants ??= {};
  if (id && p.grants[id]) return false;
  if (id) p.grants[id] = amount;
  p.points += amount;
  return true;
}
export function bootstrap(data) {
  const p = blank(data.character);
  for (const event of [
    ...data.visits
      .filter((v) => v.zone === zones.G_Endgame_Town)
      .map((v) => ({ ...v, type: "zone" })),
    ...data.achievements
      .filter((a) => a.id === "FRAct6Complete")
      .map((a) => ({ ...a, type: "badge" })),
    ...(data.observations ?? []).filter(
      (e) => e.id === "6-the-edge-of-oblivion",
    ),
  ]) {
    const level = data.levels.findLast((l) => l.line <= event.line)?.level;
    campaignEvent(p, event, level);
  }
  for (const v of data.visits) {
    rememberLevel(p, v);
    recordArrival(p, v.zone, v.time);
    visit(p, v.zone);
  }
  for (const a of data.achievements) achievement(p, a.id, a.zone);
  for (const e of data.observations ?? []) addEvidence(p, e);
  for (const d of data.dialogue) p.signals[d.id] = d.signal;
  for (const g of data.grants) {
    if (g.eventId && g.weaponLine && g.amount === 2)
      (p.pairedGrants ??= {})[g.eventId] = true;
    if (!recordGrant(p, g.eventId, g.amount)) continue;
    if (g.suggestion) {
      if (g.basis.startsWith("Weak")) p.signals[g.suggestion] ??= g.basis;
      else p.likely[g.suggestion] = g.basis;
    }
  }
  const l = data.levels.at(-1);
  if (l) {
    p.level = l.level;
    p.className = l.className;
  }
  return p;
}
export function parseLine(line, reader) {
  const m = line.match(
    /^(\d{4}\/\d\d\/\d\d \d\d:\d\d:\d\d) \d+ [\da-f]+ \[(DEBUG|INFO|WARN) Client (\d+)\] (.*)$/i,
  );
  if (!line) return []; // The log tailer can split a grant pair across reads.
  const pendingGrant = reader.pendingGrant;
  delete reader.pendingGrant;
  if (!m) return [];
  const [, time, kind, pid, body] = m;
  const events = [];
  if (
    (reader.pid && reader.pid !== pid) ||
    /^Connected to \S+\.login\./.test(body)
  ) {
    resetEvidence(reader);
    reader.seen = [];
    reader.pending = null;
    reader.area = null;
    reader.seed = null;
    reader.peers = [];
    events.push({ type: "login" });
  }
  reader.pid = pid;
  const source = body.startsWith("[LOADING SCREEN] (")
    ? reader.pending
    : reader.pending
      ? undefined
      : reader.area;
  events.push(...observe(reader, source, body, time, kind));
  const gen = body.match(/^Generating level (\d+) area "(\w+)"/);
  if (kind === "DEBUG" && gen) {
    reader.pending = gen[2];
    reader.areaLevel = Number(gen[1]);
    reader.seed = body.match(/with seed (\d+)/)?.[1] ?? null;
  }
  if (kind !== "INFO") return events;
  const load = body.match(/^\[LOADING SCREEN\] \((.+)\) Duration = /);
  if (load && reader.pending) {
    const code = reader.pending;
    reader.pending = null;
    reader.area = code;
    const zone =
      zones[code] === load[1]
        ? load[1]
        : code.startsWith("Sanctum_")
          ? "Trial of the Sekhemas"
          : "";
    events.push({
      type: "zone",
      code,
      zone,
      loadedName: load[1],
      time,
      areaLevel: reader.areaLevel,
      seed: reader.seed,
    });
  }
  const level = body.match(
    /^: ([^\s:]{1,48}) \(([^()]{1,48})\) is now level (\d+)$/,
  );
  const peer = body.match(/^: ([^\s:]+) has (?:joined|left) the area\.$/);
  if (peer && !reader.peers.includes(peer[1])) reader.peers.push(peer[1]);
  if (level && !reader.peers.includes(level[1]))
    events.push({
      type: "level",
      name: level[1],
      className: level[2],
      level: Number(level[3]),
    });
  const death = body.match(
    /^: ([^\s:]{1,48}) has (?:been slain|committed suicide)\.$/,
  );
  if (death && !reader.peers.includes(death[1]))
    events.push({ type: "death", name: death[1] });
  const a = body.match(/^Achi(?:eve|ve)ment stored: (FR\w+)$/);
  if (a) events.push({ type: "badge", id: a[1], time });
  if (body === ": You have received 2 Passive Skill Points.") {
    const eventId = grantId(line);
    reader.pendingGrant = { time, pid, eventId };
    events.push({ type: "points", eventId });
  } else if (
    body === ": You have received 2 Weapon Set Passive Skill Points." &&
    pendingGrant?.time === time &&
    pendingGrant.pid === pid
  ) {
    events.push({ type: "pairedGrant", eventId: pendingGrant.eventId });
  }
  if (!reader.pending)
    for (const [code, regex, id, signal] of clues)
      if (reader.area === code && regex.test(body))
        events.push({ type: "signal", id, signal });
  return events;
}
export function apply(p, e) {
  const alerts = [];
  campaignEvent(p, e, p.level);
  if (e.type === "level" && p.name === e.name) {
    p.level = e.level;
    p.className = e.className;
  }
  if (e.type === "evidence") addEvidence(p, e);
  if (e.type === "badge") achievement(p, e.id, p.zone);
  if (e.type === "signal") p.signals[e.id] = e.signal;
  if (e.type === "pairedGrant" && p.grants?.[e.eventId] === 2)
    (p.pairedGrants ??= {})[e.eventId] = true;
  if (e.type === "points") {
    if (!recordGrant(p, e.eventId, 2)) return alerts;
    const candidates = important.filter((q) => q.rewards.passive === 2);
    const q =
      candidates.find((q) => q.zone === p.zone) ||
      candidates.find((q) => q.zone === p.previous);
    if (q)
      p.likely[q.id] =
        "Two passive points logged " +
        (q.zone === p.zone ? "here" : "after leaving this zone");
  }
  if (e.type === "zone") {
    rememberLevel(p, e);
    recordArrival(p, e.zone, e.time);
  }
  if (e.type === "zone" && e.zone !== p.zone) {
    const from = p.zone;
    visit(p, e.zone);
    p.last = e.time;
    for (const q of important) {
      if (q.zone === e.zone) {
        p.notified = p.notified.filter((id) => id !== q.id);
        p.dismissed = p.dismissed.filter((id) => id !== q.id);
        continue;
      }
      const leaving = from === q.zone;
      const nextAct =
        from && zoneActs.get(from) === q.act && zoneActs.get(e.zone) > q.act;
      if (!(leaving || nextAct || q.reviewAt?.includes(e.code))) continue;
      if (
        !evaluateObjective(p, q).canRemind ||
        p.notified.includes(q.id) ||
        p.dismissed.includes(q.id)
      )
        continue;
      p.notified.push(q.id);
      alerts.push(q.id);
    }
  }
  return alerts;
}
// Area-only guesses get an isolated copy. No quest changes reach disk in a
// character file until the game identifies the owner or the player selects one.
function replay(profile, events) {
  const copy = structuredClone(profile);
  copy.previous = "";
  if (events.some((e) => e.type === "zone")) copy.zone = "";
  const alerts = events.flatMap((e) => apply(copy, e));
  return { copy, alerts };
}
function recentInstance(a, b) {
  if (
    !a?.seed ||
    a.seed === "1" ||
    a.seed !== b.seed ||
    a.code !== b.code ||
    !zones[b.code] ||
    b.code.endsWith("_town")
  )
    return false;
  const stamp = (t) =>
    Date.parse(t.replaceAll("/", "-").replace(" ", "T") + "Z");
  const elapsed = stamp(b.time) - stamp(a.time);
  return elapsed >= 0 && elapsed < 600000;
}
function atomic(path, data) {
  fs.writeFileSync(path + ".tmp", JSON.stringify(data, null, 2));
  fs.renameSync(path + ".tmp", path);
}
const key = (name) =>
  createHash("sha256").update(name).digest("hex").slice(0, 20);
function pair(path) {
  if (!/^(latest)?client\.txt$/i.test(basename(path)))
    throw Error(
      "Choose Client.txt or LatestClient.txt from the game logs folder.",
    );
  return {
    file: join(dirname(path), "LatestClient.txt"),
    historyFile: join(dirname(path), "Client.txt"),
  };
}
function prefix(fd, offset) {
  return createHash("sha256")
    .update(readAt(fd, 0, Math.min(128, offset)))
    .digest("hex");
}
function readAt(fd, offset, len) {
  const b = Buffer.alloc(len);
  return b.subarray(0, fs.readSync(fd, b, 0, len, offset));
}
// On upgrade translate the old checkpoint only when both ends of the
// overlapping region match. Never scan the archive to start monitoring.
function migrate(s, fd, size) {
  let archive;
  try {
    archive = fs.openSync(s.historyFile, "r");
    const stat = fs.fstatSync(archive, { bigint: true });
    if (s.legacy.id !== String(stat.ino) + ":" + stat.birthtimeNs) return;
    const start = Number(stat.size) - size;
    const offset = s.legacy.offset - start;
    if (start < 0 || offset <= 0 || offset > size) return;
    const n = Math.min(256, offset);
    for (const pos of [0, offset - n]) {
      if (!readAt(fd, pos, n).equals(readAt(archive, start + pos, n))) return;
    }
    return offset;
  } catch {
    return;
  } finally {
    if (archive !== undefined) fs.closeSync(archive);
  }
}
export class Monitor {
  constructor(dir, file, notify) {
    this.dir = dir;
    this.notify = notify;
    this.profiles = new Map();
    fs.mkdirSync(join(dir, "characters"), { recursive: true });
    this.settings = join(dir, "monitor.json");
    for (const entry of fs.readdirSync(join(dir, "characters"))) {
      if (!/^[a-f0-9]{20}\.json$/.test(entry)) continue;
      const p = JSON.parse(
        fs.readFileSync(join(dir, "characters", entry), "utf8"),
      );
      // Legacy saves lack the level at completion. Never substitute today's level.
      if (!p.campaign) {
        const boss = p.records?.["6-the-edge-of-oblivion"]?.confirmed;
        if (boss)
          campaignEvent(p, {
            type: "evidence",
            id: "6-the-edge-of-oblivion",
            confidence: "confirmed",
            time: boss.time,
          });
        if (p.visited.includes(zones.G_Endgame_Town))
          campaignEvent(p, {
            type: "zone",
            zone: zones.G_Endgame_Town,
            time: p.firstVisits?.[zones.G_Endgame_Town],
          });
        if (p.achievements.includes("FRAct6Complete"))
          campaignEvent(p, { type: "badge", id: "FRAct6Complete" });
      }
      // A later encounter with Matiki cannot tell which island held his cage.
      const krutog = p.records?.["4-land-of-the-kin"];
      if (krutog?.confirmed?.note.startsWith("Matiki was free and present"))
        delete krutog.confirmed;
      // The old quest combined Balbala and the trial. Dialogue belongs to the boss.
      if (p.signals["2-ascent-to-power"] === "Balbala encounter") {
        p.signals["2-map-traitor-s-passage-balbala-the-traitor"] =
          "Balbala encounter";
        delete p.signals["2-ascent-to-power"];
      }
      const tattoos = quests.find((q) => q.legacyTests);
      if (!p.mapVersion) {
        if (
          tattoos.legacyTests.every((id) => p.confirmed.includes(id)) &&
          !p.confirmed.includes(tattoos.id)
        )
          p.confirmed.push(tattoos.id);
        p.mapVersion = 1;
      }
      this.profiles.set(p.name, p);
    }
    this.s = fs.existsSync(this.settings)
      ? JSON.parse(fs.readFileSync(this.settings, "utf8"))
      : {
          file,
          enabled: true,
          offset: 0,
          reader: { peers: [] },
          buffer: [],
          active: null,
        };
    if (this.s.file && !this.s.historyFile) {
      const s = this.s;
      if (s.fileId && basename(s.file).toLowerCase() === "client.txt") {
        s.legacy = { id: s.fileId, offset: s.offset };
        s.fileId = null;
      }
      Object.assign(s, pair(s.file));
    }
    this.error = "";
    this.changed = true;
    this.first = true;
  }
  choose(path) {
    if (this.scanning)
      throw Error(
        "Wait for history analysis to finish before changing folders.",
      );
    const files = pair(path);
    this.needsLocation = false;
    this.changed = true;
    if (files.file === this.s.file) return;
    this.begin();
    Object.assign(this.s, files, {
      fileId: null,
      offset: 0,
      prefix: null,
      legacy: null,
      history: null,
    });
    this.save();
    this.tick();
  }
  merge(past, live = false) {
    const p = this.profiles.get(past.name) ?? blank(past.name);
    rememberFinish(p, past.campaign);
    mergeLevels(p, past);
    mergeEvidence(p, past);
    for (const field of ["visited", "achievements"])
      p[field] = [...new Set([...past[field], ...p[field]])];
    for (const field of ["signals", "likely", "badgeZones"])
      p[field] = { ...past[field], ...p[field] };
    // Pre-upgrade profiles have a total but no individual grant IDs.
    p.grants = { ...past.grants, ...p.grants };
    p.pairedGrants = { ...past.pairedGrants, ...p.pairedGrants };
    p.points = Math.max(
      p.points,
      Object.values(p.grants).reduce((sum, n) => sum + n, 0),
    );
    if (past.level > p.level) {
      p.level = past.level;
      p.className = past.className;
    }
    if (live || (!p.zone && !p.last && this.s.active !== p.name)) {
      p.zone = past.zone;
      p.previous = past.previous;
    }
    this.profiles.set(p.name, p);
    atomic(join(this.dir, "characters", key(p.name) + ".json"), p);
  }
  async analyzeHistory() {
    if (!this.s.historyFile)
      throw Error("Choose your Path of Exile 2 folder first.");
    if (this.scanning) throw Error("Already analyzing Client.txt.");
    this.scanning = true;
    this.changed = true;
    try {
      const result = await new Promise((resolve, reject) => {
        const worker = new Worker(
          new URL("./history-worker.js", import.meta.url),
          { workerData: this.s.historyFile },
        );
        worker.once("message", resolve);
        worker.once("error", reject);
        worker.once("exit", () =>
          reject(Error("History analysis stopped before completion.")),
        );
      });
      const { profiles, ...summary } = result;
      for (const p of profiles) this.merge(p);
      this.s.history = { ...summary, names: profiles.map((p) => p.name) };
      if (!this.s.active && this.s.buffer.length) {
        const dirty = new Set();
        this.resolve(dirty);
        for (const p of dirty) this.save(p);
      }
      this.save();
    } finally {
      this.scanning = false;
      this.changed = true;
    }
  }
  save(p) {
    if (p) atomic(join(this.dir, "characters", key(p.name) + ".json"), p);
    atomic(this.settings, this.s);
    this.changed = true;
  }
  get displayed() {
    const s = this.s;
    if (s.active) return this.profiles.get(s.active);
    const p = this.profiles.get(s.guess);
    return p || s.buffer.some((e) => e.type === "zone")
      ? replay(p ?? blank("Unassigned session"), s.buffer).copy
      : null;
  }
  guess(zone) {
    if (!zone || zone === zones.G1_1) return null;
    const profiles = [...this.profiles.values()];
    const exact = profiles.filter((p) => p.zone === zone);
    if (exact.length === 1) return exact[0].name;
    const act = zoneActs.get(zone);
    if (!act || exact.length) return null;
    const same = profiles.filter((p) => zoneActs.get(p.zone) === act);
    return same.length === 1 ? same[0].name : null;
  }
  identify() {
    const s = this.s;
    const first = s.buffer.find((e) => e.type === "zone");
    const names = [
      ...new Set(
        s.buffer
          .filter(
            (e) =>
              ["level", "death"].includes(e.type) &&
              !s.reader.peers.includes(e.name),
          )
          .map((e) => e.name),
      ),
    ];
    if (names.length > 1) return null;
    if (names.length === 1) {
      const name = names[0],
        p = this.profiles.get(name);
      const levels = s.buffer.filter(
        (e) => e.type === "level" && e.name === name,
      );
      if (!p && !(first?.code === "G1_1" && levels[0]?.level === 2))
        return null;
      if (p && levels.some((e) => e.level < p.level || e.level > 100))
        return null;
      return {
        name,
        reason: levels.length ? "Level message" : "Death message",
      };
    }
    if (
      first &&
      s.lastOwner &&
      this.profiles.has(s.lastOwner) &&
      recentInstance(s.lastZone, first) &&
      !s.reader.peers.includes(s.lastOwner)
    )
      return { name: s.lastOwner, reason: "Reconnected to same instance" };
    return null;
  }
  // Resolve a batch after parsing the whole read, including party announcements.
  resolve(dirty) {
    const s = this.s;
    const first = s.buffer.find((e) => e.type === "zone");
    const match = this.identify();
    if (!match) {
      if (!s.guess && first) s.guess = this.guess(first.zone);
      if (
        s.buffer.some(
          (e) =>
            e.name && e.name !== s.guess && !s.reader.peers.includes(e.name),
        )
      )
        s.guess = null;
      if (s.reader.peers.includes(s.guess)) s.guess = null;
    } else {
      s.active = match.name;
      s.reason = match.reason;
      s.guess = null;
    }
    const name = s.active || s.guess;
    if (!name && !first) return [];
    const { copy, alerts } = replay(
      this.profiles.get(name) ?? blank(name || "Unassigned session"),
      s.buffer,
    );
    const fresh = alerts.filter((id) => !s.shown?.includes(id));
    if (s.active) {
      this.profiles.set(name, copy);
      dirty.add(copy);
      s.buffer = [];
      s.shown = [];
    } else s.shown = alerts;
    return fresh;
  }
  begin() {
    const s = this.s;
    if (!s.active && s.buffer?.some((e) => e.type === "zone")) {
      s.unassigned ??= [];
      s.unassigned.push({ guess: s.guess, events: s.buffer });
    }
    if (s.active) {
      s.lastOwner = s.active;
      s.lastZone = s.zoneEvent;
    } else if (s.zoneEvent) {
      s.lastOwner = null;
      s.lastZone = null;
    }
    s.zoneEvent = null;
    s.active = null;
    s.guess = null;
    s.reason = null;
    s.buffer = [];
    s.shown = [];
  }
  assign(index, name) {
    const run = this.s.unassigned?.[index],
      p = this.profiles.get(name);
    if (!run || !p) return;
    const history = replay(p, run.events).copy;
    rememberFinish(p, history.campaign);
    mergeLevels(p, history);
    mergeEvidence(p, history);
    for (const field of [
      "points",
      "grants",
      "pairedGrants",
      "signals",
      "likely",
      "achievements",
      "badgeZones",
      "visited",
    ])
      p[field] = history[field];
    this.s.unassigned.splice(index, 1);
    this.save(p);
  }
  select(name) {
    const s = this.s;
    if (!name || name.length > 48 || /[\s<>:]/.test(name))
      throw Error("Enter a character name without spaces.");
    let p = this.profiles.get(name);
    if (!p) {
      p = blank(name);
      this.profiles.set(name, p);
    }
    if (s.active !== name) {
      if (s.active) {
        resetEvidence(s.reader);
        s.reader.seen = [];
      }
      p.previous = "";
      if (s.buffer.some((e) => e.type === "zone")) p.zone = "";
    }
    s.active = name;
    s.guess = null;
    s.reason = "Manual selection";
    s.shown = [];
    const buffered = s.buffer.splice(0);
    const alerts = buffered.flatMap((e) => apply(p, e));
    this.save(p);
    this.send(
      alerts,
      false,
      false,
      buffered.some((e) => e.type === "zone"),
    );
  }
  edit(name, id, action) {
    id = known.get(id)?.completionOf ?? id;
    if (!known.has(id) || name !== (this.s.active || this.s.guess)) return;
    if (!this.s.active) this.select(name);
    const p = this.profiles.get(name);
    if (!p) return;
    if (action === "undo" && assessment(p, known.get(id)).automatic) {
      p.overrides ??= [];
      if (!p.overrides.includes(id)) p.overrides.push(id);
    }
    if (action === "confirm" || action === "restore")
      p.overrides = p.overrides?.filter((x) => x !== id);
    if (action === "confirm" && !p.confirmed.includes(id)) p.confirmed.push(id);
    if (action === "undo") p.confirmed = p.confirmed.filter((i) => i !== id);
    if (action === "dismiss" && !p.dismissed.includes(id)) p.dismissed.push(id);
    if (action === "reopen") p.dismissed = p.dismissed.filter((i) => i !== id);
    this.save(p);
  }
  syncCharacter(name, response, source, url) {
    if (!name || this.s.active !== name || this.s.guess)
      throw Error("Select the character again before syncing.");
    const p = this.profiles.get(name);
    if (!p) throw Error("Character profile not found.");
    const result = matchCharacter(p, response, source, url);
    const before = this.snapshot().profiles.find(
      (profile) => profile.name === name,
    );
    const updated = {
      ...p,
      sync: { ...result, matched: { ...p.sync?.matched, ...result.matched } },
    };
    const verified = quests.filter(
      (q) =>
        before.outstanding.includes(q.id) &&
        evaluateObjective(updated, q).state === 0,
    );
    updated.sync.snapshotIds = Object.keys(result.matched);
    updated.sync.newIds = verified.map((q) => q.id);
    this.save(updated);
    this.profiles.set(name, updated);
    return {
      name,
      source,
      sync: updated.sync,
      matched: Object.keys(result.matched).length,
      before: before.outstanding.length,
      verified: verified.map((q) => ({
        name: q.name,
        zone: q.zone,
        direct: Boolean(result.matched[q.id]),
      })),
    };
  }
  get currentXpWarning() {
    const s = this.s;
    if (!s.active || s.reader.pending) return null;
    return xpWarning(this.profiles.get(s.active)?.level, s.zoneEvent);
  }
  send(ids, entered = false, prompt = false, checkXp = entered) {
    if (!this.s.enabled || (!entered && !ids.length && !prompt && !checkXp))
      return;
    const p = this.displayed;
    if (!p) {
      if (prompt) this.notify({ prompt: true });
      return;
    }
    const rows = [...new Set(ids)]
      .map((id) => known.get(id))
      .filter(
        (q) =>
          q &&
          evaluateObjective(p, q).review &&
          p.zone !== q.zone &&
          !p.dismissed.includes(q.id),
      );
    const arrival = entered ? zoneObjectives(p) : [];
    const xp = checkXp ? this.currentXpWarning : null;
    if (rows.length || arrival.length || xp)
      this.notify({
        xp,
        entered,
        name: p.name,
        provisional: !!this.s.guess,
        rows,
        arrival,
        zone: p.zone,
      });
  }
  tick() {
    const s = this.s;
    if (!s.file) {
      this.error = "Choose your Path of Exile 2 folder.";
      return;
    }
    let fd;
    try {
      fd = fs.openSync(s.file, "r");
      const stat = fs.fstatSync(fd, { bigint: true });
      const size = Number(stat.size),
        fileId = String(stat.ino) + ":" + stat.birthtimeNs;
      if (s.legacy) {
        const offset = migrate(s, fd, size);
        delete s.legacy;
        if (offset) {
          s.offset = offset;
          s.fileId = fileId;
          s.prefix = prefix(fd, offset);
          this.save();
        }
      }
      const replaced = s.prefix && prefix(fd, s.offset) !== s.prefix;
      if (!s.fileId || s.fileId !== fileId || size < s.offset || replaced) {
        const bytes = Buffer.alloc(size);
        const n = fs.readSync(fd, bytes, 0, size, 0);
        const end = bytes.lastIndexOf(10, n - 1) + 1;
        const text = bytes.toString("utf8", 0, end);
        this.begin();
        s.reader = { peers: [] };
        s.lastOwner = null;
        s.lastZone = null;
        {
          const report = analyze(text);
          let latest = 0;
          for (const data of report.profiles) {
            if (!data.character) continue;
            const p = bootstrap(data);
            this.merge(p, true);
          }
          const lines = text.split(/\r\n|\r|\n/);
          for (let i = 0; i < lines.length; i++) {
            for (const event of parseLine(lines[i], s.reader))
              if (event.type === "login") {
                latest = i + 1;
                s.zoneEvent = null;
              } else if (event.type === "zone") s.zoneEvent = event;
          }
          const current = report.profiles.find(
            (d) => d.character && d.visits.at(-1)?.line > latest,
          );
          if (current) {
            s.active = current.character;
            s.reason = "Imported session";
            const selected = this.profiles.get(s.active);
            if (s.reader.area && !zones[s.reader.area]) selected.zone = "";
          } else {
            s.reader = { peers: [] };
            for (const line of lines.slice(latest))
              for (const e of parseLine(line, s.reader)) {
                if (e.type !== "login") s.buffer.push(e);
              }
          }
        }
        if (!s.active && s.buffer.length) {
          const dirty = new Set();
          s.zoneEvent = s.buffer.findLast((e) => e.type === "zone");
          this.resolve(dirty);
          for (const p of dirty)
            atomic(join(this.dir, "characters", key(p.name) + ".json"), p);
        }
        s.fileId = fileId;
        s.offset = end;
        s.prefix = end ? prefix(fd, end) : null;
        this.save();
        if (!this.first) this.send([], !!s.zoneEvent, !s.active && !s.guess);
      } else if (size > s.offset) {
        const buf = Buffer.alloc(Math.min(size - s.offset, 4 * 1024 * 1024));
        const n = fs.readSync(fd, buf, 0, buf.length, s.offset);
        const end = buf.lastIndexOf(10, n - 1) + 1;
        if (end) {
          const previousXp = this.currentXpWarning;
          let alerts = [],
            entered = false,
            prompt = false;
          const dirty = new Set();
          for (const line of buf.toString("utf8", 0, end).split(/\r\n|\r|\n/)) {
            for (const event of parseLine(line, s.reader)) {
              if (event.type === "login") {
                this.begin();
                alerts = [];
                entered = false;
                prompt = false;
                this.changed = true;
                continue;
              }
              if (event.type === "zone") {
                entered = true;
                s.zoneEvent = event;
              }
              if (!s.active) {
                if (
                  event.type === "zone" &&
                  !s.buffer.some((e) => e.type === "zone")
                )
                  prompt = true;
                s.buffer.push(event);
                continue;
              }
              const p = this.profiles.get(s.active);
              if (event.type === "level" && event.name !== s.active) {
                // A different name alone may be an unannounced party member.
                // Never switch an established session on this single signal.
                continue;
              }
              alerts.push(...apply(p, event));
              dirty.add(p);
            }
          }
          if (!s.active && s.buffer.length) {
            alerts.push(...this.resolve(dirty));
            if (this.displayed) prompt = false;
          }
          s.offset += end;
          if (s.offset - end < 128) s.prefix = prefix(fd, s.offset);
          for (const p of dirty)
            atomic(join(this.dir, "characters", key(p.name) + ".json"), p);
          atomic(this.settings, s);
          if (dirty.size || !s.active) this.changed = true;
          if (!this.first) {
            const crossedLimit =
              this.currentXpWarning?.direction !== previousXp?.direction;
            this.send(alerts, entered, prompt, entered || crossedLimit);
          }
        }
      }
      this.first = false;
      if (this.error) {
        this.needsLocation = false;
        this.error = "";
        this.changed = true;
      }
    } catch (e) {
      if (this.error !== e.message) {
        this.error = e.message;
        this.changed = true;
      }
    } finally {
      if (fd !== undefined) fs.closeSync(fd);
    }
  }
  snapshot() {
    const s = this.s;
    const preview = s.guess ? this.displayed : null;
    return {
      unassigned: (s.unassigned ?? []).map(({ events }) => {
        const first = events.find((e) => e.type === "zone");
        return {
          time: first?.time,
          zone: first?.zone || "Outside campaign",
          count: events.length,
        };
      }),
      file: s.file,
      needsLocation: !!this.needsLocation,
      historyFile: s.historyFile,
      scanning: !!this.scanning,
      history: s.history,
      enabled: s.enabled,
      error: this.error,
      active: s.active || s.guess,
      provisional: !!s.guess,
      reason: s.reason,
      pending: s.buffer.length,
      hint: s.buffer.findLast((e) => e.type === "level")?.name,
      profiles: [...this.profiles.values()]
        .map((p) => (preview?.name === p.name ? preview : p))
        .map((p) => {
          const assessments = Object.fromEntries(
            quests.map((q) => [q.id, evaluateObjective(p, q)]),
          );
          return {
            ...p,
            xpRange: xpRange(p.level),
            campaign:
              preview?.name === p.name
                ? this.profiles.get(p.name)?.campaign
                : p.campaign,
            outstanding: quests
              .filter(
                (q) =>
                  ["Permanent", "Unlock"].includes(q.priority) &&
                  ![0, 1].includes(assessments[q.id].state),
              )
              .map((q) => q.id),
            assessments,
            currentAct:
              zoneActs.get(p.zone) ??
              (p.zone === "The Ziggurat Refuge"
                ? 6
                : zoneActs.get(p.visited.findLast((z) => zoneActs.has(z)))) ??
              1,
            statuses: quests.map((q) => assessments[q.id].state),
          };
        }),
      states,
      quests,
    };
  }
}
