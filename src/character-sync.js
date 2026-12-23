import ascendancyNodes from "./ascendancy-nodes.json" with { type: "json" };
import { inflateSync } from "node:zlib";
import rewards from "./reward-passives.json" with { type: "json" };

// Each group needs one allocated passive. Never infer a missing reward
// from absent data, item stats, a character's level or unallocated overrides.
export function matchCharacter(profile, response, source, url) {
  const c = response?.character ?? response;
  if (
    !c ||
    typeof c.name !== "string" ||
    c.name.toLowerCase() !== profile.name.toLowerCase()
  )
    throw Error("Character name does not match the selected profile.");
  if (
    (!url && !/^[a-f0-9]{64}$/i.test(c.id)) ||
    !Number.isInteger(c.level) ||
    c.level < 1 ||
    c.level > 100
  )
    throw Error(
      "Select the original PoE2 character JSON with its ID and level.",
    );
  if (!url && profile.sync?.id && c.id !== profile.sync.id)
    throw Error(
      "This name belongs to a different character ID. No progress changed.",
    );
  if (!Array.isArray(c.passives?.hashes))
    throw Error("The response has no passive node list. No progress changed.");
  const hashes = new Set(
    c.passives.hashes.filter((n) => Number.isSafeInteger(n)),
  );
  const matched = {};
  // Each group contains only paid nodes from one PoE2 1.0 ascendancy.
  for (const group of Object.values(ascendancyNodes)) {
    const nodes = Object.values(group).filter((id) => hashes.has(id));
    if (nodes.length >= 2) {
      matched["3-the-trials-of-chaos"] = { nodes, source };
      break;
    }
  }
  for (const [id, groups] of Object.entries(rewards)) {
    const nodes = groups.map((group) => group.find((n) => hashes.has(n)));
    if (nodes.every(Boolean)) matched[id] = { nodes, source };
  }
  return {
    id: url ? profile.sync?.id : c.id,
    url: url ?? profile.sync?.url,
    level: c.level,
    matched,
    source,
    time: new Date().toISOString(),
  };
}

export function profileLink(input, name) {
  const match =
    /^https:\/\/poe\.ninja\/poe2\/profile\/([^/?#]+)\/([^/?#]+)\/character\/([^/?#]+)\/?(?:[?#].*)?$/i.exec(
      String(input).trim(),
    );
  if (!match) throw Error("Paste the poe.ninja PoE2 character page URL.");
  let parts;
  try {
    parts = match.slice(1).map(decodeURIComponent);
  } catch {
    throw Error("Invalid profile URL.");
  }
  if (!parts.every((s) => /^[\p{L}\p{M}\p{N}_-]{1,100}$/u.test(s)))
    throw Error("Invalid account, league or character in URL.");
  const [account, league, character] = parts.map(encodeURIComponent);
  if (parts[2].toLowerCase() !== name.toLowerCase())
    throw Error(
      "This URL belongs to a different character. Check the selected name.",
    );
  return {
    url:
      "https://poe.ninja/poe2/profile/" +
      account +
      "/" +
      league +
      "/character/" +
      character,
    exportUrl:
      "https://poe.ninja/poe2/pob/raw/profile/code/" +
      account +
      "/" +
      league +
      "/" +
      character,
  };
}

export function decodeBuild(code, profile) {
  const invalid = Error(
    "No valid PoE2 build found. Check that the character is public on poe.ninja.",
  );
  if (!/^[\w-]+={0,2}$/.test(code) || code.length > 2_000_000) throw invalid;
  let xml;
  try {
    xml = inflateSync(Buffer.from(code, "base64url"), {
      maxOutputLength: 8_000_000,
    }).toString("utf8");
  } catch {
    throw invalid;
  }
  const build = xml.match(/<Build\s[^>]*>/)?.[0];
  const tree = xml.match(/<Tree\s+activeSpec="1"\s*>([\s\S]*?)<\/Tree>/)?.[1];
  const specs = tree?.match(/<Spec\s[^>]*>/g);
  if (
    !xml.includes("<PathOfBuilding2>") ||
    !xml.trimEnd().endsWith("</PathOfBuilding2>") ||
    !build ||
    specs?.length !== 1
  )
    throw invalid;
  const nodes = specs[0].match(/\snodes="(\d+(?:,\d+)*)"/)?.[1];
  const level = Number(build.match(/\slevel="(\d+)"/)?.[1]);
  if (!nodes || level < 1 || level > 100 || !Number.isInteger(level))
    throw invalid;
  const classes = [
    ...build.matchAll(/\s(?:className|ascendClassName)="([^"]+)"/g),
  ].map((m) => m[1].toLowerCase());
  if (profile.className && !classes.includes(profile.className.toLowerCase()))
    throw Error("The build class does not match the selected character.");
  if (profile.level > level)
    throw Error(
      "poe.ninja shows an older level. Refresh the profile there and retry.",
    );
  return {
    name: profile.name,
    level,
    passives: { hashes: nodes.split(",").map(Number) },
  };
}

export async function fetchBuild(input, profile, signal, request = fetch) {
  const { url, exportUrl } = profileLink(input, profile.name);
  if (profile.sync?.url && profile.sync.url !== url)
    throw Error("This character is already linked to a different profile.");
  const abort = AbortSignal.any([signal, AbortSignal.timeout(15000)]);
  try {
    const res = await request(exportUrl, {
      signal: abort,
      redirect: "error",
      credentials: "omit",
      cache: "no-store",
    });
    if (!res.ok)
      throw Error(
        "poe.ninja returned HTTP " +
          res.status +
          ". Check the public profile or try again later.",
      );
    let code = "";
    for await (const chunk of res.body) {
      code += Buffer.from(chunk).toString("ascii");
      if (code.length > 2_000_000) throw Error("Build exceeds 2 MB.");
    }
    return { url, character: decodeBuild(code.trim(), profile) };
  } catch (err) {
    if (abort.aborted) throw Error("Sync cancelled or timed out.");
    if (err instanceof TypeError)
      throw Error(
        "Could not reach poe.ninja. Check your connection and retry.",
      );
    throw err;
  }
}
