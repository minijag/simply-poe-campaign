import { readFileSync, writeFileSync, mkdirSync, renameSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { analyze } from "./analyze.js";
import quests from "./objectives.json" with { type: "json" };

const path =
  process.argv[2] ??
  String.raw`C:\Program Files (x86)\Steam\steamapps\common\Path of Exile 2\logs\Client.txt`;
const result = analyze(readFileSync(path, "utf8"));
const dir = fileURLToPath(new URL("./reports/", import.meta.url));
mkdirSync(dir, { recursive: true });
function save(name, content) {
  const to = join(dir, name);
  writeFileSync(to + ".tmp", content);
  renameSync(to + ".tmp", to);
}
const quest = (id) => quests.find((q) => q.id === id)?.name ?? "Unresolved";
const report = [
  "# Simply Poe2 Campaign evidence",
  "",
  result.start +
    " – " +
    result.end +
    " (game log time). " +
    result.lines +
    " lines. " +
    result.matched +
    " of " +
    result.generations +
    " campaign loads matched a zone name across " +
    result.distinctZones +
    " area IDs.",
  "",
  "Character ownership is inferred from login periods. A single name in level messages after excluding area visitors is evidence, not proof of ownership. A reconnect to the same non-town instance within ten minutes is weaker evidence. Login periods without either signal remain unassigned. Level messages excluded for visitors total " +
    result.excludedVisitorLevels +
    ". Other ambiguous level messages total " +
    result.ambiguousLevels +
    ".",
  "",
  "Paired passive and weapon-set messages describe one grant. The file never names the quest in these messages. Even a grant in the matching zone could come from a saved book. Achievements are recorded when triggered and may not repeat for another character. The absence of an event does not mean a quest was missed. No checklist is modified.",
  "",
  "Line numbers count CRLF, CR and LF as line breaks. The JSON snapshot includes the complete visit history, each event’s attribution basis, and coverage for all guide entries. Zone counts for town-based activities are only location matches.",
];
for (const p of result.profiles) {
  const name = p.character ?? "Unassigned";
  const levels = p.levels;
  report.push("", "## " + name, "");
  if (levels.length)
    report.push(
      [...new Set(levels.map((l) => l.className))].join(" → ") +
        ". Observed levels " +
        levels[0].level +
        "–" +
        levels.at(-1).level +
        ".",
      "",
    );
  report.push(
    p.visits.length +
      " campaign loads. " +
      p.grants.length +
      " passive grants totaling " +
      p.grants.reduce((a, g) => a + g.amount, 0) +
      " points. " +
      p.grants.filter((g) => g.weaponLine).length +
      " paired weapon-set messages. " +
      p.unpairedWeapon.length +
      " unpaired weapon-set messages.",
    "",
  );
  if (p.visits.length) {
    const last = p.visits.at(-1);
    report.push(
      "Last mapped campaign zone was " +
        last.zone +
        " at " +
        last.time +
        " (line " +
        last.line +
        "). " +
        last.attribution +
        ". Later non-campaign areas are excluded.",
      "",
    );
  }
  if (p.grants.length) {
    report.push(
      "### Point grants",
      "",
      "| Log line | Time | Grant location | Candidate | Basis |",
      "|---|---|---|---|---|",
    );
    for (const g of p.grants)
      report.push(
        [g.line, g.time, g.zone, quest(g.suggestion), g.basis].join(" | "),
      );
  }
  if (p.achievements.length) {
    report.push(
      "",
      "### Achievement events",
      "",
      "| Line | Time | Code | Location |",
      "|---|---|---|---|",
    );
    for (const a of p.achievements)
      report.push([a.line, a.time, a.id, a.zone].join(" | "));
  }
  if (p.dialogue.length) {
    report.push(
      "",
      "### Encounter and objective clues",
      "",
      "Dialogue can support progress without proving collection of a reward.",
      "",
      "| Line | Time | Quest or encounter | Signal |",
      "|---|---|---|---|",
    );
    for (const d of p.dialogue)
      report.push([d.line, d.time, quest(d.id), d.signal].join(" | "));
  }
  const rows = p.coverage.filter((q) => q.priority === "Permanent" && q.visits);
  if (rows.length) {
    report.push(
      "",
      "### Permanent rewards in visited zones",
      "",
      "| Guide entry | Zone | Visits | Dialogue lines | Possible grant lines |",
      "|---|---|---|---|---|",
    );
    for (const row of rows)
      report.push(
        [
          row.name,
          row.zone,
          row.visits,
          row.signals.join(", ") || "—",
          row.possibleGrants.join(", ") || "—",
        ].join(" | "),
      );
  }
}
save("progress.json", JSON.stringify(result, null, 2));
save("progress.md", report.join("\n") + "\n");
console.log("Local report written to " + dir);
