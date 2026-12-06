# Project: Palwal Street Ride (3D browser bike game, Three.js, plain HTML/JS)

Rules for every task:
- Do NOT rewrite the game. Make small changes and test after each step.
- Change only what the task asks for. Do not refactor or rename unrelated code.
- Never edit or reformat the embedded or bundled Three.js library. Do not print huge lines or whole big files.
- Do not break: free roam, phone controllers (controller.html), race and chase modes, stunts, drift, rider animation, vehicles, audio and radio, weather, settings, quality presets, autosave.
- Keep tuning values in config objects at the top and add a FEATURES switch for every new feature.
- Respect QUALITY. Reuse geometries and materials. No allocation inside the animation loop.
- No violence, weapons or gore. Never add copyrighted audio. music/ stays in .gitignore.
- Test with a headless browser: no console errors in single-player, 2-player, and landscape phone emulation. Screenshots go in verification/ (git-ignored).
- When a task is done, stop and tell me what changed in a few lines.

## Glitch reports

- Import reposted or exported glitch JSON into `glitch-reports/` with `npm run glitches -- import "<file>"`. Use `npm run glitches -- list` to find open reports.
- When asked to correct a glitch, use its screenshot, coordinates, and notes to identify the issue. After fixing and verifying it, run `npm run glitches -- resolve <id> "<verified fix>"` for each matching report. Leave ambiguous and unverified reports open.
