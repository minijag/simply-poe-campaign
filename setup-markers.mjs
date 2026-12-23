import { mkdir, readFile, writeFile } from "node:fs/promises";
import icons from "./quest-icons/icons.json" with { type: "json" };

// Game artwork remains separate from the MIT-licensed source.
await mkdir("public/markers", { recursive: true });
for (const { file, url } of icons) {
  if (!/^\w+\.webp$/.test(file) || new URL(url).origin !== "https://cdn.poe2db.tw")
    throw Error("Unexpected marker source for " + file);
  const cache = "quest-icons/" + file;
  let data;
  try {
    data = await readFile(cache);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw Error(file + " returned HTTP " + response.status);
    data = Buffer.from(await response.arrayBuffer());
  }
  if (data.toString("ascii", 8, 12) !== "WEBP")
    throw Error("Invalid marker file " + file);
  await writeFile(cache, data);
  await writeFile("public/markers/" + file, data);
}
console.log("Prepared " + icons.length + " map icons.");
