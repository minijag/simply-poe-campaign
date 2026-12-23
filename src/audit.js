// Create a local, read-only snapshot of a selected companion profile.
// Run after Analyze Client.txt so stored decisions and historical references agree.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { dataRoot } from "./data-root.js";
import { fileURLToPath } from "node:url";
import { Monitor } from "./monitor.js";
import { analyze } from "./analyze.js";
import rules from "./verification.json" with { type: "json" };

const dir =
  process.argv[3] ??
  join(dataRoot(process.env.APPDATA), "profiles");
const settings = JSON.parse(readFileSync(join(dir, "monitor.json"), "utf8"));
const { states, quests, profiles, historyFile, active } = new Monitor(
  dir,
  settings.file,
  () => {},
).snapshot();
const person = profiles.find((p) => p.name === (process.argv[2] ?? active));
if (!person) throw Error("Choose an existing character profile.");
const report = analyze(readFileSync(historyFile, "utf8"));
const log = report.profiles.find((p) => p.character === person.name);
if (!log) throw Error("No matching character in this Client.txt.");
const references = (q) => {
  const key = q.completionOf ?? q.id;
  const r = rules[key];
  const lines = new Set();
  for (const d of [...log.dialogue, ...log.observations])
    if (d.id === key) lines.add(d.line);
  for (const g of log.grants) if (g.suggestion === key) lines.add(g.line);
  for (const a of log.achievements)
    if (
      r.badges?.some(
        (b) => b.code === a.id && (!b.zone || b.zone === a.zone),
      ) ||
      a.id === "FRAct" + r.requiredForAct + "Complete"
    )
      lines.add(a.line);
  const next = log.visits.find(
    (v) =>
      r.routes?.some(
        (g) => g.areas.includes(v.code) || g.areas.includes(v.zone),
      ) ||
      (r.actBoss && Number(v.code[1]) > r.actBoss),
  );
  if (next) lines.add(next.line);
  if (r.set === "fragments") {
    for (const event of log.observations)
      if (event.id === "4-map-plunder-s-point-remote-station")
        lines.add(event.line);
    for (const event of log.achievements)
      if (event.id === "FRKalguuranTombAct4Entered") lines.add(event.line);
  }
  if (r.set === "beacons") {
    const portal = log.observations.find((d) => d.confidence === "portal");
    if (portal) lines.add(portal.line);
  }
  return [...lines].sort((a, b) => a - b);
};
const rows = quests
  .map((q, i) => {
    const e = person.assessments[q.id],
      state = person.statuses[i];
    const reason =
      e.reason ||
      (state === 3
        ? "No matching reward signal after the area or a later milestone."
        : person.visited.includes(q.zone)
          ? "Area visited without a distinct interaction."
          : "No matching interaction in the available history.");
    return {
      act: q.act,
      zone: q.zone,
      level: person.areaLevels?.[q.zone]?.areaLevel ?? q.baseLevel,
      id: q.id,
      name: q.name,
      category: q.priority,
      reward: q.reward,
      state: states[state],
      review: e.review,
      reason,
      details: e.details,
      method: q.method,
      relatedLines: references(q),
    };
  })
  .sort((a, b) => a.act - b.act || a.level - b.level);
const summary = states.map((s) => ({
  state: s,
  count: rows.filter((r) => r.state === s).length,
}));
const checks = rows.filter((q) => q.review);
const name = person.name.replace(/[^A-Za-z0-9_-]/g, "_");
const result = {
  character: person.name,
  logThrough: report.end,
  summary,
  pointsLogged: person.points,
  review: checks.map((q) => q.id),
  objectives: rows,
};
const out = fileURLToPath(new URL("./reports/", import.meta.url));
mkdirSync(out, { recursive: true });
const safe = (value) =>
  String(value)
    .replaceAll("|", "\\|")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replace(/[\r\n]+/g, " ");
