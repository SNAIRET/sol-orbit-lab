# solar-system
An interactive 3D solar system simulator built with Three.js. Explore planetary motion, experiment with gravity, and visualize Newton’s and Kepler’s laws through real-time physics simulations.

## SOL 1.1

Open `index.html` in a WebGL browser. The simulator runs offline with bundled assets. Use **РУ / EN** to switch languages.

- Drag to rotate, right-drag to pan, and scroll or pinch to zoom. Select a body to follow it. Double-click for a close-up.
- Press **Space** to pause or resume and **→** while paused to take one step. The clock starts at midnight in Novosibirsk (NSK).
- Open **⋮ → View** for past trajectories, a two-body prediction, the habitable zone, or equal-time sectors of the selected orbit.
- Open **Lab** to run one of 12 presets. Each starts paused. Plot energy, momentum, speed and distance. Download measurements as CSV or exchange experiments as JSON. Restoring a snapshot starts a new measurement series.
- **C** starts a camera orbit, **H** hides the interface, **P** saves a clean PNG, and **Esc** returns to the controls.

## Model

The simulation uses pairwise gravity and adaptive velocity Verlet steps. Overview distances are compressed and body sizes are illustrative. The Moon orbits Earth using [mean lunar elements](https://science.nasa.gov/wp-content/uploads/2023/09/Earths-Moon.pdf) with an illustrative starting phase.

The [habitable zone](https://assets.science.nasa.gov/content/dam/science/astro/programs/exep/exopag/announcements-2023/files/NASA_ExEP_Target_List_HWO_Documentation_2023.pdf) uses 0.95–1.67 AU for a single Sun at fixed luminosity. The colored sectors each cover one tenth of the instantaneous two-body orbital period. Motion plots use Earth for the Moon, the primary star for planets, and the system barycenter for stars.

The Moon uses the [NASA Scientific Visualization Studio CGI Moon Kit](https://science.nasa.gov/svs/cgi-moon-kit/) color map by Ernie Wright (USRA) and Noah Petro (NASA/GSFC), based on LRO data from LROC (Arizona State University) and LOLA. The original 2048 × 1024 JPEG is embedded unchanged for offline use.

Planetary and ring maps from [Solar System Scope](https://www.solarsystemscope.com/textures/) are rendered with adjusted lighting and color under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
