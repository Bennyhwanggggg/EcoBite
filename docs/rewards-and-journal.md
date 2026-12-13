# Rewards and the Journal

How EcoBite rewards a player: weekly goals, one-off milestones, a rank, a field guide, and what each rank unlocks for their world. Why it is shaped this way is in the research summary at the end. The code is in [`mobile/src/progression/`](../mobile/src/progression/).

This page describes what is built, including [placing what was earned](#placing) in the world.

## Rules that hold everywhere

1. **Nothing earned is taken away.** Rings, ranks, unlocks and milestones only grow. Removing a meal lowers the counts it fed and leaves what was already earned.
2. **No streaks.** Goals run Monday to Sunday with slack built in ("on 4 days", never "every day"). A missed day or week costs nothing and is not mentioned.
3. **No food is graded.** There are no calories, weights, colours or scores for a meal. A heavier meal is simply not counted toward the one goal about lighter plates. Nothing is deducted for it.
4. **Rewards come from what the player does and what their world does.** Logging meals, steady weeks, variety, diet over time, and the world's animals and forest. Nothing is bought, random, or timed to an appointment.
5. **Events go behind the bell.** Whatever one action earns is one row in the event history, category `Journal`. Nothing pops up over the world. The reward for a meal is also shown as a note at the top of the Meals sheet the player lands on.
6. **The Journal never blocks the game.** It has its own storage key. If it cannot be read it is rebuilt from the save.

## The pieces

| Piece | What it is |
| --- | --- |
| Ring | The unit of progress. A growth ring. |
| Weekly goal | Three a week, one ring each, all optional. |
| Milestone | A one-off achievement, one to three rings. |
| Steward rank | Set by total rings. Each rank unlocks two items and more places. |
| Place | A slot for one placed item in the world. |
| Field guide | A page per animal species recorded in the player's world. |

### Ranks

| Rank | Rings | Places | Unlocks |
| --- | --- | --- | --- |
| Visitor | 0 | 0 | |
| Seed Sower | 2 | 1 | Wildflower patch, Stone cairn |
| Path Finder | 6 | 2 | Birch sapling, Log pile |
| Grove Keeper | 12 | 3 | Oak sapling, Nest box |
| Pond Warden | 20 | 4 | Reed bed, Jetty |
| Meadow Ranger | 30 | 5 | Berry bush, Beehive |
| Forest Guardian | 44 | 6 | Pine sapling, Lookout hide |
| Biosphere Steward | 62 | 8 | Willow, Lighthouse |
| Planet Elder | 84 | 10 | |

Past Planet Elder, every 20 rings adds a place, up to 12. The first meal is worth two rings, so a new player reaches Seed Sower in their first session.

### Weekly goals

The week is Monday to Sunday in the phone's local time. The goal in each slot is fixed by the week's number, so nothing random is stored.

| Slot | Goal | Done when |
| --- | --- | --- |
| Rhythm, every week | Steady week | Meals logged on 4 different days |
| Plate, rotating | World-friendly plates | 5 world-friendly meals logged |
| | Wide menu | 6 different foods logged |
| | Full days | 2 or more meals logged on 3 days |
| World, rotating | Lively days | 140 or more animals seen alive on 3 days |
| | Green days | Forest seen covering 18% or more of the home patch on 3 days |
| | Field visits | The world opened on 4 days |
| World, swapped in | Turn the tide | Balance seen 3 points above where the week began |

Turn the tide replaces Lively days or Green days when the week's first look at the world shows that goal is out of reach (fewer than 140 animals, or under 18% forest). A player whose world is strained gets a goal they can reach from there.

"Seen" means while the app is open in Play. A day counts once.

**World-friendly meal.** A meal whose own effect is lighter than the balanced reference plate: summed over land use, water draw, wildlife pressure and pollution (lower is lighter) and recovery (higher is lighter), it beats the balanced plate by 0.05 (`mealScore.ts`). With today's food profiles that is the salads, legumes and vegetable dishes, 30 of the 144 foods on their own, and any mixed meal that leans that way. A meal the app could not identify counts as a balanced plate: it counts for logging and is neither friendly nor unfriendly.

### Milestones

Forty-one can be earned.

| Group | Milestones (rings) |
| --- | --- |
| Logging | First meal (2). 10, 25 meals (1 each). 50, 100 meals (2 each). 250 meals (3) |
| Variety | 10, 25 foods (1 each). 50 foods (2). Both ways: one meal by photo and one by hand (1) |
| Diet over time | 10, 50, 150 world-friendly meals (1, 2, 3). Lighter week, Lighter month: 7 and 30 days on which the meals that shape the world now, taken together, are lighter than the balanced plate, with at least 3 meals counting (2, 3) |
| Rhythm | 1, 4, 12, 26 steady weeks, not necessarily in a row (1, 2, 3, 3). 30, 100 logging days (1, 2). Welcome back: a meal after 7 or more days without one (1) |
| Your world | World 7, 30, 100 days old (1, 2, 3). Lively world: 140 animals (1). Teeming world: 162 animals (2). 7, 30 lively days (1, 3). 7 teeming days (2). Recovery: a lively world that fell to 135 animals or fewer is back at 140 (2). Clear pond: back to Oxygenated after a low-oxygen watch (1) |
| Field guide | 10 settled (1). All settled (2). All established (3). 5, 15 spotted (1, 2). All spotted (3) |
| Places | First place: something placed (1). Full grown: a planting seen at full size (1). Visitors: visitors seen at a place (1) |

Until a meal has been logged in a world, that world's condition is not the player's doing and earns nothing. Visits and the field guide count from the start.

**When a world gains species.** A world can gain animals it never had: new species are added to the game, and some may arrive as rank rewards. Its count then rises for that and not for what the player ate. So when a world that already has a field guide records a species that is not one of the founding ones (`roster.ts`), a thinned-out mark is cleared and the most animals seen is counted afresh. Recovery then has to be earned with the animals the world has now: reach lively, thin out, and come back. A species the world lost and regains is an old one, and counts toward Recovery as before.

### Why animals and forest, and not the balance word

The HUD's balance word stays "Thriving" (68% and up) for every diet a player can log. Two weeks of red meat at every meal reads 74% to 88%, and two weeks of plants 91% to 95%. So the word cannot carry a goal.

Animals alive do move with the diet, within a day, and to the same number on a fast phone and a slow one:

| Diet | Animals |
| --- | --- |
| Plant-forward | 168 to 172 |
| Mediterranean | 162 to 165 |
| Balanced reference | 155 to 158 |
| Red meat every meal | 115 to 128 |

So a world is lively at 140 and teeming at 162. A balanced plate is lively and not teeming. Teeming takes meals that lean lighter.

Forest moves too, slowly. Every world starts near 24%, and a balanced plate settles it at about 20%. Red meat at every meal takes it under 18% within a fortnight on a fast phone. A slow phone works through less of the time the app was closed, and after a fortnight its forest is still above 20% and falling. That is why forest is only used for one weekly goal (Green days, 18%) and not for a milestone: most players will meet it, and it is lost only after weeks of heavy meals.

`src/__tests__/fuzz/worldCalibrationFuzz.test.ts` plays three diets for a fortnight in the real simulation, on two seeds, on a fast phone and a slow one, and fails if the animal lines stop separating them, or if forest stops behaving as described. They will need moving when the world gains species: change the constants in `catalog.ts`, do not loosen the test.

### Field guide

A page for each animal species recorded in the player's world, grouped by habitat. The roster comes from the species the world reports, so a species the app has no entry for still gets a page.

| Stamp | Earned when |
| --- | --- |
| Recorded | The species is present |
| Settled | Present on 7 days the player visited |
| Established | Present on 30 days the player visited |
| Spotted | The player tapped one in the world |

A species the world can no longer feed stops counting days until it returns.

## Where it lives

- **Dock.** A fifth item, Journal. The five labels are one word each (Meals, Scan, Health, Insights, Journal), with the full names kept for screen readers, so five fit on a 360pt phone. A label never wraps: at a large system font it shrinks to fit, by at most a quarter.
- **Sheets.** `JournalSheet` (rank, this week, record), and from it `MilestonesSheet`, `FieldGuideSheet` and `PlacesSheet`. Each closes back to the Journal.
- **Placing bar.** `PlacingBar` takes the dock's place while the player chooses a spot. Nothing else is added to the HUD.
- **Bell.** Category `journal` in the event log.
- **Meals sheet.** A note at the top, once, for what the meal just logged earned.
- **Since you last looked.** When something was earned since the Journal was last opened, a card at its top says what: the rank reached and what it unlocked, the milestones, the weekly goals, and the rings. If a rank was reached and a place is free, it leads to Places. The ring count and the bar to the next rank move once from where they stood to where they stand, over `motion.duration.reveal`. With Reduce Motion they show the new figures at once. Items a new rank unlocked are flagged New in the Places sheet, as new milestones are in theirs.
- **Tour.** The last of its four steps points at the Journal. The tour is called the Quick Tour, so that "field guide" means only the Journal's pages of species.
- **Empty states.** Each sheet says what will appear and how to start: the Journal and Milestones before a first meal, the field guide before the world is entered, Places before a first rank and before anything is placed.
- **Settings.** The reset notice says the Journal keeps what was earned.

## Storage

Key `ecobite:progression`, apart from the game save (`persistence/progressionStore.ts`). JSON, version 1.

- `lifetime`: meals, foods, logging days, steady weeks, lighter days, visits, how many items have been placed, and whether a full-grown planting and visitors have been seen. Survives a world reset.
- `week`: the current week's key, its world goal, and the days counted toward world goals. Goals that depend on meals are worked out from the meal history each time, so a corrected or removed meal shows at once.
- `worldRecord`: the world's age, lively and teeming days, the most animals seen, and the field guide. Belongs to one world.
- `milestones`: id, when, and whether it was credited from history.
- Rank, places and the unlock list are worked out from rings and are not stored.
- What is placed is not in the journal. It is saved with the world, in the game save's session.

**A world reset** keeps everything earned (rings, rank, unlocks, every milestone) and starts `worldRecord` again. What was placed goes with the old world, and the places are free to fill in the new one.

**Credit for history.** A player with a save and no journal gets one built on first launch: their saved meals are replayed through the same rules, each at the time it was logged, and the world adds its age and what it shows now. They hold exactly what those meals would have earned. What the save cannot show (which days the world was lively) is not invented. Credited milestones are marked as such, nothing is flagged as new, and one row behind the bell says what was credited.

**Damage.** A stored journal that is not usable is rebuilt the same way, with a row that says so. A journal the device could not read at all is left untouched for the session.

## Extending it

- **A new milestone or goal:** add it to `catalog.ts`. Ids are saved, so never reuse or rename one. An id a build does not know is dropped on load, so its rings stop counting.
- **A new unlock:** add it to `UNLOCKS` with a rank, and under the same id to `PLACED_SPECS` in the world's [`playerLayer.ts`](../mobile/world/src/sim/playerLayer.ts) with its ground, wetness and region. A planting names a species the world already grows. A structure also needs a shape in [`playerPlaces.ts`](../mobile/world/src/render/playerPlaces.ts). `placementContract.test.ts` fails if the two lists differ. An unlock's `effect` is `place` today. `species` is reserved for "this species may arrive once earned": the type and the Places sheet accept it, and nothing in the world acts on it.
- **Thresholds:** `LIVELY_ANIMALS`, `TEEMING_ANIMALS` and `GREEN_FOREST_PCT` in `catalog.ts`, checked against the simulation by the calibration fuzz test.

## Placing

A rank gives the player places, and items to put in them: seven plantings and seven small structures. The Places sheet lists what is in the world, what is ready to place and what is still locked.

**How it goes.** The player picks an unlocked item in the Places sheet. The sheet closes, a marker appears at the middle of the screen, and the placing bar says whether the tile under it will take the item and, if not, why. They pan the world under the marker and tap Place here. Removing is in the Places sheet, with a second tap to confirm.

**Three rules it keeps.** These are the saved rules about the world, bent in letter and not in substance.

1. **The generated world never changes because of a placement.** Placed items are a list on the session beside the world's state (`session.playerLayer`). The simulation step never reads it, and nothing in it draws a random number. A fuzz test steps the same world with and without placements and requires every other field to be equal.
2. **Placements feed nothing back.** They are not land cover, forage, carrying capacity or anything the insights count. Nobody can plant their way to a healthy world. An animal does not eat a placed plant.
3. **Placements obey the ecology rules.** The world refuses a spot, with a reason, when any of these fails. They are listed in [World ecology rules](world-ecology-rules.md#what-the-player-places).

**How a planting lives.** Its vitality eases, over about two hours, toward where the diet's live drivers put it: land use, pollution and recovery (`dietVitality`). A plant-forward plate holds it near 0.9, a balanced one just over 0.6, and red meat every meal near 0.2. At 0.6 and above it thrives, flowers and fruits on its species' own calendar, and has visitors. At 0.3 and below it stops growing. It grows only while it is doing well, over one to six real days by kind, time away included, and it never shrinks or dies. If lava, sea, snow or bare rock takes the ground under it, it goes dormant and comes back when the ground does.

**Visitors** are drawn at a place when a condition in the world holds: butterflies at flowers in bloom, dragonflies at reeds while the pond holds oxygen, a songbird at a nest box when the world has six or more, bees at a hive while enough of the world's plants are in flower. They are not animals in the simulation.

**Where the code is.**

| Part | File |
| --- | --- |
| What can go where, how it lives, save and restore | [`world/src/sim/playerLayer.ts`](../mobile/world/src/sim/playerLayer.ts) |
| The worker's `place` and `removePlaced` commands, and the layer in the picture | [`world/src/sim/simThread.ts`](../mobile/world/src/sim/simThread.ts) |
| The marker, the spot under it, and what the shell is told | [`world/src/placing.ts`](../mobile/world/src/placing.ts) |
| Structures, visitors and the marker, drawn | [`world/src/render/playerPlaces.ts`](../mobile/world/src/render/playerPlaces.ts) |
| What the Journal allows, the wording, the Places sheet's model | [`src/progression/places.ts`](../mobile/src/progression/places.ts) |

The Journal decides how many places there are and which items are unlocked, and sends that allowance with every request. The world checks it again on its side, so the limit holds even if the shell is wrong.

**Cost.** A planting is drawn as one more stand of a species the world already grows, in that species' existing batch, so it adds no draw call while the species is alive in the world. All structures are one merged mesh, all visitors one instanced mesh, and the marker is one more while placing: three draw calls at most.

## What is not built yet

- **Species as rank rewards.** An unlock that lets a species arrive once earned. The catalogue type exists and nothing in the world acts on it.
- **A celebration over the world.** What is earned is shown in sheets and behind the bell only, by design.

## Tests

| Suite | Enforces |
| --- | --- |
| `src/progression/*.test.ts` | The rules: goals, week rollover, milestones, ranks, removal and correction, world readings, recovery, credit, wording, view models |
| `src/persistence/progressionStore.test.ts` | Own key, single-flight writes, disk-full, sanitising, another world's journal |
| `src/state/journalController.test.tsx` | The controller: first meal, credit once, rebuild, unreadable journal left alone, preview not counted, reset, week rollover, welcome back |
| `src/state/placingController.test.tsx` | Placing from the shell: what is sent, the spot shown, one request per tap, a refusal keeps the bar up, cancel, any sheet puts the item down, removing, Spotted, the title preview counts for nothing, reset |
| `src/progression/places.test.ts`, `placementContract.test.ts` | The allowance per rank, a line for every refusal, how a placed item is described, the three Places milestones. The shell and the world name the same items, reasons and number of places |
| `world/src/sim/playerLayer.test.ts`, `world/src/placing.test.ts`, `world/src/render/playerPlaces.test.ts` | Every refusal, growth and wilting, one long step equal to many short ones, dormancy, save and restore, the worker's commands. The marker and what the shell is told. One mesh for structures, visitors capped at 36 and still when motion is reduced, plantings adding no species to the flora batches |
| `world/src/__tests__/fuzz/playerLayerFuzz.test.ts` | 12,500 random placements on five worlds: none where ground, water, region or lava forbid it. The world equal with and without placements through steps, diet changes, time away and a save. The same growth on a fast phone and a slow one |
| `src/ui/sheets/JournalSheets.test.tsx`, `src/ui/HudChrome.test.tsx` | Every sheet, the five-item dock and the placing bar, in light and dark, at 360, 390 and 430pt |
| `src/__tests__/fuzz/progressionFuzz.test.ts` | 12,000 random steps, placing and tapping animals among them: rings, ranks and milestones never fall, nothing is earned twice, stored journals come back as saved, damaged ones never throw |
| `src/progression/newSince.test.ts`, `src/ui/sheets/JournalCelebration.test.tsx`, `src/ui/useEasedNumber.test.tsx` | The "since you last looked" card in both themes, its way to Places, the count moving once and not at all with Reduce Motion, New flags in Places, the Milestones empty note, the tour's fourth step |
| `src/progression/rosterGrowth.test.ts` | Newcomers lifting a thinned-out world past the lively line is not a Recovery; the same animals coming back still is; a new world's first reading is not newcomers arriving |
| `src/__tests__/fuzz/worldCalibrationFuzz.test.ts` | The world thresholds against a fortnight of real simulation on three diets, two seeds, a fast phone and a slow one |
| `src/__tests__/journeys/mobileUserJourneys.test.tsx`, Journey 14 | New player to first rank, the note in Meals, the bell row, every sheet, dark theme, relaunch, world reset |
| `src/__tests__/journeys/dockFitJourney.test.ts` | Dock label widths measured in a browser with the bundled font, at the largest HUD text size |

## Research behind it

The full review, with sources, is kept with the project documents. In short:

- Logging and returning are the behaviours with evidence behind them. A photo food-logging app kept 2.58% of 189,770 downloads active (Helander et al. 2014, <https://doi.org/10.2196/jmir.3084>).
- A broken streak lowers engagement (Silverman and Barasch 2023, <https://doi.org/10.1093/jcr/ucac029>), a missed day does not harm a habit (Lally et al. 2010, <https://doi.org/10.1002/ejsp.674>), and goals with slack are pursued longer (Sharif and Shu 2017, <https://doi.org/10.1509/jmr.15.0231>).
- A living display tied to a health behaviour should encourage and not punish (Lin et al. 2006, <https://doi.org/10.1007/11853565_16>; Consolvo et al. 2008, <https://doi.org/10.1145/1409635.1409644>).
- Calorie tracking and food guilt are linked with disordered eating and worse outcomes (Levinson et al. 2017, <https://doi.org/10.1016/j.eatbeh.2017.08.003>; Kuijer and Boyce 2014, <https://doi.org/10.1016/j.appet.2013.11.013>).
- Points alone raise activity and not interest. Feedback that informs, and things the player builds, do better (Mekler et al. 2017, <https://doi.org/10.1016/j.chb.2015.08.048>; Norton et al. 2012, <https://doi.org/10.1016/j.jcps.2011.08.002>).
