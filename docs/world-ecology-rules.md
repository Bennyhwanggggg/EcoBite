# World ecology rules

How land, ground and ecology are laid out on the EcoBite planet, why, and where the code enforces it.

The rules live in one place, the environment manager at [`mobile/world/src/environment/`](../mobile/world/src/environment/). The simulation's home patch, the renderer's globe, flora, grass, rocks and creature placement all read from it. Diet moves the fields the rules read. It never writes ground cover directly.

## What was wrong before

Three things produced borders that cannot exist, such as grass inside lava or trees on snow.

1. **Facets were coloured from the wrong place.** Each terrain facet took its colour from a point that was not its centre (a one-letter slip in the centroid, `cz` for `cy`, in `sphereMath.ts`). Near the home volcano the sample landed about 18 units farther out, so green grass facets sat under the lava glow. Elsewhere on the globe the shift reached tens of units, which put snow facets on coasts and trees on white ground.
2. **Three classifiers disagreed.** The simulation decided cover tile by tile from independent noise thresholds, with grass as the fall-through. The renderer drew lava from its own crack noise on a separate grid. The globe outside the home patch used a third point-by-point function. None looked at a neighbour.
3. **Nothing sat between extremes.** A tile was lava or it was whatever the lowland noise said. There was no cooled margin, no ash, no pioneer stage, and no alpine belt required around snow.

## What the real world does

### Altitude

Air cools as it rises, at about 6.5 °C per kilometre in the standard atmosphere [1]. That one gradient stacks ecosystems in belts up a mountain, the pattern Humboldt described and Merriam mapped onto latitude [2]:

| Belt | What grows | Upper limit |
| --- | --- | --- |
| Lowland | Whatever the regional climate allows: forest, grassland or desert | Lower montane forest edge |
| Montane | Closed forest, wettest at mid-elevation where rising air drops its rain | **Tree line**: growing-season mean near 6 °C, with at least about 94 growing days [3] |
| Subalpine fringe | Stunted, wind-shaped trees (krummholz) and shrubs [4] | A little above the tree line, in shelter |
| Alpine | Dwarf shrubs, turf, scree, bare rock. No trees [5] | **Snow line**: where snow lasts all year |
| Nival | Permanent snow and ice | |

The snow line is near 4,500 m at the equator, under 3,000 m in the Alps, and at sea level near the poles [6]. Snow is therefore always ringed by an alpine belt. It does not meet forest, meadow, desert lowland or a warm sea.

### Temperature and moisture

Whittaker reduced the world's biomes to two axes, mean annual temperature and precipitation [7]. Read along the moisture axis at a temperate temperature:

| Annual precipitation (temperate) | Biome |
| --- | --- |
| Under about 250 mm | Desert, bare or sparsely vegetated ground |
| About 250 to 750 mm | Grassland and shrubland |
| Above about 750 mm | Forest |

Read along the temperature axis, forest gives way to tundra as the mean falls toward freezing, which is the same sequence altitude produces. Holdridge's life zones use the same two drivers plus evaporation [8].

Two consequences matter for a map. Moisture is a continuous field, so the biomes it produces are ordered: grassland lies between desert and forest. And the transitions are zones, not lines. An **ecotone** between forest and grassland can be metres or kilometres wide [9].

### Slope and drainage

Down a single hillside, soils form a repeating chain called a **catena**: thin, freely drained soil on the crest and steep midslope, deeper and wetter soil at the toe [10]. Steep ground sheds water and soil, so it carries less vegetation than flat ground in the same climate. Past the angle of repose it is **scree**, loose rock that lichens colonise first [11]. Sun-facing slopes are warmer and drier than shaded ones [12]. Rising air drops its rain on the windward side of a range and leaves a rain shadow behind it [13].

### Coasts, banks and wetlands

Water edges are zoned by depth and flooding.

- **Lakes and ponds** fill in from the edge as a **hydrosere**: submerged plants in open water, then floating-leaved plants, reed swamp, marsh, wet woodland, and finally dry woodland [14]. The **littoral** zone, shallow enough for light to reach the bed, rings the deep open water [15].
- **Sea coasts** run from the beach or cliff across the **continental shelf**, which is shallow out to a break near 140 m depth, then down the slope to the deep ocean [16]. Reef-building corals need warm, clear, shallow water, mostly under 50 m, and fringing reefs grow straight out from the shore [17]. Kelp needs rock, nutrients and light, so it also hugs the shallow margin [18].
- **Salt marsh** is zoned by how often the tide covers it, from pioneer cordgrass on the mud to shrubs at the upland edge [19].
- **River banks** carry a riparian strip of water-loving plants, often trees, through otherwise drier country [20].

So deep water does not touch dry land without shallows between, and a bank can carry mud, sand, shingle, turf or forest, depending on slope and salt.

### Volcanic ground

Fresh lava is sterile rock. Life returns in a fixed order, **primary succession** [21]:

1. **Molten or just-cooled lava.** Nothing.
2. **Cooled basalt and ash.** Bare. Bacteria, algae and lichens arrive first. On Surtsey the first lichens were found on the lava seven years after the eruption began [22].
3. **Mosses, ferns and the first tough vascular plants.** Moss on Surtsey after four years, and the first seashore plant after two, on sand rather than lava [22]. On Krakatau grass shoots were seen within a year, and ferns and grasses dominated the early interior [23]. On Mount St. Helens' pumice the first colonist was a nitrogen-fixing lupin, which built soil for what followed [24].
4. **Shrubs and scrub** on a thin young soil. The first shrub on Surtsey, a willow, appeared 35 years in [22].
5. **Grassland and forest**, on developed soil. In Hawaii a closed rain forest takes centuries on a lava flow [25]. Volcanic ash weathers into dark, fertile andosols, which is why old volcanic land is lush [26].

Because lava cools from its edge and ash thins with distance, the same order is laid out in space around a vent. This is space-for-time substitution, a chronosequence [27].

Islands of older vegetated land surrounded by a younger flow do exist. Hawaiians call one a **kīpuka** [28]. A kīpuka is older ground the flow went around, with its own soil and often a rise that diverted the lava. It is not a tuft of lawn in the middle of an active flow.

### Which ground borders which

Putting those sequences side by side gives the neighbour rules the game uses.

| Ground | Typically beside it | Not beside it |
| --- | --- | --- |
| Open lava | Its own cooled basalt | Soil, turf, forest, sand, water, snow |
| Cooled basalt | Lava, ash and scree, black sand, shallow sea or lake bed | Developed soil, turf, forest floor |
| Ash and scree | Basalt, pioneer scrub, dry earth, banks, rock | Meadow loam, forest floor |
| Pioneer scrub (thin young soil) | Ash, turf, meadow, forest edge, banks | Open lava, basalt |
| Dry bare earth | Scrub, turf, banks, rock | Meadow loam, forest floor (grassland lies between) |
| Sand, mud, shingle | Shallow water, turf, meadow, forest, dry earth, rock | Open lava, snow, deep water |
| Turf, meadow loam, forest floor | Each other, banks, alpine ground, shallow water | Lava, basalt, snow |
| Alpine turf, scree, bare rock | Snow above, any lowland ground below, cliffs into shallow water | Deep water |
| Snow | Bare summit rock, scree, alpine turf | Everything else |
| Shallow lake or sea bed | Banks and vegetated edges | |
| Deep lake bed, abyssal floor | Only shallower water | Any land |

### Patch size

Landscape ecology treats land as a mosaic of patches [29], and a patch smaller than its own edge zone does not behave like the habitat it nominally is. Edge conditions (more light, wind and drying) reach tens of metres into a forest [30]. Mapping conventions carry the same idea: the FAO counts land as forest only above 0.5 ha [31], and the European CORINE land-cover map does not record a patch under 25 ha or narrower than 100 m [32]. Kīpukas studied in Hawaii range from a fraction of a hectare to many hectares [28].

## How EcoBite encodes it

One elevation unit reads as about one kilometre for the climate arithmetic. One home tile or globe cell stands for a landscape facet, hundreds of metres across, not a single plant.

### Fields

