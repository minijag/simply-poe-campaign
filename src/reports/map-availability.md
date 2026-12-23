# Campaign map availability

Steam build 27491293, client revision 334594, Conquerors of Wraeclast. The companion keeps 214 of 233 map labels in 87 act and zone groups. No story objective or permanent character reward was removed. The [complete ledger](map-availability.json) records each match, icon, conditions and decision.

| Act | Before | Removed | Kept |
| --- | ---: | ---: | ---: |
| 1 | 39 | 5 | 34 |
| 2 | 42 | 6 | 36 |
| 3 | 49 | 7 | 42 |
| 4 | 35 | 1 | 34 |
| 5 | 57 | 0 | 57 |
| 6 | 11 | 0 | 11 |

## Removed from the list and reminders

| Act | Zone | Map label | Evidence |
| --- | --- | --- | --- |
| 1 | Lost Catacombs | The Starlit Rite | Runes of Aldur only |
| 1 | The Grim Tangle | Decrepit Runestones | Runes of Aldur only |
| 1 | Root Hollow | The Hooded One's Request | Unused area |
| 1 | Hunting Grounds | Wild Runestones | Runes of Aldur only |
| 1 | Ogham Farmlands | Bared Runestones | Runes of Aldur only |
| 2 | Keth | Emerging Arm | Runes of Aldur only |
| 2 | The Bone Pits | Preserved Witness | Runes of Aldur only |
| 2 | The Titan Grotto | Titans' Treasure | Both display conditions disabled |
| 2 | Deshar | Warding Hand | Runes of Aldur only |
| 2 | Mawdun Quarry | Tinker's Tools | Both display conditions disabled |
| 2 | Skull of the Titan | Ancient Arsenal | Runes of Aldur only |
| 3 | Mystic Refuge | Scrying Pool | Runes of Aldur only |
| 3 | The Matlan Waterways | Chained Beast | Both display conditions disabled |
| 3 | Jungle Ruins | A Warning | Runes of Aldur only |
| 3 | The Venom Crypts | A Reprieve | Runes of Aldur only |
| 3 | The Azak Bog | A Travesty | Runes of Aldur only |
| 3 | The Drowned City | Parasite's Lair | Both display conditions disabled |
| 3 | Aggorat | Undamaged Core | Both display conditions disabled |
| 4 | Whakapanu Island | Bloated Whale Carcass | Both display conditions disabled |

## How to check the decisions

1. Read the installed English MapPins, Quest, QuestFlags and WorldAreas tables from the Steam bundles. Match the original list against 803 map rows by act, area or parent, label and icon. Include alternate areas and inspect initial and completed variants together. The [TH.GL campaign index](https://pathofexile2.th.gl/db/campaign) also lists 227 of the original labels, including inactive ones. A database listing alone does not establish availability.
2. Compare the unnamed group fields MapPins.col20 and Quest.col8 against league quests and related areas. Group 54 matches the three early Expedition quest chains and their 12 pins. Group 57 matches six Conquerors pins. Group 58 includes the regular Act 4 expedition. These meanings are inferred from matching records. See the [1.0 release notes](https://poe2db.tw/us/Version_1.0.0) and [GGG's Act 4 Anvil change](https://www.pathofexile.com/forum/view-thread/4000864). The Runeseeker survives in Act 4, including the map pieces and Remote Station.
3. Exclude six labels whose initial and completed variants each require NEVER_SET in both display groups. One disabled alternative alone is insufficient. This finding concerns map visibility only. An underlying encounter or item could still exist.
4. Root Hollow is marked DNT-UNUSED, has no incoming area connection and has a disabled completion marker. Tree of Souls stays in The Grelwood.

## Conditional labels kept

These six [current league](https://poe2db.tw/us/Version_1.0.0) entries are identified as League Quest. Standard characters may never see them. The companion does not automatically filter by league.

- Act 1 / The Grelwood / Dead Courier
- Act 1 / Mausoleum of the Praetor / Rite of Blood
- Act 2 / Mawdun Mine / Entombed Acolyte
- Act 3 / Apex of Filth / Gnawing Alcove
- Act 4 / Solitary Confinement / Ichor of Isolation
- Act 5 / The Hallowed Tombs / Sanguar Tomb

Six other labels reflect choices or changed map states. They are Venom Draught, Cooled Bridge, The Profane Colossus, Undead Gladiator, Inert Map Device, Kaladi, the Water Priestess. The total counts labels, not unique rewards. The remaining 202 are regular campaign entries.

This is a build-specific data audit. It cannot establish every server-side condition or reproduce every character's map. Recheck the ledger when the league or game tables change.

The separate website catalogue also drops three early Runeseeker entries and [Cracks in the Earth](https://www.poe2wiki.net/wiki/Cracks_in_the_Earth). Those website edits are outside the 233-label count.
