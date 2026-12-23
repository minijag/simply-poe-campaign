import { parentPort, workerData } from "node:worker_threads";
import { readFileSync } from "node:fs";
import { analyze } from "./analyze.js";
import { bootstrap } from "./monitor.js";

const bytes = readFileSync(workerData);
const end = bytes.lastIndexOf(10) + 1;
const report = analyze(bytes.toString("utf8", 0, end));
if (!report.start)
  throw Error("No complete Path of Exile log entries found in Client.txt.");
parentPort.postMessage({
  profiles: report.profiles.filter((d) => d.character).map(bootstrap),
  start: report.start,
  end: report.end,
  unassigned: report.profiles.find((d) => !d.character)?.grants.length ?? 0,
});
