import { existsSync } from "node:fs";
import { join } from "node:path";

export function dataRoot(appData) {
  const current = join(appData, "Simply Poe Campaign");
  const legacy = join(appData, "Exile Atlas Companion");
  // Keep the existing monitor checkpoint, character files and settings together.
  return !existsSync(current) && existsSync(legacy) ? legacy : current;
}