Every cell has continuous fields. The static part comes from the world seed. Diet shifts them.

| Field | Source | What diet does |
| --- | --- | --- |
| Elevation | Seeded landform noise | Water demand, pollution and recovery raise or lower the waterline |
| Temperature | 15 °C at sea level, less 6.5 °C per elevation unit, cooler toward the globe's poles | Pollution warms and recovery cools, so the tree and snow lines climb or drop |
| Moisture | Seeded canopy affinity less aridity, less a share for slope, plus a little beside water | Recovery wets it. Land use and pollution dry it |
| Fertility | Seeded meadow affinity | Recovery raises it. Pollution and land use lower it |
| Volcanic activity | Distance to a vent, with ragged edges. None within four tiles of the home patch's rim | Pollution and land use raise it. Recovery lowers it |

Outside the home patch the globe is driven by what the home patch has actually become (its lava, bare ground, canopy, biomass and waterline), so the planet changes at the pace the player sees at home. Those drivers are stepped, which makes the globe's cover a pure function of the saved home grid: nothing about it needs saving, and a restart rebuilds exactly the planet that was on screen.

### Classification

Each cell's cover is read from its own fields, in this order (`climate.ts`):

1. Below the waterline: sea shelf, reef or kelp, open ocean by depth. Inland: shallow or deep fresh water.
2. Volcanic activity at or above the lava threshold: open lava.
3. Colder than the snow-line isotherm: snow. Colder than the tree-line isotherm (6 °C): alpine.
4. At the waterline: shore.
5. Lowland by moisture: bare ground when dry, forest when moist and not too steep, herb-rich meadow on fertile mesic ground, otherwise grass.

### Neighbour rules

Then `enforceEcologyRules` (`resolve.ts`) rewrites the map until no rule is broken. Water is set by the terrain and never moves, so land yields to it.

Cover that may touch (`rules.ts`, symmetric):

| Cover | May touch |
| --- | --- |
| Lava | Lava, bare ground, alpine rock |
| Bare ground (`dirt`) | Lava, bare ground, grass, shore, alpine, shallow water |
| Grass | Bare ground, grass, meadow, forest, shore, alpine, shallow water |
| Meadow, forest | Grass, meadow, forest, shore, alpine, shallow water |
| Shore | Any lowland cover, alpine, shallow water |
| Alpine (`mountain`) | Everything except deep lake water and open ocean |
| Snow | Snow and alpine only |
| Shallow water (lake shallows, sea shelf, reef, kelp) | Each other within salt or fresh, and any land but lava and snow |
| Deep lake water | Lake water only |
| Open ocean | Sea only |

Distance from open lava, in rings of cells:

| Ring | Allowed | Ground |
| --- | --- | --- |
| 0 | Lava | Molten lava |
| 1 | Bare ground, alpine | Cooled basalt |
| 2 | The same, plus shore and water | Ash and scree; sand, mud or shingle on a bank |
| 3 | The same, plus grass | Pioneer scrub |
| 4 and beyond | Everything, including meadow, forest and snow | Ordinary soils |

What the pass does with a violation:

- Lava closer than two rings to water cools to bare ground. A lava patch under four cells is not a flow and cools too.
- A non-lava island inside a flow, smaller than nine cells, is overrun. A larger one stays, as a kīpuka with its own basalt and ash margin.
- Anything too close to lava becomes bare ground (rings 1 and 2) or grass (ring 3). Snow near lava melts to alpine rock.
- A lowland cell beside snow becomes alpine. Where the neighbour is water, the snow retreats instead.
- Forest or meadow beside bare ground thins to grass.
- Deep water beside land becomes shallows.
- Patches under the minimum merge into the commonest neighbour that is legal there: forest under 4 cells, meadow, grass and bare ground under 3. A thin grass strip that is the only legal buffer between two covers is kept.

### Ground

`ground.ts` gives each cell a ground type from its cover and surroundings: molten lava, basalt, ash and scree, pioneer scrub, dry earth, sand, mud, shingle, turf, meadow loam, forest litter, alpine turf, scree, bare rock, snow, and five water beds. Ground decides:

- **Colour.** Basalt is near black, ash dark brown, pioneer scrub olive, and so on. Snow only dusts the bare summit rock beside a snowfield, not a tall sea cliff.
- **Plants.** Nothing roots in lava, basalt, bare summit rock or snow. Ash carries a tussock grass and a fern. Pioneer scrub adds clover, heath and herbs, and no trees. Trees stop below the height where facets start to carry snow.
- **Grass tufts and boulders.** Dense turf on soil, sparse on scrub, none on rock or ash. Boulders gather on basalt, scree and shingle.
- **Creatures.** No animal is homed on lava, the bare basalt beside it, permanent snow, or the bare rock beside that. They may cross basalt and rock.

### Change over time

A cell changes one step at a time along a succession table: lava, bare ground, grass, then forest or meadow, and back the same way. Snow steps through alpine, and deep water through shallows and shore. The table for time is the neighbour table for space.

Every 0.65 simulated seconds at most two home tiles change, each only if the result is legal against its neighbours as they are now. So the map is legal on every tick, not just when it settles. A flow advances only after its ash apron and pioneer belt are in place, which is why a polluting diet first browns the forest edge, then lays ash, then moves the lava. Lava cools only once recovery leads pollution. Change spreads from ground that already carries the cover. A patch with no front to arrive on (an inland hollow turning to shore) starts only when every front has stalled. Left alone, the patch settles exactly on the rule-legal map for the diet.

### Seam

Home tiles are the authority inside the home patch. Globe cells along its rim are checked against every home cover they overlap, not just one sampled tile, and adapt to it.

### Not modelled

Rain shadows, slope aspect, rivers, tides and salt marsh, fire, and latitude bands of desert are not simulated. Moisture is seeded noise shaped by slope and water, and the only climate gradients are altitude and a mild cooling toward the poles. Open ocean in the home patch can end at a steep drop where the patch meets the globe.

## Populations

Cover says what can live where. This section says how many.

**What the real world does.** A habitat feeds a limited number of each species, its carrying capacity, and populations settle around it [33]. Predators rarely eat a prey species to extinction. Scarce prey are hard to find and predators turn to commoner food, so the kill rate per prey animal falls as prey thin out (a sigmoid, or type III, functional response), and cover gives the last animals a refuge [34]. A patch that loses a species is recolonised from neighbouring patches [35]. The 36 animals in the game are a sample of a food web, not the whole of it: a fox also eats voles, insects and fruit.

**How EcoBite encodes it** (`sim/engine.ts`, `sim/realTimeClock.ts`):

