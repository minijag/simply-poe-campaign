import ascendancyNodes from "./ascendancy-nodes.json" with { type: "json" };
import rules from "./verification.json" with { type: "json" };
import items from "./objectives.json" with { type: "json" };
import zones, { zoneActs as areaAct } from "./zones.js";

const nodeClasses = new Map(
  Object.entries(ascendancyNodes).flatMap(([cls, nodes]) =>
    Object.keys(nodes).map((key) => [key, cls]),
  ),
);
const fragments = items.filter((q) => rules[q.id].set === "fragments");
function finishedTreasureMap(p) {
  const post = p.records?.["4-map-plunder-s-point-remote-station"]?.likely;
  const arrival = p.firstVisits?.["Plunder's Point"];
  if (
    post &&
    arrival &&
    arrival <= post.time &&
    p.achievements.includes("FRKalguuranTombAct4Entered") &&
    fragments.every(
      (q) => p.firstVisits[q.zone] && p.firstVisits[q.zone] <= arrival,
    )
  )
    return "All four island visits preceded Plunder’s Point. The tomb achievement and Farrow’s Verisium dialogue establish the expedition beyond the completed map.";
}
const beacons = items.filter((q) => rules[q.id].set === "beacons");
const index = new Map(items.map((q) => [q.id, q]));
const speakers = new Map(),
  words = new Map(),
  exits = new Map();
for (const [id, rule] of Object.entries(rules)) {
  const q = index.get(id);
  for (const name of rule.speakers ?? [])
    speakers.set(q.zone + "|" + name.toLowerCase(), id);
  for (const cue of rule.lines ?? []) {
    if (!words.has(cue.area)) words.set(cue.area, []);
    words.get(cue.area).push({ ...cue, id });
  }
  if (rule.exitTo) {
    if (!exits.has(q.zone)) exits.set(q.zone, []);
    exits.get(q.zone).push({ id, targets: rule.exitTo });
  }
}

const stamp = (time) =>
  Date.parse(time.replaceAll("/", "-").replace(" ", "T") + "Z");
