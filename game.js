/* =====================================================================
   WAYFINDER: Bramble Bell Isle — v0.1 Portrait Vertical Slice
   Source of truth: this file + index.html + style.css (see README.md)

   Scope (Portrait Acceptance Gate only):
     Bell Meadow, one broken crossing (Solid/Wild/Echo), one Resonance
     Note, portrait-first camera + touch controls, desktop keyboard
     parity, safe-position tracking, fall recovery, pause/input clearing.

   Not implemented in v0.1 (by design, see README "Out of scope"):
     Windcap Ridge, Forgotten Orchard, Bramble Bell Tower climb,
     Lost Chimes collection, audio, completion screen.
   ===================================================================== */

(() => {
  'use strict';

  // ------------------------------------------------------------------
  // DIAGNOSTICS — visible boot signal + fatal error overlay.
  // These exist so a failure is readable on-screen instead of a dead
  // Play button with no clue why. Safe to strip out once the build is
  // confirmed running on a real device/browser.
  // ------------------------------------------------------------------
  const bootBadge = document.createElement('div');
  bootBadge.id = 'js-boot-badge';
  bootBadge.textContent = 'JS running…';
  bootBadge.style.cssText = 'position:fixed;top:6px;left:6px;z-index:999999;background:#000;color:#7CFC9A;font:11px/1 monospace;padding:5px 9px;border-radius:6px;opacity:0.9;pointer-events:none;';
  document.body.appendChild(bootBadge);

  function showFatalOverlay(message) {
    let el = document.getElementById('fatal-error-overlay');
    if (!el) {
      el = document.createElement('div');
      el.id = 'fatal-error-overlay';
      el.style.cssText = 'position:fixed;inset:0;z-index:1000000;background:rgba(8,8,8,0.97);color:#ffb4a8;font:13px/1.55 -apple-system,monospace;padding:22px;overflow:auto;white-space:pre-wrap;';
      document.body.appendChild(el);
    }
    el.textContent = 'WAYFINDER failed to start.\n\n' + message +
      '\n\nScreenshot this whole screen and send it back — this is the exact reason, not a guess.';
    bootBadge.style.background = '#3a0000';
    bootBadge.style.color = '#ff8a7a';
    bootBadge.textContent = 'JS error — see overlay';
  }

  window.addEventListener('error', (e) => {
    showFatalOverlay((e.message || 'Unknown script error') +
      (e.filename ? '\nat ' + e.filename.split('/').pop() + ':' + e.lineno + ':' + e.colno : ''));
  });
  window.addEventListener('unhandledrejection', (e) => {
    const reason = e.reason && e.reason.message ? e.reason.message : String(e.reason);
    showFatalOverlay('Unhandled promise rejection: ' + reason);
  });

  function hasWebGL() {
    try {
      const c = document.createElement('canvas');
      return !!(window.WebGLRenderingContext && (c.getContext('webgl') || c.getContext('experimental-webgl')));
    } catch (e) { return false; }
  }

  if (typeof THREE === 'undefined') {
    showFatalOverlay('THREE is undefined — the three.js script block did not execute or did not load before game.js ran.');
    return;
  }
  if (!hasWebGL()) {
    showFatalOverlay(
      'WebGL is not available in this preview window.\n\n' +
      'This usually means the page is open inside a restricted in-app preview rather than a full browser.\n\n' +
      'Try: tap the ••• menu at the top of this preview and look for "Open in Safari" / "Open in Browser." ' +
      'If that option is not there, download the file and open it from your Files app, or use the ' +
      'python3 -m http.server method in the README and open the localhost link in Safari.'
    );
    return;
  }
  bootBadge.textContent = 'JS + WebGL OK';
  setTimeout(() => { if (bootBadge.parentNode) bootBadge.style.opacity = '0'; }, 4000);

  // ------------------------------------------------------------------
  // CONFIG
  // ------------------------------------------------------------------
  const STATES = { SOLID: 'SOLID', WILD: 'WILD', ECHO: 'ECHO' };
  const STATE_ORDER = [STATES.SOLID, STATES.WILD, STATES.ECHO];

  const CONFIG = {
    moveSpeed: 6.2,
    gravity: 24,
    jumpVelocity: 8.6,
    coyoteTime: 0.15,
    jumpBufferTime: 0.15,
    fallDeathY: -6,        // below this while ungrounded -> recovery triggers
    playerRadius: 0.4,
    pulseRadius: 5.5,
    pulseCooldown: 0.35,
    shiftCooldown: 0.2,
    dragYawSpeed: 0.0042,
    dragPitchSpeed: 0.0032,
    autoRecenterRate: 0.6,   // fraction of drag-yaw offset removed per second while moving
    camFollowLerp: 6.5,
    camLookLerp: 8,
    camera: {
      portrait:  { fov: 64, radius: 7.2, basePitch: 0.60, minPitch: 0.20, maxPitch: 1.15, lookHeight: 2.5, camHeight: 1.1 },
      landscape: { fov: 54, radius: 8.4, basePitch: 0.46, minPitch: 0.12, maxPitch: 1.00, lookHeight: 1.8, camHeight: 1.0 }
    }
  };

  // World regions (rectangles on the XZ plane). Kept axis-aligned and
  // simple on purpose: collision is a set of readable region checks,
  // not a physics engine, which keeps the crossing puzzle debuggable.
  const WORLD = {
    nearGround: { xMin: -10, xMax: 10, zMin: 2.6, zMax: 24 },   // Bell Meadow
    farGround:  { xMin: -10, xMax: 10, zMin: -18, zMax: -2.6 }, // far isle
    chasmZMin: -2.6,
    chasmZMax: 2.6,
    waterY: -3.2,
    playerStart: new THREE.Vector3(0, 1.02, 17),
    noteAnchor: new THREE.Vector3(0, 1.1, -9.5),
    bellTowerAnchor: new THREE.Vector3(6.5, 0, 19)
  };

  const PLATFORM_DEFS = [
    { x: 0, z: 2.0,  correctState: STATES.SOLID, label: 'Near Span' },
    { x: 0, z: -0.1, correctState: STATES.WILD,  label: 'Mid Span' },
    { x: 0, z: -2.2, correctState: STATES.ECHO,  label: 'Far Span' }
  ];

  // ------------------------------------------------------------------
  // DOM REFERENCES
  // ------------------------------------------------------------------
  const dom = {
    startScreen: document.getElementById('start-screen'),
    btnPlay: document.getElementById('btn-play'),
    viewport: document.getElementById('viewport'),
    canvas: document.getElementById('scene'),
    dragLayer: document.getElementById('camera-drag-layer'),
    notesValue: document.getElementById('notes-value'),
    chimesValue: document.getElementById('chimes-value'),
    hudMessage: document.getElementById('hud-message'),
    btnRecenter: document.getElementById('btn-recenter'),
    btnPause: document.getElementById('btn-pause'),
    focusReadout: document.getElementById('focus-readout'),
    focusState: document.getElementById('focus-state'),
    joystickZone: document.getElementById('joystick-zone'),
    joystickKnob: document.getElementById('joystick-knob'),
    btnJump: document.getElementById('btn-jump'),
    btnShift: document.getElementById('btn-shift'),
    btnPulse: document.getElementById('btn-pulse'),
    fallFade: document.getElementById('fall-fade'),
    pauseOverlay: document.getElementById('pause-overlay'),
    btnResume: document.getElementById('btn-resume')
  };

  // ------------------------------------------------------------------
  // GAME STATE
  // ------------------------------------------------------------------
  const game = {
    started: false,
    paused: false,
    falling: false,
    layout: 'portrait', // or 'landscape'
    resonanceCollected: 0,
    resonanceTotal: 1,   // v0.1 slice only places one note; full island = 3
    crossingSolvedAnnounced: false
  };

  const input = {
    move: { x: 0, z: 0 },     // from joystick or keyboard, world-agnostic (-1..1)
    jumpHeld: false,
    jumpPressedEdge: false,
    pulsePressedEdge: false,
    shiftPressedEdge: false,
    dragActive: false,
    dragLastX: 0,
    dragLastY: 0,
    dragYawOffset: 0,
    dragPitchOffset: 0,
    keys: Object.create(null)
  };

  const player = {
    pos: WORLD.playerStart.clone(),
    vel: new THREE.Vector3(0, 0, 0),
    yaw: Math.PI, // facing back toward -Z (into the island) at start
    grounded: false,
    coyoteTimer: 0,
    jumpBufferTimer: 0,
    lastSafe: WORLD.playerStart.clone(),
    pulseTimer: 0,
    shiftTimer: 0
  };

  let focusedPlatform = null;

  // ------------------------------------------------------------------
  // THREE.JS SETUP
  // ------------------------------------------------------------------
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x9fcbdc);
  scene.fog = new THREE.Fog(0x9fcbdc, 22, 62);

  const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 200);

  const renderer = new THREE.WebGLRenderer({ canvas: dom.canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

  const ambient = new THREE.AmbientLight(0xbfd4ff, 0.65);
  scene.add(ambient);
  const sun = new THREE.DirectionalLight(0xfff1d0, 0.95);
  sun.position.set(8, 16, 10);
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0x9fc2ff, 0.25);
  fill.position.set(-10, 6, -8);
  scene.add(fill);

  // ---- Environment builders --------------------------------------

  function makeGround(region, color) {
    const w = region.xMax - region.xMin;
    const d = region.zMax - region.zMin;
    const geo = new THREE.BoxGeometry(w, 1, d);
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.95, metalness: 0 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(region.xMin + w / 2, -0.5, region.zMin + d / 2);
    scene.add(mesh);
    return mesh;
  }

  function makeWater() {
    const geo = new THREE.PlaneGeometry(24, WORLD.chasmZMax - WORLD.chasmZMin + 6, 1, 1);
    const mat = new THREE.MeshStandardMaterial({ color: 0x2c6f8f, roughness: 0.3, metalness: 0.1, transparent: true, opacity: 0.88 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(0, WORLD.waterY, (WORLD.chasmZMin + WORLD.chasmZMax) / 2);
    scene.add(mesh);
    return mesh;
  }

  function makeTree(x, z, scale = 1) {
    const group = new THREE.Group();
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14 * scale, 0.2 * scale, 1.4 * scale, 6),
      new THREE.MeshStandardMaterial({ color: 0x5b3a24, roughness: 1 })
    );
    trunk.position.y = 0.7 * scale;
    group.add(trunk);
    const leafColors = [0x4a7d3c, 0x5c9448, 0x3f6f34];
    for (let i = 0; i < 3; i++) {
      const leaf = new THREE.Mesh(
        new THREE.ConeGeometry(0.9 * scale - i * 0.18 * scale, 1.1 * scale, 7),
        new THREE.MeshStandardMaterial({ color: leafColors[i], roughness: 0.9 })
      );
      leaf.position.y = 1.5 * scale + i * 0.62 * scale;
      group.add(leaf);
    }
    group.position.set(x, 0, z);
    scene.add(group);
    return group;
  }

  function makeRock(x, z, scale = 1) {
    const rock = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.5 * scale, 0),
      new THREE.MeshStandardMaterial({ color: 0x7c7566, roughness: 1, flatShading: true })
    );
    rock.position.set(x, 0.28 * scale, z);
    rock.rotation.set(Math.random(), Math.random(), Math.random());
    scene.add(rock);
    return rock;
  }

  function makeBellTower() {
    const group = new THREE.Group();
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(1.3, 1.6, 1.2, 10),
      new THREE.MeshStandardMaterial({ color: 0x8d7a63, roughness: 0.95 })
    );
    base.position.y = 0.6;
    group.add(base);
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.9, 1.1, 6.5, 10),
      new THREE.MeshStandardMaterial({ color: 0xa38f73, roughness: 0.9 })
    );
    shaft.position.y = 0.6 + 6.5 / 2;
    group.add(shaft);
    const bell = new THREE.Mesh(
      new THREE.ConeGeometry(0.75, 1.1, 12, 1, true),
      new THREE.MeshStandardMaterial({ color: 0xc68a3e, metalness: 0.4, roughness: 0.4 })
    );
    bell.position.y = 0.6 + 6.5 + 0.7;
    bell.rotation.x = Math.PI;
    group.add(bell);
    group.position.copy(WORLD.bellTowerAnchor);
    scene.add(group);
    return group;
  }

  function makePlayer() {
    const group = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.36, 0.9, 10),
      new THREE.MeshStandardMaterial({ color: 0xe7ab5b, roughness: 0.6 })
    );
    body.position.y = 0.55;
    group.add(body);
    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.28, 12, 10),
      new THREE.MeshStandardMaterial({ color: 0xf3ead9, roughness: 0.5 })
    );
    head.position.y = 1.12;
    group.add(head);
    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.1, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0x9fb9e8 })
    );
    core.position.y = 0.6;
    core.position.z = 0.3;
    group.add(core);
    const visor = new THREE.Mesh(
      new THREE.ConeGeometry(0.12, 0.3, 6),
      new THREE.MeshStandardMaterial({ color: 0xc68a3e })
    );
    visor.position.set(0, 1.12, 0.26);
    visor.rotation.x = Math.PI / 2.2;
    group.add(visor);
    scene.add(group);
    return group;
  }

  function makeNote() {
    const group = new THREE.Group();
    const gem = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.32, 0),
      new THREE.MeshStandardMaterial({ color: 0xffd98a, emissive: 0x8a5a12, emissiveIntensity: 0.6, roughness: 0.25, metalness: 0.3 })
    );
    group.add(gem);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.55, 0.03, 8, 24),
      new THREE.MeshBasicMaterial({ color: 0xffe3a8, transparent: true, opacity: 0.7 })
    );
    ring.rotation.x = Math.PI / 2;
    group.add(ring);
    const pedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(0.4, 0.5, 0.7, 8),
      new THREE.MeshStandardMaterial({ color: 0x8d7a63, roughness: 0.9 })
    );
    pedestal.position.y = -0.65;
    group.add(pedestal);
    group.position.copy(WORLD.noteAnchor);
    scene.add(group);
    return { group, gem, ring, collected: false };
  }

  // ---- Platform (shiftable crossing piece) --------------------------

  function platformVisual(state) {
    const g = new THREE.Group();
    if (state === STATES.SOLID) {
      const disc = new THREE.Mesh(
        new THREE.CylinderGeometry(1.05, 1.15, 0.35, 10),
        new THREE.MeshStandardMaterial({ color: 0x9c9284, roughness: 0.9 })
      );
      disc.position.y = -0.17;
      g.add(disc);
    } else if (state === STATES.WILD) {
      const disc = new THREE.Mesh(
        new THREE.CylinderGeometry(1.05, 1.1, 0.28, 9),
        new THREE.MeshStandardMaterial({ color: 0x5c9448, roughness: 1 })
      );
      disc.position.y = -0.17;
      g.add(disc);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const leaf = new THREE.Mesh(
          new THREE.ConeGeometry(0.14, 0.32, 5),
          new THREE.MeshStandardMaterial({ color: 0x6fae4a, roughness: 0.9 })
        );
        leaf.position.set(Math.cos(a) * 0.95, 0.02, Math.sin(a) * 0.95);
        leaf.rotation.z = Math.cos(a) * 0.5;
        leaf.rotation.x = Math.sin(a) * 0.5;
        g.add(leaf);
      }
    } else { // ECHO
      const disc = new THREE.Mesh(
        new THREE.CylinderGeometry(1.05, 1.1, 0.22, 10),
        new THREE.MeshBasicMaterial({ color: 0x9fb9e8, transparent: true, opacity: 0.45 })
      );
      disc.position.y = -0.17;
      g.add(disc);
      const wire = new THREE.Mesh(
        new THREE.CylinderGeometry(1.07, 1.12, 0.24, 10, 1, true),
        new THREE.MeshBasicMaterial({ color: 0xd7e6ff, wireframe: true, transparent: true, opacity: 0.7 })
      );
      wire.position.y = -0.17;
      g.add(wire);
    }
    return g;
  }

  function makePlatform(def) {
    const anchor = new THREE.Group();
    anchor.position.set(def.x, 0, def.z);
    scene.add(anchor);
    const visual = platformVisual(def.correctState === STATES.SOLID ? STATES.SOLID : STATES.SOLID);
    // start every platform in SOLID visual state but require the
    // player to discover the correct per-slot state — see README.
    anchor.add(visual);
    const focusRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.25, 0.035, 8, 28),
      new THREE.MeshBasicMaterial({ color: 0xffe3a8, transparent: true, opacity: 0 })
    );
    focusRing.rotation.x = Math.PI / 2;
    focusRing.position.y = -0.02;
    anchor.add(focusRing);

    return {
      def,
      anchor,
      visual,
      focusRing,
      currentState: STATES.SOLID,
      radius: 1.15,
      setState(newState) {
        anchor.remove(this.visual);
        this.visual = platformVisual(newState);
        anchor.add(this.visual);
        this.currentState = newState;
      },
      isCorrect() { return this.currentState === this.def.correctState; },
      isPlayerOver(x, z) {
        const dx = x - this.anchor.position.x;
        const dz = z - this.anchor.position.z;
        return Math.sqrt(dx * dx + dz * dz) <= this.radius;
      }
    };
  }

  // ---- Build the world ----------------------------------------------

  const nearGroundMesh = makeGround(WORLD.nearGround, 0x4f7a4a);
  const farGroundMesh = makeGround(WORLD.farGround, 0x466f43);
  const waterMesh = makeWater();
  const bellTower = makeBellTower();
  const playerMesh = makePlayer();
  const note = makeNote();

  const platforms = PLATFORM_DEFS.map(makePlatform);

  // Scatter decoration, kept clear of the crossing lane and note pedestal.
  const decorSpots = [
    [-6, 20, 1.1], [7, 22, 0.9], [-8, 8, 0.8], [8.5, 6, 1.0],
    [-7, -6, 1.0], [6.5, -8, 0.85], [-5, -14, 1.1], [4, -15, 0.95]
  ];
  decorSpots.forEach(([x, z, s], i) => {
    if (i % 2 === 0) makeTree(x, z, s); else makeRock(x, z, s);
  });
  makeRock(-3.5, 12, 0.6);
  makeRock(3.8, -12, 0.7);

  const occluders = [nearGroundMesh, farGroundMesh, bellTower];

  // ------------------------------------------------------------------
  // HUD helpers
  // ------------------------------------------------------------------
  let messageTimer = null;
  function showMessage(text, holdMs = 3200) {
    dom.hudMessage.textContent = text;
    dom.hudMessage.classList.add('visible');
    if (messageTimer) clearTimeout(messageTimer);
    messageTimer = setTimeout(() => dom.hudMessage.classList.remove('visible'), holdMs);
  }

  function updateNotesHud() {
    dom.notesValue.textContent = `${game.resonanceCollected}/${game.resonanceTotal}`;
  }

  function updateFocusHud() {
    if (!focusedPlatform) {
      dom.focusReadout.classList.add('hidden');
      return;
    }
    dom.focusReadout.classList.remove('hidden');
    dom.focusState.textContent = focusedPlatform.currentState;
    dom.focusState.className = 'focus-state state-' + focusedPlatform.currentState.toLowerCase();
  }

  // ------------------------------------------------------------------
  // INPUT: keyboard
  // ------------------------------------------------------------------
  window.addEventListener('keydown', (e) => {
    if (!game.started) return;
    const k = e.key.toLowerCase();
    if (!input.keys[k]) {
      if (k === ' ' || k === 'spacebar') input.jumpPressedEdge = true;
      if (k === 'e') input.pulsePressedEdge = true;
      if (k === 'q') input.shiftPressedEdge = true;
      if (k === '1') requestDirectState(STATES.SOLID);
      if (k === '2') requestDirectState(STATES.WILD);
      if (k === '3') requestDirectState(STATES.ECHO);
      if (k === 'p' || k === 'escape') togglePause();
    }
    input.keys[k] = true;
  });
  window.addEventListener('keyup', (e) => { input.keys[e.key.toLowerCase()] = false; });

  function requestDirectState(state) {
    if (focusedPlatform && !game.paused && player.shiftTimer <= 0) {
      focusedPlatform.setState(state);
      player.shiftTimer = CONFIG.shiftCooldown;
      updateFocusHud();
    }
  }

  function readKeyboardMove() {
    let x = 0, z = 0;
    if (input.keys['w'] || input.keys['arrowup']) z -= 1;
    if (input.keys['s'] || input.keys['arrowdown']) z += 1;
    if (input.keys['a'] || input.keys['arrowleft']) x -= 1;
    if (input.keys['d'] || input.keys['arrowright']) x += 1;
    return { x, z };
  }

  // ------------------------------------------------------------------
  // INPUT: joystick (pointer events cover touch + mouse + pen)
  // ------------------------------------------------------------------
  const joystick = { active: false, pointerId: null, cx: 0, cy: 0, radius: 55 };

  function joystickReset() {
    joystick.active = false;
    joystick.pointerId = null;
    input.move.x = 0;
    input.move.z = 0;
    dom.joystickKnob.style.transform = 'translate(0px, 0px)';
  }

  dom.joystickZone.addEventListener('pointerdown', (e) => {
    if (game.paused) return;
    e.stopPropagation();
    joystick.active = true;
    joystick.pointerId = e.pointerId;
    const rect = dom.joystickZone.getBoundingClientRect();
    joystick.cx = rect.left + rect.width / 2;
    joystick.cy = rect.top + rect.height / 2;
    dom.joystickZone.setPointerCapture(e.pointerId);
    updateJoystick(e);
  });
  dom.joystickZone.addEventListener('pointermove', (e) => {
    if (!joystick.active || e.pointerId !== joystick.pointerId) return;
    e.stopPropagation();
    updateJoystick(e);
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((evt) => {
    dom.joystickZone.addEventListener(evt, (e) => {
      if (joystick.pointerId !== null && e.pointerId !== joystick.pointerId) return;
      e.stopPropagation();
      joystickReset();
    });
  });

  function updateJoystick(e) {
    let dx = e.clientX - joystick.cx;
    let dy = e.clientY - joystick.cy;
    const len = Math.sqrt(dx * dx + dy * dy);
    if (len > joystick.radius) { dx = (dx / len) * joystick.radius; dy = (dy / len) * joystick.radius; }
    dom.joystickKnob.style.transform = `translate(${dx}px, ${dy}px)`;
    input.move.x = dx / joystick.radius;
    input.move.z = dy / joystick.radius;
  }

  // ------------------------------------------------------------------
  // INPUT: action buttons
  // ------------------------------------------------------------------
  function bindPress(el, onDown) {
    el.addEventListener('pointerdown', (e) => {
      if (game.paused) return;
      e.stopPropagation();
      onDown();
    });
    // Prevent camera-drag layer from also receiving these events.
    el.addEventListener('pointerup', (e) => e.stopPropagation());
  }
  bindPress(dom.btnJump, () => { input.jumpPressedEdge = true; });
  bindPress(dom.btnPulse, () => { input.pulsePressedEdge = true; });
  bindPress(dom.btnShift, () => { input.shiftPressedEdge = true; });
  bindPress(dom.btnRecenter, () => { input.dragYawOffset = 0; input.dragPitchOffset = 0; });
  bindPress(dom.btnPause, () => togglePause());
  dom.btnResume.addEventListener('click', () => togglePause(false));

  // ------------------------------------------------------------------
  // INPUT: camera drag (unified pointer events on the drag layer,
  // which sits above the canvas but below HUD/controls; controls stop
  // propagation so they never also trigger a drag)
  // ------------------------------------------------------------------
  dom.dragLayer.addEventListener('pointerdown', (e) => {
    if (game.paused) return;
    input.dragActive = true;
    input.dragLastX = e.clientX;
    input.dragLastY = e.clientY;
    dom.dragLayer.setPointerCapture(e.pointerId);
  });
  dom.dragLayer.addEventListener('pointermove', (e) => {
    if (!input.dragActive) return;
    const dx = e.clientX - input.dragLastX;
    const dy = e.clientY - input.dragLastY;
    input.dragLastX = e.clientX;
    input.dragLastY = e.clientY;
    input.dragYawOffset -= dx * CONFIG.dragYawSpeed;
    input.dragPitchOffset += dy * CONFIG.dragPitchSpeed;
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((evt) => {
    dom.dragLayer.addEventListener(evt, () => { input.dragActive = false; });
  });

  // ------------------------------------------------------------------
  // Global input clearing (blur, tab hide, app switch, pause)
  // ------------------------------------------------------------------
  function clearAllHeldInputs() {
    joystickReset();
    input.dragActive = false;
    input.jumpHeld = false;
    input.jumpPressedEdge = false;
    input.pulsePressedEdge = false;
    input.shiftPressedEdge = false;
    input.keys = Object.create(null);
  }
  window.addEventListener('blur', () => { clearAllHeldInputs(); if (game.started) togglePause(true); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { clearAllHeldInputs(); if (game.started) togglePause(true); }
  });

  function togglePause(forceState) {
    const next = typeof forceState === 'boolean' ? forceState : !game.paused;
    game.paused = next;
    dom.pauseOverlay.classList.toggle('hidden', !next);
    if (next) clearAllHeldInputs();
  }

  // ------------------------------------------------------------------
  // Resize / orientation handling (no rotation lock, no warning)
  // ------------------------------------------------------------------
  function currentCamProfile() {
    return game.layout === 'portrait' ? CONFIG.camera.portrait : CONFIG.camera.landscape;
  }

  function handleResize() {
    const w = window.innerWidth, h = window.innerHeight;
    game.layout = h >= w ? 'portrait' : 'landscape';
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.fov = currentCamProfile().fov;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', handleResize);
  window.addEventListener('orientationchange', () => setTimeout(handleResize, 60));
  handleResize();

  // ------------------------------------------------------------------
  // Collision / world queries
  // ------------------------------------------------------------------
  function inRegion(region, x, z) {
    return x >= region.xMin && x <= region.xMax && z >= region.zMin && z <= region.zMax;
  }

  function groundHeightAt(x, z) {
    if (inRegion(WORLD.nearGround, x, z)) return 0;
    if (inRegion(WORLD.farGround, x, z)) return 0;
    for (const p of platforms) {
      if (p.isCorrect() && p.isPlayerOver(x, z)) return 0;
    }
    return null; // no ground here -> chasm / void
  }

  function nearestUnfocusedOrAnyPlatformWithin(x, z, radius) {
    let best = null, bestDist = Infinity;
    for (const p of platforms) {
      const dx = x - p.anchor.position.x, dz = z - p.anchor.position.z;
      const d = Math.sqrt(dx * dx + dz * dz);
      if (d <= radius && d < bestDist) { best = p; bestDist = d; }
    }
    return best;
  }

  // ------------------------------------------------------------------
  // Pulse + Shift actions
  // ------------------------------------------------------------------
  function doPulse() {
    if (player.pulseTimer > 0) return;
    player.pulseTimer = CONFIG.pulseCooldown;
    const target = nearestUnfocusedOrAnyPlatformWithin(player.pos.x, player.pos.z, CONFIG.pulseRadius);
    platforms.forEach((p) => { p.focusRing.material.opacity = 0; });
    if (target) {
      focusedPlatform = target;
      focusedPlatform.focusRing.material.opacity = 0.9;
      updateFocusHud();
      showMessage(`${target.def.label} focused — shift its state to test the crossing.`);
    } else {
      focusedPlatform = null;
      updateFocusHud();
      showMessage('Nothing within pulse range.');
    }
  }

  function doShift() {
    if (!focusedPlatform || player.shiftTimer > 0) return;
    player.shiftTimer = CONFIG.shiftCooldown;
    const idx = STATE_ORDER.indexOf(focusedPlatform.currentState);
    const next = STATE_ORDER[(idx + 1) % STATE_ORDER.length];
    focusedPlatform.setState(next);
    updateFocusHud();
  }

  function checkCrossingSolved() {
    if (game.crossingSolvedAnnounced) return;
    if (platforms.every((p) => p.isCorrect())) {
      game.crossingSolvedAnnounced = true;
      showMessage('The crossing holds. The far isle is open.', 3600);
    }
  }

  // ------------------------------------------------------------------
  // Fall recovery
  // ------------------------------------------------------------------
  function triggerFallRecovery() {
    if (game.falling) return;
    game.falling = true;
    clearAllHeldInputs();
    dom.fallFade.classList.add('active');
    setTimeout(() => {
      player.pos.copy(player.lastSafe);
      player.vel.set(0, 0, 0);
      player.grounded = true;
      dom.fallFade.classList.remove('active');
      game.falling = false;
      showMessage('You find your footing again.', 2000);
    }, 520);
  }

  // ------------------------------------------------------------------
  // Note collection
  // ------------------------------------------------------------------
  function checkNoteCollection(dt) {
    if (note.collected) {
      note.group.rotation.y += dt * 0.6;
      return;
    }
    note.group.rotation.y += dt * 1.4;
    note.gem.position.y = 0.15 + Math.sin(performance.now() / 480) * 0.08;
    const dx = player.pos.x - note.group.position.x;
    const dz = player.pos.z - note.group.position.z;
    if (Math.sqrt(dx * dx + dz * dz) < 1.3) {
      note.collected = true;
      note.group.visible = false;
      game.resonanceCollected += 1;
      updateNotesHud();
      showMessage('Resonance Note recovered. Bell Meadow is waiting for your return.', 4200);
    }
  }

  // ------------------------------------------------------------------
  // Camera
  // ------------------------------------------------------------------
  function updateCamera(dt) {
    const profile = currentCamProfile();

    // Auto-recenter the manual yaw offset while the player is moving,
    // so drag is a temporary correction rather than a permanent detune.
    const moving = Math.abs(input.move.x) > 0.05 || Math.abs(input.move.z) > 0.05;
    if (moving && !input.dragActive) {
      input.dragYawOffset *= Math.max(0, 1 - CONFIG.autoRecenterRate * dt);
    }
    input.dragPitchOffset = Math.max(
      profile.minPitch - profile.basePitch,
      Math.min(profile.maxPitch - profile.basePitch, input.dragPitchOffset)
    );

    const theta = player.yaw + Math.PI + input.dragYawOffset;
    const pitch = profile.basePitch + input.dragPitchOffset;

    const desired = new THREE.Vector3(
      player.pos.x + Math.sin(theta) * Math.cos(pitch) * profile.radius,
      player.pos.y + profile.camHeight + Math.sin(pitch) * profile.radius,
      player.pos.z + Math.cos(theta) * Math.cos(pitch) * profile.radius
    );

    // Obstruction avoidance: pull the camera toward the player if
    // terrain sits between the look point and the desired position.
    const lookPoint = new THREE.Vector3(player.pos.x, player.pos.y + profile.lookHeight, player.pos.z);
    const rayDir = desired.clone().sub(lookPoint);
    const fullDist = rayDir.length();
    rayDir.normalize();
    const ray = new THREE.Raycaster(lookPoint, rayDir, 0, fullDist);
    const hits = ray.intersectObjects(occluders, false);
    let finalPos = desired;
    if (hits.length > 0 && hits[0].distance < fullDist - 0.4) {
      finalPos = lookPoint.clone().add(rayDir.multiplyScalar(Math.max(1.2, hits[0].distance - 0.3)));
    }

    const lerpAmt = 1 - Math.exp(-CONFIG.camFollowLerp * dt);
    camera.position.lerp(finalPos, lerpAmt);
    const lookLerp = 1 - Math.exp(-CONFIG.camLookLerp * dt);
    const currentLook = camera.userData.look || lookPoint.clone();
    currentLook.lerp(lookPoint, lookLerp);
    camera.userData.look = currentLook;
    camera.lookAt(currentLook);
  }

  // ------------------------------------------------------------------
  // Player update
  // ------------------------------------------------------------------
  function updatePlayer(dt) {
    const kb = readKeyboardMove();
    const mv = { x: input.move.x || kb.x, z: input.move.z || kb.z };
    const len = Math.sqrt(mv.x * mv.x + mv.z * mv.z);
    if (len > 1) { mv.x /= len; mv.z /= len; }

    // Convert input space to world space relative to camera yaw so
    // "up" on the stick / W always means "away from the camera".
    const theta = player.yaw + Math.PI + input.dragYawOffset;
    const forward = new THREE.Vector3(-Math.sin(theta), 0, -Math.cos(theta));
    const right = new THREE.Vector3(forward.z, 0, -forward.x);

    const wish = new THREE.Vector3()
      .addScaledVector(forward, -mv.z)
      .addScaledVector(right, mv.x);

    if (wish.lengthSq() > 0.0001) {
      wish.normalize();
      player.pos.x += wish.x * CONFIG.moveSpeed * dt;
      player.pos.z += wish.z * CONFIG.moveSpeed * dt;
      player.yaw = Math.atan2(wish.x, wish.z);
    }

    // Timers
    player.pulseTimer = Math.max(0, player.pulseTimer - dt);
    player.shiftTimer = Math.max(0, player.shiftTimer - dt);
    player.coyoteTimer = Math.max(0, player.coyoteTimer - dt);
    player.jumpBufferTimer = Math.max(0, player.jumpBufferTimer - dt);
    if (input.jumpPressedEdge) { player.jumpBufferTimer = CONFIG.jumpBufferTime; input.jumpPressedEdge = false; }
    if (input.pulsePressedEdge) { doPulse(); input.pulsePressedEdge = false; }
    if (input.shiftPressedEdge) { doShift(); input.shiftPressedEdge = false; }

    // Gravity + vertical integration
    player.vel.y -= CONFIG.gravity * dt;
    player.pos.y += player.vel.y * dt;

    const ground = groundHeightAt(player.pos.x, player.pos.z);
    if (ground !== null && player.pos.y <= ground + 0.001) {
      player.pos.y = ground;
      player.vel.y = 0;
      player.grounded = true;
      player.coyoteTimer = CONFIG.coyoteTime;
      player.lastSafe.copy(player.pos);
    } else {
      player.grounded = false;
    }

    if (player.jumpBufferTimer > 0 && (player.grounded || player.coyoteTimer > 0)) {
      player.vel.y = CONFIG.jumpVelocity;
      player.grounded = false;
      player.jumpBufferTimer = 0;
      player.coyoteTimer = 0;
    }

    if (!player.grounded && ground === null && player.pos.y < CONFIG.fallDeathY) {
      triggerFallRecovery();
    }

    playerMesh.position.copy(player.pos); // player.pos is the feet/collider anchor
    playerMesh.rotation.y = player.yaw;

    checkCrossingSolved();
  }

  // ------------------------------------------------------------------
  // Main loop
  // ------------------------------------------------------------------
  let lastTime = performance.now();
  function tick(now) {
    requestAnimationFrame(tick);
    let dt = (now - lastTime) / 1000;
    lastTime = now;
    dt = Math.min(dt, 1 / 20); // clamp to avoid huge steps after a stall

    if (game.started && !game.paused && !game.falling) {
      updatePlayer(dt);
      checkNoteCollection(dt);
    }
    if (game.started) updateCamera(game.paused ? 0.0001 : dt);

    renderer.render(scene, camera);
  }

  // ------------------------------------------------------------------
  // Boot
  // ------------------------------------------------------------------
  function startGame() {
    dom.startScreen.hidden = true;
    dom.viewport.hidden = false;
    handleResize();
    updateNotesHud();
    dom.chimesValue.textContent = `0/10`;
    game.started = true;
    showMessage('Drag to look. Reach the crossing and Pulse to focus it.', 4200);
    requestAnimationFrame(tick);
  }

  dom.btnPlay.addEventListener('click', startGame, { once: true });

  // Prevent iOS/Android gesture scrolling & pinch-zoom from leaking
  // through during play; the whole page is the game, nothing to scroll.
  document.addEventListener('touchmove', (e) => { if (game.started) e.preventDefault(); }, { passive: false });
  document.addEventListener('gesturestart', (e) => e.preventDefault());
})();