const line = (...xs) => "| " + xs.map(safe).join(" | ") + " |";
const md = [
  "# Campaign map review for " + safe(person.name),
  "",
  "Level " +
    person.level +
    " " +
    safe(person.className) +
    " · " +
    person.points +
    " passive points logged · " +
    rows.length +
    " map labels",
  "",
  "The log ends at " +
    report.end +
    ". This snapshot uses the saved character profile and attributed login sessions. It cannot inspect inventory or the live map. A visit alone never verifies an objective.",
  "",
  "## Results",
  "",
  line("Act", ...states, "Check rewards"),
  "|---|---:|---:|---:|---:|---:|---:|",
];
for (const act of [1, 2, 3, 4, 5, 6, 0]) {
  const group = rows.filter((r) => !act || r.act === act);
  md.push(
    line(
      act || "Total",
      ...states.map((s) => group.filter((r) => r.state === s).length),
      group.filter((r) => r.review).length,
    ),
  );
}
md.push(
  "",
  "## Rewards to check in game",
  "",
  "These entries overlap the status counts. A missing log entry does not mean the reward was missed. For bosses, a kill can be likely while using the reward remains unverified.",
  "",
  line("Act", "Area", "Objective", "Reward", "What to check"),
  "|---|---|---|---|---|",
);
for (const r of checks)
  md.push(
    line(
      r.act,
      r.zone,
      r.name,
      r.reward,
      quests.find((q) => q.id === r.id).guide,
    ),
  );
md.push(
  "",
  "## How to read the evidence",
  "",
  "Confirmed means a manual decision, a matching achievement, specific completion dialogue or a required campaign step. Likely completed includes encounter timing and indirect evidence. Two minutes without a recorded death cannot prove a kill. Needs verification indicates an interaction, an ambiguous reward or a result set aside by the player.",
  "",
  "Related lines include unsuccessful attempts and supporting events in this copy of Client.txt. Some encounters have multiple map labels with one shared result. The weapon-set and passive point messages describe the same grant.",
  "",
);
for (const act of [1, 2, 3, 4, 5, 6]) {
  md.push("## Act " + act, "");
  for (const [zone, group] of Map.groupBy(
    rows.filter((r) => r.act === act),
    (x) => x.zone,
  )) {
    md.push(
      "### Lv " + group[0].level + " · " + zone,
      "",
      line("Objective", "Status", "Evidence and limits", "Related lines"),
      "|---|---|---|---|",
    );
    for (const r of group) {
      const context = [r.reason, ...r.details];
      if (!r.relatedLines.length && r.state !== "Confirmed")
        context.push(r.method);
      const refs = r.relatedLines;
      md.push(
        line(
          r.name,
          r.state,
          context.join(" "),
          refs.length > 7
            ? refs.slice(0, 2).join(", ") + ", …, " + refs.slice(-4).join(", ")
            : refs.join(", ") || "—",
        ),
      );
    }
    md.push("");
  }
}
md.push(
  "## Reference data",
  "",
  "The [act tables](https://poe2db.tw/us/Act_1) supply map labels and icons. Campaign prerequisites were checked against [Secrets in the Dark](https://poe2db.tw/us/Secrets_in_the_Dark), [The Mysterious Shade](https://poe2db.tw/us/The_Mysterious_Shade), [The Trail of Corruption](https://poe2db.tw/us/The_Trail_of_Corruption), [Legacy of the Vaal](https://poe2db.tw/us/Legacy_of_the_Vaal), [The Search](https://poe2db.tw/us/The_Search) and [The Siege of Oriath](https://poe2db.tw/us/The_Siege_of_Oriath). The island checks use [Matiki’s location-specific cues](https://poe2db.tw/us/Matiki), [The Hooded One](https://poe2db.tw/us/The_Hooded_One) and [The Runeseeker](https://poe2db.tw/us/The_Runeseeker). The beacon estimate uses [Ancient Beacons](https://poe2db.tw/us/Ancient_Beacons) and the [Vaal Ruins access rules](https://www.poe2wiki.net/wiki/Vaal_Ruins).",
  "",
);
writeFileSync(join(out, name + "-objectives.md"), md.join("\n"));
writeFileSync(
  join(out, name + "-objectives.json"),
  JSON.stringify(result, null, 2) + "\n",
);
console.log(person.name, summary, checks.length + " reward checks");