- **Sustainable head-count.** `speciesCarryingCapacity` turns land cover, water chemistry and the diet attributes into a capacity per species. Rounded, that is the number of animals the habitat feeds. A diet that degrades habitat lowers it, and a recovering one raises it.
- **Starvation is being over that number.** An animal whose species is within its head-count finds enough outside the tracked food web to stay lean (hunger stops at 0.6: hungry, still hunting or grazing, not starving). Above the head-count the excess is outcompeted, the hungriest first and half of the excess at a time, and those animals starve as before. They are crowded off the plants too, so a plant eater beyond the head-count starves like a hunter does. So starvation is the visible consequence of a habitat that has shrunk, and exactly the excess is lost.
- **Prey refuge.** A prey species at or below four fifths of its head-count, and never fewer than two animals, cannot be hunted. Predators take the surplus above that. Predation is still by physical contact only.
- **Adding an animal needs capacity to spare.** Plants and water move a capacity all the time, so one that sits on a rounding edge crosses it and back: 8.50 feeds nine birds and 8.42 feeds eight. An animal is added to a species, by a birth, by a migrant or by the catch-up, only when the capacity is at least a tenth of an animal past the rounding edge (`GROWTH_CAPACITY_MARGIN`, `growthHeadCount`): a ninth bird from 8.6. Losing an animal does not read the margin. The starving of excess animals and the prey refuge read the rounded capacity, so an animal added at 8.6 is still fed at 8.5. Without the margin a bird was born at 8.50 and starved at 8.42. While a capacity is inside the margin, a herd whose habitat feeds three to seven can only be rebuilt to one under that, which is its refuge count, so predators leave it alone until the capacity clears the edge.
- **Recolonisation.** A species below the head-count it can be added to that cannot breed back, because fewer than two are left or all are one sex, gets one migrant of the missing sex every 18 seconds. At most one migrant arrives per step across all species. A species that is first owed a migrant waits 10.8 seconds for it. A place a hunter opened is different: no migrant joins a species sooner than its breeding interval after a hunter took one of it (`sinceKill`), unless the species is gone. Without that, a kill that left a herd all one sex was made good by a migrant eleven seconds later. A species with no kill on record, a new one or an emptied world, is not held.
- **Newer land animals in an older world.** Thirteen land species were added after the first 23 ([`land-animal-species.md`](land-animal-species.md)). A world saved before them loads with exactly the animals it held. The newcomers then arrive in play as migrants, one species every 20 seconds in a fixed order starting 20 seconds in, each followed by its mate after the usual 18. Time away never founds one of these populations: a world meets each newcomer in play, and from then on the catch-up settles it like any other species. A species whose head-count in the data is zero is fed by no habitat and does not arrive.
- **Breeding needs real food.** Mating still requires an animal to be well fed (hunger under 0.48), which only prey or grazing provides. Subsistence keeps an animal alive. It does not grow a population.
- **A birth waits for its place to stand open.** A species with room for one more gains it by a birth only after the place has stood open for its breeding interval, `breedingIntervalSec`: six times its `mateCooldown` (`BREEDING_INTERVAL_FACTOR`), so 78 seconds for a sardine, 90 for a rabbit, 132 for a deer and 204 for a bear. The wait starts again at every birth and at every kill in the species. So a kill is never made good seconds later, a thinned herd regrows one animal at a time, and the fast breeders still regrow fastest. Migrants and the catch-up after time away keep their own pace.
- **A hunter digests its kill.** After a kill a hunter's hunger does not rise until it has digested the meal, for `digestSec`: twelve times its rest after a failed hunt (`DIGEST_REST_FACTOR`). That is 2.4 minutes for a sea otter, gull or falcon, 3 for a dolphin, 4 for a wolf or bear, 5 for a shark and 6 for a crocodile, the same order in which they feed in the wild: an otter eats a quarter of its weight a day and forages most of it, and a large shark or crocodile can go weeks on one big meal [51][52][53]. The lengths themselves are set for the pace of play, not measured. Then hunger rises as before, and it takes most of a minute more to be hungry enough to hunt. An animal beyond what its habitat feeds goes hungry whether it has just eaten or not.
- **Away time.** The offline catch-up moves each species by the same two numbers (`catchUpHeadCount`): down to what the habitat feeds, and up to the head-count it can be added to, at most two animals up or three down per planned substep. A species between the two keeps the animals it has. When a slow device folds its remaining substeps into one, that step keeps their combined bound, so the same save reopens with the same animals on any device, give or take one where a capacity sits on a rounding edge.
- **A pause waits; time away moves on.** A gap under ten minutes (`PAUSE_MAX_SEC`, the same ten minutes from which a gap is reported to the player as time away) is a pause. Every animal is found where it stood, doing what it was doing, as hungry, as rested and as far through its meal as it was: a chase is still a chase. Only one that was eating a kill differs, because the meal is finished for it. After ten minutes or more it is time away: animals have wandered, whatever they were doing is over, each hunter is part way through a meal by a fixed share of its own, spread over the whole meal within a species (`awayDigestShare`), and each looks about for 6 to 30 seconds of its own before it hunts (`OPENING_LOOK_MIN_SEC`, `OPENING_LOOK_SPREAD_SEC`).
- **A refilled herd is sheltered.** Time away brings a herd back to what its habitat feeds without the wait a birth has in play. The animals it added are sheltered above the refuge (`sheltered`, kept in the save) and released to hunters one per breeding interval, the first part way through an interval by the species' own share. The count on opening is unchanged. A pause does not release them, so closing and opening again does not let them all go.

Because live play and the catch-up share those numbers, a world reopened after days away shows what its habitat feeds and keeps it. A species whose capacity is less than the margin past a rounding edge reopens one animal under what the rounded capacity feeds: Benny's world reopens with one wolf at a capacity of 1.55, and its mate arrives about 19 seconds into play, once the capacity has passed 1.6. Over the first few minutes predators take the prey above each refuge, about a tenth of the animals in Benny's world and a few a minute, and it holds from there.

**The pace this sets.** Before the last two rules a full meal lasted a hunter under a minute and a kill was replaced by a birth within seconds, so the refuge held every herd steady while it was eaten and reborn over and over: in Benny's world 39 to 44 animals were eaten in four minutes, 14 to 16 of them sardines from a school of 15. With them it is 11 to 14 in four minutes, 3 to 5 of them sardines, and no birth comes sooner than its species' breeding interval after a kill. A school is turned over in about twenty minutes of play, not four.

