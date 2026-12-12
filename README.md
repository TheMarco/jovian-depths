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
