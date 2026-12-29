# Decisions

One line each, newest at the bottom of each section.

### SIMULATION

- 2026-12-20: Agent model first (Jones 2010): each agent senses trail ahead/left/right, turns toward the strongest, moves, deposits; the trail map diffuses and decays every frame.
- 2026-12-20: CPU version first (plain TypeScript on a 2D canvas, a few thousand agents) to learn the model without a new technology in the way; then port to WebGPU compute shaders for density (hundreds of thousands to millions of agents), which the fine vein-like networks need.
- 2026-12-20: Vite + TypeScript, no framework: the app is one canvas and a loop. Types help later with GPU buffer sizes and byte offsets.
- 2026-12-20: Tero's flow model (tubes that thicken with flow, solved as a linear system on a graph Laplacian) comes later; it runs on the CPU, no GPU needed.
- 2026-12-21: Agents keep fractional positions; round to a pixel (`Math.floor`) only when drawing or depositing trail.
- 2026-12-21: Step the state each frame (Euler: position += direction × speed) rather than computing position from elapsed time; agents decide each turn from what they sense, so there's no formula for where they'll be.
- 2026-12-21: Each frame: clear once, then update and draw every agent. Physarum will later split this into "all agents move" then "draw the trail map".
- 2026-12-21: Agents are `{ x, y, heading }` objects for now, for readability. Planned, not done: switch to a `Float32Array` laid out `[x, y, heading, …]` before the GPU port, since the GPU only takes flat buffers.
- 2026-12-21: Planned, not done: a seeded random generator (e.g. mulberry32) so runs with different food points can be compared fairly.
- 2026-12-21: Agents wrap around the edges while learning the model on a blank canvas; real edges (city outline, rivers) replace this when the map comes in.
- 2026-12-21: The trail map is one `Float32Array`, one number per pixel, stored row by row (`y * width + x`), the same layout images and GPU buffers use.
- 2026-12-21: Draw the trail, not the agents (replaces "clear once, then update and draw every agent"). Each frame: all agents move and deposit 1, the trail decays, then the whole trail is written to the screen with `ImageData`.
- 2026-12-21: Decay is ×0.95 per frame and display brightness is ×200. Both are starting values to play with; brightness only affects the picture, not the simulation.
- 2026-12-23: Sensing: three readings, 9 pixels out, at 0 and ±45°; turn 45° toward the strongest, keep going if ahead is strongest or tied. Starting values to play with.
- 2026-12-23: Simpler than Jones on one point: when both sides beat ahead, his agents turn randomly; ours turn to the stronger side.
- 2026-12-23: The network never settles for good. In a separate one-minute test of the same rules (one run), it kept merging into fewer, larger loops. So any comparison between runs needs the same number of frames.
- 2026-12-23: Record a short video in `captures/` whenever the picture visibly changes, named `YYYY-MM-DD-what-it-shows.mov`. Keep files to a few MB, since git keeps every version. If a clip is sped up, say by how much wherever it is shown.
- 2026-12-23: Diffusion: each cell moves `diffuseAmount` (0.2 for now) of the way toward its 3×3 average, using a second array (`nextTrail`). Jones uses the full average, which is an amount of 1.
- 2026-12-23: More diffusion seems to thin the network faster. In separate one-minute tests (one run per setting), 0.05 still had a few large loops at the end; 0.2 and above had only a few strands. Pick by eye for now.
- 2026-12-24: Food adds 5 to a 5×5 block of trail every frame. This holds lines that bump into it but doesn't attract agents from farther than their feelers reach (9 pixels).
- 2026-12-24: Food also has a scent map, `strength × e^(−distance / range)`, added to the trail when agents sense. Strength 1 and range 40 for now; worked out once at the start.
- 2026-12-24: Scent does not make the agents link two foods reliably. At the current settings, separate one-minute tests ended with the foods linked in 1 of 5 runs (2 of 5 with no scent), too few runs to say scent helps or hurts. At strength 5, with walls instead of wrapping, also 1 of 5, and in the one run looked at closely only a blob on each food was left.
- 2026-12-24: The agent model has nothing that rewards connecting foods, which is a reason to build Tero's flow model later.
- 2026-12-25: Closer food links better, up to a point. Two foods still linked after 3,600 steps (wrapping edges, scratch test): 6 of 28 runs at 140 pixels apart, 21 of 28 at 60, 21 of 28 at 30. Where the drop happens between 60 and 140 is untested.
- 2026-12-25: Three foods (60-pixel triangle) don't stay connected. In scratch tests no run joined all three after 10,800 steps: 20 of 21 kept one link with wrapping, 13 of 14 with walls.
- 2026-12-25: Walls replace wrapping: a blocked agent stays put and turns to a random heading; feelers read -1 off the canvas. `diffuse()` still wraps, so a little trail leaks across edges; fix when the map goes in.
- 2026-12-25: Compare runs at fixed times: 3,600 steps (20 seconds at `stepsPerFrame` 3, still changing) and 10,800 steps (60 seconds, mostly settled).
- 2026-12-25: One run is never "the" network. Idea for the map and prints: run it many times and draw the links that keep coming back darker.
- 2026-12-26: Walls are now the edge of the land, not the canvas: `land` holds 1 or 0 per pixel. Agents start and stay on land, feelers read -1 off it, and `diffuse()` keeps the trail at 0 there (this fixes the 2026-12-25 leak).
- 2026-12-26: The city is about a quarter of the canvas, so 2,000 agents are packed closer than before and the lines are thicker. Runs on the map can't be compared directly with the blank-canvas runs.
- 2026-12-26: Food is drawn as pink squares, since a trail with no food looks the same as one with food.
- 2026-12-26: Scent doesn't cross water: its distance is now measured over land with a flood fill from each food, not in a straight line. This matches the dish, where the smell would travel through the agar. Diagonals count as two steps, so scent spreads in a diamond, not a circle.
- 2026-12-26: The first bridge doesn't hold. West Philly linked to a food across the river in 3 of 5 scratch runs after 900 steps, 1 of 5 after 3,600 and 0 of 5 after 7,200 (bridge 3 or 5 pixels wide). My own runs on screen did the same: connected early, then not.
- 2026-12-26: Next model: Tero's flow model, because flow between foods is a reason to keep a link. Show it beside the agent model on the same map: one wanders, the other connects (the second half is a guess until it's built).
- 2026-12-26: Claude writes the code from here and I direct: the question, the map, how it looks and feels. One visible change at a time, with a short explanation after.
- 2026-12-26: The finished thing is an interactive map with levers: close a bridge and watch where the network goes. Trolleys and bus routes could be levers later.
- 2026-12-26: The GPU version is its own page (`living.html`, `src/living/`). `src/main.ts` stays as the version I wrote by hand.
- 2026-12-28: Agents alone don't make a network on the street grid. In about six combinations of settings they either lit up every street or clumped in place. So the flow model (after Tero) picks the streets, and the agents grow along them. This replaces "show it beside the agent model" (2026-12-26).
- 2026-12-28: The flow model runs in a Web Worker (a second thread), because solving it on the page's own thread froze the animation.
- 2026-12-28: History matters. After Market was closed and reopened, Girard's share settled near 1%, not the 9% it had before (one run, on the smaller map). So the network after a reopening isn't the network from before.
- 2026-12-29: For the whole city: 200,000 agents by default. The GPU visits only the 1 million cells that are streets, not all 6.9 million, and agents that start over land on a street. Measured 60 frames a second on my Mac at 1280×800; 400,000 agents had dropped to 23, before the last of those changes.

