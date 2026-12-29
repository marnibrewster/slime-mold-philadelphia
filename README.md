# Slime mold paths of Philadelphia

What would a slime mold build in Philadelphia? An interactive map where a simulated slime mold grows along the city's streets to connect its food.

**[Try it: slime-mold.marnibrewster.com](https://slime-mold.marnibrewster.com)**

[![A dark map of Philadelphia with yellow slime mold paths connecting white food dots along the streets](public/preview.png)](https://slime-mold.marnibrewster.com)

**This is a model, not real routes.** It doesn't know about traffic, hills, safety, or where people need to go.

## What you can do

- **Feed it.** Add or remove food anywhere, or add whole sets: Regional Rail stations, subway and El stations, main trolley stops, Indego bike share stations.
- **Close a bridge.** There are 16 over the Schuylkill. Close one and the paths find another way, with the old paths left behind for comparison.
- **Switch layers.** Show SEPTA's real rail lines next to what the slime mold built.

## Why slime mold

*Physarum polycephalum* is a single-celled organism with no brain. It spreads out looking for food, keeps the paths that work and lets the rest wither. In 2010, researchers put food on a miniature map of the Tokyo area, and the slime mold grew a network comparable to the real rail system.

## How it works

Two models work together:

1. **The flow** decides which streets to keep. Every street is a tube, and food is pushed through the tubes from spot to spot. Tubes that carry more get thicker, and the rest shrink. It runs in a Web Worker: [`network.ts`](src/living/network.ts).
2. **The particles** make it look alive. About 120,000 of them follow the thick tubes and leave the yellow trail. They run on the graphics card with WebGPU compute shaders: [`agents.wgsl`](src/living/agents.wgsl), [`trail.wgsl`](src/living/trail.wgsl).

It's a simplified mix of the two papers below, not a reproduction of either. [NOTES.md](NOTES.md) has the decisions, experiments and dead ends along the way.

There's also an [earlier version I wrote by hand](https://slime-mold.marnibrewster.com/by-hand) to learn the particle model: one file, no WebGPU, [`src/main.ts`](src/main.ts). The recordings in [`captures/`](captures) show it taking shape.

## Run it yourself

You need [Node](https://nodejs.org) 22.12 or newer, and a browser with WebGPU, such as a recent Chrome, Edge or Safari. Without WebGPU, the page shows a recording instead.

```bash
npm install
npm run dev
```

`npm run build` puts the finished site in `dist/`, ready for any static host.

It's built with TypeScript and Vite, with no framework and no map library.

## Data

- City limits, rivers, streets and highways: [City of Philadelphia open data](https://data-phl.opendata.arcgis.com/)
- Stations and rail lines: [SEPTA open data](https://data-septa.opendata.arcgis.com/). The Regional Rail data is from 2020–2021, so newer changes may be missing.
- Bike share stations: [Indego](https://www.rideindego.com/about/data/), December 2026, with nearby stations grouped
- The default food spots are stand-ins I placed by hand.

## References

- Tero et al. (2010), [Rules for biologically inspired adaptive network design](https://doi.org/10.1126/science.1177894), *Science*
- Jones (2010), [Characteristics of pattern formation and evolution in approximations of Physarum transport networks](https://doi.org/10.1162/artl.2010.16.2.16202), *Artificial Life*
