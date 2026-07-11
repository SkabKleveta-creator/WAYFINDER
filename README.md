# WAYFINDER: Bramble Bell Isle — v0.1 — Portrait Vertical Slice

**Source of truth for this build:** `index.html` + `style.css` + `game.js` in this
folder. This is the founding session — there was no prior WAYFINDER HTML file to
continue from, so this package was built directly from the approved WAYFINDER
design handoff and the Portrait Build Loop spec, scoped to the Portrait
Acceptance Gate only.

No other file, chat, or prior version supersedes this one. The next session
should treat this folder as the baseline and diff against it.

---

## What's in this slice

- Bell Meadow (start area) and a far isle, separated by a chasm
- Portrait-first camera and HUD, with a separate desktop/landscape tuning profile
- Third-person player with camera-relative movement, jump, coyote time, jump buffering
- One broken crossing: three shiftable platforms, each with a hidden required
  state (Solid / Wild / Echo). Wrong state = the player falls through into the
  chasm. Correct combination across all three = a stable path.
- One Resonance Note on the far isle, collected on approach
- Safe-position tracking (last grounded position) and fall recovery (short fade,
  respawn to last safe spot, no penalty beyond the interruption)
- Pause (manual button, plus auto-pause on tab blur / app switch / visibility
  change) with full input clearing
- Left-thumb joystick, right-side Jump / Shift / Pulse buttons, drag-to-look
  camera, camera recenter button
- Desktop keyboard parity: WASD/arrows move, Space jumps, E pulses, Q cycles
  the focused platform's state, 1/2/3 set a state directly, P/Esc pauses
- No landscape lock, no rotation warning — the layout adapts to whatever
  orientation the viewport reports

## Deliberately out of scope for v0.1

Per the build loop's own scope-protection rules, this slice does **not**
include: Windcap Ridge, Forgotten Orchard, the Bramble Bell Tower climb, Lost
Chimes as collectibles (the HUD field is present but static — no chimes are
placed yet), audio, or a completion screen. Adding any of these is the next
session's job, not this one's.

## Design decisions made to fill ordinary implementation blanks

- **State-selection model:** the design doc offers a preferred (Shift button +
  separate 3-state selector), an alternate (three direct-shift buttons), and a
  simplified model (single cycle button). I used the **simplified cycle model**
  for the touch Shift button, per the doc's own permission to do so "if it
  improves reliable portrait play" — one large, unambiguous button beats three
  small adjacent hit targets on a phone. Desktop gets the precision option on
  top: keys 1/2/3 set a state directly once a platform is Pulse-focused.
- **Crossing puzzle shape:** three platforms in a straight line, each requiring
  a different single state (Solid, then Wild, then Echo, in that order). This
  satisfies "uses all three states" and "no long lateral jump" while staying
  simple enough to verify by code review.
- **Three.js is vendored, not CDN-linked.** `vendor/three.min.js` (r128) is
  included directly in this package so the game runs from a plain static file
  host or `file://` with no external network dependency at runtime.

## What was actually verified, and how

- **Static code inspection:** full read-through of `game.js` for logic
  consistency (camera math, ground/platform collision, input clearing paths).
- **Automated checks run in the build environment:** `node --check game.js`
  (syntax validation), a script confirming every `getElementById` call in
  `game.js` has a matching `id` in `index.html`, and a script confirming every
  dynamically-toggled CSS class name exists in `style.css`. All passed.
- **Two real bugs were caught and fixed** during this review before delivery:
  a doubled vertical offset that would have sunk the player model into the
  ground, and a Resonance Note pickup radius that incorrectly factored in
  vertical distance to the floating gem, which would have made the note hard
  to collect while standing right next to its pedestal.
- **Not performed:** no browser rendering pass and no physical device testing
  of any kind. Nothing in this README or in code comments should be read as a
  claim that the game has been seen running. Camera drag direction, exact
  touch-target comfort, and the platform fall-through timing are tuned from
  the spec's stated defaults and are the most likely things to need a
  first-real-run adjustment pass.

## How to launch it

**Fastest path (desktop browser, no server):** open `index.html` directly by
double-clicking it. The vendored `vendor/three.min.js` loads as a local file,
so this works fully offline.

**Recommended path (matches phone testing):** serve the folder over HTTP so
it can be opened from a phone on the same network or pushed to a static host.
From this folder:

```
python3 -m http.server 8080
```

Then open `http://localhost:8080` on desktop, or
`http://<your-computer's-LAN-IP>:8080` on a phone on the same Wi-Fi.

## Deployment (GitHub Pages, matches the current pilot rule)

```
git init
git add .
git commit -m "WAYFINDER v0.1 — portrait vertical slice"
git branch -M main
git remote add origin https://github.com/<your-username>/wayfinder.git
git push -u origin main
```

Then in the repo: **Settings → Pages → Source: main branch → Save.** GitHub
will publish it at `https://<your-username>.github.io/wayfinder/`, which loads
correctly in portrait on a phone with no extra configuration — everything the
page needs, including three.js, ships inside the repo.

## File manifest

```
index.html        entry point, DOM structure, start/pause overlays
style.css          HUD, touch controls, safe-area handling, theme
game.js            all game logic (single file, ~850 lines, commented by section)
vendor/three.min.js   three.js r128, vendored for offline/CDN-free operation
README.md          this file
```

## Suggested next blocker (for the next session)

The build loop's own priority order puts portrait camera/framing and touch
controls ahead of new content. Before starting Windcap Ridge or any other
expansion: run this slice on an actual phone in portrait, confirm the camera
drag direction feels correct, confirm the three action buttons are
comfortably reachable one-handed, and confirm the platform fall-through read
is fair (does the player understand *why* they fell, or does it feel random?).
Those four checks are cheap to run and will tell you whether the "smallest
effective patch" is a tuning pass or a rework, before any new geometry gets
built on top of it.
