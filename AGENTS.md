# Project: Palwal Street Ride (3D browser bike game, Three.js, plain HTML/JS)

Rules for every task:
- Do NOT rewrite the game. Make small changes and test after each step.
- Change only what the task asks for. Do not refactor or rename unrelated code.
- Never edit or reformat the embedded or bundled Three.js library. Do not print huge lines or whole big files.
- Do not break: free roam, 2-player split screen with phone controllers (controller.html), race and chase modes, stunts, drift, rider animation, vehicles, audio and radio, weather, settings, quality presets, autosave, TV mode (PERF_TV, ?tv=1).
- Keep tuning values in config objects at the top and add a FEATURES switch for every new feature.
- Respect QUALITY and TV mode. Reuse geometries and materials. No allocation inside the animation loop.
- No violence, weapons or gore. Never add copyrighted audio. music/ stays in .gitignore.
- Test with a headless browser: no console errors in single-player, 2-player and ?tv=1. Screenshots go in verification/ (git-ignored).
- When a task is done, stop and tell me what changed in a few lines.
