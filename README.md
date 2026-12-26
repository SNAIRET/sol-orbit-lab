# SOL 1.1 — Solar System Simulator

SOL is an interactive 3D model of the Solar System built with Three.js. Follow the Moon around Earth, change the Sun’s mass, or see how an orbit changes when you alter the law of gravity. The Lab lets you plot the results and export the measurements.

## Run locally

Download or clone the repository, then open [index.html](index.html) in a browser with WebGL enabled. Keep the project folders together. SOL includes its textures, fonts, and JavaScript libraries and runs offline without a build step or local server.

Use the language button in the upper right to switch between English and Russian. The simulation starts at midnight on January 1, 2025, in Novosibirsk (NSK, UTC+7).

## Try Kepler’s second law

1. Open **Lab**, choose **Equal areas**, and select **Start**. The experiment resets the system and pauses with Earth on an eccentric orbit.
2. Compare the two colored sectors. Each represents one tenth of the orbital period. Near the Sun, Earth travels a longer arc in the same time and sweeps out the same area.
3. Press **Space** to run the experiment. Open the **Motion** graph and switch between **Speed** and **Distance** to see where Earth moves fastest.

## Controls

| Action | Mouse, touch, or keyboard |
| --- | --- |
| Rotate the view | Drag with the left mouse button or one finger |
| Pan | Drag with the right mouse button |
| Zoom | Scroll, pinch, or use the plus and minus buttons |
| Follow a body | Select it in the scene or object list. Use the crosshair to toggle tracking |
| See a close-up | Double-click a body or choose **Focus** |
| Select the previous or next body while running | **Left Arrow** or **Right Arrow** |
| Pause or resume | **Space** |
| Advance one step while paused | **Right Arrow**. Choose 1 hour, 1 day, or 7 days under **Time** |
| Open the time controls | Click the day counter or speed multiplier |
| Hide or restore the interface | **H** |
| Start or stop a camera orbit | **C** |
| Save the scene as a PNG without controls | **P** |
| Leave the cinematic view or close a panel | **Esc** |

Open **⋮** to change **Physics**, **View**, or **Time** settings. Under **View**, enable **Uniform distance scale** to compare orbital distances. The overview normally compresses distances and enlarges the Moon’s orbit. Body sizes are illustrative.

## Experiments and measurements

The **Lab** includes 12 presets, from circular and escape speeds to binary and triple star systems. Each preset starts paused and clears the previous measurements.

- **Energy** plots kinetic, potential, or total energy, or the change in total energy since the first sample.
- **Momentum** plots the magnitude of the system’s momentum or one of its three components.
- **Motion** plots speed or distance over time. The reference is Earth for the Moon, the primary star for planets, and the system’s center of mass for stars.

Use **Download CSV** to export up to 720 of the most recent samples. Export before starting another experiment. **Save experiment** replaces the current browser save. Use **Export JSON** and **Import JSON** to keep multiple snapshots or move them between devices. Restoring a snapshot pauses the model and begins a new measurement series.

## How the model works

SOL calculates gravity between every pair of bodies and integrates their motion with the velocity Verlet method. It takes smaller steps during close encounters, so the simulation may run below the requested speed. Bodies can pass through each other. The model does not simulate impacts or mergers.

The recorded trajectory shows the path a body has already taken. **Prediction** estimates a two-body orbit from the current position and velocity. Gravity from other bodies can make the actual path diverge from that estimate.

The Moon starts with [mean lunar orbital elements](https://science.nasa.gov/wp-content/uploads/2023/09/Earths-Moon.pdf) and an illustrative phase. The [habitable zone](https://assets.science.nasa.gov/content/dam/science/astro/programs/exep/exopag/announcements-2023/files/NASA_ExEP_Target_List_HWO_Documentation_2023.pdf) spans 0.95–1.67 astronomical units for a single Sun of fixed luminosity.

## Tests

Run the physics tests from the repository root with Node.js 22.

```sh
node --test tests/physics.test.js
```

The offline browser tests also require Google Chrome and the `playwright` package to be available to Node.js.

```sh
node tests/browser/atlas.cjs
```

## License and credits

- SOL source code is available under the [MIT License](LICENSE).
- [Three.js r128](vendor/three-r128/LICENSE) is distributed under the MIT License. [Manrope](assets/LICENSE) is distributed under the SIL Open Font License 1.1.
- Planetary and ring maps come from [Solar System Scope](https://www.solarsystemscope.com/textures/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). SOL adjusts their lighting and color during rendering.
- The lunar color map comes from the [NASA Scientific Visualization Studio CGI Moon Kit](https://science.nasa.gov/svs/cgi-moon-kit/) by Ernie Wright (USRA) and Noah Petro (NASA/GSFC), based on LRO data from LROC (Arizona State University) and LOLA. SOL embeds the original 2048 × 1024 JPEG unchanged for offline use.
