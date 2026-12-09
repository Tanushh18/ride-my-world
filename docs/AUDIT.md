# Ride My World: audit and upgrade notes

This records what the upgrade found, what changed and how it was checked. The
site is still the same project: a fork of
[MMubazar's car-game](https://github.com/MMubazar/car-game) (Three.js r183,
WebGPU with the WebGL2 fallback, Rapier, Vite), turned into a scroll-driven
portfolio ride.

## What the audit found

| Area | Finding |
| --- | --- |
| Reading | Board text and HTML cards competed for the same screen. Long copy sat on the 3D boards, and the camera could stop with scenery in front of a board. |
| Camera | Eased toward the scroll position, so a fling overshot and crawled back. Foreground props could block a board. |
| Scroll | Wheel momentum rode straight through landmarks. There was no explicit pause, next or previous. |
| Occlusion | The education board was fully hidden (28 of 28 sight-line rays blocked) by the legacy free-drive plaza. |
| River | The river plane was tilted about 49° into the sky by its Euler order (a translucent slab visible from the forest). |
| Grass | Wild grass grew through the road, the river and the airport apron. |
| Particles | Effects used `THREE.Points`. WebGPU draws points one pixel wide, so spray, sparkle and dust all but vanished on WebGPU hardware. |
| Keyboard | The free-drive car's key handler called `preventDefault` on the arrow keys, so the ride never saw them. |
| Pause | A wheel over the dock scrolled the page natively; the scroll listener took that as a seek, which silently cleared Pause. |
| Frame rate | The ticker clamps frame time to 1/30 s, so the ride ran in slow motion on slow devices, and the reported frame rate could never read below 30. |
| Draw calls | Up to about 1,235 draw calls at one reading pose, mostly distant city and airport parts a pixel or two wide. |
| Content | The data used "Product-Based Company" for the current role and carried claims not on the current resume. |

## What changed

**One guided view.** The scooter moves only when the reader scrolls, swipes or
presses a key. A jerk-limited motion model (`utilities/motion.js`) accelerates
like a vehicle and brakes into each landmark without overshoot. A landmark
holds against the tail of a scroll gesture and lets go only to a new,
deliberate gesture after a beat, or to Continue.

**Reading.** The boards carry short copy. A reading panel carries the detail:
a side panel on desktop, a bottom sheet on phones. It has Back, Continue and
Hide controls. A dock adds previous and next, pause, a list of all stops,
quality and sound. Deep links use `#stop=<id|number>`. Keyboard: the arrow
keys, Space, Page Up/Down, Home and End.

**Camera.** `CameraDirector` frames each board face-on with an off-axis
projection, so the board sits clear of the panel. `BoardVisibility` builds a
view volume per board and hides foreground props inside it. Solid structures
push the camera in and widen the lens instead of standing in front of a board.
`validateStop()` ray-tests every pose.

**Light and atmosphere.**
- Neutral tone mapping and a vignette.
- Per-tier GTAO, selective bloom (high threshold, low strength) and SMAA or FXAA.
- Distance and height fog.
- A sky with a sun disc and halo.
- Time of day follows the ride, from morning haze to sunset (`utilities/timeOfDay.js`). It drives the sky, sun, fog, hemisphere light, rim light, exposure and a small baked environment map.

**World.**
- Procedural asphalt with tyre tracks and painted edge lines.
- A flowing river shader with foam at the banks, and a streaked waterfall.
- A ground mask that keeps grass off the road, the river, the city, the campus and the apron.
- Firefly motes that float and flicker on the GPU.
- Falling leaves in the forest.
- Optional procedural ambience: engine, wind, birds, water and city. It is off until the reader turns it on.

**Quality tiers.**
- Five tiers: Ultra, High, Balanced, Performance and Mobile.
- Picked from the device: software renderers, phones, tablets, core count, memory and the GPU name.
- Can be chosen from the dock.
- While on Auto, a governor watches real frame times and trims pixel ratio, AO, bloom and antialiasing when the device struggles.
- Reduced-motion users get cuts instead of long camera moves.

**Performance.**
- Small-detail culling (`World/DetailCulling.js`) skips any mesh whose projected radius is below a few pixels, or that lies past the fog. It uses the camera layer mask, so it never fights the sight-line protection.
- Static parts of cars, the bus, buildings, benches, the campus and the terminal are merged into one draw call per material (`World/mergeStatic.js`).
- The heaviest reading pose dropped from about 1,235 to about 830 draw calls. The others sit around 280–550.

**Bugs fixed.**
- The river's Euler order.
- The free-drive keys swallowing the ride's arrow keys.
- Pause being cleared by a native page scroll.
- The slow-motion ride on slow devices: the ride, camera and governor now use real frame time.
- Point particles vanishing on WebGPU.

**Content.** `sources/data/portfolio.js` matches the current resume:
- CashKaro for the current role.
- Resume bullets for every role and the three resume projects.
- The resume's skills and certifications.

Claims not on the resume were removed: the DSA problem count, a collaboration bullet, an extra Bluestock bullet, "independently" and "three internships". The stipend on the resume is not shown on the site. Stashr, WeCode and DealRadar remain as additional public repositories.

## How it was checked

- `npm test` (Vitest) covers:
  - the motion model: arrival without overshoot, the speed and jerk limits, uneven frame rates;
  - sight-line volumes;
  - landmark order, spacing and copy limits;
  - that board facts exist in the portfolio data;
  - tier detection and naming;
  - time-of-day continuity;
  - the sound mix.
- `npm run smoke:tour` drives a real Chromium against the dev server:
  - it rides from the welcome stop to the next landmark with the mouse wheel;
  - it checks that the landmark holds, then tests Continue, Pause and Resume, the stops menu and the arrow keys;
  - it checks that all 11 reading poses have zero blocked sight-line rays and that the contact panel shows the email;
  - it switches quality live;
  - it checks the phone bottom sheet with no horizontal overflow;
  - it fails on any page or console error.
- Screenshots were reviewed for every stop at 1440×900 and 390×844 on the Performance, High and Ultra tiers.

Limits of these checks: the container has no GPU, so browser tests run on
SwiftShader (WebGL2, about 2–4 fps). They prove correctness, not speed, and the
WebGPU backend itself was not exercised here. Frame rates on real devices were
not measured.

## Attribution

The project began as a fork of
[MMubazar/car-game](https://github.com/MMubazar/car-game). Keep that attribution
and the upstream license terms, along with the licenses of the dependencies.
