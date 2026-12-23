# Jovian Depths

Fly through eleven atmospheric biomes inside Jupiter, from the sunlit Ammonia Citadels to the Cosmos Twilight Canyon. Explore in a browser with WebGL 2, take the controls, or let autopilot steer through the clouds and wildlife.

## Run locally

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. Use `npm run build` to create a production build.

## Explore

Use the arrows on the title screen to choose a Helix Crown, Ion Lattice or Flux Spire for your opening encounter. **Enter Atmosphere** starts manual flight. **Cinematic Cruise** hands the probe to autopilot.

Press **?** for controls, **V** to visit a scenic overlook, **P** to toggle autopilot, or **H** to hide the instruments. Open the Director to change biomes, trigger a storm or signal a colony. The home icon returns to the title screen.

## Weather and performance

In the Director, **Precipitation** follows the biome by default. Choose Dry, Ammonia mist, Driving rain, Ice pellets, Plasma rain or Diamond shower for a manual override. Adjust **Wind turbulence** for gusts and **Jet Stream Speed** for the prevailing wind.

**Render resolution** defaults to **Auto**, which adjusts the 3D scene and cloud buffers independently to target about 60 FPS. To keep the scene at a fixed size, choose **100%, 85%, 75%, 60% or 50%**. Each percentage scales both dimensions relative to the quality preset’s pixel ratio limit. For example, 75% takes a 2560 × 1440 scene to 1920 × 1080 and saves 44% of the scene pixels. The instruments stay sharp at every setting.

For smoother flight on Ultra or Cinematic, try **75%** first. Fine detail can soften at lower resolutions. The cloud buffer still adapts at fixed scene sizes. Deterministic capture with `?cinema=1` disables both adjustments.

## Cloud cover

The live clouds leave room for the painted skies. Open air keeps a sea of cloud below you and a few towers standing through it. Thick fronts, about a kilometre wide, drift across the map and close in from time to time. In the Director, **Cloud Cover** sets how much of the map lies under a front, and **Cloud Height** sets how high the clouds reach. Both start at 30%. At 100% the clouds fill every layer without a break. Stormy biomes are more closed in at the same setting. Tornadoes form inside the fronts. The defaults are in `src/world/cloudCover.js`.

## Assets

The site ships compressed copies: WebP for colour and roughness, 4:4:4 AVIF for surface normals. Their full-quality originals are in `assets-source/`, along with models and sounds the game no longer loads. Nothing in that folder is included in a build.

### Painted skies

Each biome has a 360° painting behind the live clouds, in `public/assets/sky/` (equirectangular, horizon at mid-height). `src/rendering/paintedSky.js` lists them in biome order, with the position of the sun across each picture. They load when a biome comes into view, and at most three stay in video memory. The live sky returns for eclipses, space and the abyss. Add `?sky=live` to the address to compare without them.

The live clouds take on the colours of the picture behind them. `src/rendering/cloudGrade.js` holds a tone curve for each biome, fitted so that shadows, midtones and sunlit edges match the painted clouds, and far banks sink into the painting's own haze. Creatures keep their colours.

### Title pictures

`crown.webp`, `lattice.webp` and `spire.webp` in `public/assets/sky/` are frames from the game itself, taken at 2560 × 1440 in the Cinematic preset. If the look of an animal changes, take its picture again.

### Life forms

An animal arrives and leaves only where you cannot see it happen: outside the frame, behind solid cloud, or in the distance. Between 420 m and 700 m a body thins out into the air until only what lies behind it is left (`src/entities/visibility.js`). `src/entities/encounterDirector.js` decides who is out, and how busy the sky is. Hunts and the cast of a vista fly in from beside the view. The autopilot steers around animals.

Animals share the light and the air of the place they are in. The pipeline turns the painting around them into three small maps of light (`src/rendering/skyLight.js`): what falls on a surface, what a polished skin reflects, and the haze in front of it. Their edges show whatever stands behind them, passing clouds shade them, and their own light pales in broad daylight. The clouds feel them too (`src/entities/bodyField.js`): the six largest bodies in view throw a soft shade, light up the vapour next to them, and trail wisps of it. Mist lies as faintly over a body as over the painting behind it, so an animal in front of the sun never turns into a pale cut-out. A new animal needs a `body` in `encounterDirector.js` for that, and `gatherLight` in its shader.

### Lightning

A bolt always starts inside a live cloud (`src/world/strikeFinder.js`). The painted storms have lightning too: thin, distant bolts and flashes inside the cloud, with soft, late thunder. `src/world/farLightning.js` marks where the storm clouds are in each picture. Auroras and curtains of ice crystals are light, not cloud, so they never flash: in the Sulfur Aurora Belt all lightning stays below eye level, in the sea of cloud. If you replace a picture, move its cells as well, and fit its curve again. Keep bolts out of the pictures themselves, because they would stand still.

## Tests

```sh
node --test
```