### MAP

- 2026-12-20: Two kinds of map, compared later. Free space (Tero's Tokyo approach): only land, water and food; the network is designed from scratch. Street graph: Tero's model starts with every street as a tube and prunes; too dense for the physical dish, natural in code.
- 2026-12-20: Rivers are barriers, bridges are the only crossings (narrow land strips at real bridge locations). The Schuylkill matters most (West Philly / University City vs Center City); the Delaware is mostly the city's edge. Which bridges count (car, pedestrian, rail-trail) is still open.
- 2026-12-20: One-way streets don't fit Physarum (its tubes shuttle both ways); leave direction out.
- 2026-12-20: Map the Indego service area, not the whole city: at dish size the whole city is about 1:125,000 and clusters would crowd.
- 2026-12-20: Food points (still open) set the question: trip volume = riding as it is; population or jobs = people whether or not they ride; equity weighting (car-free households, SEPTA-cut neighborhoods) = people with the fewest options. Same simulation, different food, compare networks.
- 2026-12-26: The project isn't tied to Indego. Food is still open; parks and green spaces, SEPTA stations and personal places joined the list. The map works the same for any list of longitudes and latitudes.
- 2026-12-26: On screen, start with the whole city; the Indego-area crop (2026-12-20) was for the dish. Cropping later means changing the four bounds.
- 2026-12-26: Projection: longitude × cos(middle latitude), one scale for both directions, latitude flipped because canvas y points down. One pixel is about 107 meters on the 400×300 canvas.
- 2026-12-26: Outline and river shapes are City of Philadelphia public data (`services.arcgis.com/fLeGjb7u4uXqeF9q`): `City_Limits` (layer 0) and `Hydrographic_Features_Poly` (layer 1, `creek_name` Schuylkill River or Delaware River, `muni` Philadelphia city). Credit the city on the page.
- 2026-12-26: Rivers get a 1-pixel stroke on top of their fill. The Schuylkill is barely wider than a pixel, and without the stroke there were diagonal gaps to slip through. In a separate check, the stroke split the land into two pieces, east and west. Rivers are drawn slightly wide as a result.
- 2026-12-26: A bridge is a strip erased from the river before its pixels are read, so it becomes land. One so far, roughly the Market Street Bridge, 3 pixels wide (over 300 meters, far wider than the real one). It isn't open to motor vehicles right now, which is one more thing to weigh in deciding which bridges count.
- 2026-12-26: Put it online once it has the map, a title and label saying it's a model, and a layout that works on a phone. WebGPU can come after.
- 2026-12-28: The street grid is the ground: the slime mold grows only along streets. City of Philadelphia `Street_Centerline` (same service as the outline), classes 2–5 (arterials to local streets), 12 and 15 (trails and walkways), plus Roosevelt Boulevard. Expressways, ramps and driveways are left out.
- 2026-12-28: Every street counts the same per meter. A quiet block and a six-lane road differ only in length, so the network says nothing about comfort or safety.
- 2026-12-28: 16 street bridges over the Schuylkill, end points worked out from the city's street and river data. Left out: expressways, rail and trail bridges, and Martin Luther King Drive (it passes under Spring Garden Street, and a flat map can't separate the two).
- 2026-12-28: Food is still open. Not households without a car; groceries was only a brainstorm. Interested in the High Injury Network, crash data, DVRPC bike counts, Complete Streets and the bike network. For someone on a bike the danger is riding along a bad street, not crossing one.
- 2026-12-29: All of Philadelphia is on the map (2,509 × 2,736 cells, about 11 meters each; 40,417 street lines). The first street version cut off the Northeast.
- 2026-12-29: 35 food points, placed by hand, are stand-ins spread over the city. The shape of the network means nothing about Philadelphia until the food does.
- 2026-12-29: Zooming changes only the picture. The network grows over the whole city, on screen or not.
- 2026-12-29: The build makes both pages, with relative links so it works at any address. The interactive map is the homepage (`index.html`, called `living.html` until today); my hand-written version is `by-hand.html`.
- 2026-12-29: The info section can be minimized at any width, and the bridge list on its own. When the info is minimized, a small card stays in the corner with the title and "A model, not real routes", so the label never disappears.
- 2026-12-29: Highways (I-76, I-95, I-676, Woodhaven Road, Betsy Ross Bridge; `Street_Centerline` class 1) are drawn as faint lines for orientation only. The slime mold can't grow on them: on a flat map they'd seem to connect to every street they pass over.
- 2026-12-29: The page explains itself: two sentences on slime mold at the top, a key, a note that the food was placed by hand, and a folded "About this" with how it works, its limits, and links to Tero (2010) and Jones (2010). It says "a simplified mix" of the two, not a reproduction of either.
- 2026-12-29: Live at `https://slime-mold.marnibrewster.com` ("no one knows physarum"). Cloudflare Pages, connected to this repo: every push to `main` updates it. No `www` version.
- 2026-12-29: The first live version felt very slow (Lighthouse: 8 seconds of main-thread work). Now the worker builds the map and holds the street file, so the page only downloads about 65 KB (compressed) before it responds, down from about 520. The simulation goes by the clock instead of by frames (a 120 Hz screen ran it twice as fast), rests while the map is dragged, slows down once the network settles, and uses fewer agents on a device that can't keep up. GPU work per second is about a quarter of what it was. This replaces the 200,000 agents above: now 120,000, each leaving a stronger trail.
- 2026-12-29: Frame rates measured while the browser pane is hidden mean nothing: even an empty GPU canvas ran at 10 a second.
- 2026-12-29: Food comes in sets, each with a checkbox: my hand-picked spots (on by default), 49 Regional Rail stations, 51 subway and El stations, 27 main trolley stops, 330 Indego stations in 86 groups. No bus stops: with thousands of foods it would keep nearly every street. This is a first answer to what the food represents: how would a slime mold connect these stations by street?
- 2026-12-29: How the sets were made: only stations inside the city (or within about 120 meters of it). Trolley stops are the busiest first (spring 2026 weekday ons and offs, T and G routes), at least 900 meters apart. Indego stations within 700 meters of a central one become one food. The four airport terminals are left out because the city's street data has no connected streets there.
- 2026-12-29: Sources: SEPTA's map services (`services2.arcgis.com/9U43PSoL47wawX5S`): `Regional_Rail_Stations` and `Regional_Rail_Lines_Routes` (2020–2021, so newer closures or renames may be missing), `Broad_Street_Line_Stations`, `Market_Frankford_Line_Stations`, `SEPTA_-_Highspeed_Lines`, `Spring_2026_Stop_Summary_Trolley`, and trolley lines from `Transit_Routes_(Spring_2025)`. Indego from its public GBFS feed on 2026-12-29.
- 2026-12-29: With only the Regional Rail stations as food, parts of the network run close to the Chestnut Hill and Trenton lines (by eye, one run). That's partly built in: stations sit in rows along their lines. It doesn't show that SEPTA's layout is the best one.
- 2026-12-29: The ghost (blue) is the network just before the last change to bridges or food. Several quick changes in a row are compared with what was there before the first.
- 2026-12-29: The sidebar is organized by what a visitor can do: "Change the paths" holds food, bridges and "Slime controls". The bridge list starts folded. The legend ("On the map") is also the layer switches: every layer has a checkbox, and the old paths and the three kinds of rail line have a color to pick. It never changes size: what isn't on the map is greyed out. Hidden slime mold keeps growing.
- 2026-12-29: One welcome popup instead of a step-by-step tour. It opens on a first visit (remembered in the browser's `localStorage`) and from "How to play". Its main button closes the Market Street bridge, so people see the idea instead of reading it.
- 2026-12-29: Without WebGPU the page shows a message and `public/recording.mp4` instead of the map and its controls. The recording is the real page: 62 seconds from "Start over", with Market, JFK, Chestnut, Walnut and South closed after 40, played about 5 times faster.
- 2026-12-29: Hints say "Tap" when the main pointer is a finger and "Click" otherwise (`.tap` and `.click` in `style.css`).
- 2026-12-29: Two sliders are left: how much slime mold, and speed. How far it senses (12 cells) and how many paths it keeps (`sharpness`, 0.6) are fixed now, because no name made them clear.
- 2026-12-29: Bridge bars are drawn to scale, with a percentage: all the open bridges together make 100% of the slime mold crossing the river.
- 2026-12-29: "Change the paths" is now three sections that fold, all open at first: Food controls, Bridge controls and Slime controls (this replaces the bridge list starting folded). Pause and Start over sit above them, so they're always in reach.
- 2026-12-29: Map layers, food and bridges each start with the same "Select all" checkbox: checked for all, a dash for some, empty for none. It replaces "Remove all" and "Close all".
- 2026-12-29: "SEPTA rail lines" in the legend is a checkbox for all three kinds of line at once.
- 2026-12-29: Every Indego station inside the city is its own food now (330), replacing the 86 groups: the groups hid what the set was. The main paths show after about half a minute on my Mac; settling fully takes several minutes. All sets together are 492 foods. Not tried on a phone.

### ORGANISM

- 2026-12-20: Order dormant sclerotia, not active plasmodium: they survive winter shipping and wait until needed.
- 2026-12-20: Plain agar (1–2%), rolled oats, dark, room temperature. Physarum avoids light and salt, so either can mark barriers (Tero used light for coastline and mountains). Test whether dim red light disturbs it before relying on it for photos.
- 2026-12-20: Shape the agar with a silicone mold rather than cutting: the master is a copy of the agar piece (land raised, rivers as gaps); platinum-cure, food-safe silicone; the mold can be the growing dish. Avoid resin (SLA) masters (they can stop platinum silicone curing); PLA softens near 60 °C, so prefer PETG or let the agar cool. No release agent. Clean with alcohol between runs. Simplify narrow rivers at dish scale.
- 2026-12-20: Before the map: two oats, then a triangle, to learn how it behaves.
- 2026-12-20: Printing the master: a family member's 3D printer, or a NextFab membership. Not decided.

### VALUE AND LIMITS

- 2026-12-20: No Philadelphia version found (closest: NJIT's slime-mold-inspired on-demand buses with Monroe County, PA). A slime mold network is a provocation, not a plan: it doesn't know streets, hills, cost or politics. Real value: measurable comparison (total length, travel efficiency, fault tolerance) against bike lanes and SEPTA; gaps where it builds a strong link the city lacks; explaining efficiency vs resilience to the public.
- 2026-12-23: The dish does not prove the simulation right, or the other way around. The agents stand in for the organism's moving material, and Tero's flow model is closer to how its tubes work. Compare where the two networks agree and differ, over several runs of each.
