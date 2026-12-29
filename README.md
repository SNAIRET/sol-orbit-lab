<p align="center">
  <img src="assets/sol.svg" width="88" height="88" alt="SOL logo">
</p>

<h1 align="center">SOL — Solar System Lab</h1>

<p align="center">An interactive 3D Solar System simulator and virtual physics lab built with Three.js.</p>

<p align="center">
  <img src="docs/sol-orbit-lab.gif" alt="SOL Orbit Lab showing planetary motion and close-up views of Saturn and Earth">
</p>

Follow the Moon around Earth, change the Sun’s mass, or see how an orbit changes when you alter the law of gravity. Use the Lab to compare experiments, plot the results, and export measurements.

## Run locally

Download and extract the repository ZIP, or clone it with Git.

```sh
git clone https://github.com/SNAIRET/sol-orbit-lab.git
cd sol-orbit-lab
```

Open [index.html](index.html) in a browser with WebGL enabled. Keep the project folders together. SOL includes its textures, fonts, and JavaScript libraries and runs offline without a build step or local server.

SOL uses your browser’s language on first launch and remembers manual changes. Use the button in the upper right to switch between English and Russian.

The default start is January 1, 2025, at midnight in Novosibirsk (NSK, fixed UTC+7). Open **Time**, choose a date between January 2, 1800 and December 31, 2050, and select **Restart**. This resets the experiment, recalculates initial positions and velocities, and pauses the clock.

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
| Open keyboard shortcuts | **?** or **About the project → Keyboard shortcuts** |
| Leave the cinematic view or close a panel | **Esc** |

Open **⋮** to change **Physics**, **View**, or **Time** settings. Under **View**, enable **Uniform distance scale** to compare orbital distances. The overview compresses distances and enlarges satellite orbits. Body sizes are illustrative.

- Hover over Earth or Jupiter in the object list to reveal its moons. On a touchscreen, tap the planet and then the moon. Keyboard users can tab into the list and press Enter to select a moon.
- Select a body and open the chart icon beside its name. Use **Compare with** to see two bodies’ mean radii, masses, densities, and surface gravities side by side. Surface gravity uses the Newtonian formula at the physical radius.
- Under **View**, turn on **Lagrange points**, select two bodies, and click **Frame pair**. The markers assume a circular pair at its current separation and a test particle with the default gravity multiplier. This layer requires inverse-square gravity. With custom attraction multipliers, the two triangular points may cease to exist.
- Enable **Habitable zone** under **View** for a single star. Change the luminosity in solar units to see the boundaries move.

## Experiments and measurements

The **Lab** includes 16 presets, from circular and escape speeds to binary and triple star systems. Each preset starts paused and clears the previous measurements.

Try **Moons of Jupiter** to follow Io, Europa, Ganymede, and Callisto. **Solar eclipse** and **Lunar eclipse** start with the bodies aligned. Press **Space** to follow the shadow. In **Moon impacts Earth**, one day-long step takes you through a merger. **Disappearance of the Sun** removes the star while retaining the other bodies’ velocities and mutual gravity.

- **Energy** plots kinetic, potential, or total energy, or the change in total energy since the first sample. Select **K + U** to show both components.
- **Momentum** plots the magnitude of the system’s momentum or one of its three components.
- **Motion** plots speed or distance over time. Select **v(r)** to plot speed against distance. The reference is the parent planet for satellites, the primary star for planets, and the system’s center of mass for stars or a starless system.

After collecting at least two samples, choose **Pin series**, then run a second experiment. Dashed lines show the pinned run. Time plots align the first retained sample of each run at zero. Motion comparisons require the same body and reference. The pinned series lasts until you clear it, replace it, or reload the page.

Use **Download CSV** to export up to 720 of the most recent samples. Export before starting another experiment. Choose one of six local slots, enter a name, and select **Save experiment** to replace that slot. Use **Export JSON** and **Import JSON** to keep multiple snapshots or move them between devices. Restoring a snapshot pauses the model and begins a new measurement series.

## How the model works

SOL calculates gravity between every pair of bodies and integrates their motion with the velocity Verlet method. It shortens the step for strong accelerations and fast flybys, so the simulation may run below the requested speed. By default, collisions use physical radii independently of the display scale. Contact produces a perfectly inelastic merger that conserves mass and linear momentum. Volumes add, kinetic energy can decrease, and SOL begins a new measurement series. There is no fragmentation or spin transfer.

Enable **Physics → Collisions on visual contact** to also merge planets and stars when their 3D spheres touch. The test uses the current distance scale and body sizes. Overlap in the camera view alone does not trigger a merger. Any pair involving a moon still uses physical radii. The switch takes effect on the next simulation step. Resetting the simulation or starting a preset restores physical collisions only.

Changing a mass, star type, or gravity setting during a run changes the acceleration while preserving positions and velocities. The **Halve the Sun’s mass** preset starts a new system with orbital speeds calculated for the lighter Sun. Applying a new semimajor axis moves the planet and its bound moons together.

The recorded trajectory shows the path a body has already taken. **Prediction** estimates a two-body orbit from the current position and velocity. The line stops at physical contact with the central body, even when visual collisions are enabled. Gravity from other bodies can make the actual path diverge from that estimate.

Initial planetary positions use [JPL’s approximate planetary elements](https://ssd.jpl.nasa.gov/planets/approx_pos.html). The starting position and velocity of the Earth–Moon barycenter follow the fitted orbit. SOL uses the same convention for Jupiter and its four modeled moons. The time scale comes from the [solar gravitational parameter and astronomical unit](https://ssd.jpl.nasa.gov/astro_par.html).

The Moon and the Galilean satellites use simplified [mean orbits](https://ssd.jpl.nasa.gov/sats/elem/). The Galilean moons have illustrative phases and procedurally generated surfaces. Mean radii are based on JPL data for [planets](https://ssd.jpl.nasa.gov/planets/phys_par.html) and [satellites](https://ssd.jpl.nasa.gov/sats/phys_par/).

A planet’s estimated year uses the motion of its center of mass with its bound moons. The local clock tracks rotation relative to the star from a nominal midnight at the start. Season labels use quarters of ecliptic longitude, following the northern hemisphere convention on Earth. They do not model climate or axial tilt.

SOL checks the Sun, Earth and Moon for shadow cone intersections at each rendered frame. Eclipse times and the visible shadow are approximate. Fast playback can skip short events. Use the dedicated presets to study them.

The [habitable zone](https://assets.science.nasa.gov/content/dam/science/astro/programs/exep/exopag/announcements-2023/files/NASA_ExEP_Target_List_HWO_Documentation_2023.pdf) spans 0.95–1.67 astronomical units at one solar luminosity. Both limits scale with the square root of luminosity. The red dwarf preset assumes 0.003 solar luminosities.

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
