import campaign from "../public/data/zones.json" with { type: "json" };

// The endgame Abyss_Pinnacle has the same display name as Abyss_Hub.
// Only the hub counts for the campaign travel objective.
export default {
  ...campaign,
  G_Endgame_Town: "The Ziggurat Refuge",
  Abyss_Intro: "Lightless Passage",
  Abyss_Hub: "The Well of Souls",
};

export const zoneActs = new Map(
  Object.entries(campaign).map(([code, zone]) => [zone, Number(code[1])]),
);
zoneActs.set("Lightless Passage", 2);
// The shared hub inherits the character's last campaign act.
