import {
  cpSync,
  mkdirSync,
  writeFileSync,
  existsSync,
  renameSync,
} from "node:fs";
import { dirname, join } from "node:path";
import electron from "electron";
import pkg from "../package.json" with { type: "json" };
const out = join(process.argv[2] ?? ".", "Simply Poe2 Campaign");
const app = join(out, "resources", "app");
if (!existsSync(join(out, "Simply Poe2 Campaign.exe"))) {
  cpSync(dirname(electron), out, {
    recursive: true,
    filter: (path) => !path.endsWith("default_app.asar"),
  });
  renameSync(join(out, "electron.exe"), join(out, "Simply Poe2 Campaign.exe"));
}
mkdirSync(app, { recursive: true });
writeFileSync(
  join(app, "package.json"),
  JSON.stringify({
    name: "simply-poe-campaign",
    productName: "Simply Poe2 Campaign",
    license: "MIT",
    version: pkg.version,
    type: "module",
    main: "src/main.js",
  }),
);
for (const path of [
  "src/main.js",
  "src/data-root.js",
  "src/find-game.js",
  "src/character-sync.js",
  "src/poe-oauth.js",
  "src/reward-passives.json",
  "src/ascendancy-nodes.json",
  "src/monitor.js",
  "src/zones.js",
  "src/verification.js",
  "src/verification.json",
  "src/objectives.json",
  "src/area-levels.json",
  "src/analyze.js",
  "src/history-worker.js",
  "src/index.html",
  "src/toast.html",
  "src/desktop.css",
  "src/bridge.cjs",
  "src/ui.js",
  "src/toast.js",
  "src/icon.png",
  ...(existsSync("public/hero.png") ? ["public/hero.png"] : []),
  "LICENSE",
  "public/markers",
  "public/marker.js",
  "public/crest.svg",
  "public/inter400.woff2",
  "public/inter600.woff2",
  "public/cinzel600.woff2",
  "public/inter-license.txt",
  "public/cinzel-license.txt",
  "public/data/zones.json",
]) {
  cpSync(path, join(app, path), { recursive: true });
}
console.log("Built", join(out, "Simply Poe2 Campaign.exe"));
