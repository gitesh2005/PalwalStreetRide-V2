# Palwal Street Ride

> **Live demo:** [palwalstreetride.netlify.app](https://palwalstreetride.netlify.app/)

A GTA-style 3D browser bike game set in a real residential colony lane in Palwal, built with vanilla HTML, CSS, and JavaScript and built with Vite.

Made by Gitu ([github.com/gitesh2005](https://github.com/gitesh2005)) · Portfolio: [gitesh-portfolio.netlify.app](https://gitesh-portfolio.netlify.app)

---

## Features

- **Riding and physics**
  - Fixed-substep forward/reverse driving, speed-dependent steering, lean, kerb sliding, and capsule collision checks against walls, buildings, trees, and parked cars.
  - Three selectable bike profiles (`Commuter`, `Sports`, `Cruiser`) with distinct speed, acceleration, steering, stunt multipliers, and trim geometry.
  - Rider name and bike, helmet, and shirt colour customization before starting.
- **Stunts and nitro**
  - Three wooden launch ramps (`COLONY.ramps`), hop (`Space`), wheelie, stoppie, front/back flips, rolls, spins, combo point banking, crash tumble/recovery, and brief air slow-motion (`slowMotion`).
  - Nitro boost (`140` km/h max) with draining and recharging tank plus dynamic FOV pullback.
- **World and look**
  - `12 m` wide street (`LANE_WIDTH`) modelled after a Palwal colony lane: 2–3 storey houses, gates, balconies, roof water tanks, drain pipes, overhanging wires, boundary walls, trees, parked cars, and a finish gate.
  - Day / Sunset / Night lighting presets with streetlamps and headlight, Weather cycling (`Clear`, `Rain` with wet-road reduced grip and puddle splashes, `Fog`), and Festival decorations (`Off`, `Diwali`, `Holi`, `Republic Day`).
  - Live top-down minimap, HUD progress bar, speed/nitro gauge, and orbiting Photo mode.
- **Sound**
  - Procedural Web Audio API engine note, tyre skid, nitro hiss, rain noise, two-tone horn (`pom-pom`), landing/crash/coin effects, and periodic ambient dog bark and temple bell sounds.
- **Gameplay extras**
  - Walking traffic (`auto`, `scooter`, `milkman`, veggie `cart`, `cow`) and street NPCs (`walker`, `kid`, `cycle`, `dog`); nearby cows and residents step aside when you honk.
  - On-foot walk mode (`E`) around the parked bike at `5 km/h` with animated stride.
  - `11` collectible spinning coins, `localStorage` best time and ghost-bike replay, plus rolling 20-second `.webm` clip recording (`MediaRecorder`).
- **Phone controller**
  - Separate `controller.html` page connected over PeerJS (WebRTC) using a 4-character room code and QR code.
  - Landscape dark multi-touch UI with a touch steering wheel and gyroscope tilt steering (plus Calibrate and auto touch-button fallback on HTTP), live speed/nitro/score telemetry, and vibration feedback on landing, coin pickup, and crash.
- **Two players**
  - Connect two phones (`Player 1` and `Player 2`) to the same laptop screen for side-by-side racing, bike-to-bike bump physics, shared zooming chase camera switching to vertical split screen beyond `35 m`, finish times, and Rematch.
- **Performance and quality settings**
  - `Low`, `Medium`, and `High` presets controlling shadows, particles, rain/splash pool caps, traffic count, and festival prop density, plus automatic quality step-down if FPS drops below threshold.

---

## Controls

### Keyboard (`index.html`)

| Key / Input | Action |
| --- | --- |
| `W` / `ArrowUp` | Gas (ground) / Front flip (in air) |
| `S` / `ArrowDown` | Brake / Reverse (ground) / Back flip (in air) |
| `A` / `D` or `ArrowLeft` / `ArrowRight` | Steer left / right (ground) / Left / right spin (in air) |
| `Shift` + Gas | Wheelie |
| `Ctrl` or `C` + Brake | Stoppie |
| `Space` | Jump / Hop |
| `B` | Handbrake (slide turn) |
| `N` | Hold for Nitro boost |
| `Q` / `E` (in air) | Left roll / Right roll |
| `E` (on ground) | Get off / back on bike (walk with `W`/`A`/`S`/`D`) |
| `H` | Sound two-tone horn |
| `C` (tap) | Cycle camera (`Chase`, `Close`, `Side`) |
| `P` | Toggle Photo mode (drag to orbit, scroll wheel to zoom) |
| `T` | Cycle time of day (`Day`, `Sunset`, `Night`) |
| `V` | Cycle weather (`Clear`, `Rain`, `Fog`) |
| `F` | Cycle festival props (`Off`, `Diwali`, `Holi`, `Republic Day`) |
| `R` | Save last up to 20s gameplay clip (`.webm`) |
| `M` | Mute / unmute audio |
| `F1` or `?` | Open Controls help |
| `F2` | Toggle on-screen error debug log (`#debugBox`) |
| `Esc` | Pause / Resume or exit Photo / Help / Connect dialog |

### On-Screen Touch Buttons (`index.html`, touch/small screens)

| Button | Action |
| --- | --- |
| `◀` / `▶` | Steer left / right (when riding) |
| Left circular stick | Analog move / turn (when walking) |
| `Horn` / `Walk` (or `Bike`) | Honk / toggle walking mode |
| `Jump` / `Flip` | Jump / Front flip in air |
| `Nitro` / `Brake` / `Gas` | Boost / brake-reverse / throttle |

### Phone Controller (`controller.html`)

| Button / Control | Action |
| --- | --- |
| `Steer: Tilt` / `Steer: Wheel` / `Steer: Touch` | Tap to switch steering modes. Drag the wheel around its center and release to straighten, use the left/right buttons, or enable and calibrate gyroscope tilt. |
| `GAS` / `BRAKE` | Throttle / brake-reverse |
| `WHEELIE` / `JUMP` / `NITRO` | Hold wheelie / jump / nitro boost |
| `FLIP FRONT` / `FLIP BACK` / `ROLL LEFT` / `ROLL RIGHT` | Mid-air stunts |
| `HORN` / `WALK` (or `BIKE`) | Honk / toggle on-foot mode (P1 only for Walk) |
| `CAM (C)` / `TIME (T)` | Cycle camera / daylight (P1 only) |
| `PAUSE` / `RESTART` / `⛶` | Pause-resume / restart ride / toggle phone fullscreen |

---

## Run It Locally

Use Node.js 24 and run:

```bash
npm ci
npm run dev
```

Open the URL Vite prints. `index.html` and `controller.html` are separate entries. Game modules live in `src/`, and files in `public/` keep their existing URLs.

**Report glitch → Save** archives a capture in [glitch-reports/](glitch-reports/README.md) when the game runs locally with `npm run dev`. Hosted captures can be exported and imported into the same folder.

```bash
npm run build
npm run preview
npx playwright install chromium webkit
npm test
```

The Playwright checks use the production build and save screenshots in `verification/`.

---

## Play on a Phone

Open the game in landscape in Chrome on Android or Safari on iPhone. The first tap unlocks audio and requests Screen Wake Lock where supported. Use **Fullscreen** if your browser offers it. On iPhone, **Add to Home Screen** opens the game in its own window.

---

## Use Your Phone as a Controller

The laptop runs `index.html` as a PeerJS host with a 4-character room code (`palwal-ride-<CODE>`). The phone opens `controller.html` from the QR code (or room entry prompt) and streams 30 Hz inputs over WebRTC back to the laptop while receiving telemetry and vibration events.

- **Easiest way (HTTPS):** Open the deployed Netlify URL on the laptop, click **Connect Phone**, scan the Player 1 QR on your phone, tap **Enable Tilt** (iPhone) to grant motion access, and tap **Calibrate**.
- **Same Wi-Fi without deploying:**
  ```bash
  npm run dev -- --host 0.0.0.0 --port 8000
  ```
  Run `ipconfig` (Windows) to find your IPv4 address (for example `192.168.1.5`). Open `http://192.168.1.5:8000` on the laptop — or if you opened `localhost`, enter that IP into the Connect Phone IP box — then scan the QR code. Note that browsers only allow gyroscope tilt on HTTPS, so plain `http://` starts with touch buttons. Tap **Steer: Touch** to switch to the steering wheel.
- **Testing with a friend without deploying:**
  ```bash
  cloudflared tunnel --url http://localhost:8000
  ```
  Open the generated `https://...trycloudflare.com` URL on your laptop as well, then share the QR or room code.

---

## Two-Player Mode (One Screen, Two Phones)

Clicking **Connect Phone** generates two QR codes (`&player=1` and `&player=2`) and a top-left status badge (`P1` / `P2`).

- Player 1 is red (`#ae4031`, also controllable via keyboard); Player 2 is blue (`PHONE_CONTROLLER.p2Color`, `#2b88d8`) and activates only once Player 2 connects.
- Both bikes spawn side by side at `spawn[1]` using `PHONE_CONTROLLER.laneOffsets` (`[-1.8, 1.8]`) and collide/bump via circle checks (`bikeCollisionRadius`).
- Within `35 m` (`PHONE_CONTROLLER.splitDistance`), a single shared camera frames the midpoint and zooms out (`FOV` up to `+10°`). Past `35 m`, the canvas splits left/right via `renderer.setViewport` and `setScissor` (merging again under `31 m`).
- The first player to cross `FINISH` wins, showing both riders' times and a **Rematch** button. Each phone displays its player badge, colour, speed, nitro, score, and haptics.

---

## Deploy to Netlify

Connect the repository to Netlify. The settings in `netlify.toml` run `npm run build` on Node.js 24 and publish `dist/`. For a manual deploy, build locally and upload `dist/`.

---

## Configuration

The game tuning constants live in `src/config.js`.

| Object | Controls |
| --- | --- |
| `LANE_WIDTH`, `LANE_HALF` | Total street width (`12` m) and half-width used by roads, buildings, gate, collisions, and minimap |
| `FEATURES` | `true`/`false` feature toggles (`sound`, `traffic`, `walkMode`, `weather`, `race`, `clipRecording`, `festival`, `shadows`, `phoneController`, etc.) |
| `QUALITY` | Default preset (`High`) and `Low`/`Medium`/`High` shadow, particle, rain, traffic, and festival scales |
| `PHONE_CONTROLLER` | `enabled`, tilt/analog dead zones, `sendRate` (`30`), `telemetryRate` (`5`), `splitDistance` (`35`), `p2Color`, `laneOffsets` |
| `SPEED_CONFIG`, `STUNT_CONFIG`, `BIKES` | Speed limits (`100`/`140` km/h), nitro durations, gravity/jump/spin/crash tuning, and `Commuter`/`Sports`/`Cruiser` multipliers |
| `TRAFFIC`, `LIFE`, `HORN`, `WALK`, `WEATHER`, `FESTIVAL` | Obstacle types/counts (`auto`, `scooter`, `milkman`, `cart`, `cow`), NPC paths, horn radius/tones, walk speed, rain/fog physics, and festival palettes |
| `COLONY`, `PERSONAL`, `EXTRAS`, `CAMERA`, `SOUND`, `LIGHTING`, `RACE`, `CLIP` | Road/building/ramp/car/tree/wire coordinates, rider defaults, coin coordinates, FOV/orbit camera, audio mixer, sky presets, and recording limits |

To turn off an expensive system if your device lags, set its entry in `FEATURES` to `false` (for example `shadows:false, festival:false, traffic:false`) and reload.

---

## How the World Was Made from Photos and Video

Frames were extracted from a walk-through video at 1 frame per second:

```bash
ffmpeg -i lane.mp4 -vf fps=1 frames/f_%03d.jpg
```

Cropped surface patches (`crops` in `src/render.js`: `photo1.jpg`, `photo3.jpg`, `photo4.jpg`, `photo5.jpg`, `frames/f_007.jpg`) can be resized into lightweight assets (e.g., keeping images small in `public/` or adjusting `crops` paths if stored in a subfolder like `tex/`). To match a different street, edit `LANE_WIDTH` and the footprints in `COLONY.roads`, `COLONY.buildings`, `COLONY.ramps`, `COLONY.extension`, and `COLONY.landmarks`.

---

## Troubleshooting

| Problem | Cause | Fix |
| --- | --- | --- |
| Blank or empty 3D scene | Startup/render JS exception or stale cached file | Open `F12` Console (or press `F2` for `#debugBox`), read the red error, and hard refresh with `Ctrl+Shift+R` |
| Game lags | High shadows/particles, festival/traffic load, or large photo textures | Pick `Low` quality on the start screen, turn off heavy toggles in `FEATURES`, and resize/compress photo images *(note: `G`/`F3` shortcuts are not implemented)* |
| Textures missing / flat-coloured walls | Images missing from deploy folder or relative path mismatch | Place `photo1.jpg`, `photo3.jpg`, `photo4.jpg`, `photo5.jpg`, and `frames/f_007.jpg` in `public/` (or update paths in `crops`) |
| Phone shows "This site can't be reached" | QR points to `localhost` or `127.0.0.1` | Open the game via your laptop LAN IP (`http://<ip>:8000`) or enter your IP in the Connect Phone box, or use the Netlify link |
| Phone stuck on "Connecting..." | Offline / PeerJS signalling blocked, or wrong room code | Check internet access on both devices, confirm firewall allows WebRTC/HTTPS, and verify the 4-character room code |
| Tilt steering not working | Browser blocked gyroscope on plain `http://` or motion permission denied | Use HTTPS (Netlify or `cloudflared` tunnel), tap `Enable Tilt`, and on iPhone enable **Motion & Orientation Access** in Safari settings |
| No sound | Browser autoplay policy or muted audio | Click the page or press a key after starting, and check `Sound on` / press `M` |

---

## Tech Stack

- **Three.js `r187`** ? Bundled from npm. The game uses WebGL 2 with a built-in Canvas fallback.
- **PeerJS `1.5.4`** — WebRTC data channels bundled from npm in both pages.
- **QRCode.js `1.0.0`** — Client-side QR generator loaded from `cdnjs` (`index.html`).
- **Web Audio API & MediaRecorder API** — Procedural sound synthesis and 20-second `.webm` (`vp9`/`vp8`) gameplay capture.
- **`localStorage` & Netlify** — Persistent best time/ghost replay, saved laptop IP, and static HTTPS hosting.

---

## Known Issues and Work in Progress

- **Photo files not in repo:** `photo1.jpg`, `photo3.jpg`, `photo4.jpg`, `photo5.jpg`, and `frames/f_007.jpg` are referenced by `crops` in `src/render.js` but are not currently in the folder, so walls/pavers use flat fallback colours and foliage sprays stay hidden.
- **Diagnostics:** `F3` shows FPS, draw calls, triangles, RPM, gear, and active audio voices. `F2` opens the error log.
- **Online "Race a Friend" (`FEATURES.race`) is experimental:** Two-browser PeerJS racing exists (`?join=CODE`), but spawns both players at the same `[0, -16]` point without bike-to-bike collisions or synchronized start countdowns.
- **Player 2 phone & Walk-mode limits:** `toggleWalk()` clamps `walkX` to `[-2.55, 2.55]` instead of `LANE_HALF`, Player 2's phone controller cannot toggle Walk, Camera, or Day, and the 2D Canvas fallback only renders Player 1.

### Roadmap

- Polish online **Race a Friend** mode (separate start slots, countdown, collision sync).
- Add more colony lanes connected by a road junction.
- Installable PWA manifest and offline caching.
- Online leaderboard for colony run times.

---

## Real Map from OpenStreetMap

You can generate `public/data/colony.json` for your real street or town using the dependency-free downloader in `tools/fetch-osm.js`:

1. Run `npm run fetch:osm -- --lat=28.1487 --lon=77.3320 --radius=400` with your coordinates. The radius can be up to 1,500 metres. Add `--dry-run` to inspect the query without contacting Overpass or writing a file.
2. Open the game with `?map=osm` or switch **Map source** to `OpenStreetMap (colony.json)` in Settings. The game reads the local JSON and uses the procedural districts if the file is missing or invalid.

To preview the procedural districts, open **Menu → Teleport** in a development build. In a production build, enable **District teleport** under **Developer** in Settings first. Press **F3** for frame rate, draw calls, triangles and chunk loading stats.

Map data © OpenStreetMap contributors (ODbL).

---

## Credits and Licence

- Created by **Gitu** ([github.com/gitesh2005](https://github.com/gitesh2005)).
- Colony photos, walk-through video reference, and game design are the author's own work.
- Three.js (`r187`), PeerJS (`1.5.4`), and QRCode.js (`1.0.0`) remain under their respective open-source licences (MIT).
- Optional OpenStreetMap mode: Map data © OpenStreetMap contributors (ODbL).
- Project licence: `<choose a licence>` *(let me know whether you want MIT or another licence).*

### Audio credits

The default engine and synth radio are generated in the browser. Use CC0 or properly licensed samples and music for optional audio assets. Follow any attribution requirements and list the sources here.

| Asset | Creator | Source URL | Licence |
| --- | --- | --- | --- |
| *(Add your optional audio sources here)* | | | |

For local songs, see [music/README.txt](public/music/README.txt). For engine samples, see [sounds/README.txt](public/sounds/README.txt). The radio panel provides on/off and track controls. Press `K` for the next station, `Shift+K` for the previous one, or `M` to mute all audio.
