import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  accessSync,
  constants,
  readFileSync,
  readdirSync,
  statSync,
} from "node:fs";
import { basename, dirname, isAbsolute, join } from "node:path";

const game = "Path of Exile 2";
const live = "LatestClient.txt";
const clients = [
  "PathOfExile",
  "PathOfExile_x64",
  "PathOfExileSteam",
  "PathOfExile_x64Steam",
];

function readable(file) {
  try {
    accessSync(file, constants.R_OK);
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

function read(file) {
  try {
    return readFileSync(file, "utf8").replace(/^\uFEFF/, "");
  } catch {
    return "";
  }
}

function logsIn(dir) {
  return [live, "Client.txt"].some((name) => readable(join(dir, name)))
    ? join(dir, live)
    : null;
}

// A manual choice can be the game directory or its logs subdirectory.
export function folderLog(dir) {
  return logsIn(join(dir, "logs")) ?? logsIn(dir);
}

// Read only launcher metadata. Keep directory names out of the command text.
async function windowsLocations() {
  const script = [
    "[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)",
    "$ErrorActionPreference='SilentlyContinue'",
    "$running = Get-Process -Name " +
      clients.join(",") +
      " | Select-Object Path,@{Name='Product';Expression={$_.VersionInfo.ProductName}}",
    "$steam = Get-ItemProperty 'HKCU:\\Software\\Valve\\Steam','HKLM:\\SOFTWARE\\WOW6432Node\\Valve\\Steam','HKLM:\\SOFTWARE\\Valve\\Steam' | ForEach-Object { $_.SteamPath; $_.InstallPath }",
    "$installed = Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' | Where-Object { $_.DisplayName -eq 'Path of Exile 2' } | Select-Object -ExpandProperty InstallLocation",
    "@{running=@($running);steam=@($steam);installed=@($installed)} | ConvertTo-Json -Compress",
  ].join("; ");
  try {
    const { stdout } = await promisify(execFile)(
      join(
        process.env.SystemRoot,
        "System32/WindowsPowerShell/v1.0/powershell.exe",
      ),
      ["-NoProfile", "-NonInteractive", "-Command", script],
      { windowsHide: true, timeout: 5000 },
    );
    return JSON.parse(stdout);
  } catch {
    return {};
  }
}

function* installations({ running = [], steam = [], installed = [] }, env) {
  // The first game uses the same executable names.
  for (const { Path: exe, Product } of running) {
    if (
      exe &&
      (Product === game ||
        /^(Path of Exile 2|PathOfExile2)$/i.test(basename(dirname(exe))))
    )
      yield dirname(exe);
  }
  const programs = [env["ProgramFiles(x86)"], env.ProgramFiles].filter(Boolean);
  const libraries = new Set();
  for (const root of [...steam, ...programs.map((p) => join(p, "Steam"))]) {
    if (!root || !isAbsolute(root)) continue;
    libraries.add(root);
    const vdf = read(join(root, "steamapps", "libraryfolders.vdf"));
    for (const [, value] of vdf.matchAll(/"(?:path|\d+)"\s+"([^"]+)"/gi)) {
      const path = value.replaceAll("\\\\", "\\");
      if (isAbsolute(path)) libraries.add(path);
    }
  }
  for (const lib of libraries) {
    const apps = join(lib, "steamapps");
    const manifest = read(join(apps, "appmanifest_2694490.acf"));
    const name = /"installdir"\s+"([^"\\/]+)"/i.exec(manifest)?.[1];
    if (name && name !== "..") yield join(apps, "common", name);
    yield join(apps, "common", game);
  }
  yield* installed;
  for (const dir of programs) yield join(dir, "Grinding Gear Games", game);
  if (!env.ProgramData) return;
  const manifests = join(
    env.ProgramData,
    "Epic/EpicGamesLauncher/Data/Manifests",
  );
  try {
    for (const file of readdirSync(manifests)) {
      if (!file.endsWith(".item")) continue;
      try {
        const entry = JSON.parse(read(join(manifests, file)));
        if (entry.DisplayName === game) yield entry.InstallLocation;
      } catch {
        // Ignore partial manifests while the launcher is updating.
      }
    }
  } catch {
    // Epic launcher is optional.
  }
}

export async function findGameLog(
  saved,
  locations = windowsLocations,
  env = process.env,
) {
  if (saved && readable(saved)) return saved;
  let fallback = saved && logsIn(dirname(saved));
  for (const dir of installations(await locations(), env)) {
    if (typeof dir !== "string" || !isAbsolute(dir)) continue;
    const log = join(dir, "logs", live);
    if (readable(log)) return log;
    fallback ||= logsIn(dirname(log));
  }
  return fallback || null;
}