**Opening a world.** Before the last two rules the catch-up did four things to any gap over a second and a half. It refilled every herd at once, which doubled the animals above their refuge (11 to 22 in Benny's world). It eased every hunter's hunger to one figure, so after a short gap no hunter was hungry and sixteen seconds later all of them were. It ended every chase and every rest. And it moved each animal to the middle of its tile and on in a straight line, which put hunters on prey. The shares that stagger digestion were also within a few hundredths of each other for the hunters of one species, so each species came back hungry together. In Benny's world 6 of the first 14 kills came in the first 24 seconds, and a played copy resumed after a minute had 6 kills in its first half minute and after a day 8 in its second. Now the first half minute after opening has 0 to 4 kills whatever the gap, where a half minute of play has 0 to 3 and now and then more, and the first minute has 1 to 6.

**What this replaced.** Hunger used to rise for every animal all the time, a predator had to make a kill about every 90 seconds, and nothing protected scarce prey. A new world lost 14 of its 23 species within 12 minutes of play. The recolonisation countdown was floored at 0.25 seconds and could never reach zero, so no migrant ever arrived. The catch-up restocked every species to capacity on each reopen, and play starved or ate them again within minutes.

## Hunting and foraging

Populations say how many. This section says what the animals do about food: who chases whom, who gets away, and which plants are eaten.

**What the real world does.** Predators hunt when they are hungry and leave prey alone when they are fed. Most hunts fail: wolves kill in roughly one hunt in ten to one in two depending on the prey, and they take the young, the old and the injured because those are the ones they can catch [39]. A wolf's own ability to catch prey peaks at two to three years and falls with age [40], and across mammals running performance rises to a peak early in adult life and then declines [44]. Prey do not run from every predator they see. They run when one comes close or comes at them, sooner the faster and more directly it approaches, and they stop once the distance is safe again [41][42]. An animal with its head down feeding notices later than one that is watching [43]. Plant eaters are particular: a rabbit grazes grasses and herbs, a white-tailed deer browses leaves and twigs and takes acorns and fruit, a brown bear lives mostly on berries, nuts, roots and green plants and hunts when it can, a red fox eats small animals and a good deal of fruit in late summer, and a song thrush eats invertebrates and berries [45]–[49].

**How EcoBite encodes it.** Each species has one behaviour record (`sim/behaviour.ts`) beside its speeds (`sim/locomotion.ts`) and its prey list (`sim/species.ts`). The engine (`sim/engine.ts`) reads them.

### Hunting

- **Hunger first.** A hunter looks for prey only once its satiety is at or below its species' threshold. Above it, it ignores prey, even prey it is touching.
- **Notice.** It notices the nearest prey it can reach within its sensing range, and only a species that is above its refuge count (see Populations). It then keeps after that one animal.
- **Stalk, then charge.** It walks in at its walk speed. It breaks into a sprint when it is about to be noticed (just outside 0.7 of the prey's alert range), or as soon as the prey runs from it.
- **Flight.** Prey notice a charging predator at their alert range, one still walking in at 0.7 of it, and a predator that is not hunting at 0.55 of it. All three are 0.85 of that while the animal is eating, and 1.6 times that for a few seconds after it has been bitten. It runs directly away at its sprint, and keeps running until the predator is beyond its safe range or has stopped hunting, and for at least 1.5 seconds after it loses sight of it.
- **How a hunt ends.** By a catch. By escape: the prey gets beyond 1.25 sensing ranges, or goes where the hunter cannot follow (a frog into water, a bird into the air). By tiring: the hunter has spent its sprint and is no longer gaining. By time: no hunt lasts longer than the species' limit. Or because the prey species fell to its refuge count meanwhile. After any of these but a catch, the hunter rests before it hunts again.
- **The catch.** Damage is done only when the hunter's reach touches the prey's body, exactly as before. A kill is eaten where it fell: the hunter stays on it for 5 to 12 seconds, longer for a carcass that is large beside it, and takes the meal (0.74 of a full stomach) evenly over that time. What is left of the kill lies there until it is eaten. A bite that wounds without killing (a wolf on a deer) is worth 0.18 and the chase goes on against a slower animal.
- **Away mid-hunt.** A chase goes on through a pause of under ten minutes, with the hunter and its prey where they were. Ten minutes or more is time away, which ends every chase and flight. A hunter that was eating keeps the rest of its meal either way.
- **Watching a hunt.** Tap a creature to see which animal it is hunting, fleeing from, or eating, along with its live health and satiety.

| Hunter | Hunts at satiety | Sensing range | Longest hunt | Rest after a miss | Strike |
| --- | --- | --- | --- | --- | --- |
| Red fox | 0.65 and below | 88 m | 25 s | 10 s | Pounce |
| Grey wolf | 0.55 | 101 m | 45 s | 20 s | Bite |
| Brown bear | 0.60 | 92 m | 20 s | 20 s | Charge |
| Crocodile | 0.45 | 84 m | 14 s | 30 s | Lunge |
| Peregrine falcon | 0.60 | 118 m | 25 s | 12 s | Stoop |

Sea hunters keep the ranges they had, with limits of 12 to 30 seconds. Sensing ranges are scaled to the home patch, which is about 400 m across: a wolf's nose works over kilometres, and that would be the whole map.

| Prey | Alert range | Safe range |
| --- | --- | --- |
| Rabbit | 30 m | 60 m |
| Deer | 45 m | 85 m |
| Fox (from wolves) | 40 m | 75 m |
| Songbird | 38 m | 70 m |
| Frog, turtle | 25 m, 23 m | 45 m, 40 m |

### Speed

An animal's speed is its species' figure for what it is doing, times its own condition. The figures are the researched walk (`cruise`) and sprint (`burst`) speeds in `SPECIES_LOCOMOTION_PROFILES`, with a slow amble (`forage`) for feeding. Condition is the product of three factors, never above 1 and never below 0.35:

| Factor | Rule |
| --- | --- |
| Age | A newborn mammal moves at 0.62 of adult speed and reaches full speed at maturity. Past 0.7 of its life expectancy it slows, to 0.75 at the end. Birds, reptiles and fish age more gently (0.85 to 0.92 at the end) |
| Health | 0.5 + 0.5 × health, so a badly wounded animal is at little more than half speed |
| Satiety | Full speed while lean (satiety 0.4 to 0.9). Down to 0.72 as it starves. 0.94 when it has just gorged |

Every species has a top speed that nothing takes it past, `speciesSpeedCeilingMps` in `locomotion.ts`: the fastest of its tier figures, on the ground or water it is quickest in, for its fastest individual, at the top of a hop or a bell pulse. A fleeing rabbit or frog surges to 1.14 times its sprint figure at each push-off and coasts down to 0.62 of it, and a moon jellyfish surges to 1.2 times at each bell pulse and coasts to 0.52. Over a whole stride each therefore covers ground more slowly than its sprint figure, and `speciesStrideAverageSpeedCeilingMps` is the bound on that. A gait that surges states its swing in `locomotion.ts`, where both ceilings read it, so a new one cannot outrun them unnoticed.

Individual variation of up to a fifth either way still applies. A sprint drains stamina in the species' sprint time (2 to 10 seconds) and takes longer to recover, as before, and now also uses up food 1.9 times as fast as walking. Turning stays inside the species' turn rate, turn acceleration and turning circle in a chase as anywhere else.

What this does to hunts is the realistic part. A fox is a little faster than a rabbit and catches a young, old, hungry or unwary one. A wolf is no faster than a healthy deer, outlasts it by two and a half seconds of sprint, and mostly fails. A deer it has wounded once is slower the second time.

### Foraging

Land animals and birds that eat plants walk to a particular plant, or patch of turf, and eat from it.

- **When.** Once satiety is at or below the species' threshold (0.7 for the grazers and browsers, 0.65 for the bear, 0.5 for the fox). Once it has started it eats until satiety reaches 0.9. An omnivore tries first whichever of hunting and foraging has the higher threshold: a fox hunts and falls back on fruit, a bear forages and hunts when hungrier.
- **What.** Each species lists the plant parts it eats and how much it prefers each, and the plant layers it can reach. The value of a plant is preference times how much of that part is on it now. The animal goes to the best value for the walk within its sensing range.
- **Where.** Only ground it can stand on. A land animal keeps more than two tiles from water and lava, so plants closer to them than that are left to the animals of the bank.
- **Eating.** It stands within about 4.6 m of the plant and gains satiety at 0.04 a second for food of ordinary quality, so a meal lasts several seconds to a quarter of a minute. If it cannot reach the plant in 18 seconds it gives that one up and waits 5 before choosing again.
- **What it costs the plant.** Fruit and seeds come off the crop: one unit of satiety takes 1.2 of a full crop for an animal the size of a fox, more for a bear and less for a bird. Leaves, roots and tussocks cost the plant 0.23 of its size per unit of satiety (0.064 for a tree) and never take it below 0.08. Grazing turf costs the tile 0.36 of its cover. Eating flowers costs the bloom. A plant visited for its invertebrates is not eaten.
- **Crowded out.** An animal beyond what its habitat feeds (see Populations) finds no plant food. That is what being outcompeted means, and it is why exactly the excess starves.

| Animal | Eats, in order of preference | Reaches |
| --- | --- | --- |
| Rabbit | Grass 1.0, leaves of herbs 0.8, flowers 0.4, roots 0.1 | Turf, herbs, grasses, ground plants, low shrubs |
| Deer | Leaves and shoots 1.0, acorns and seeds 0.65, fruit 0.6, grass 0.35, flowers 0.3 | The same, and trees and climbers |
| Brown bear | Fruit 1.0, nuts and seeds 0.8, roots 0.65, leaves 0.35, grass 0.3 | All of those, and reeds and cattails |
| Red fox | Fruit 0.8, invertebrates 0.4 | Shrubs, trees, herbs, ground plants |
| Songbird | Fruit 1.0, invertebrates 0.9, seeds 0.5, grass seed 0.1 | The same |

Invertebrates (insects, worms, snails) are not simulated as animals. Flowering plants and wet ground cover stand in for where they are found.

The pond's fish, turtles and frogs and the sea animals graze as they did: they go to the richest tile in range and eat what it carries. Their effect on the pond's plants was set with the pond (below) and is left alone.

### Food plants

Fruit is a real thing on a plant: `fruiting` is the share of a full crop on it. It is drawn on the plant, shrinks as it is eaten and is gone below 0.08. A crop grows back toward what the season allows over about 45 seconds, and falls away over about 25 once its season ends. Seasons turn every two minutes of play, so fruit comes in summer and peaks in autumn.

The fruit plants are rowan, hawthorn, bilberry and Japanese mountain cherry, which were already there, and two new ones [50]:

| Plant | Where | For |
| --- | --- | --- |
| European crab apple (*Malus sylvestris*) | Temperate forest and grassland, as a small tree | Deer, bear, fox, songbird |
| Bramble (*Rubus fruticosus*) | Temperate forest, grassland and meadow, as a low thicket | Fox, bear, songbird; deer and rabbit browse the leaves |

English oak carries the acorns. Grass is the turf of each tile and the fescue tussocks, and the herbs are clover and daisy, as before.

They are placed by the same rules as every other plant: offered only on ground that roots their layer, never on lava, basalt, ash or snow, and they grow, flower, fruit and die back with the tile's climate like the rest. They grow on the home patch only. The globe beyond it picks each spot's plant by its place in a list of trees or shrubs, so lengthening those lists would have changed the plant at spots all over a planet that already exists. The globe keeps the lists as they were, and a test pins its choices.

**Topping up an older world.** A world saved before these plants existed has none, and usually no room: every place for a plant is taken. Its home patch is topped up to twelve fruiting plants (`FOOD_PLANT_FLOOR`), gradually:

- One sprout every 45 seconds of play (`FOOD_PLANT_PULSE_SEC`). A sprout is close to full size in about a minute, so each is nearly grown before the next appears, and twelve take nine minutes at most. Time away adds none: a sprout arrives only in play.
- Open ground first. Every tile is looked at, and a sprout takes the place of an established plant only when no open spot would suit it.
- The plant that gives way is one of the most numerous kind that has a plant on suitable ground, and only a kind the patch has forty or more of (`COMMON_PLANT_COUNT`). In Benny's world that is red fescue.
- A sprout is planted only where it will stay healthy. A year is two minutes of play, and a plant that looks well in spring can die in its first summer or its second winter. So the sprout's first two years on the tile are projected, season by season, with the grass already there, and a tile where its health would fall under 0.2, or end the second year lower than the first, is passed over.
- No more than twelve plants ever give way (`foodPlantTopUp.gaveWay`, kept in the save), and once the patch has held twelve fruiting plants the top-up is over for good (`foodPlantTopUp.complete`). After that fruiting plants spread only as every plant does, onto open ground.

In Benny's full world two sprouts find open ground, seven red fescue give way, and the top-up is complete seven and a half minutes in. Before, a sprout came every six seconds wherever it could grow that moment: twelve arrived in under two minutes, five of them died within a minute and were replanted, and fifteen plants gave way.

### Cost

A step no longer asks every animal to look around. Each animal looks for a predator, prey, a plant or a mate on one step in four (a fifth of a second), on its own turn, and follows what it chose in between. An animal that has just arrived or been loaded looks at once. Steering away from water and lava reads, for the animal's tile, a list of the tiles to avoid that is worked out once and kept until a tile changes cover; before, every animal checked the 49 tiles around it on every step. `mobile/scripts/sim-step-bench.ts` measures the step.

In draw calls, each of the two new plants costs up to four while any of them is in view (trunk, leaves, blossom, fruit, each one instanced draw for the whole species), and none once the home patch is out of view. Fruit that now falls over 25 seconds instead of two keeps the fruit of a few other species drawn for longer after their season: three to five more draw calls early in a new world and in winter, and none in summer and autumn. A kill being eaten is drawn as one more animal while it is in view.

### What that gives

Two new worlds played for twenty minutes on the default diet (`mobile/scripts/sim-long-run.ts`), before and after:

| | Seed 20261128 before | after | Seed 4242 before | after |
| --- | --- | --- | --- | --- |
| Animals at 0, 5, 10, 20 min | 101, 122, 127, 127 | 101, 127, 134, 141 | 101, 127, 134, 134 | 101, 131, 139, 131 |
| Species that reached zero | none | none | none | none |
| Fewest of any species at any time | 2 | 2 | 2 | 2 |
| Kills a minute | 7.5 | 9.8 | 12.5 | 9.9 |
| Starved | 0 | 1 | 1 | 1 |
| Hunts that ended in a kill | not counted | 31% | not counted | 32% |

Of the hunts that failed, about half ended because the hunter tired, about a third because the prey species was at its refuge count, and the rest because the prey got away or time ran out. The kill rate did not need rebalancing: it is set by how fast prey breed above their refuge count, which did not change.

**What this replaced.** A hunter chased whenever its hunger passed 0.26, re-chose the nearest prey on every step and never gave up. Prey ran from any predator within a fixed distance, hunting or not. A kill fed the predator in an instant and the prey vanished. Every animal moved at its species' speed whatever its age or health. Plant eaters walked to the middle of the richest tile and were full in about a second, and fruit counted as food whether or not there was any on the plant.

**Not modelled.** Packs and herds: every animal hunts and flees alone. Ambush from cover, scent and wind. Scavenging: only the killer eats a kill. Caching and seed dispersal. Wildlife beyond the home patch is drawn but does not hunt.

## The pond

**What the real world does.** A shallow pond sits in one of two states. In clear water, rooted plants hold the bed and the margins: submerged weed beds below, floating-leaved lilies above, with open water between. Free-floating plants such as duckweed take their nutrients from the water, not the sediment, so they stay sparse until runoff enriches it. Then they close into a mat, the mat takes the light, the weed beds below die, and the pond stays that way until the nutrients fall again [36]. The water under a mat loses its oxygen: the mat blocks exchange with the air and vents its own oxygen upward, and nothing photosynthesises in the dark below it, while decay and respiration carry on [36][37]. Oxygen crosses an open surface at a rate proportional to how far the water is below saturation, and decaying matter draws it down in proportion to how much there is [38].

**How EcoBite encodes it** (`sim/flora.ts`):

- **Cover the water feeds.** `sustainableFloatingCover(pollution)` is the share of the surface all floating plants can hold between them: 0.45 in clean water, rising with pollution to 0.97. Lilies and lotus keep to 0.45 whatever the water carries. Duckweed gets what is left of the whole after the pads that are there: the nutrients' addition in enriched water, and in clean water only the part of 0.45 the pads have not reached. Once the pads fill their share, clean water holds no duckweed.
- **Easing toward it.** Each floating stand grows or thins in proportion to its size toward that cover, over about 40 seconds. Because every stand moves by the same proportion, the surface lands on the cover and does not overshoot it, in a twentieth of a second or in hours of away time. Thinning stops at 0.06 of full size.
- **Spent patches.** Proportional thinning alone leaves a thinned mat as a speck on every tile it covered. So a floating patch under 0.12 of full size, the smallest a new patch sprouts at, is spent. While the surface holds about what its water feeds (the water feeds no more than a quarter above it), spent patches break up smallest first, one at a time, over ten to twenty seconds each, and the patches that remain take up the cover. Where the water feeds more than that, small patches grow. Water that feeds less than one new patch holds none. No new patch of a kind sprouts while that kind has spent patches, unless the water feeds half as much again as the surface holds. A long step of away time clears several, never so many that the surface is left short.
- **Grazing.** A bite takes a plant down to 0.08 of full size at most, and never adds to one that is smaller.
- **One stand per layer.** A pond tile can carry one emergent, one floating and one submerged stand. Surface plants do not take the bed, so weed beds root again under them once the light returns.
- **Oxygen.** It is drawn toward saturation across the open surface (less under cover, more where recovery is high and pollution low) and toward a little above saturation by weed beds in the light. It is drawn down by plant and fish respiration, by decaying detritus and by the load runoff carries. Every term is a rate, and the balance is solved over the step, so oxygen settles over about a minute and runs low under a mat without sticking at zero.

**What that gives.** With no animals changed and only the diet attributes varied, on seed 20261128:

| Diet | Floating cover | Oxygen | Weed beds | Fish the pond feeds |
| --- | --- | --- | --- | --- |
| Default (pollution 0.15) | 0.45 | 0.75 | on every water tile | 8 |
| Pollution 0.45 | 0.65 | about 0.5 | thin, dying back and resprouting | 5 |
| Pollution 0.60 | 0.83 | 0.32 | gone | 3 |
| Heavy (pollution 0.78), seven minutes in | 0.89 | 0.26 | gone | 1 to 2 |

A heavy diet takes about four minutes to push oxygen under the low-oxygen notice line (0.38), and a plant-forward diet brings it back above 0.6 in about two.

**What this replaced.** Oxygen was added and subtracted per second from terms that did not balance: a newly generated pond's own sinks outweighed its sources, so in a default world oxygen fell from 0.82 to under 0.1 in fifteen seconds. Nothing limited floating plants, so they covered the surface within two minutes, the weed beds died in the dark, and the pond held at zero oxygen with one to three fish. Over away time the same sums were multiplied by hours and pinned at zero or one. After that was fixed, a mat that had thinned stayed as nineteen patches of a twentieth each. Each held the floating layer of its tile, where a lily could not then sprout, and a fish's bite set any plant smaller than 0.06 back to 0.06.

**Not modelled.** There is one pond state for all fresh water on the home patch. Phytoplankton, the day and night swing in oxygen, stratification and sediment nutrient release are left out. The detritus pool decays within seconds, so a die-off sags oxygen briefly and does not feed a lasting one.

## What the player places

A player's rank lets them place plantings and small structures on the home patch ([Rewards and the Journal](rewards-and-journal.md#placing)). These are the player's own layer on top of the generated world. They do not change it, and they obey the same ecology. The check is `canPlace` in [`playerLayer.ts`](../mobile/world/src/sim/playerLayer.ts), run by the sim worker on every request. The first rule that fails is the reason the player is shown.

| Rule | Why |
| --- | --- |
| On the home patch, one item a tile | The home patch is the simulated area, so its ground and conditions are known |
| Two or more rings from open lava | Nothing stands on lava or on basalt still touching it |
| Not in the sea | The ground rule alone allows any sea floor, so this is stated separately |
| A planting's layer can root in the ground | `groundSupportsFlora`, the rule generated plants follow: no tree in young scrub, nothing in bare rock or snow |
| Wetness fits | Reeds need shallow fresh water or saturated soil. Willow needs saturated soil or a damp bank. Dry-ground plants and structures stay out of water |
| The ground is one the item is for | Each item lists its grounds, as in the table below |
| The region grows that species | Oak, birch, pine and bilberry are temperate. A temperate tree beside a saguaro is an impossible neighbour. Oxeye daisy also grows in the Japanese temperate region. Reeds and willow go by wetness, as they do when generated |
| A jetty borders water. A lighthouse borders the sea | |

| Item | Species or kind | Ground |
| --- | --- | --- |
| Wildflower patch | Oxeye daisy | Turf, meadow soil, young scrub |
| Birch, oak sapling | Silver birch, English oak | Turf, meadow soil, forest floor |
| Pine sapling | Scots pine | Turf, forest floor |
| Berry bush | Bilberry | Turf, meadow soil, forest floor, young scrub, scree |
| Reed bed | Common reed | Mud, lake bed, turf or shingle, where it is wet enough |
| Willow | White willow | Mud, turf, meadow soil, forest floor or shingle, where it is wet enough |
| Stone cairn | Structure | Any land but lava, basalt and snow |
| Log pile, nest box | Structure | Turf, meadow soil, forest floor, young scrub |
| Beehive | Structure | Turf, meadow soil |
| Jetty | Structure | Sand, mud or shingle beside water |
| Lookout hide | Structure | Turf, forest floor, young scrub, dry earth, alpine turf |
| Lighthouse | Structure | Sand, shingle, bare rock, turf, dry earth, scree or alpine turf beside the sea |

The home patch has no beach: its sea meets turf, forest floor and dry earth. That is why a lighthouse may stand on a turf headland.

**Where the scene is sculpted.** The renderer raises a mountain flank over a few dozen tiles the grid holds as turf or forest floor, and draws them as scree or snow. There the ground the player can see decides: the placing bar asks the same ground rule of the drawn ground (`drawnGroundAtTile`), so an oak is refused on a rock face and a cairn is not. The worker's own check still runs on every request.

**After placing.** The ground under an item can change with the diet. If lava, sea, snow or ground the item is not for arrives under it, the item goes dormant: a planting is drawn bare and stops growing, a structure is not drawn. It is never removed, and it wakes when the ground returns.

**What it does not do.** A placed plant is not one of the world's stands. It shades nothing, feeds no animal, and is not counted in land cover, flora stocks or the pond. The step never reads the layer.

## Saved worlds

**Generated once.** An environment is its seed, its generator version and the landforms those produce. It is created when a game instance starts and never again. The shell keeps the seed in its autosave (`environment.seed`) and names it on every load, so backgrounding, a cold restart, an app update or a lost session all come back on the same planet. Diet, meals and Health Sync only ease the world toward a target. The evolving cover is saved tile by tile and restored as saved, not recomputed.

**Reset.** Settings, "Reset World & Autosave", behind a confirmation, is the only thing that draws a new seed. It does so once, saves it before the world has sent anything, and clears the meal history with it. The first instance on a device uses a fixed seed, so the title preview and the first game are the same planet.

**Generator versions.** `ENVIRONMENT_GENERATOR_VERSION` in `rules.ts` is 2. Each saved terrain records the version it was made with, and the rule set for that version is looked up by number. A rule set is frozen once shipped: changing ecology later means adding version 3 beside version 2, and worlds saved on 2 keep 2. A test pins version 2's output for two seeds and fails if an edit changes it.

**Migration from version 1.** Worlds saved before versioning have no version and are treated as 1. They are moved to 2 once, on load, like this:

- The seed and every elevation are kept. Continents, mountains, lakes, the sea and the vents are the same.
- Cover changes only where a border or patch is impossible under the rules above. How many tiles that is depends on the world. Benny's, eight days old, changed 34 of 1,024: mostly forest thinning to grass where it met bare ground (21), then alpine belts around snow and ash around lava. No land became water or the reverse, and two deep lake tiles beside a bank became shallows.
- From then on the world follows the version 2 rules, so its cover eases toward the version 2 map for its diet at the normal two tiles a pulse.
- Two things are corrected rather than preserved, because they were the bug: facet colours now come from the facet's own position, and the strip where the home patch meets the globe continues the rim instead of showing tiles from the opposite side.

Version 1 was not kept as a selectable generator. Its output is what this work set out to fix.

## Tests

| Suite | Enforces |
| --- | --- |
| `world/src/__tests__/fuzz/worldEcologyFuzz.test.ts` (CI fuzz step) | 60 seeds by 13 diets: no impossible cover or ground border, no orphan patch. Five named borders stated directly (vegetation or shore or snow or water against lava, lowland or water against snow, forest or meadow against bare ground). Legal on every pulse through four diet swings, at most two tiles a pulse, and exact arrival at the target. The globe for 8 seeds by 12 driver states. Every plant rooted in ground that carries its layer, every creature homed on habitable ground |
| `world/src/__tests__/fuzz/worldEcologyDrawnFuzz.test.ts` (CI fuzz step) | What is drawn: every pair of terrain facets sharing an edge, on 6 seeds by 3 diets, including the home and globe seam. Facets sampled at their true centre. A scene rebuilt from a save matches, facet for facet, the one kept up to date through play. Globe flora, grass tufts, boulders, snags and creature homes against ground |
| `world/src/__tests__/fuzz/reopenedWorldFuzz.test.ts` (CI fuzz step) | Benny's simulator save, reopened after 2.26 days: every species at its sustainable head-count on a fast and a slow device, or one under it where the capacity is less than the margin past a rounding edge, then four minutes of play with no species lost, the total within 15% of the loaded count, no starvation, and 5 to 24 animals eaten. The same save opened with no time away has every species the habitat feeds back within three minutes, one migrant at a time (29 animals to 55 or more), and regrows by births over the next three. Two new worlds keep all 23 species through play, with kills but no more than six a minute. **Suite 6B, the pace in that save:** twelve minutes of play in four-minute windows: 4 to 20 animals eaten in each, no species losing more than the animals above its refuge plus the births its breeding interval allows, nor more than one and a half a minute; no birth sooner than the breeding interval after a kill or a birth in its species; no hunter making a second kill inside its digestion time; no starvation and no species under a pair. Opening the save after 2.26 days, and a played copy of it after 5 seconds, 1, 5 and 10 minutes and a day: the first half minute has no more kills than a half minute of play, and the first minute no more than six; what the gap added to a herd is sheltered and released one by one; a pause leaves every animal where it stood; sheltered animals survive a save and a second quick reopen; no migrant joins a species sooner than its breeding interval after a kill unless the species was gone. The deer of that save made one sex, with a wolf put beside them until it takes one: the migrant owed comes 132 seconds after the kill and not before, where it used to come after 10.8, and with the deer removed the first comes within 37 seconds. The plant top-up, with the world full and after time away: sprouts 45 seconds apart or more, twelve reached, at most twelve plants giving way, each from a kind with forty or more, none after the top-up is complete, and no top-up sprout dying. A heavy diet still thins wildlife over minutes by starvation, no species below the fewest of what the poorer habitat feeds, its refuge and what it started with, and the total at or above what that habitat feeds once the moon jellyfish, which it feeds more of, are left out; a plant-forward one brings it back. Health never falls without an attack, lava or starvation |
| `world/src/__tests__/fuzz/playerLayerFuzz.test.ts` (CI fuzz step) | 12,500 random placements on five worlds, each checked against these rules written out a second time: none in the sea, within a ring of lava, on ground or in a region or wetness the item is not for. After a run on red meat, whatever the world's changes left on ground that cannot hold it is dormant and nothing placed is lost. The world is equal with and without placements through steps, diet changes, three days away and a save |
| `world/src/sim/populationBalance.test.ts` | The head-count and refuge tables, and the head-count a species can be added to. The wait before a birth counts up while a species has room, stops at the breeding interval, starts again at a kill, and is nothing while there is no room. Sheltered animals are left alone by a hungry hunter touching them, are released one per breeding interval, are never more than a herd has above its refuge, and come through a save. Four male manta rays lose one to a shark and gain a female only once the breeding interval has passed, where a species that is gone is recolonised at the usual pace. With the capacity held on a rounding edge five rabbits ready to mate stay five and a lone wolf stays alone; past the margin a sixth is born and the mate arrives; back on the edge all of them stay fed. The catch-up loses exactly the excess, gains exactly where play would add an animal, and stays where it settles. A predator with nothing to hunt stays alive within capacity. Exactly the excess starves, in waves, and the rest keep full health. Prey at their refuge are left alone in contact with a predator. An emptied world is recolonised to a pair of each species it can carry, one migrant a step, and a single-sex group gets the other sex |
| `world/src/sim/landFauna/landFauna.test.ts`, `world/src/__tests__/fuzz/landFaunaFuzz.test.ts` (CI fuzz step) | The 13 newer land animals: declared in every species record, with lifespan, speeds, turn rates and diets inside what the research gives. Placed on their home cover and never on lava, snow or water. A pair of each in a new world on six seeds, held through six minutes of play with none of the first 23 lost. An older save loads with every animal where it was and no newcomer; they arrive one species at a time, one animal a step, each a male and a female. Two days away founds none and settles the ones a world holds. Kills by contact and health by its three causes for every hunter and prey pair that includes a newcomer. A heavy diet thins them only by starving the animals the land no longer feeds |
| `world/src/__tests__/fuzz/huntForageFuzz.test.ts` (CI fuzz step) | Three seeds by three diets, every step for a minute each: no animal faster than its species' top speed, no hunt longer than its limit or chosen while fed or resting, health lost only to a bite, lava or starvation, every animal that vanished was touched by a predator or starved, fruit and plant sizes in range. Every pair of hunter and prey, under the same checks, in four meetings each: the prey down to a pair, the prey plentiful with both of any age, health and hunger at any distance, the hunter just hungry enough and already touching its prey, and both in their prime and close. Each pair's draws come from its own names, so a new species adds meetings and changes none. Most species come within a tenth of their top speed. A save and load at six random moments plays on the same way. Two new worlds hunted for eight minutes keep every species at two or more, between a tenth and six tenths of hunts end in a kill, and six hours away brings every species back within one of what its habitat feeds |
| `world/src/sim/locomotion.test.ts` | Each species' top speed is never passed and is reached, over every state, ground and water, hour, individual and point of a stride. A whole stride averages within the tier figures, and only the hoppers and the moon jellyfish surge above them |
| `world/src/sim/huntingAndForaging.test.ts` | Every species has a complete behaviour record. The age, health and satiety factors and their bounds; a prime fox outruns a young, old, wounded or starving one and none passes the species' sprint. A hungry fox stalks, then charges, and the rabbit runs from it. A kill only on contact, eaten where it fell over 5 to 12 seconds. A fed fox ignores a rabbit it is touching. An old wolf gives up on a healthy deer, rests, then tries again. A bird that takes off is lost. Turning stays inside the species' rate. Looking around is under 0.6 searches per animal per step. Each diet takes the right parts of the right plants. A deer walks to a fruiting bush, eats for seconds and strips fruit from it. A crop regrows over about 45 seconds, the same in one long step as in many short ones. A hunter that has eaten does not grow hungry or hunt for its digestion time with prey it could take beside it, and is hungry enough again most of a minute after. A new world has crab apple and bramble; Benny's full older world gains them a sprout every 45 seconds, and a sprout takes open ground where there is any. Digestion, the wait before a birth and the top-up's count survive a save, are absent from an older one, and are bounded when loaded. A chase and a kill survive a save and load; an older save loads without the new fields; hostile values are bounded; a pause leaves every animal where it stood with its hunger, its rest and its chase, time away ends any chase or meal and has each hunter look about before it hunts, and a hunter that was eating keeps the rest of it. No hunt is staged for a species at its refuge count |
| `world/src/__tests__/fuzz/pondBalanceFuzz.test.ts` (CI fuzz step) | Two new worlds played for ten and four minutes: oxygen stays above 0.6, floating cover under 0.6, the weed beds and the fish hold, and no low-oxygen notice is due. A heavy diet closes the surface and takes oxygen under 0.3 and fish with it over seven minutes, by starvation, with no ten seconds moving oxygen by more than 0.1; a plant-forward diet then restores cover, oxygen, weed beds and fish. Benny's choked pond (cover 1, oxygen 0) recovers in play and lands on the same pond after a day away, on a fast and a slow device. Its nineteen duckweed patches clear to eight or fewer in six minutes, never more than two in ten seconds. Health never falls without a predator in contact, lava or starvation |
| `world/src/sim/pondBalance.test.ts` | The cover table and the rooted and free-floating shares. A generated pond left to itself stays open and oxygenated. A weed bed roots under surface plants on a full tile, one stand per layer. One step of six hours ends on the same pond as ten minutes of twentieth-of-a-second steps, and repeated three-hour steps do not swing the cover. Sixteen spent patches break up one at a time while the cover holds within 0.03; small patches grow instead where the water feeds more; fourteen patches on water that feeds none clear one after another and none comes back; a bite does not add to a plant |
| `world/src/environment/environment.test.ts` | The rule pass on a hand-made bad map. Version 2 pinned. Identical environment after a cold restart, through diet and health changes, and for older saves. A different one only for a different seed |
| `src/state/useGameController.environment.test.tsx` | The shell names one seed per instance, across a cold restart, background and foreground, the ten-minute refresh, meals and health. Reset draws exactly one new seed and persists it at once. Older save shapes keep their world's seed |
| `src/__tests__/journeys/worldWebViewWebglJourneys.test.ts`, Journey 9 | The real bundle in a browser: one world generated per instance, restored after a cold restart with the same landforms, replaced only by reset |
| `src/__tests__/journeys/worldWebViewWebglJourneys.test.ts`, Journey 13 | The real bundle in a browser, once with the step on the sim worker and once on the main thread with no worker: a staged fox hunts and the inspect card says Hunting while the rabbit's says Fleeing and its health stays full; the fox catches a frog, the card says Eating, its satiety climbs through the meal, and the carcass is there, drawn lying where it fell, and then gone from the world and from the scene; a bear walks to a bush in fruit, the card goes from Looking for food to Eating, and the fruit comes off the bush |
| `world/src/render/floraSystem.test.ts`, "the plants of the globe beyond the home patch" | The plant chosen for 716,800 combinations of cover, ground and place on the globe is the same as before crab apple and bramble were added, and neither is ever chosen there |
| `world/src/render/huntingPoses.test.ts` | Walk and run are different gaits; stalking is lower than walking; fleeing, the leap and feeding each have their own pose; a fox leaps higher than a wolf; grazing is head down and browsing head up. A kill is drawn where it fell, full size and lying down, with the hunter beside it in the feeding pose, and is removed once eaten |

To look at a spot yourself, from `mobile/`:

```bash
CHROME_PATH=/path/to/chrome node scripts/world-ecology-shot.mjs out.png
```

## Sources

1. Lapse rate, International Standard Atmosphere, 6.5 °C/km. <https://en.wikipedia.org/wiki/Lapse_rate>
2. Altitudinal zonation. <https://en.wikipedia.org/wiki/Altitudinal_zonation>
3. Tree line. <https://en.wikipedia.org/wiki/Tree_line>. Körner, C. and Paulsen, J. (2004). A world-wide study of high altitude treeline temperatures. *Journal of Biogeography* 31, 713–732.
4. Krummholz. <https://en.wikipedia.org/wiki/Krummholz>
5. Alpine tundra. <https://en.wikipedia.org/wiki/Alpine_tundra>
6. Snow line. <https://en.wikipedia.org/wiki/Snow_line>
7. Whittaker, R. H. (1975). *Communities and Ecosystems*, 2nd ed. Macmillan. Summary: <https://en.wikipedia.org/wiki/Biome>
8. Holdridge, L. R. (1947). Determination of world plant formations from simple climatic data. *Science* 105, 367–368. <https://en.wikipedia.org/wiki/Holdridge_life_zones>
9. Ecotone. <https://en.wikipedia.org/wiki/Ecotone>
10. Catena (soil). Milne, G. (1935). Some suggested units of classification and mapping, particularly for East African soils. *Soil Research* 4, 183–198. <https://en.wikipedia.org/wiki/Catena_(soil)>
11. Scree. <https://en.wikipedia.org/wiki/Scree>
12. Aspect (geography). <https://en.wikipedia.org/wiki/Aspect_(geography)>
13. Rain shadow. <https://en.wikipedia.org/wiki/Rain_shadow>
14. Hydrosere. <https://en.wikipedia.org/wiki/Hydrosere>
15. Littoral zone. <https://en.wikipedia.org/wiki/Littoral_zone>
16. Continental shelf. <https://en.wikipedia.org/wiki/Continental_shelf>
17. Coral reef; fringing reef. <https://en.wikipedia.org/wiki/Coral_reef>, <https://en.wikipedia.org/wiki/Fringing_reef>
18. Kelp forest. <https://en.wikipedia.org/wiki/Kelp_forest>
19. Salt marsh. <https://en.wikipedia.org/wiki/Salt_marsh>
20. Riparian zone. <https://en.wikipedia.org/wiki/Riparian_zone>
21. Primary succession; pioneer species. <https://en.wikipedia.org/wiki/Primary_succession>, <https://en.wikipedia.org/wiki/Pioneer_species>
22. Surtsey, plant colonisation record. <https://en.wikipedia.org/wiki/Surtsey>
23. Krakatoa. <https://en.wikipedia.org/wiki/Krakatoa>. Whittaker, R. J., Bush, M. B. and Richards, K. (1989). Plant recolonization and vegetation succession on the Krakatau Islands, Indonesia. *Ecological Monographs* 59, 59–123.
24. del Moral, R. and Wood, D. M. (1993). Early primary succession on the volcano Mount St. Helens. *Journal of Vegetation Science* 4, 223–234.
25. Kitayama, K., Mueller-Dombois, D. and Vitousek, P. M. (1995). Primary succession of Hawaiian montane rain forest on a chronosequence of eight lava flows. *Journal of Vegetation Science* 6, 211–222.
26. Andosol. <https://en.wikipedia.org/wiki/Andosol>
27. Chronosequence. <https://en.wikipedia.org/wiki/Chronosequence>
28. Kīpuka. <https://en.wikipedia.org/wiki/K%C4%ABpuka>
29. Patch dynamics. <https://en.wikipedia.org/wiki/Patch_dynamics>
30. Edge effects. <https://en.wikipedia.org/wiki/Edge_effects>
31. FAO, Global Forest Resources Assessment, terms and definitions: forest is land of more than 0.5 ha with trees over 5 m and canopy cover above 10%. <https://www.fao.org/forest-resources-assessment/en/>
32. CORINE Land Cover: minimum mapping unit 25 ha, minimum width 100 m. <https://land.copernicus.eu/en/products/corine-land-cover>
33. Carrying capacity. <https://en.wikipedia.org/wiki/Carrying_capacity>
34. Holling, C. S. (1959). The components of predation as revealed by a study of small-mammal predation of the European pine sawfly. *The Canadian Entomologist* 91, 293–320. Summary of functional response types: <https://en.wikipedia.org/wiki/Functional_response>
35. Levins, R. (1969). Some demographic and genetic consequences of environmental heterogeneity for biological control. *Bulletin of the Entomological Society of America* 15, 237–240. Summary: <https://en.wikipedia.org/wiki/Metapopulation>
36. Scheffer, M., Szabó, S., Gragnani, A., van Nes, E. H., Rinaldi, S., Kautsky, N., Norberg, J., Roijackers, R. M. M. and Franken, R. J. M. (2003). Floating plant dominance as a stable state. *Proceedings of the National Academy of Sciences* 100 (7), 4040–4045. <https://doi.org/10.1073/pnas.0737918100>
37. Hypoxia (environmental). <https://en.wikipedia.org/wiki/Hypoxia_(environmental)>
38. Streeter, H. W. and Phelps, E. B. (1925). A study of the pollution and natural purification of the Ohio River, III. *Public Health Bulletin* 146. Summary: <https://en.wikipedia.org/wiki/Streeter%E2%80%93Phelps_equation>
39. Mech, L. D., Smith, D. W. and MacNulty, D. R. (2015). *Wolves on the Hunt: The Behavior of Wolves Hunting Wild Prey*. University of Chicago Press. Summary of success rates across predators: <https://en.wikipedia.org/wiki/Hunting_success>
40. MacNulty, D. R., Smith, D. W., Vucetich, J. A., Mech, L. D., Stahler, D. R. and Packer, C. (2009). Predatory senescence in ageing wolves. *Ecology Letters* 12, 1347–1356.
41. Stankowich, T. and Blumstein, D. T. (2005). Fear in animals: a meta-analysis and review of risk assessment. *Proceedings of the Royal Society B* 272, 2627–2634.
42. Ydenberg, R. C. and Dill, L. M. (1986). The economics of fleeing from predators. *Advances in the Study of Behavior* 16, 229–249. Summary: <https://en.wikipedia.org/wiki/Flight_zone>
43. Lima, S. L. and Dill, L. M. (1990). Behavioral decisions made under the risk of predation: a review and prospectus. *Canadian Journal of Zoology* 68, 619–640.
44. Marck, A. and others (2017). Age-related changes in locomotor performance reveal a similar pattern for *Caenorhabditis elegans*, *Mus domesticus*, *Canis familiaris*, *Equus caballus*, and *Homo sapiens*. *Journals of Gerontology: Series A* 72, 455–463.
45. European rabbit, diet. <https://en.wikipedia.org/wiki/European_rabbit>
46. White-tailed deer, diet. <https://en.wikipedia.org/wiki/White-tailed_deer>
47. Brown bear, diet. <https://en.wikipedia.org/wiki/Brown_bear>
48. Red fox, diet. <https://en.wikipedia.org/wiki/Red_fox>
49. Song thrush, diet. <https://en.wikipedia.org/wiki/Song_thrush>
50. Malus sylvestris; blackberry. <https://en.wikipedia.org/wiki/Malus_sylvestris>, <https://en.wikipedia.org/wiki/Blackberry>
51. Costa, D. P. and Kooyman, G. L. (1982). Oxygen consumption, thermoregulation, and the effect of fur oiling and washing on the sea otter, *Enhydra lutris*. *Canadian Journal of Zoology* 60, 2761–2767. Summary of how much a sea otter eats: <https://en.wikipedia.org/wiki/Sea_otter>
52. Carey, F. G. and others (1982). Temperature and activities of a white shark, *Carcharodon carcharias*. *Copeia* 1982, 254–260.
53. Crocodile, feeding. <https://en.wikipedia.org/wiki/Crocodile>
