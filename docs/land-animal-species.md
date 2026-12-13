# Land animal species

Research and data for thirteen more land animals, and the standard they are held to.

EcoBite's land had five animals: rabbit, deer, fox, wolf and bear. This sheet records what each of those carries, which thirteen species join them and why, the real-world figures behind each one with its source, and what each needs from the simulation's behaviour rules. The rigs are in [`mobile/world/src/render/models/landFauna.ts`](../mobile/world/src/render/models/landFauna.ts). Habitat limits follow [`world-ecology-rules.md`](world-ecology-rules.md).

**Status.** All thirteen are sculpted and tested. None is a species in the simulation yet: they are wired in on top of the hunting and foraging rules described in the behaviour contract, and each has a head-count in its data, so a species set to zero does not arrive. How many are switched on is decided against the phone frame budget ([Head-count and cost](#head-count-and-cost)).

## What every species carries

This is the list a new species has to fill. It is what the first 23 animals have.

| Area | Where | Fields |
| --- | --- | --- |
| Identity | `sim/lifeHistory.ts` | Display name, scientific name, trophic category, label and level |
| Life | `sim/lifeHistory.ts` | Typical wild lifespan in days, wild range, age at maturity. Each animal's own life expectancy is within 15% of the typical figure, and the inspect card shows age against it |
| Hunger | `sim/lifeHistory.ts` | Basal hunger rate per second, seconds of starvation from full health to none |
| Body | `sim/lifeHistory.ts` | Body radius and bite reach (a kill needs contact within reach plus radius), flight-initiation share of the sensing radius, tap target sizes |
| Movement | `sim/locomotion.ts` | Gait style, daily rhythm, body length, render scale, three speeds in m/s (forage, walk, sprint), move and pause bout lengths, sprint and recovery seconds, turn rate, turn acceleration, minimum turn radius, bank, stride lengths, slope drag, activity by time of day |
| Behaviour | `sim/behaviour.ts` (new, see the contract) | Hunt: satiety threshold, sensing range, longest chase, rest after a failed chase, strike. Flee: alert and safe ranges. Forage: threshold, range, plant parts with weights, plant layers reached, posture. Speed by age |
| Place in the web | `sim/species.ts` | Role, domain, prey list, flora eaten, habitat affinities (forest, water, meadow, bare ground, mountain), base capacity, initial count, birth rate, maturity, mate cooldown, sensing radius |
| Bite | `sim/lifeHistory.ts` | Damage per predator and prey pair: 1 kills in one strike, less wounds and the chase goes on |
| Model | `render/models/` | A lofted torso, a separate head with eyes, nose and ears, jointed legs with feet, a tail, and the features the species is known by. 14 to 51 sculpted parts and 600 to 950 triangles for a land mammal. A render scale compressed from real size |
| Inspect card | `render/creatureInspector.ts` | Name, role, what it is doing, health, satiety, age and typical lifespan |
| Lifecycle | `sim/engine.ts`, `sim/realTimeClock.ts`, `sim/serialize.ts` | Spawned in a new world, saved and restored, settled by the away-time catch-up, recolonised by migrants when it cannot breed back, counted in the population balance |

Rules every species inherits: a kill happens only on physical contact; health falls only from a bite, lava or starvation; an animal within what its habitat feeds does not starve; a prey species at or below four fifths of its head-count, and never fewer than two, is not hunted.

## The five land animals already in the world

| | Rabbit | Deer | Fox | Wolf | Bear |
| --- | --- | --- | --- | --- | --- |
| Species | *Oryctolagus cuniculus* | *Odocoileus virginianus* | *Vulpes vulpes* | *Canis lupus* | *Ursus arctos* |
| Role | Small herbivore | Large herbivore | Mesopredator | Apex predator | Apex omnivore |
| Body length, render scale | 0.42 m, 1.08 | 1.75 m, 1.92 | 0.72 m, 1.36 | 1.5 m, 1.66 | 2.35 m, 2.22 |
| Forage, walk, sprint (m/s) | 0.45, 1.85, 8.8 | 0.65, 1.95, 10.5 | 0.85, 2.25, 9.2 | 1.15, 2.55, 10.2 | 0.75, 1.55, 7.8 |
| Gait | Hop and pause | Browse, step, scan; bounding gallop | Trot, listen | Endurance trot | Plantigrade amble |
| Sprint, recovery (s) | 5.5, 11 | 7, 14 | 6, 12 | 9.5, 13 | 5, 16 |
| Turn rate (rad/s), turn radius | 6.2, 0.35 m | 3.2, 1.4 m | 4.4, 0.65 m | 3.4, 1.15 m | 2.1, 1.85 m |
| Rhythm | Dawn and dusk | Dawn and dusk | Dusk, dawn, night | Dawn, dusk, night | Any hour |
| Typical wild lifespan | 2 yr | 6.5 yr | 4 yr | 7 yr | 22 yr |
| Hunger rate, starvation | 0.0115 /s, 28 s | 0.0095, 38 s | 0.0085, 40 s | 0.0076, 48 s | 0.0072, 56 s |
| Eats | Grass, meadow flowers | Grass, shrubs, tree browse, acorns | Rabbit, frog, perched songbird | Deer, rabbit, fox | Fish, deer, rabbit, berries, mast, roots |
| Eaten by | Fox, wolf, bear, falcon, crocodile | Wolf, bear, crocodile | Wolf | None | None |
| Sensing radius | 63 m | 76 m | 88 m | 101 m | 92 m |
| Base capacity, initial count | 18, 10 | 11, 6 | 6, 3 | 5, 3 | 4, 2 |
| Animals a new world settles on | 8 | 5 | 3 | 2 to 3 | 2 |
| Model parts, draws, triangles | 31, 13, 816 | 51, 14, 884 | 31, 15, 758 | 33, 16, 796 | 40, 15, 910 |

A new world's home patch therefore holds about 21 land animals, out of about 130 animals of all kinds.

The game's sprint figure is not the species record. It sits at about two thirds of it (fox 9.2 m/s, or 33 km/h, against a top speed of 50 km/h [W16]; wolf 10.2 m/s, or 37 km/h, against 56 to 64 km/h [W17]), which is what a chase of several seconds sustains. The new species follow the same ratio.

## The thirteen

Chosen so that each land biome the world generates gains animals, and so the food chain gains the roles it lacked. All are temperate European species that share range with one another and with the fox, wolf, bear and rabbit already in the world.

| Species | Role added | Forest | Grass | Meadow | Bare, ash, scrub | Alpine | Shore |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Wood mouse *Apodemus sylvaticus* | Small seed eater, base prey | Home | Home | Home | Crosses | | |
| Red squirrel *Sciurus vulgaris* | Climber, nut and seed eater | Home | | | | | |
| Alpine marmot *Marmota marmota* | Burrower, alpine grazer | | | | | Home | |
| European hedgehog *Erinaceus europaeus* | Small insect eater | Edge | Home | Home | | | |
| Stoat *Mustela erminea* | Small predator | Edge | Home | Home | Crosses | | Home |
| European badger *Meles meles* | Burrower, omnivore | Home | Home | Home | | | |
| Wolverine *Gulo gulo* | Scavenger and hunter | Home | | | | Home | |
| Eurasian lynx *Lynx lynx* | Ambush predator | Home | | | | Home | |
| Wild boar *Sus scrofa* | Large omnivore, rooter | Home | Edge | Home | | | Wallows |
| Alpine ibex *Capra ibex* | Large alpine herbivore, climber | | | | Crosses | Home | |
| European bison *Bison bonasus* | Largest grazer | Edge | Home | Home | | | |
| Hermann's tortoise *Testudo hermanni* | Slow herbivore of dry ground | | Home | Home | Home | | |
| Common adder *Vipera berus* | Reptile ambush predator | Edge | Home | | Home | | |

"Home" is where the species is placed and settles. No animal is homed on lava, the basalt beside it, permanent snow or the bare rock beside that, and the new ones are no exception. The ibex, marmot and adder may cross rock and scree, as the existing animals may.

Before this the bare ground and pioneer scrub around a lava field, and the alpine belt under the snow, had no land animal of their own.

## From real figures to game figures

- **Lifespan, maturity, litter, group size, diet, habitat and predators** are taken as published for the species, mostly from the Animal Diversity Web account and the AnAge figures it quotes. Each is cited in the species' sheet.
- **Sprint.** Where a top speed is published for the species it is used: wild boar 40 km/h [W6], badger 25 to 30 km/h [W7], wolverine over 48 km/h [A12]. For the ibex the chamois figure of 50 km/h is used, the nearest measured mountain goat-antelope [A14]. For the bison the American bison's 56 km/h is taken as a ceiling, since the European bison is the slower of the two [W11][W15]. Where none is published, the top speed is predicted from body mass with Garland's fit for mammals, 23.6 × M^0.165 km/h with M in kilograms [G1], and marked "predicted". The game's sprint is 0.65 of the top speed, the ratio the first five mammals use.
- **Walk.** The speed at which a mammal of that mass changes from a trot to a gallop, 1.53 × M^0.24 m/s [G2], capped at the travelling pace of the existing cast (about 2.5 m/s). Large animals walk below it.
- **Forage.** About a third of the walk, as for the existing cast. The hedgehog's is the published figure, 100 to 200 m in an hour [A8].
- **Hedgehog, tortoise and adder** are not runners and Garland's fit does not describe them. Their sprint figures are marked **Assumption**: no measured figure was found in the sources used.
- **Turn rate and turn radius.** No field measurements exist for these species. They are interpolated by body mass between the existing animals (rabbit 6.2 rad/s at 1.5 kg, bear 2.1 rad/s at 200 kg), with a turn radius of about 0.8 body lengths. Marked "by mass".
- **Sensing range** follows the existing cast (63 to 101 m for land mammals), ordered by what the species is known to rely on: sight for the lynx, ibex and squirrel, smell for the wolverine, boar, badger and hedgehog, a sentinel for the marmot. The behaviour contract asks for at most about 120 m.
- **Speed with age** uses the contract's presets: a newborn mammal moves at 0.62 of an adult's speed and reaches full speed at maturity, and slows after 0.70 of its life expectancy to 0.75 at the end. Reptiles: 0.70 at birth, slowing after 0.85 to 0.92. No species here has a published curve.
- **Render scale** is 1.66 + 0.66 × ln(body length in metres), the line through the existing land mammals, with a floor near 0.9 so the smallest stay legible.
- **Hunger.** Small warm-blooded animals burn faster (mouse 0.0125 /s) and large or cold-blooded ones slower (bison 0.007, tortoise 0.0055), on the scale of the existing cast.

## Species sheets

Speeds are forage, walk, sprint in metres per second. "Places" is the head-count a new world settles on when the species is switched on.

### Wood mouse

| | |
| --- | --- |
| Size | Head and body 6 to 15 cm, tail 7 to 14.5 cm, 23 g [A1] |
| Model | Tawny back, white belly, round ears with pink inner, large dark eyes, whiskers, pink feet, long two-part tail. 35 parts, 14 draws, 840 triangles. Scale 0.82 |
| Movement | 0.2, 0.6, 2.3. Top speed 12.7 km/h predicted [G1]. Scurry and freeze; bounds when fleeing. Sprint 2 s, recovery 6 s. Turn 7.0 rad/s, radius 0.08 m (by mass). Good climber and jumper [A1] |
| Rhythm | Nocturnal or crepuscular [A1] |
| Senses | Large eyes and ears for night [A1]. Sensing 40 m. Alert 30 m, safe 45 m |
| Eats | Seeds, nuts, grain, berries, fruits, roots, grasses, insects [A1]. In the world: seeds 1.0 (acorns, grass seed), fruit 0.7 (bramble, bilberry, hawthorn), invertebrates 0.5, roots 0.3, grass 0.2. Reaches herb, grass and ground layers, shrubs, and the mast under a canopy tree. Posture: nibble |
| Eaten by | Fox, stoat, adder, badger, lynx, boar |
| Habitat | Woodland, grassy fields and cultivated ground; burrows 8 to 18 cm deep with a nest and a food store [A1] |
| Life | 1 yr typical in the wild, 4 in captivity [A1]. Mature at about 2 months. Up to four litters a year of 4 to 7 [A1] |
| Groups | Loose and overlapping. A male ranges over about 109 m, a female 64 m [A1] |
| Game values | Hunger 0.0125 /s, starvation 24 s. Body radius 0.12. Lifespan 365 d (range 180 to 730), maturity 65 d. Herbivore, level 2.1 |

### Red squirrel

| | |
| --- | --- |
| Size | Head and body 19 to 23 cm, tail 15 to 20 cm, 250 to 340 g [W2] |
| Model | Russet coat, cream belly and cheeks, tufted ears, heavy haunches, a bushy two-part tail carried over the back. 32 parts, 14 draws, 860 triangles. Scale 0.98 |
| Movement | 0.4, 1.2, 3.5. Top speed 19.3 km/h predicted [G1]. Bounding gait; leaps up to 4 m between trees [W2]. Sprint 3 s, recovery 7 s. Turn 6.5 rad/s, radius 0.18 m (by mass) |
| Rhythm | Diurnal, busiest in the morning and late afternoon, resting at midday in summer [A2] |
| Senses | Keen sight, smell, touch and hearing [A2]. Sensing 60 m. Alert 50 m, safe 70 m |
| Eats | Conifer seeds, beechnuts, acorns and nuts; fungi, bark sap, sometimes eggs and garden plants [A2]. In the world: seeds 1.0 (English oak acorns are the only nut), fruit 0.6, flowers 0.2 (buds), foliage 0.2 (shoots). Reaches canopy, climbers and shrubs. Posture: nibble |
| Eaten by | Lynx, fox, falcon (birds of prey and martens are its main predators [A2]) |
| Habitat | Deciduous and coniferous forest with large mature trees; nests in hollows or dreys at least 6 m up [A2][W2]. Forest only |
| Life | 3 yr once past the first winter; up to 7 in the wild [A2][W2]. Mature at 10 to 11 months. Two litters a year, usually 5 to 7 young [A2] |
| Groups | Solitary, not territorial, ranges overlap [A2] |
| Game values | Hunger 0.0115 /s, starvation 28 s. Body radius 0.17. Lifespan 1,095 d (730 to 2,555), maturity 300 d. Herbivore, level 2.0 |

### Alpine marmot

| | |
| --- | --- |
| Size | Head and body 43 to 73 cm, tail 13 to 20 cm [W3]; 2.8 to 4.5 kg across the year, 3.5 kg average [A3] |
| Model | Stout grey-brown body with a dark saddle and crown, buff belly, pale muzzle, orange incisors, small round ears, short dark-tipped tail, clawed feet. 42 parts, 13 draws, 940 triangles. Scale 1.2 |
| Movement | 0.3, 0.9, 5.0. Top speed 29 km/h predicted [G1]; it runs only as far as a burrow. Sprint 3 s, recovery 12 s. Turn 5.0 rad/s, radius 0.4 m (by mass) |
| Rhythm | Diurnal. Hibernates in the family den from about October, for up to nine months of the year [A3][W3] (not modelled: the world has no winter) |
| Senses | One animal keeps watch and whistles; the colony runs for cover [A3][W3]. Sensing 80 m. Alert 90 m, safe 110 m |
| Eats | Leaves, blossoms and soft stalks, including plants that poison other mammals [A3]. In the world: foliage 1.0, flowers 0.9, grass 0.8, roots 0.3, seeds 0.2. Reaches herb, grass and ground layers. Tolerates toxic foliage. Posture: graze |
| Eaten by | Fox, wolf, lynx, wolverine |
| Habitat | Cold, thinly vegetated mountain ground; burrows in gravel and frozen soil [A3]. Alpine belt only, never the bare summit rock |
| Life | 15 yr in the wild [A3]. Mature at 2 yr. One litter of 1 to 7 (4 average), only to the dominant female, not every year [A3] |
| Groups | A breeding pair and their offspring, usually 15 to 20 [A3] |
| Game values | Hunger 0.0095 /s, starvation 36 s. Body radius 0.22. Lifespan 5,475 d (3,650 to 6,570), maturity 730 d. Herbivore, level 2.0 |

### European hedgehog

| | |
| --- | --- |
| Size | Head and body 16 to 26 cm or more; about 800 g in summer and over 1,100 g in autumn [W8] |
| Model | Pale furred face and underside, a dark dome carrying 35 banded spines and a brow fringe, pointed snout, small ears, short legs. 63 parts, 13 draws, 866 triangles. Scale 1.0 |
| Movement | 0.05, 0.35, 1.9. Forages at 100 to 200 m an hour [A8]. Sprint is an **Assumption**. Sprint 2 s, recovery 10 s. Turn 3.5 rad/s, radius 0.2 m (by mass). Swims and climbs [A8] |
| Rhythm | Nocturnal [A8] |
| Senses | Relies on smell and hearing [A8]. Sensing 30 m. Alert 8 m, safe 12 m: it does not run from a predator, it curls up [A8] (the curl is not modelled) |
| Eats | Mostly insects: beetles, ants, bees, wasps, earwigs, moths; also snails, eggs, frogs, small rodents, carrion [A8]. In the world: invertebrates 1.0, fruit 0.3 (fallen). Reaches herb, grass and ground layers and shrubs. It does not hunt animals in the world. Posture: nibble |
| Eaten by | Badger (its main predator), occasionally fox [A8] |
| Habitat | Field edges, hedgerows, scrub, dunes and gardens, sea level to 2,400 m; drier, not thickly wooded [A8] |
| Life | 3 yr average, up to 6 to 8 in the wild [A8][W8]. Mature at about 8 months (253 d). Litters of 1 to 9 [A8] |
| Groups | Solitary and not territorial. Home range about 12 ha (5 to 40) [A8] |
| Game values | Hunger 0.0105 /s, starvation 30 s. Body radius 0.18. Lifespan 1,095 d (730 to 2,190), maturity 253 d. Omnivore, level 2.6 |

### Stoat

| | |
| --- | --- |
| Size | 17 to 33 cm [A9]; females under 180 g, males heavier [W9] |
| Model | Long slender chestnut body with a cream belly, throat and chin, long neck, small round ears, a two-part tail with a black tip. 31 parts, 15 draws, 830 triangles. Scale 1.0 |
| Movement | 0.3, 1.0, 3.3. Top speed 18 km/h predicted [G1]. Hunts in a zigzag, by leaps of up to 50 cm, stopping to stand upright and look; up to 15 km in a night [A9]. Sprint 6 s, recovery 9 s. Turn 6.8 rad/s, radius 0.2 m (by mass) |
| Rhythm | Hunts mainly at night [A9] |
| Senses | Keen smell, sight, hearing and touch [A9]. Sensing 60 m. Alert 45 m, safe 70 m |
| Eats | Small warm-blooded animals of rabbit size and under; birds, eggs, frogs, fish and insects when those are scarce [A9]. In the world: mouse, rabbit, frog, perched songbird. No plant food |
| Hunt | Satiety 0.7 (it needs daily meals [A9]), range 60 m, chase up to 20 s, rest 25 s. Strike: bite to the back of the neck [A9]. Rabbit is wounded (0.6), the rest killed in one strike |
| Eaten by | Fox, falcon (larger carnivores and raptors [A9]) |
| Habitat | Riparian woodland, marsh, hedgerows and open ground beside forest or scrub; dens in roots, logs, walls and rodent burrows [A9] |
| Life | 1 to 2 yr typical, 7 at most [A9]. Females mature at 2 to 3 months, males at a year. One litter of 4 to 9 [A9] |
| Groups | Solitary. A 10 to 20 ha range, patrolled and scent-marked; a male's is twice a female's [A9] |
| Game values | Hunger 0.012 /s, starvation 26 s. Body radius 0.15, bite reach 0.26. Lifespan 550 d (365 to 2,555), maturity 300 d. Mesopredator, level 3.2 |

### European badger

| | |
| --- | --- |
| Size | 56 to 90 cm, 6.6 to 16.7 kg, 11.7 kg average [A7] |
| Model | Low broad grey body with a black underside and legs, a white head with a black stripe through each eye to the ear, white-tipped ears, pale short tail, clawed feet. 41 parts, 13 draws, 872 triangles. Scale 1.46 |
| Movement | 0.4, 1.3, 5.0. Gallops at 25 to 30 km/h for short spells [W7]. Sprint 3 s, recovery 14 s. Turn 3.6 rad/s, radius 0.6 m (by mass) |
| Rhythm | Nocturnal, with peaks at dusk and dawn [A7] |
| Senses | Smell first. Sensing 60 m. Alert 35 m, safe 50 m |
| Eats | Earthworms above all; rabbits, voles, mice, hedgehogs; large insects and wasp nests; carrion; fruit, tubers, acorns, and clover and grass in hard seasons [A7][W7]. In the world: invertebrates 1.0, fruit 0.6, roots 0.5, seeds 0.4, grass 0.1; and mouse, hedgehog, rabbit, frog, adder. Reaches herb, grass and ground layers and shrubs. Posture: graze (rooting) |
| Hunt | Satiety 0.5, so it forages first (forage 0.65). Range 30 m, chase up to 8 s, rest 40 s. Strike: grab. Rabbit is wounded (0.6) |
| Eaten by | Wolf, rarely, and mostly the young [A7]. A wolf's bite wounds (0.6) |
| Habitat | Woodland beside open fields; hedges, scrub and riverbanks; needs ground it can dig a sett in [A7] |
| Life | 6 yr typical, 14 at most in the wild [A7]. Mature at a year. One litter of 1 to 6, 3 on average [A7] |
| Groups | Clans of 2 to 23 sharing a sett, usually 1 to 6 adults and their young; forages alone [A7] |
| Game values | Hunger 0.0082 /s, starvation 42 s. Body radius 0.27, bite reach 0.36. Lifespan 2,190 d (1,460 to 5,110), maturity 365 d. Omnivore, level 2.9 |

### Wolverine

| | |
| --- | --- |
| Size | 65 to 105 cm, males usually 11 to 18 kg and females 8 to 12 kg [A12][W12] |
| Model | Stocky dark brown body with a buff stripe along each flank meeting over the rump, a pale brow, dark muzzle with a jaw that opens, round ears, bushy two-part tail, large clawed feet. 44 parts, 16 draws, 960 triangles. Scale 1.54 |
| Movement | 0.8, 2.2, 8.7. Over 48 km/h in attack; travels 10 to 15 km without rest and up to 45 km in a day at no more than about 15 km/h [A12]. Sprint 6 s, recovery 12 s; it wins by endurance. Turn 3.6 rad/s, radius 0.7 m (by mass) |
| Rhythm | Mostly nocturnal, active by day as well [A12] |
| Senses | Advanced smell, good hearing, probably poor sight [A12]. Sensing 110 m. Alert 40 m, safe 60 m |
| Eats | Anything from eggs to large deer; a specialised scavenger of other predators' kills; berries in season [A12]. In the world: marmot, rabbit, mouse, and deer (wounded, 0.4); fruit 0.5, invertebrates 0.3. Reaches shrubs and the herb layer. Posture: nibble |
| Hunt | Satiety 0.6. Range 110 m, chase up to 30 s, rest 30 s. Strike: bite to the neck [A12] |
| Scavenging | Its main living in the wild. The behaviour contract has a carcass only for the animal that made the kill. Until another animal can feed at a carcass, the wolverine is a hunter of small prey that also eats fruit, and scavenging is **not modelled** |
| Eaten by | Wolf, rarely (wolves are its main enemy [A12]). A wolf's bite wounds (0.6) |
| Habitat | Alpine forest, tundra and the scrub at and above the tree line; large undisturbed ranges [A12]. Forest and alpine belt |
| Life | 5 to 7 yr typical in the wild, up to 13 [A12]. Mature at about 2 yr. One litter of 1 to 5, 3 on average [A12] |
| Groups | Solitary and territorial. Male ranges 600 to 1,000 km², female 50 to 350 km² [A12], which is why a patch holds very few |
| Game values | Hunger 0.008 /s, starvation 44 s. Body radius 0.29, bite reach 0.4. Lifespan 2,190 d (1,825 to 4,745), maturity 740 d. Mesopredator, level 3.6 |

### Eurasian lynx

| | |
| --- | --- |
| Size | 70 to 130 cm, 18 to 36 kg [A10] |
| Model | Tawny spotted coat with a white belly, a white ruff under each cheek, white muzzle, amber eyes, black-tufted ears, long legs with large paws, a short black-tipped tail. 40 parts, 14 draws, 846 triangles. Scale 1.62 |
| Movement | 0.6, 1.9, 7.0. Top speed 39 km/h predicted [G1]. Stalks from cover and makes a short rush; travels about 10 km in a night, up to 20 [A10][W10]. Sprint 3.5 s, recovery 15 s. Turn 3.8 rad/s, radius 0.8 m (by mass). Climbs and swims [A10] |
| Rhythm | Early morning and evening [A10] |
| Senses | Keen eyesight and hearing [A10]. Sensing 100 m. Alert 60 m, safe 90 m |
| Eats | Meat only. Mostly small hoofed animals such as roe deer and chamois; also foxes, rabbits and hares, rodents and birds; 1 to 2 kg a day [A10]. In the world: deer (wounded, 0.6), rabbit, marmot, squirrel, mouse, fox (wounded, 0.7), perched songbird |
| Hunt | Satiety 0.65. Range 100 m, chase up to 8 s, rest 60 s. Strike: pounce |
| Eaten by | Wolf, rarely (wolves and wolverines kill lynx now and then [A10]). A wolf's bite wounds (0.68) |
| Habitat | Forest with plenty of hoofed prey; rocky, thinly wooded hills and mountains [A10]. Forest and alpine belt |
| Life | 5 yr average in the wild, up to 17 [A10]. Females mature at 2 yr, males at 3. One litter of 1 to 5, usually 2 or 3 [A10] |
| Groups | Solitary. Female ranges 100 to 200 km², male 240 to 280 km² [A10] |
| Game values | Hunger 0.0078 /s, starvation 46 s. Body radius 0.3, bite reach 0.42. Lifespan 1,825 d (730 to 6,205), maturity 730 d. Apex predator, level 3.9 |

### Wild boar

| | |
| --- | --- |
| Size | 153 to 240 cm, 66 to 272 kg [A6] |
| Model | Dark bristled body heavy in the shoulder, a mane ridge along the spine, a long wedge head ending in a snout disc, ivory tusks, a jaw that opens, pointed ears, thin tufted tail, cloven hooves. 35 parts, 14 draws, 746 triangles. Scale 1.86 |
| Movement | 0.6, 1.6, 7.2. Runs at up to 40 km/h and jumps 1.4 to 1.5 m [W6]. Sprint 6 s, recovery 14 s. Turn 2.6 rad/s, radius 1.3 m (by mass) |
| Rhythm | Night and twilight; lies up in shade or a wallow in warm weather [A6] |
| Senses | A long snout for smell; it forages nose down, which dulls its sense of danger [A6]. Sensing 70 m. Alert 60 m, safe 90 m |
| Eats | Mostly plants: fruits, nuts and mast, roots, green plants; also eggs, carrion, small rodents, insects, worms and amphibians [A6]. In the world: roots 1.0, seeds 1.0 (acorns), fruit 0.8, invertebrates 0.7, grass 0.5, foliage 0.4; and mouse, frog, adder. Reaches herb, grass and ground layers, shrubs, the mast under a canopy tree, and reed-bed rhizomes at the water's edge. Posture: graze (rooting) |
| Hunt | Satiety 0.45, so it forages first (forage 0.65). Range 25 m, chase up to 6 s, rest 30 s. Strike: grab |
| Eaten by | Wolf (wounded, 0.5), bear (wounded, 0.6). The wolf is the boar's main predator through most of its range [W6] |
| Habitat | Forest, scrub, grassland and marsh, with water and dense cover close by [A6] |
| Life | Few live past 4 to 5 yr; 10 to 14 at most in the wild [A6][W6]. Sows breed from about 10 months. Litters of 5 to 6, up to two a year [A6] |
| Groups | Sounders of several sows and their young; grown males mostly alone. Range 1.1 to 3.9 km² [A6] |
| Game values | Hunger 0.0078 /s, starvation 46 s. Body radius 0.36, bite reach 0.4. Lifespan 1,640 d (730 to 4,380), maturity 330 d. Omnivore, level 2.5 |

### Alpine ibex

| | |
| --- | --- |
| Size | Males 149 to 171 cm and 67 to 117 kg; females 121 to 141 cm and 17 to 32 kg [W13] |
| Model | Grey-tan body with a pale belly and a dark flank stripe, amber eyes, a beard, and two long ridged horns sweeping up and back in an arc, five tapering lengths a side. Dark lower legs and hooves. 55 parts, 14 draws, 952 triangles. Scale 1.84 |
| Movement | 0.6, 1.8, 9.0. The chamois, the nearest measured mountain relative, runs at 50 km/h on broken ground and leaps 2 m up and 6 m across [A14]. Sprint 6 s, recovery 12 s. Turn 3.4 rad/s, radius 1.1 m (by mass). Slope slows it least of any land animal: it climbs 57° faces [W13] |
| Rhythm | Day and twilight: feeds from the afternoon into the night and returns to the cliffs by morning [A13] |
| Senses | Sensing 90 m. Alert 100 m, safe 120 m: it flees early, to rock |
| Eats | Grasses, forbs, leaves, shoots and bark [A13]. In the world: grass 1.0, foliage 0.8, flowers 0.4, seeds 0.1. Reaches grass, herb and ground layers and shrubs. Posture: graze |
| Eaten by | Wolf (wounded, 0.55), bear (wounded, 0.6). Wolves, bears and eagles are its predators [A13] |
| Habitat | Steep rough ground at 1,800 to 3,300 m, between the tree line and the snow [A13][W13]. Alpine belt only |
| Life | 10 to 18 yr in the wild; males about 16, females about 20 [A13][W13]. Sexually mature at 18 months, and does not breed until 2 or 3 yr [W13][A13]. One kid a year, rarely two [A13] |
| Groups | Female herds of 10 to 20; male bands of 6 to 8; old males alone [A13] |
| Game values | Hunger 0.009 /s, starvation 40 s. Body radius 0.34. Lifespan 5,110 d (3,650 to 6,570), maturity 550 d. Herbivore, level 2.0 |

### European bison

| | |
| --- | --- |
| Size | About 2.9 m long and 1.8 to 1.95 m at the shoulder; bulls 615 to 920 kg, cows 424 to 633 kg [A11][W11] |
| Model | Deep dark brown body rising to a shoulder hump, a shaggy cape, a low-slung head with a forelock, a beard and short up-curved horns, a long tufted tail, hooves. 38 parts, 13 draws, 904 triangles. Scale 2.36, the largest land animal |
| Movement | 0.6, 1.4, 9.0. The American bison reaches 56 km/h [W15] and the European runs more slowly and with less stamina, though it jumps higher [W11]; 50 km/h is used. Sprint 4.5 s, recovery 18 s. Turn 1.9 rad/s, radius 2.3 m (by mass) |
| Rhythm | Diurnal, in bouts of grazing, resting and chewing the cud: in summer 60% feeding, 30% resting, 10% walking [A11] |
| Senses | Sensing 75 m. Alert 50 m, safe 70 m |
| Eats | About 90% grasses, sedges and herbs and 10% twigs, bark and leaves, the share of browse rising in summer [A11]. In the world: grass 1.0, foliage 0.35, seeds 0.1. Reaches grass and herb layers and shrubs. Posture: graze |
| Eaten by | Nothing. Adult European bison have no natural predators [A11] |
| Habitat | Broad-leaved and mixed forest in a mosaic with meadows, glades and clearings [A11]. Grass and meadow, and the forest edge |
| Life | 14 to 24 yr in the wild; bulls rarely past 14 to 16 [A11][W11]. Cows first calve at 3 to 4 yr. One calf [A11] |
| Groups | Mixed herds of 8 to 13, up to 23 on open ground; bull groups; more than half of bulls alone [A11] |
| Game values | Hunger 0.007 /s, starvation 58 s. Body radius 0.46. Lifespan 6,570 d (5,110 to 8,760), maturity 1,095 d. Herbivore, level 2.0 |

### Hermann's tortoise

| | |
| --- | --- |
| Size | Shell 12 to 23 cm, 2 to 2.5 kg, large ones 3 to 4 kg [A4][W4] |
| Model | High domed yellow-olive shell with seven dark scutes, a paler rim and plastron, a small head with a horn beak and a yellow cheek spot, four columnar clawed legs set out to the side, a short tail ending in the horny spur the species is known by [A4]. 39 parts, 12 draws, 674 triangles. Scale 0.96 |
| Movement | 0.02, 0.06, 0.13. **Assumption**: no measured walking speed was found; these are a slow tortoise walk of about 0.2 to 0.5 km/h. Sprint 4 s, recovery 20 s. Turn 0.8 rad/s. Slow sprawled crawl |
| Rhythm | Diurnal: leaves its shelter in the morning to bask. Hibernates through winter and may lie up in the hottest weeks [A4][W4] |
| Senses | Sight and smell. Sensing 15 m. Alert 6 m, safe 8 m: it withdraws into its shell (not modelled) |
| Eats | Ground vegetation: grasses, leaves and flowers; small insects, snails and slugs when plants are scarce [A4]. In the world: foliage 1.0, flowers 0.8, grass 0.6, fruit 0.3. Reaches herb, grass and ground layers. Posture: graze |
| Eaten by | Nothing in the world. Adults have very few predators; the young are taken by rats, magpies, boar, foxes, badgers and hedgehogs [A4] |
| Habitat | Dry, hilly grassland and scrub, farmland and open woodland [A4]. Grass, meadow, and the dry earth and pioneer scrub around old lava |
| Life | About 30 yr typical, with records far beyond in the genus [A4][W4]. Late to mature: the shell takes 4 to 10 yr to show an animal's sex [A4]; the game uses 10 yr (**Assumption**). Breeds once a year, a clutch of about 3 eggs [A4] |
| Groups | Solitary. A 0.7 to 7.4 ha range [A4] |
| Game values | Hunger 0.0055 /s, starvation 75 s. Body radius 0.2. Lifespan 10,950 d (7,300 to 18,250), maturity 3,650 d. Herbivore, level 2.0 |

### Common adder

| | |
| --- | --- |
| Size | 60 cm on average, up to 80 to 90 cm; 50 to 180 g [A5][W5] |
| Model | No legs: a body of five jointed lengths that lies in an S and travels by a sideways wave. Grey scales with a dark zigzag down the back and a V on the head, copper eyes, a forked tongue that flicks. 24 parts, 6 draws, 316 triangles. Scale 0.74 |
| Movement | 0.1, 0.3, 0.9. **Assumption**: no measured crawling speed was found; a short heavy viper is slow, and its strike is a lunge of part of its length. Sprint 1.5 s, recovery 20 s. Turn 2.5 rad/s. Lateral undulation |
| Rhythm | Most active around sundown; basks by day [A5] |
| Senses | Good eyesight, scent followed with the tongue, and vibration through the ground [A5]. Sensing 15 m. Alert 10 m, safe 15 m |
| Eats | Voles, shrews and mice, lizards, frogs and newts, nestling birds [A5][W5]. In the world: mouse, frog. No plant food |
| Hunt | Satiety 0.55. It waits for prey to pass, or seeks it when active [A5]. Range 12 m, chase up to 4 s, rest 90 s. Strike: lunge |
| Eaten by | Badger, boar, fox (foxes, badgers and birds of prey are its main predators [A5]) |
| Habitat | Open sunny ground with dense cover close by: heath, moor, woodland glades and edges, wetland margins [A5]. Grass, the dry earth and scrub around old lava, and the forest edge |
| Life | 10 yr on average in the wild, 15 typical at most [A5]. Mature at 3 to 4 yr. Bears about 12 live young [A5] |
| Groups | Solitary, gathering only to mate and to overwinter, up to 100 in one den [A5] |
| Game values | Hunger 0.005 /s, starvation 80 s. Body radius 0.14, bite reach 0.24. Lifespan 3,650 d (2,555 to 5,475), maturity 1,280 d. Mesopredator, level 3.3 |

## The food web with the newcomers

Arrows point from eater to eaten. Existing animals are in italics.

- **Wood mouse** eats seeds, fruit, roots and insects. Eaten by *fox*, stoat, adder, badger, lynx, boar.
- **Red squirrel** eats acorns, fruit, buds. Eaten by lynx, *fox*, *falcon*.
- **Alpine marmot** eats alpine herbs and grass. Eaten by *fox*, *wolf*, lynx, wolverine.
- **Hedgehog** eats insects and fallen fruit. Eaten by badger.
- **Stoat** eats mouse, *rabbit*, *frog*, *songbird*. Eaten by *fox*, *falcon*.
- **Badger** eats worms and insects, fruit, roots, acorns, mouse, hedgehog, *rabbit*, *frog*, adder. Wounded by *wolf*.
- **Wolverine** eats marmot, *rabbit*, mouse, wounds *deer*, and eats fruit. Wounded by *wolf*.
- **Lynx** eats *rabbit*, marmot, squirrel, mouse, *songbird*, and wounds *deer* and *fox*. Wounded by *wolf*.
- **Wild boar** eats roots, acorns, fruit, grass, insects, mouse, *frog*, adder. Wounded by *wolf* and *bear*.
- **Ibex** eats alpine grass and herbs. Wounded by *wolf* and *bear*.
- **Bison** eats grass and some browse. Eaten by nothing.
- **Tortoise** eats herbs, flowers and grass. Eaten by nothing.
- **Adder** eats mouse and *frog*. Eaten by badger, boar, *fox*.

What changes for the existing animals: the *fox* gains mouse, squirrel, marmot, stoat and adder as prey; the *wolf* gains marmot, badger, boar, ibex, lynx and wolverine; the *bear* gains boar and ibex; the *falcon* gains squirrel and stoat. The *rabbit*, *frog* and *songbird* gain predators (stoat, badger, lynx, wolverine, boar, adder), and are protected as before by the refuge rule: a prey species at or below four fifths of its head-count is not hunted.

Diets are shaped to the plants the world has. Nut eaters have English oak acorns only: there is no hazel or beech. Fruit comes from rowan, hawthorn, bilberry, Japanese mountain cherry, and the crab apple and bramble being added with the foraging rules. Roots are the rhizomes of cattail and iris. Insects, worms and snails are not animals in the world: flowering plants and damp ground cover stand in for where they are found.

## Head-count and cost

**Head-count is data.** Each species has a base capacity and an initial count. Zero means the habitat feeds none, so none is placed in a new world and none migrates into an existing one. Switching a species on is a change of those two numbers.

**Existing worlds.** A species that is switched on and absent from a saved world arrives the way any missing species does: one migrant of the missing sex at a time, every 18 seconds, at the patch edge, until there is a pair, which then breeds up to what the habitat feeds. After time away, the catch-up settles it on the same number. Nothing is reset or regenerated, and no existing herd is made smaller to make room.

**A pair each.** Thirteen species at the smallest breeding group is 26 more land animals on the home patch (about 21 today, 47 with all of them; about 130 animals of all kinds, 156 with all of them).

**What an animal costs.**

| Cost | Existing land rigs | New land rigs |
| --- | --- | --- |
| Draw calls per animal in view | 13 to 16 | 6 to 16 (adder 6, the rest 12 to 16) |
| Triangles per animal | 758 to 910 | 316 to 960 |
| Pose and matrix update per animal in view (VM) | 2.6 to 3.3 µs | 1.1 to 2.7 µs |
| Simulation step per land animal (VM, before the behaviour rework) | about 32 µs | the same: the step does not depend on species |

Animals of a species share one geometry per joint and all rigs share one material ([`tech-stack.md`](tech-stack.md), 3D world). A new species therefore adds geometry to memory once, and per-frame cost only for the animals of it that are in view.

**The limit** is the simulation step on the phone, not drawing. The phone frame allowance gives new land animals +0.5 ms on the step, +1.5 ms in the world tick and +80 draw calls at the pan maximum. At 32 µs an animal on the VM and twice that on a Pixel 6, +0.5 ms is about eight more land animals. The behaviour rework removes the per-animal tile scan that makes up most of that 32 µs. The per-animal cost is measured again on that base: if all 13 pairs fit, all are switched on; if not, as many as fit, starting with squirrel, boar, marmot and lynx, which between them cover forest, meadow, the alpine belt and a new predator.

## Not modelled

- **Scavenging.** The wolverine cannot feed at another animal's kill. It needs a carcass that outlasts the meal of the animal that made it.
- **Curling up and withdrawing.** The hedgehog and tortoise defend themselves by not running. In the world the hedgehog is hunted only by the badger, which in life unrolls it, and the adult tortoise by nothing.
- **Climbing.** The squirrel and the lynx climb. In the world the squirrel is kept to forest and feeds from the canopy layer; it does not leave the ground.
- **Burrows and setts.** The marmot, badger, mouse and stoat shelter underground. The world has no shelter an animal can enter.
- **Hibernation.** Marmot, hedgehog, tortoise and adder sleep through winter. The world's seasons do not have a winter that stops animals.
- **Venom.** The adder's bite kills small prey in one strike, as every small predator's does.
- **Herds.** The contract has no rule that keeps a herd together, so bison, ibex, boar and marmots gather only where their food is.

## Sources

Animal Diversity Web, University of Michigan Museum of Zoology, species accounts, read 13 December 2026. Lifespan and mass figures marked AnAge or Max Planck are quoted there from those databases.

- [A1] *Apodemus sylvaticus*. <https://animaldiversity.org/accounts/Apodemus_sylvaticus/>
- [A2] *Sciurus vulgaris*. <https://animaldiversity.org/accounts/Sciurus_vulgaris/>
- [A3] *Marmota marmota*. <https://animaldiversity.org/accounts/Marmota_marmota/>
- [A4] *Testudo hermanni*. <https://animaldiversity.org/accounts/Testudo_hermanni/>
- [A5] *Vipera berus*. <https://animaldiversity.org/accounts/Vipera_berus/>
- [A6] *Sus scrofa*. <https://animaldiversity.org/accounts/Sus_scrofa/>
- [A7] *Meles meles*. <https://animaldiversity.org/accounts/Meles_meles/>
- [A8] *Erinaceus europaeus*. <https://animaldiversity.org/accounts/Erinaceus_europaeus/>
- [A9] *Mustela erminea*. <https://animaldiversity.org/accounts/Mustela_erminea/>
- [A10] *Lynx lynx*. <https://animaldiversity.org/accounts/Lynx_lynx/>
- [A11] *Bison bonasus*. <https://animaldiversity.org/accounts/Bison_bonasus/>
- [A12] *Gulo gulo*. <https://animaldiversity.org/accounts/Gulo_gulo/>
- [A13] *Capra ibex*. <https://animaldiversity.org/accounts/Capra_ibex/>
- [A14] *Rupicapra rupicapra* (chamois), citing Nowak, R. M. (1999), *Walker's Mammals of the World*, 6th ed. <https://animaldiversity.org/accounts/Rupicapra_rupicapra/>

Wikipedia, read 13 December 2026.

- [W2] Red squirrel. <https://en.wikipedia.org/wiki/Red_squirrel>
- [W3] Alpine marmot. <https://en.wikipedia.org/wiki/Alpine_marmot>
- [W4] Hermann's tortoise. <https://en.wikipedia.org/wiki/Hermann%27s_tortoise>
- [W5] *Vipera berus*. <https://en.wikipedia.org/wiki/Vipera_berus>
- [W6] Wild boar. <https://en.wikipedia.org/wiki/Wild_boar>
- [W7] Badger (gallop speed) and European badger (diet). <https://en.wikipedia.org/wiki/Badger>, <https://en.wikipedia.org/wiki/European_badger>
- [W8] European hedgehog. <https://en.wikipedia.org/wiki/European_hedgehog>
- [W9] Stoat. <https://en.wikipedia.org/wiki/Stoat>
- [W10] Eurasian lynx. <https://en.wikipedia.org/wiki/Eurasian_lynx>
- [W11] European bison. <https://en.wikipedia.org/wiki/European_bison>
- [W12] Wolverine. <https://en.wikipedia.org/wiki/Wolverine>
- [W13] Alpine ibex. <https://en.wikipedia.org/wiki/Alpine_ibex>
- [W15] Bison. <https://en.wikipedia.org/wiki/Bison>
- [W16] Red fox. <https://en.wikipedia.org/wiki/Red_fox>
- [W17] Wolf. <https://en.wikipedia.org/wiki/Wolf>

Scaling.

- [G1] Garland, T. (1983). The relation between maximal running speed and body mass in terrestrial mammals. *Journal of Zoology* 199, 157–170.
- [G2] Heglund, N. C. and Taylor, C. R. (1988). Speed, stride frequency and energy cost per stride: how do they change with body size and gait? *Journal of Experimental Biology* 138, 301–318.
