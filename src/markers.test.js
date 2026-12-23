import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import quests from "./objectives.json" with { type: "json" };
import icons from "../quest-icons/icons.json" with { type: "json" };

test("every desktop objective, including custom reminders, uses a local WebP from the icon catalogue", () => {
  const files = new Set(icons.map(({ file }) => file));
  for (const { id, marker } of quests) {
    assert.ok(["objective", "related", "category"].includes(marker.match), id);
    assert.ok(files.has(marker.file), id);
    const data = readFileSync(
      new URL("../public/markers/" + marker.file, import.meta.url),
    );
    assert.equal(data.toString("ascii", 8, 12), "WEBP", id);
    assert.deepEqual(
      data,
      readFileSync(new URL("../quest-icons/" + marker.file, import.meta.url)),
      id,
    );
  }
});