const elapsed = (time, start) => (stamp(time) - stamp(start)) / 1000;
// Base classes and their valid ascendancies in the 1.0 passive tree.
const ascendancies = {
  Ranger: ["Deadeye", "Pathfinder"],
  Huntress: ["Amazon", "Spirit Walker", "Ritualist"],
  Warrior: ["Titan", "Warbringer", "Smith of Kitava"],
  Duelist: ["Master at Arms", "Knight"],
  Mercenary: ["Tactician", "Witchhunter", "Gemling Legionnaire"],
  Druid: ["Oracle", "Shaman"],
  Witch: ["Infernalist", "Blood Mage", "Lich", "Abyssal Lich"],
  Sorceress: ["Stormweaver", "Chronomancer", "Disciple of Varashta"],
  Shadow: ["Assassin", "Infiltrator"],
  Monk: ["Martial Artist", "Invoker", "Acolyte of Chayula"],
};
export function resetEvidence(reader) {
  delete reader.spentAscendancy;
  delete reader.baseLevel;
  delete reader.fights;
  delete reader.origin;
  delete reader.engaged;
  delete reader.seen;
}
// This reader belongs to one login. Advance the clock only on logged game
// activity, never on a wall-clock timeout, background chat or app startup.
export function observe(reader, code, body, time, kind) {
  const result = [];
  const event = (id, confidence, note) =>
    result.push({ type: "evidence", id, confidence, note, time });
  const info = kind === "INFO";
  const gen =
    kind === "DEBUG" && body.match(/^Generating level \d+ area "(\w+)"/);
  const load = info && body.match(/^\[LOADING SCREEN\] \((.+)\) Duration = /);
  if (
    info &&
    /^(Abnormal disconnect|Disconnected|Connecting to .*\.login\.|: AFK mode is now ON)/.test(
      body,
    )
  ) {
    resetEvidence(reader);
    return result;
  }
  if (info && /^: [^\s:]+ has (?:been slain|committed suicide)\./.test(body)) {
    // In a party an unattributed death should also make us conservative.
    for (const [id, fight] of Object.entries(reader.fights ?? {})) {
      if (elapsed(time, fight.time) <= 120)
        event(
          id,
          "attempt",
          "A death was logged within two minutes. This attempt cannot establish a kill.",
        );
    }
    resetEvidence(reader);
    return result;
  }
  if (info) {
    const change = body.match(
      /^Successfully (allocated|unallocated) passive skill id: (\w+), name:/,
    );
    const cls = change && nodeClasses.get(change[2]);
    if (cls) {
      const spent = (reader.spentAscendancy ??= {});
      if (change[1] === "unallocated") delete spent[change[2]];
      else spent[change[2]] = cls;
      if (Object.values(spent).filter((value) => value === cls).length >= 2)
        event(
          "3-the-trials-of-chaos",
          "confirmed",
          "The log shows at least two spent Ascendancy points in " + cls + ".",
        );
    }
    const grant = body.match(
      /^: You have received (\d+) Ascendancy (?:Passive )?Skill Points?\.$/,
    );
    if (grant && Number(grant[1]) >= 2)
      event(
        "3-the-trials-of-chaos",
        "confirmed",
        "The log shows at least two Ascendancy points unlocked.",
      );
  }
  // A visit to the entrance alone is insufficient. Require the inner trial
  // between two level messages from the same character in a single login.
  if (load && reader.baseLevel) {
    if (/^Sanctum_/.test(code) && load[1] === "Trial of the Sekhemas")
      reader.baseLevel.trial = true;
    if (
      /^(G3_10|Ultimatum_)/.test(code) ||
      /(?:Temple|Trial) of Chaos/.test(load[1])
    )
      delete reader.baseLevel;
  }
  const level =
    info && body.match(/^: ([^\s:]+) \(([^()]+)\) is now level (\d+)$/);
  if (level) {
    const [, name, cls, n] = level;
    const prior = reader.baseLevel;
    if (
      prior?.name === name &&
      prior.trial &&
      Number(n) > prior.level &&
      elapsed(time, prior.time) >= 0 &&
      elapsed(time, prior.time) <= 7200 &&
      ascendancies[prior.cls].includes(cls)
    ) {
      result.push({
        type: "evidence",
        id: "2-ascent-to-power",
        confidence: "likely",
        ownerName: name,
        time,
        note:
          name +
          " changed from " +
          prior.cls +
          " to " +
          cls +
          " after entering the Trial of the Sekhemas in the same login.",
      });
    }
    if (Object.hasOwn(ascendancies, cls)) {
      reader.baseLevel = {
        name,
        cls,
        level: Number(n),
        time,
        trial:
          prior?.name === name &&
          prior.cls === cls &&
          prior.trial &&
          /^Sanctum_/.test(code),
      };
    } else delete reader.baseLevel;
  }
  if (gen) {
    reader.origin = zones[code];
    delete reader.engaged;
  }
  if (load) {
    for (const { id, targets } of exits.get(reader.origin) ?? []) {
      if (
        targets.some(
          (t) => code === t || (t === "Abyss_Depths" && code?.startsWith(t)),
        )
      ) {
        event(
          id,
          code === "IncursionHub" && load[1] === "Vaal Ruins"
            ? "portal"
            : "signal",
          "Travelled directly from " +
            reader.origin +
            " to " +
            load[1] +
            ". Check the marker for completion.",
        );
      }
    }
    delete reader.origin;
  }
  if (
    info &&
    code === "HideoutShoreline" &&
    body.startsWith("Ange: Look at this! Isn't it wonderful!")
  )
    event(
      "4-hostile-takeover",
      "likely",
      "Ange welcomed you to the Shoreline Hideout. Check the unlock.",
    );
  const speaker = info && body.match(/^([^:@#$%&^][^:]{0,64}): /)?.[1];
  const target =
    speaker && speakers.get(zones[code] + "|" + speaker.toLowerCase());
  if (target) {
    const rule = rules[target];
    event(target, "signal", speaker + " encounter in " + zones[code] + ".");
    if (rule.checkSurvival) {
      reader.fights ??= {};
      reader.fights[target] = { time, code };
      reader.engaged = target;
    }
  }
  if (info)
    for (const cue of words.get(code) ?? [])
      if (body.startsWith(cue.prefix)) {
        if (cue.requiresVisit && !reader.seen?.includes(index.get(cue.id).zone))
          continue;
        result.push({
          type: "evidence",
          id: cue.id,
          confidence: cue.confidence,
          note: cue.note,
          time,
          excerpt: body.slice(0, 135),
        });
        if (cue.confidence === "confirmed" && reader.fights)
          delete reader.fights[cue.id];
      }
  if (load && zones[code]) {
    reader.seen ??= [];
    if (!reader.seen.includes(zones[code])) reader.seen.push(zones[code]);
  }
  if (
    kind === "WARN" &&
    /^No NPC found for CharacterAudioEvents response: \w+_RareKillResponse_/.test(
      body,
    )
  ) {
    const id = reader.engaged,
      fight = reader.fights?.[id];
    if (
      fight &&
      fight.code === code &&
      elapsed(time, fight.time) >= 0 &&
      elapsed(time, fight.time) <= 12 &&
      index.get(id)?.marker.file.includes("RareMonster")
    ) {
      event(
        id,
        "likely",
        "A rare kill followed this enemy’s dialogue within 12 seconds. The kill event does not name its target.",
      );
    }
  }
  const activity =
    gen ||
    load ||
    target ||
    result.length ||
    (info &&
      /^(?:Ach\w+ment stored: FR|: You have received |: \S+ \(.+\) is now level |: \d+ Items? identified|Successfully allocated passive skill id|[A-Z][\w ',-]{1,54}: [A-Za-z])/.test(
        body,
      ));
  for (const [id, fight] of Object.entries(reader.fights ?? {})) {
    const seconds = elapsed(time, fight.time);
    if (seconds < 0 || seconds > 600) {
      delete reader.fights[id];
      continue;
    }
    if (load && fight.code === code) {
      delete reader.fights[id];
      continue;
    }
    if (activity && seconds >= 120) {
      event(
        id,
        "survived",
        "Encounter at " +
          fight.time +
          ". Further activity after two minutes with no recorded death. This suggests a kill.",
      );
      delete reader.fights[id];
    }
  }
  return result;
}

export function addEvidence(p, e) {
  if (!rules[e.id] || (e.ownerName && e.ownerName !== p.name)) return;
  const record = ((p.records ??= {})[e.id] ??= {});
  const key = e.confidence;
  const note = e.note + (e.excerpt ? " “" + e.excerpt + "”" : "");
  if (!record[key] || record[key].time <= e.time)
    record[key] = { time: e.time, note };
}
export function mergeEvidence(p, other) {
  for (const [zone, time] of Object.entries(other.firstVisits ?? {}))
    recordArrival(p, zone, time);
  for (const [id, record] of Object.entries(other.records ?? {}))
    for (const [confidence, e] of Object.entries(record))
      addEvidence(p, { id, confidence, ...e });
}
// Visits only support a collection inference when the same character has
// an independent unlock. A visit by itself never counts as an interaction.
export function recordArrival(p, zone, time) {
  if (!zone || !time) return;
  p.firstVisits ??= {};
  if (!p.firstVisits[zone] || time < p.firstVisits[zone])
    p.firstVisits[zone] = time;
}
function collection(p, q, rule) {
  if (rule.set === "beacons") {
    const portal = beacons
      .map((b) => p.records?.[b.id]?.portal?.time)
      .filter(Boolean)
      .sort()[0];
    if (
      portal &&
      beacons.every(
        (b) => p.firstVisits?.[b.zone] && p.firstVisits[b.zone] <= portal,
      )
    )
      return "All six beacon areas were visited before entering the campaign Vaal Ruins. The portal requires six activations. Individual activations were not logged.";
  }
  if (
    rule.set === "abyss" &&
    p.records?.[q.id]?.signal?.note.includes("Lightless Passage") &&
    p.achievements.includes("FRAbyssHubEntered")
  )
    return "Entered the Lightless Passage directly from this zone and reached the Well of Souls. The chest itself was not logged.";
}
function milestone(p, rule) {
  const act = rule.actBoss || rule.requiredForAct;
  if (!act) return;
  if (p.achievements.includes("FRAct" + act + "Complete"))
    return "Act " + act + " completion achievement recorded.";
  const later = p.visited.find((z) => areaAct.get(z) > act);
  if (later) return "Reached Act " + areaAct.get(later) + " in " + later + ".";
  if (
    p.achievements.some(
      (id) => Number(id.match(/^FRAct(\d)Complete$/)?.[1]) > act,
    )
  )
    return "A later act completion was recorded.";
  if (p.visited.includes("The Ziggurat Refuge"))
    return "Reached the endgame refuge.";
  if (p.achievements.includes("FRTier15Map"))
    return "Endgame map achievement recorded.";
}
export function assessment(p, item) {
  const id = item.completionOf ?? item.id,
    q = index.get(id),
    rule = rules[id];
  const rec = p.records?.[id] ?? {};
  const manual = p.confirmed.includes(id);
  const declined = p.overrides?.includes(id);
  const badge = rule.badges?.find(
    (b) =>
      p.achievements.includes(b.code) &&
      (!b.zone ||
        p.badgeZones?.[b.code] === b.zone ||
        p.likely[id]?.includes(b.code) ||
        b.confidence === "signal"),
  );
  const route =
    (rule.set !== "fragments" || p.visited.includes(q.zone)) &&
    rule.routes?.find((g) =>
      g.areas.some((k) => p.visited.includes(zones[k] ?? k)),
    );
  const dest = route?.areas
    ?.map((k) => zones[k] ?? k)
    .find((z) => p.visited.includes(z));
  const routeNote = route && "Reached " + dest + ". " + route.note;
  const step = milestone(p, rule);
  const followUp = rule.completedBy && index.get(rule.completedBy);
  const followUpState = followUp && assessment(p, followUp).state;
  const imported = p.sync?.matched?.[id];
  // Only the 12 campaign books give these paired grants. A raw point
  // total can include unrelated rewards or old records without event IDs.
  const fullSet =
    rule.grant === 2 &&
    Object.keys(p.pairedGrants ?? {}).filter((key) => p.grants?.[key] === 2)
      .length === 12;
  const proof =
    (fullSet &&
      "All 24 campaign points accounted for. The log shows 12 distinct two-point grants, each paired with two weapon-set points.") ||
    (id === "3-the-trials-of-chaos" &&
      imported &&
      `${imported.source} shows ${imported.nodes.length} spent Ascendancy points. Any two count for Ultimatum.`) ||
    (imported &&
      `${imported.source} · Reward passive ${imported.nodes.join(", ")}.`) ||
    rec.confirmed?.note ||
    (followUpState === 0 &&
      `Completed ${followUp.name} in ${followUp.zone}, which requires this item.`) ||
    (rule.set === "fragments" && finishedTreasureMap(p)) ||
    (badge?.confidence === "confirmed" && badge.note) ||
    (route?.confidence === "confirmed" && routeNote) ||
    (step &&
      (rule.actBoss
        ? step + " This is the act boss."
        : step + " This objective is required to finish Act " + q.act + "."));
  const tests = rule.tests?.filter((test) => rec[test]) ?? [];
  const testNote = tests.length
    ? "Hinekora acknowledged " +
      tests.length +
      " of 3 tests in the halls (" +
      tests.join(", ") +
      ")."
    : null;
  const logged = p.likely[id];
  const grant =
    logged === "Previous zone only"
      ? "Two passive points were logged in the next area. The source is inferred."
      : logged === "Grant in reward zone"
        ? "Two passive points were logged in this area. The game did not name the source."
        : logged?.startsWith("Earlier dialogue")
          ? "Two passive points followed this encounter in the same login. " +
            logged +
            "."
          : logged;
  const inferred =
    grant ||
    (followUpState === 1 &&
      `${followUp.name} in ${followUp.zone} is likely completed and requires this item.`) ||
    (tests.length === 3 && testNote) ||
    collection(p, q, rule) ||
    rec.likely?.note ||
    (route?.confidence === "likely" && routeNote) ||
    rec.survived?.note;
  const signal =
    testNote ||
    rec.portal?.note ||
    rec.signal?.note ||
    p.signals[id] ||
    (badge?.confidence === "signal" && badge.note);
  const checked = manual || (!!proof && !declined);
  const reason = manual
    ? "You confirmed this map objective."
    : declined
      ? "You set aside the automatic result."
      : proof || inferred || signal;
  const extra = [
    proof,
    grant,
    !proof && rec.likely?.note,
    !proof && rec.survived?.note,
    rec.portal?.note,
    rec.signal?.note,
    !rec.signal && p.signals[id],
    rec.attempt &&
      !proof &&
      "Attempt at " + rec.attempt.time + ". " + rec.attempt.note,
    rule.actBoss && badge && badge.note,
    !manual && !proof && !grant && rule.review,
  ].filter((t) => t && t !== reason);
  const checkReward = !!(
    rule.verifyReward &&
    !fullSet &&
    !imported &&
    !manual &&
    !grant &&
    (inferred || proof) &&
    badge?.confidence !== "confirmed"
  );
  if (checkReward) extra.push(rule.rewardCheck);
  return {
    state: checked ? 0 : declined ? 2 : inferred ? 1 : signal ? 2 : null,
    reason: reason || null,
    details: [...new Set(extra)],
    checkReward,
    imported:
      imported?.source ||
      (followUpState === 0 && p.sync?.matched?.[rule.completedBy]?.source),
    manual,
    automatic: !!proof,
  };
}
export function methodFor(q) {
  const r = rules[q.completionOf ?? q.id];
  if (q.travel) return "Confirmed when the destination finishes loading.";
  if (r.manual) return r.manual;
  const methods = [];
  if (r.actBoss || r.requiredForAct) methods.push("act progression");
  if (r.routes) methods.push("later areas");
  if (q.id === "3-the-trials-of-chaos")
    return "Complete with at least two Ascendancy points unlocked or spent, from any trial.";
  if (r.badges) methods.push("achievements");
  if (r.lines || r.dialogue || r.hideoutCue)
    methods.push("specific dialogue or events");
  if (r.grant) methods.push("passive point grants");
  if (q.id === "2-ascent-to-power")
    methods.push("a class change after entering the inner trial");
  if (r.speakers) methods.push("encounter dialogue");
  if (r.checkSurvival)
    methods.push("two minutes of subsequent activity without a logged death");
  if (r.set === "beacons")
    methods.push("six beacon areas and the Vaal Ruins portal");
  if (r.exitTo) methods.push("direct travel to a linked area");
  return "Checks " + methods.join(", ") + ".";
}
