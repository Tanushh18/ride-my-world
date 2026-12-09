# Tanush Portfolio — Scroll-Driven 3D Scooter Journey

**Live site:** https://ride-my-world.vercel.app/  
**Source:** https://github.com/Tanushh18/ride-my-world

A personal portfolio by Tanush Chawla, built on Three.js (WebGPU, with a WebGL2 fallback). It is one guided ride: the scooter moves only when you scroll, swipe or press a key, brakes into each of 11 roadside landmarks and waits there while you read.

The road runs from a morning forest, over a river and waterfall, down a city boulevard and past a campus to an airport at sunset. The light follows the ride through the day.

## Highlights

- **Guided ride.** A jerk-limited motion model accelerates like a vehicle and stops on each landmark without overshoot. A landmark holds against the tail of a scroll and lets go only to a new, deliberate gesture, or to Continue.
- **Reading panel.** Boards carry short copy; a side panel (a bottom sheet on phones) carries the detail, with Back, Continue and Hide. A dock adds previous and next, pause, all stops, quality and sound. Deep links use `#stop=<id|number>`.
- **Camera that keeps boards readable.** Each board is framed face-on beside the panel. Props in the line of sight are hidden, and solid buildings push the camera in rather than block the view. Every pose is ray-tested.
- **Light and atmosphere.**
  - Time of day follows the ride: sky, sun, fog, hemisphere and rim light, exposure, and a baked environment map.
  - Neutral tone mapping and a vignette.
  - Per-tier ambient occlusion (GTAO), restrained bloom and SMAA or FXAA.
- **World.**
  - Procedural asphalt with edge lines.
  - A flowing river and waterfall.
  - Grass kept off roads and water.
  - Traffic, pedestrians, wildlife, an airport with runway lights.
  - Firefly motes, falling leaves.
  - Optional ambient sound (engine, wind, birds, water, city), off until you turn it on.
- **Quality tiers.**
  - Ultra, High, Balanced, Performance and Mobile, picked from the device and changeable in the dock.
  - On Auto, a governor trims the effects when frame times rise.
  - Small, distant details are culled, and static parts are merged to keep draw calls down on low-end devices.
  - Reduced motion is respected.
- **Real HTML content.** Resume content lives in `sources/data/portfolio.js` and renders as real, selectable HTML.
- **Physics playground.** The original Rapier vehicle and debug tools remain behind `#debug`; they are not needed to use the portfolio.

The audit, the changes and how they were verified are written up in [`docs/AUDIT.md`](docs/AUDIT.md).

## Professional information shown

Everything shown comes from the current resume:
- The summary.
- The skills.
- Three roles: Backend Developer at CashKaro, IT Intern at Konverge Technologies and Software Development Intern at Bluestock Fintech.
- Education.
- Four certifications.
- The projects GGN Home, the Network Intrusion Detection System and the RAG-Based Intelligence Research Agent.

Stashr, WeCode and DealRadar are additional public repositories from the profile.

## Edit content

Update `sources/data/portfolio.js` to revise the personal summary, skill groups, experience timeline, project descriptions and links, education, credentials, achievements, or contact details. The visual scene and section renderer do not need to be rewritten when content changes.

Where things live:

- `sources/Game/ScrollTour.js` holds the ride: input, holds and navigation.
- `sources/Game/Journey/` holds the landmarks (`stops.js`), the camera director, board visibility, the reading panel and the dock.
- `sources/Game/World/ScrollWorld.js` holds the procedural world. Its life systems (traffic, people, wildlife, effects) are in `World/Life/`.
- `sources/Game/Atmosphere.js` and `utilities/timeOfDay.js` handle time of day. `Rendering.js` sets up post-processing and `Quality.js` the tiers.
- `sources/index.html`, `sources/style/tour.css` and `sources/style/journey.css` hold the page and its styles.

## Development

Requires Node.js 22 or a compatible current Node.js release.

```bash
npm ci
npm run dev
```

Vite uses `sources/` as its app root and serves the `static/` folder as public assets.

## Quality checks

```bash
npm test
npm run build
npm run smoke:tour
```

The browser smoke test assumes the Vite development server is already running at `http://127.0.0.1:5173` and Playwright Chromium is installed (or `CHROMIUM_PATH` points at a Chromium binary).

It rides from the welcome stop to the next landmark with the mouse wheel. It then checks:
- the hold at the landmark;
- Continue, Pause and Resume, the stops menu and the arrow keys;
- that all 11 boards have a clear line of sight;
- the contact details and a live quality change;
- the phone bottom sheet;
- that the page logs no errors.

Useful URL options:
- `#quality=ultra|high|balanced|performance|mobile` forces a tier.
- `#stop=contact` (or a number) opens at a landmark.
- `#forcewebgl` uses the WebGL2 backend.
- `#bloom` forces bloom on.
- `#debug` opens the developer tools and the physics playground.

Production output is written to the root-level `dist/` directory.

## Vercel deployment

- **Framework preset:** Vite
- **Root directory:** repository root (blank/default)
- **Build command:** `npm ci && npm run build`
- **Output directory:** `dist`

The application root remains configured as `sources/` in `vite.config.js`.

## Attribution and licensing

This repository began as a fork/adaptation of [MMubazar's car-game](https://github.com/MMubazar/car-game). Preserve upstream attribution and follow the original repository's license terms, along with licenses for third-party dependencies and assets.
