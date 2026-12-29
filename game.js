/* ============================================================================
   Geyser Carillon — Main Game Architecture & Geothermal Horror Basin Scenery
   Sets up the HTML5 canvas, DPR-aware logical dimensions, input handling,
   state machine, audio hook, fixed-timestep loop, multi-layer parallax
   geothermal basin, ground surfaces/platforms, and horror atmosphere.
   ============================================================================ */

(() => {
  "use strict";

  // ---------------------------------------------------------------------------
  // 1. Configuration & Constants
  // ---------------------------------------------------------------------------

  const CONFIG = Object.freeze({
    // Logical coordinate space (all simulation & drawing use 1280 x 720)
    WIDTH: 1280,
    HEIGHT: 720,
    MAX_DPR: 2,
    MAX_DT: 0.05,
    FIXED_STEP: 1 / 60,
    MAX_SUBSTEPS: 5,
    GEYSER_COUNT: 5,
    HORIZON_Y: 468,
    WATER_LEVEL_Y: 576,
    PARALLAX_RANGE_X: 28,
    PARALLAX_RANGE_Y: 8,
  });

  const GAME_STATE = Object.freeze({
    MENU: "MENU",
    PLAYING: "PLAYING",
    PAUSED: "PAUSED",
    GAME_OVER: "GAME_OVER",
  });

  const PALETTE = Object.freeze({
    // Oppressive sulfur-ash nocturnal sky
    skyTop: "#040709",
    skyUpper: "#0a1114",
    skyMid: "#131f21",
    skyHorizon: "#232e26",
    moonCore: "#d7d8c2",
    moonHaze: "rgba(182, 184, 128, 0.18)",

    // Layered terrain silhouettes
    calderaFar: "#0b1316",
    calderaMid: "#0d1617",
    terraceMid: "#121b1b",
    terraceRim: "#353e31",
    groundDeep: "#070b0b",
    groundMid: "#121918",
    groundEdge: "#444c3c",
    basaltTop: "#2b332d",
    basaltDark: "#0b1010",
    sulfurGlow: "#b49e46",
    sulfurBright: "#e3c96e",

    // Boiling anoxic pool
    waterTop: "#132924",
    waterMid: "#0b1918",
    waterDeep: "#030808",
    waterScum: "rgba(132, 146, 86, 0.28)",

    // Weathered brass & verdigris carillon metal
    brassHighlight: "#c7a362",
    brassMid: "#826232",
    brassDark: "#2d2113",
    verdigris: "#3d5e54",
    ironDark: "#191e1f",
    ironMid: "#2c3436",
    ironRust: "#523522",

    // Foreground silhouette & debug
    foregroundDark: "#030506",
    hudDebugBg: "rgba(5, 9, 10, 0.78)",
    hudDebugText: "#c2d8c7",
  });

  // Deterministic pseudo-random generator for repeatable scenery details
  function createRng(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  // ---------------------------------------------------------------------------
  // 2. DOM References
  // ---------------------------------------------------------------------------

  const dom = {
    stage: document.getElementById("stage"),
    canvas: document.getElementById("gameCanvas"),
    hud: document.getElementById("hud"),
    scoreValue: document.getElementById("scoreValue"),
    statusBadge: document.getElementById("statusBadge"),
    menuOverlay: document.getElementById("menuOverlay"),
    pauseOverlay: document.getElementById("pauseOverlay"),
    gameOverOverlay: document.getElementById("gameOverOverlay"),
    finalScore: document.getElementById("finalScore"),
    startBtn: document.getElementById("startBtn"),
    pauseBtn: document.getElementById("pauseBtn"),
    muteBtn: document.getElementById("muteBtn"),
    resumeBtn: document.getElementById("resumeBtn"),
    restartBtn: document.getElementById("restartBtn"),
    menuBtn: document.getElementById("menuBtn"),
    playAgainBtn: document.getElementById("playAgainBtn"),
    gameOverMenuBtn: document.getElementById("gameOverMenuBtn"),
  };

  const ctx = dom.canvas.getContext("2d", { alpha: false });
  if (!ctx) {
    throw new Error("Unable to initialize 2D rendering context.");
  }

  // ---------------------------------------------------------------------------
  // 3. Canvas Dimensions, DPR Scaling & Offscreen Grain Texture
  // ---------------------------------------------------------------------------

  const viewport = {
    logicalWidth: CONFIG.WIDTH,
    logicalHeight: CONFIG.HEIGHT,
    dpr: 1,
    displayWidth: CONFIG.WIDTH,
    displayHeight: CONFIG.HEIGHT,
  };

  // Pre-rendered subtle horror film grain tile (avoids per-frame pixel work)
  const grainCanvas = document.createElement("canvas");
  grainCanvas.width = 160;
  grainCanvas.height = 160;
  const grainCtx = grainCanvas.getContext("2d");
  if (grainCtx) {
    const img = grainCtx.createImageData(grainCanvas.width, grainCanvas.height);
    const rng = createRng(90421);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = 100 + Math.floor(rng() * 140);
      img.data[i] = v;
      img.data[i + 1] = v;
      img.data[i + 2] = Math.max(0, v - 14);
      img.data[i + 3] = rng() > 0.62 ? 12 : 0;
    }
    grainCtx.putImageData(img, 0, 0);
  }
  const grainPattern = grainCtx ? ctx.createPattern(grainCanvas, "repeat") : null;

  function configureCanvas() {
    const rect = dom.stage.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, CONFIG.MAX_DPR);

    viewport.dpr = dpr;
    viewport.displayWidth = Math.max(1, Math.round(rect.width));
    viewport.displayHeight = Math.max(1, Math.round(rect.height));

    const pixelWidth = Math.round(CONFIG.WIDTH * dpr);
    const pixelHeight = Math.round(CONFIG.HEIGHT * dpr);

    if (dom.canvas.width !== pixelWidth || dom.canvas.height !== pixelHeight) {
      dom.canvas.width = pixelWidth;
      dom.canvas.height = pixelHeight;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function clientToLogical(clientX, clientY) {
    const rect = dom.canvas.getBoundingClientRect();
    const scaleX = CONFIG.WIDTH / Math.max(1, rect.width);
    const scaleY = CONFIG.HEIGHT / Math.max(1, rect.height);
    return {
      x: (clientX - rect.left) * scaleX,
      y: (clientY - rect.top) * scaleY,
    };
  }

  // ---------------------------------------------------------------------------
  // 4. Input Manager
  // ---------------------------------------------------------------------------

  const input = {
    keys: new Set(),
    pointer: {
      x: CONFIG.WIDTH * 0.5,
      y: CONFIG.HEIGHT * 0.5,
      down: false,
      inside: false,
    },
    isDown(code) {
      return this.keys.has(code);
    },
    clear() {
      this.keys.clear();
      this.pointer.down = false;
    },
  };

  function handleKeyDown(event) {
    const { code } = event;

    if (
      code === "ArrowUp" ||
      code === "ArrowDown" ||
      code === "ArrowLeft" ||
      code === "ArrowRight" ||
      code === "Space"
    ) {
      event.preventDefault();
    }

    if (event.repeat) {
      input.keys.add(code);
      return;
    }

    input.keys.add(code);

    if (code === "KeyM") {
      toggleMute();
      return;
    }

    if (code === "KeyD") {
      game.debug = !game.debug;
      return;
    }

    if (game.state === GAME_STATE.MENU) {
      if (code === "Space" || code === "Enter") {
        startGame();
      }
      return;
    }

    if (game.state === GAME_STATE.PLAYING) {
      if (code === "KeyP" || code === "Escape") {
        setState(GAME_STATE.PAUSED);
      }
      return;
    }

    if (game.state === GAME_STATE.PAUSED) {
      if (code === "KeyP" || code === "Escape" || code === "Space") {
        setState(GAME_STATE.PLAYING);
      } else if (code === "KeyR") {
        startGame();
      }
      return;
    }

    if (game.state === GAME_STATE.GAME_OVER) {
      if (code === "Space" || code === "Enter" || code === "KeyR") {
        startGame();
      }
    }
  }

  function handleKeyUp(event) {
    input.keys.delete(event.code);
  }

  function handlePointerMove(event) {
    const pos = clientToLogical(event.clientX, event.clientY);
    input.pointer.x = pos.x;
    input.pointer.y = pos.y;
    input.pointer.inside = true;
  }

  function handlePointerDown(event) {
    const pos = clientToLogical(event.clientX, event.clientY);
    input.pointer.x = pos.x;
    input.pointer.y = pos.y;
    input.pointer.down = true;
    input.pointer.inside = true;
    audio.unlock();
  }

  function handlePointerUp() {
    input.pointer.down = false;
  }

  function handlePointerLeave() {
    input.pointer.inside = false;
    input.pointer.down = false;
  }

  // ---------------------------------------------------------------------------
  // 5. Audio Manager (ready for Web Audio carillon synthesis)
  // ---------------------------------------------------------------------------

  const audio = {
    context: null,
    muted: false,
    unlock() {
      if (this.context) {
        if (this.context.state === "suspended") {
          this.context.resume().catch(() => {});
        }
        return;
      }
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.context = new AudioCtx();
      }
    },
    setMuted(muted) {
      this.muted = muted;
      dom.muteBtn.textContent = muted ? "Muted" : "Sound On";
      dom.muteBtn.setAttribute("aria-pressed", String(muted));
    },
  };

  function toggleMute() {
    audio.unlock();
    audio.setMuted(!audio.muted);
  }

  // ---------------------------------------------------------------------------
  // 6. Main Game State, Parallax Camera & Basin World Entities
  // ---------------------------------------------------------------------------

  const game = {
    state: GAME_STATE.MENU,
    score: 0,
    elapsed: 0,
    simTime: 0,
    debug: false,
    fps: 0,
    frameCount: 0,
    fpsTimer: 0,
    camera: {
      x: 0,
      y: 0,
      targetX: 0,
      targetY: 0,
    },
    atmosphere: {
      lightningFlash: 0,
      lightningCooldown: 7.5,
      thunderPulse: 0,
    },
    entities: {
      stars: [],
      calderaFarPoints: [],
      calderaMidPoints: [],
      terracePoints: [],
      distantFumaroles: [],
      deadTrees: [],
      geysers: [],
      platforms: [],
      chains: [],
      steamParticles: [],
      ashMotes: [],
      bubbles: [],
      fogBanks: [],
      foregroundRocks: [],
    },
  };

  /**
   * Builds the layered geothermal basin scenery and structured platform geometry.
   * All platforms carry exact coordinates ready for collision detection later.
   */
  function createWorldEntities() {
    const rng = createRng(133742);

    // Sparse dimmed stars visible through the upper haze
    const stars = Array.from({ length: 46 }, () => ({
      x: rng() * CONFIG.WIDTH,
      y: rng() * 250,
      r: 0.6 + rng() * 1.4,
      alpha: 0.08 + rng() * 0.28,
      twinkleSpeed: 0.6 + rng() * 1.8,
      phase: rng() * Math.PI * 2,
    }));

    // Layer 1: distant jagged caldera rim silhouette
    const calderaFarPoints = [
      [-60, 468], [30, 392], [95, 412], [180, 312], [250, 344],
      [340, 272], [430, 360], [505, 328], [585, 385], [665, 298],
      [740, 346], [835, 250], [925, 336], [1005, 305], [1095, 388],
      [1170, 318], [1255, 368], [1345, 310],
    ];

    // Layer 2: mid-far volcanic crags & fumarole ridge
    const calderaMidPoints = [
      [-60, 500], [55, 434], [150, 462], [245, 404], [360, 456],
      [475, 418], [575, 468], [690, 424], [790, 470], [905, 398],
      [1015, 456], [1120, 422], [1225, 458], [1350, 416],
    ];

    // Layer 3: stepped sinter / travertine mineral terraces
    const terracePoints = [
      [-60, 558], [80, 520], [180, 520], [220, 540], [340, 540],
      [390, 514], [520, 514], [565, 536], [715, 536], [760, 508],
      [895, 508], [945, 534], [1085, 534], [1130, 510], [1340, 510],
    ];

    // Distant venting fumaroles behind the basin
    const distantFumaroles = [
      { x: 245, y: 404, width: 22, height: 110, phase: 0.4 },
      { x: 475, y: 418, width: 18, height: 95, phase: 2.1 },
      { x: 905, y: 398, width: 26, height: 135, phase: 3.7 },
      { x: 1120, y: 422, width: 16, height: 85, phase: 5.0 },
    ];

    // Petrified / dead volcanic snag trees haunting the ridge silhouettes
    const deadTrees = [
      { x: 118, y: 444, scale: 0.9, lean: -0.14 },
      { x: 174, y: 454, scale: 0.62, lean: 0.1 },
      { x: 1034, y: 446, scale: 0.86, lean: 0.16 },
      { x: 1190, y: 440, scale: 1.05, lean: -0.1 },
    ];

    // Monumental tarnished-brass carillon vents rising from the boiling pool
    const ventPositions = [278, 456, 640, 824, 1002];
    const ventHeights = [190, 232, 276, 224, 182];
    const ventWidths = [56, 62, 74, 62, 56];
    const geysers = ventPositions.map((x, i) => ({
      index: i,
      x,
      baseY: CONFIG.WATER_LEVEL_Y + 18,
      height: ventHeights[i],
      width: ventWidths[i],
      phase: i * 1.28,
      pulse: 0,
      tilt: (i - 2) * 0.018, // Slight unsettling inward lean
      hasBell: i === 0 || i === 2 || i === 4,
    }));

    // Structured playable ground surfaces & platforms (ready for collision physics)
    const platforms = [
      // Ground banks anchoring the basin left & right
      {
        id: "ground_left_bank",
        kind: "ground_bank",
        label: "Left Basalt Bank",
        x: -20,
        y: 506,
        width: 222,
        height: 230,
        edgeStyle: "cragged",
        glow: 0.35,
      },
      {
        id: "ground_right_bank",
        kind: "ground_bank",
        label: "Right Basalt Bank",
        x: 1078,
        y: 498,
        width: 222,
        height: 238,
        edgeStyle: "cragged",
        glow: 0.4,
      },
      // Elevated sinter ledges flanking the basin cliffs
      {
        id: "ledge_left_upper",
        kind: "sinter_ledge",
        label: "West Sinter Ledge",
        x: 68,
        y: 398,
        width: 176,
        height: 26,
        glow: 0.25,
      },
      {
        id: "ledge_right_upper",
        kind: "sinter_ledge",
        label: "East Sinter Ledge",
        x: 1036,
        y: 390,
        width: 178,
        height: 26,
        glow: 0.3,
      },
      // Stepping wet basalt slabs floating just above the boiling pool
      {
        id: "slab_west",
        kind: "basalt_slab",
        label: "West Stepping Slab",
        x: 224,
        y: 548,
        width: 146,
        height: 30,
        glow: 0.55,
      },
      {
        id: "slab_center_west",
        kind: "basalt_slab",
        label: "Mid-West Slab",
        x: 410,
        y: 526,
        width: 132,
        height: 28,
        glow: 0.65,
      },
      {
        id: "slab_center_east",
        kind: "basalt_slab",
        label: "Mid-East Slab",
        x: 738,
        y: 524,
        width: 134,
        height: 28,
        glow: 0.6,
      },
      {
        id: "slab_east",
        kind: "basalt_slab",
        label: "East Stepping Slab",
        x: 912,
        y: 546,
        width: 146,
        height: 30,
        glow: 0.5,
      },
      // Central ritual/carillon altar stone rising around the middle vent
      {
        id: "altar_center",
        kind: "altar",
        label: "Carillon Altar",
        x: 562,
        y: 472,
        width: 156,
        height: 34,
        glow: 0.85,
      },
      // Weathered riveted-iron catwalk bridges connecting the mid-level ledges
      {
        id: "catwalk_west",
        kind: "catwalk",
        label: "West Iron Catwalk",
        x: 282,
        y: 432,
        width: 196,
        height: 16,
        glow: 0.15,
      },
      {
        id: "catwalk_east",
        kind: "catwalk",
        label: "East Iron Catwalk",
        x: 802,
        y: 428,
        width: 196,
        height: 16,
        glow: 0.15,
      },
    ];

    // Hanging sagging chains tied to catwalks and frame top
    const chains = [
      { x1: 112, y1: -10, x2: 142, y2: 398, sag: 12, swayPhase: 0.3 },
      { x1: 282, y1: 446, x2: 478, y2: 446, sag: 34, swayPhase: 1.4 },
      { x1: 802, y1: 442, x2: 998, y2: 442, sag: 38, swayPhase: 2.9 },
      { x1: 1148, y1: -10, x2: 1122, y2: 390, sag: 10, swayPhase: 4.1 },
    ];

    // Sulfur steam plumes rising from the vents
    const steamParticles = Array.from({ length: 42 }, (_, i) => {
      const vent = geysers[i % geysers.length];
      return {
        ventIndex: i % geysers.length,
        x: vent.x + (rng() - 0.5) * 34,
        y: vent.baseY - vent.height - rng() * 240,
        radius: 14 + rng() * 26,
        speedY: 18 + rng() * 26,
        driftPhase: rng() * Math.PI * 2,
        driftAmp: 12 + rng() * 18,
        alpha: 0.04 + rng() * 0.075,
        growRate: 5 + rng() * 8,
      };
    });

    // Sparse falling/drifting ash motes & occasional faint sulfur embers
    const ashMotes = Array.from({ length: 58 }, () => {
      const isEmber = rng() > 0.84;
      return {
        x: rng() * CONFIG.WIDTH,
        y: rng() * CONFIG.HEIGHT,
        r: isEmber ? 1.2 + rng() * 1.6 : 0.8 + rng() * 1.8,
        speedX: (rng() - 0.5) * 14,
        speedY: isEmber ? -(14 + rng() * 24) : 8 + rng() * 16,
        phase: rng() * Math.PI * 2,
        alpha: isEmber ? 0.35 + rng() * 0.45 : 0.14 + rng() * 0.24,
        isEmber,
      };
    });

    // Boiling pool bubbles expanding and popping on the water surface
    const bubbles = Array.from({ length: 18 }, () => ({
      x: 190 + rng() * 900,
      y: CONFIG.WATER_LEVEL_Y + 8 + rng() * 86,
      age: rng() * 2.5,
      lifetime: 1.4 + rng() * 2.2,
      maxRadius: 4 + rng() * 10,
    }));

    // Layered volumetric fog banks drifting across the caldera and water
    const fogBanks = [
      { layer: "back", y: 365, height: 110, x: -200, speed: 9, alpha: 0.12, width: 620 },
      { layer: "back", y: 405, height: 95, x: 520, speed: 13, alpha: 0.1, width: 560 },
      { layer: "mid", y: 470, height: 120, x: 180, speed: -14, alpha: 0.14, width: 680 },
      { layer: "mid", y: 505, height: 92, x: 840, speed: 18, alpha: 0.12, width: 540 },
      { layer: "front", y: 565, height: 105, x: -80, speed: 24, alpha: 0.15, width: 660 },
      { layer: "front", y: 590, height: 85, x: 640, speed: -20, alpha: 0.12, width: 620 },
    ];

    // Dark jagged foreground boulders framing the bottom corners
    const foregroundRocks = [
      {
        side: "left",
        points: [[-40, 740], [-40, 615], [38, 636], [96, 610], [164, 668], [238, 740]],
      },
      {
        side: "right",
        points: [[1028, 740], [1110, 660], [1174, 608], [1234, 634], [1320, 594], [1320, 740]],
      },
    ];

    return {
      stars,
      calderaFarPoints,
      calderaMidPoints,
      terracePoints,
      distantFumaroles,
      deadTrees,
      geysers,
      platforms,
      chains,
      steamParticles,
      ashMotes,
      bubbles,
      fogBanks,
      foregroundRocks,
    };
  }

  function resetGameState() {
    game.score = 0;
    game.elapsed = 0;
    game.entities = createWorldEntities();
    syncHud();
  }

  function setState(nextState) {
    game.state = nextState;
    dom.statusBadge.textContent = nextState;

    dom.hud.hidden = nextState === GAME_STATE.MENU;
    dom.menuOverlay.hidden = nextState !== GAME_STATE.MENU;
    dom.pauseOverlay.hidden = nextState !== GAME_STATE.PAUSED;
    dom.gameOverOverlay.hidden = nextState !== GAME_STATE.GAME_OVER;

    if (nextState === GAME_STATE.GAME_OVER) {
      dom.finalScore.textContent = String(game.score);
    }

    if (nextState === GAME_STATE.PLAYING) {
      dom.canvas.focus({ preventScroll: true });
    } else {
      input.clear();
    }
  }

  function startGame() {
    audio.unlock();
    resetGameState();
    setState(GAME_STATE.PLAYING);
  }

  function syncHud() {
    dom.scoreValue.textContent = String(game.score);
  }

  // ---------------------------------------------------------------------------
  // 7. Fixed-Timestep Simulation Update
  // ---------------------------------------------------------------------------

  function update(dt) {
    if (game.state === GAME_STATE.PAUSED) {
      return;
    }

    game.simTime += dt;

    if (game.state === GAME_STATE.PLAYING) {
      game.elapsed += dt;
    }

    // Subtle parallax camera tracking (pointer + eerie breathing sway)
    const idleX = Math.sin(game.simTime * 0.22) * 10;
    const idleY = Math.cos(game.simTime * 0.17) * 3;
    if (input.pointer.inside) {
      const nx = (input.pointer.x / CONFIG.WIDTH - 0.5) * 2;
      const ny = (input.pointer.y / CONFIG.HEIGHT - 0.5) * 2;
      game.camera.targetX = nx * CONFIG.PARALLAX_RANGE_X + idleX * 0.35;
      game.camera.targetY = ny * CONFIG.PARALLAX_RANGE_Y + idleY * 0.35;
    } else {
      game.camera.targetX = idleX;
      game.camera.targetY = idleY;
    }
    const lerp = Math.min(1, dt * 3.2);
    game.camera.x += (game.camera.targetX - game.camera.x) * lerp;
    game.camera.y += (game.camera.targetY - game.camera.y) * lerp;

    // Occasional distant volcanic heat-lightning flash behind the caldera
    game.atmosphere.lightningCooldown -= dt;
    if (game.atmosphere.lightningCooldown <= 0) {
      game.atmosphere.lightningFlash = 0.28 + Math.random() * 0.2;
      game.atmosphere.lightningCooldown = 8.5 + Math.random() * 9.0;
    }
    game.atmosphere.lightningFlash = Math.max(0, game.atmosphere.lightningFlash - dt * 1.45);
    game.atmosphere.thunderPulse = 0.5 + 0.5 * Math.sin(game.simTime * 0.85);

    // Pulse geyser resonators
    for (const vent of game.entities.geysers) {
      vent.pulse = 0.5 + 0.5 * Math.sin(game.simTime * 1.15 + vent.phase);
    }

    // Drift steam plumes upward from vents
    for (const p of game.entities.steamParticles) {
      const vent = game.entities.geysers[p.ventIndex];
      const topY = vent.baseY - vent.height;
      p.y -= p.speedY * dt;
      p.x += Math.sin(game.simTime * 0.7 + p.driftPhase) * p.driftAmp * dt;
      p.radius += p.growRate * dt;
      if (p.y < topY - 250 || p.alpha <= 0) {
        p.x = vent.x + (Math.random() - 0.5) * (vent.width * 0.55);
        p.y = topY + 6;
        p.radius = 12 + Math.random() * 14;
      }
    }

    // Drift ash motes and faint sulfur embers
    for (const m of game.entities.ashMotes) {
      m.x += (m.speedX + Math.sin(game.simTime * 0.9 + m.phase) * 8) * dt;
      m.y += m.speedY * dt;
      if (m.y > CONFIG.HEIGHT + 10) {
        m.y = -10;
        m.x = Math.random() * CONFIG.WIDTH;
      } else if (m.y < -10) {
        m.y = CONFIG.WATER_LEVEL_Y + Math.random() * 40;
        m.x = 180 + Math.random() * 920;
      }
      if (m.x < -10) m.x = CONFIG.WIDTH + 10;
      if (m.x > CONFIG.WIDTH + 10) m.x = -10;
    }

    // Update boiling pool bubbles
    for (const b of game.entities.bubbles) {
      b.age += dt;
      if (b.age >= b.lifetime) {
        b.age = 0;
        b.lifetime = 1.4 + Math.random() * 2.2;
        b.x = 190 + Math.random() * 900;
        b.y = CONFIG.WATER_LEVEL_Y + 8 + Math.random() * 88;
      }
    }

    // Drift horizontal fog banks seamlessly
    for (const f of game.entities.fogBanks) {
      f.x += f.speed * dt;
      if (f.speed > 0 && f.x > CONFIG.WIDTH + 120) {
        f.x = -f.width - 80;
      } else if (f.speed < 0 && f.x + f.width < -120) {
        f.x = CONFIG.WIDTH + 80;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 8. Multi-Layer Scenery Renderer
  // ---------------------------------------------------------------------------

  function drawPolygonPath(c, points, closeBottomY) {
    c.beginPath();
    c.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length; i++) {
      c.lineTo(points[i][0], points[i][1]);
    }
    if (closeBottomY !== undefined) {
      c.lineTo(points[points.length - 1][0], closeBottomY);
      c.lineTo(points[0][0], closeBottomY);
      c.closePath();
    }
  }

  function renderSkyAndMoon(c) {
    // Deep sulfurous night sky gradient
    const sky = c.createLinearGradient(0, 0, 0, CONFIG.HORIZON_Y + 60);
    sky.addColorStop(0, PALETTE.skyTop);
    sky.addColorStop(0.45, PALETTE.skyUpper);
    sky.addColorStop(0.78, PALETTE.skyMid);
    sky.addColorStop(1, PALETTE.skyHorizon);
    c.fillStyle = sky;
    c.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);

    // Distant volcanic heat-lightning flare illuminating the clouds
    if (game.atmosphere.lightningFlash > 0.005) {
      const flash = c.createRadialGradient(835, 250, 20, 835, 250, 560);
      flash.addColorStop(0, `rgba(182, 198, 152, ${(game.atmosphere.lightningFlash * 0.65).toFixed(3)})`);
      flash.addColorStop(0.5, `rgba(92, 128, 108, ${(game.atmosphere.lightningFlash * 0.25).toFixed(3)})`);
      flash.addColorStop(1, "rgba(0, 0, 0, 0)");
      c.fillStyle = flash;
      c.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);
    }

    // Faint stars obscured by volcanic haze
    const starShiftX = -game.camera.x * 0.05;
    const starShiftY = -game.camera.y * 0.05;
    for (const s of game.entities.stars) {
      const twinkle = 0.65 + 0.35 * Math.sin(game.simTime * s.twinkleSpeed + s.phase);
      c.fillStyle = `rgba(218, 224, 196, ${(s.alpha * twinkle).toFixed(3)})`;
      c.beginPath();
      c.arc(s.x + starShiftX, s.y + starShiftY, s.r, 0, Math.PI * 2);
      c.fill();
    }

    // Shrouded pale sulfur moon
    const moonX = 918 - game.camera.x * 0.08;
    const moonY = 138 - game.camera.y * 0.08;
    const halo = c.createRadialGradient(moonX, moonY, 18, moonX, moonY, 185);
    halo.addColorStop(0, "rgba(210, 212, 168, 0.32)");
    halo.addColorStop(0.4, PALETTE.moonHaze);
    halo.addColorStop(1, "rgba(120, 128, 86, 0)");
    c.fillStyle = halo;
    c.beginPath();
    c.arc(moonX, moonY, 185, 0, Math.PI * 2);
    c.fill();

    c.fillStyle = PALETTE.moonCore;
    c.beginPath();
    c.arc(moonX, moonY, 34, 0, Math.PI * 2);
    c.fill();

    // Soft ash-cloud bands drifting across the moon face
    const drift = (game.simTime * 6) % 140;
    c.fillStyle = "rgba(14, 22, 24, 0.42)";
    c.beginPath();
    c.ellipse(moonX - 18 + drift * 0.2, moonY + 12, 54, 9, -0.06, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "rgba(10, 17, 19, 0.34)";
    c.beginPath();
    c.ellipse(moonX + 26 - drift * 0.15, moonY - 10, 44, 7, 0.04, 0, Math.PI * 2);
    c.fill();

    // Bilious thermal horizon miasma glow
    const miasma = c.createRadialGradient(
      CONFIG.WIDTH * 0.5,
      CONFIG.HORIZON_Y + 40,
      30,
      CONFIG.WIDTH * 0.5,
      CONFIG.HORIZON_Y + 40,
      620
    );
    const pulseAlpha = 0.14 + game.atmosphere.thunderPulse * 0.05;
    miasma.addColorStop(0, `rgba(118, 138, 88, ${pulseAlpha.toFixed(3)})`);
    miasma.addColorStop(0.55, "rgba(54, 92, 82, 0.12)");
    miasma.addColorStop(1, "rgba(0, 0, 0, 0)");
    c.fillStyle = miasma;
    c.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);
  }

  function renderFogLayer(c, layerName) {
    const parallax = layerName === "back" ? 0.2 : layerName === "mid" ? 0.48 : 0.92;
    const shiftX = -game.camera.x * parallax;
    const shiftY = -game.camera.y * parallax * 0.5;

    for (const f of game.entities.fogBanks) {
      if (f.layer !== layerName) continue;
      const gx = f.x + shiftX;
      const gy = f.y + shiftY;
      const grad = c.createRadialGradient(
        gx + f.width * 0.5,
        gy + f.height * 0.5,
        f.height * 0.12,
        gx + f.width * 0.5,
        gy + f.height * 0.5,
        f.width * 0.5
      );
      const tint = layerName === "front" ? "132, 152, 122" : "108, 128, 114";
      grad.addColorStop(0, `rgba(${tint}, ${f.alpha.toFixed(3)})`);
      grad.addColorStop(1, `rgba(${tint}, 0)`);
      c.fillStyle = grad;
      c.fillRect(gx, gy, f.width, f.height);
    }
  }

  function renderRuinedArchSilhouette(c, x, y, scale) {
    c.save();
    c.translate(x, y);
    c.scale(scale, scale);
    c.fillStyle = PALETTE.calderaFar;
    c.fillRect(-38, -70, 12, 82);
    c.fillRect(26, -70, 12, 82);
    c.fillRect(-44, -76, 88, 10);
    // Faint hanging bell silhouette in the distant belfry frame
    c.beginPath();
    c.moveTo(-10, -66);
    c.lineTo(10, -66);
    c.lineTo(18, -36);
    c.lineTo(-18, -36);
    c.closePath();
    c.fill();
    c.restore();
  }

  function renderDeadTree(c, tree) {
    c.save();
    c.translate(tree.x, tree.y);
    c.scale(tree.scale, tree.scale);
    c.rotate(tree.lean);
    c.strokeStyle = "#080d0e";
    c.lineCap = "round";

    // Twisted trunk
    c.lineWidth = 7;
    c.beginPath();
    c.moveTo(0, 16);
    c.quadraticCurveTo(-8, -28, 4, -72);
    c.stroke();

    // Gnarled dead branches
    c.lineWidth = 4;
    c.beginPath();
    c.moveTo(-2, -32);
    c.quadraticCurveTo(-24, -46, -34, -68);
    c.moveTo(0, -44);
    c.quadraticCurveTo(22, -56, 36, -78);
    c.moveTo(2, -60);
    c.lineTo(-16, -90);
    c.moveTo(4, -72);
    c.lineTo(18, -102);
    c.stroke();

    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(-24, -56);
    c.lineTo(-42, -58);
    c.moveTo(24, -66);
    c.lineTo(40, -62);
    c.stroke();

    c.restore();
  }

  function renderBackgroundLayers(c) {
    // Layer 1: Distant jagged caldera rim & ruined bell-frame arches
    c.save();
    c.translate(-game.camera.x * 0.14, -game.camera.y * 0.14);
    renderRuinedArchSilhouette(c, 340, 286, 0.72);
    renderRuinedArchSilhouette(c, 835, 266, 0.58);
    drawPolygonPath(c, game.entities.calderaFarPoints, CONFIG.HEIGHT);
    c.fillStyle = PALETTE.calderaFar;
    c.fill();
    // Subtle moonlit edge rim during heat lightning
    if (game.atmosphere.lightningFlash > 0.02) {
      drawPolygonPath(c, game.entities.calderaFarPoints);
      c.strokeStyle = `rgba(186, 204, 166, ${(game.atmosphere.lightningFlash * 0.55).toFixed(3)})`;
      c.lineWidth = 2;
      c.stroke();
    }
    c.restore();

    renderFogLayer(c, "back");

    // Layer 2: Mid-far ridges, distant fumaroles, and petrified trees
    c.save();
    c.translate(-game.camera.x * 0.3, -game.camera.y * 0.24);
    for (const f of game.entities.distantFumaroles) {
      const sway = Math.sin(game.simTime * 0.5 + f.phase) * 14;
      const g = c.createLinearGradient(f.x, f.y - f.height, f.x, f.y);
      g.addColorStop(0, "rgba(130, 148, 124, 0)");
      g.addColorStop(1, "rgba(130, 148, 124, 0.18)");
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(f.x - f.width * 0.5, f.y + 8);
      c.quadraticCurveTo(f.x + sway, f.y - f.height * 0.5, f.x + sway * 1.4 - f.width * 1.3, f.y - f.height);
      c.lineTo(f.x + sway * 1.4 + f.width * 1.3, f.y - f.height);
      c.quadraticCurveTo(f.x + sway, f.y - f.height * 0.5, f.x + f.width * 0.5, f.y + 8);
      c.closePath();
      c.fill();
    }
    drawPolygonPath(c, game.entities.calderaMidPoints, CONFIG.HEIGHT);
    c.fillStyle = PALETTE.calderaMid;
    c.fill();
    for (const tree of game.entities.deadTrees) {
      renderDeadTree(c, tree);
    }
    c.restore();

    renderFogLayer(c, "mid");

    // Layer 3: Midground stepped sulfur/travertine sinter terraces
    c.save();
    c.translate(-game.camera.x * 0.52, -game.camera.y * 0.36);
    drawPolygonPath(c, game.entities.terracePoints, CONFIG.HEIGHT);
    c.fillStyle = PALETTE.terraceMid;
    c.fill();
    drawPolygonPath(c, game.entities.terracePoints);
    c.strokeStyle = PALETTE.terraceRim;
    c.lineWidth = 2;
    c.stroke();
    c.restore();
  }

  function renderSteamPlumes(c) {
    for (const p of game.entities.steamParticles) {
      const vent = game.entities.geysers[p.ventIndex];
      const topY = vent.baseY - vent.height;
      const lifeRatio = Math.max(0, Math.min(1, (topY - p.y) / 250));
      const fade = p.alpha * (1 - lifeRatio * 0.85);
      if (fade <= 0.002) continue;

      const grad = c.createRadialGradient(p.x, p.y, 2, p.x, p.y, p.radius);
      grad.addColorStop(0, `rgba(176, 188, 152, ${fade.toFixed(3)})`);
      grad.addColorStop(1, "rgba(176, 188, 152, 0)");
      c.fillStyle = grad;
      c.beginPath();
      c.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      c.fill();
    }
  }

  function renderGeyserCarillons(c) {
    for (const vent of game.entities.geysers) {
      const halfW = vent.width * 0.5;
      const topY = vent.baseY - vent.height;

      c.save();
      c.translate(vent.x, vent.baseY);
      c.rotate(vent.tilt);
      c.translate(-vent.x, -vent.baseY);

      // Sickly sulfurous vent glow behind the mouth
      const mouthGlow = c.createRadialGradient(
        vent.x,
        topY,
        4,
        vent.x,
        topY,
        52 + vent.pulse * 22
      );
      mouthGlow.addColorStop(0, `rgba(216, 194, 102, ${(0.22 + vent.pulse * 0.16).toFixed(3)})`);
      mouthGlow.addColorStop(1, "rgba(120, 128, 72, 0)");
      c.fillStyle = mouthGlow;
      c.beginPath();
      c.arc(vent.x, topY, 52 + vent.pulse * 22, 0, Math.PI * 2);
      c.fill();

      // Tarnished bronze / verdigris pipe resonator
      const brass = c.createLinearGradient(vent.x - halfW, 0, vent.x + halfW, 0);
      brass.addColorStop(0, PALETTE.brassDark);
      brass.addColorStop(0.28, PALETTE.verdigris);
      brass.addColorStop(0.5, PALETTE.brassHighlight);
      brass.addColorStop(0.76, PALETTE.brassMid);
      brass.addColorStop(1, "#18140d");
      c.fillStyle = brass;

      c.beginPath();
      c.moveTo(vent.x - halfW * 0.62, topY);
      c.lineTo(vent.x + halfW * 0.62, topY);
      c.lineTo(vent.x + halfW, vent.baseY);
      c.lineTo(vent.x - halfW, vent.baseY);
      c.closePath();
      c.fill();

      // Dark riveted collar rings
      c.fillStyle = PALETTE.ironDark;
      const ringCount = 3;
      for (let r = 1; r <= ringCount; r++) {
        const ry = topY + (vent.height / (ringCount + 1)) * r;
        const rw = halfW * (0.62 + (r / (ringCount + 1)) * 0.38) + 4;
        c.fillRect(vent.x - rw, ry - 4, rw * 2, 8);
      }

      // Flared carillon bell rim
      c.fillStyle = PALETTE.brassMid;
      c.fillRect(vent.x - halfW * 0.84, topY - 10, vent.width * 0.84, 12);
      c.fillStyle = PALETTE.brassHighlight;
      c.fillRect(vent.x - halfW * 0.84, topY - 10, vent.width * 0.84, 3);

      // Slit resonance aperture glowing faintly from heat within
      const glowH = 26 + vent.pulse * 12;
      c.fillStyle = `rgba(218, 192, 102, ${(0.28 + vent.pulse * 0.32).toFixed(3)})`;
      c.fillRect(vent.x - 4, topY + 26, 8, glowH);

      // Optional hanging bell yoke near the top of key vents
      if (vent.hasBell) {
        c.strokeStyle = PALETTE.ironDark;
        c.lineWidth = 3;
        c.beginPath();
        c.moveTo(vent.x - halfW * 0.72, topY + 6);
        c.lineTo(vent.x - halfW * 0.72, topY - 38);
        c.lineTo(vent.x + halfW * 0.72, topY - 38);
        c.lineTo(vent.x + halfW * 0.72, topY + 6);
        c.stroke();

        const sway = Math.sin(game.simTime * 0.9 + vent.phase) * 0.06;
        c.save();
        c.translate(vent.x, topY - 38);
        c.rotate(sway);
        c.fillStyle = "#2b281c";
        c.beginPath();
        c.moveTo(-8, 4);
        c.lineTo(8, 4);
        c.lineTo(15, 24);
        c.lineTo(-15, 24);
        c.closePath();
        c.fill();
        c.strokeStyle = PALETTE.brassMid;
        c.lineWidth = 1.5;
        c.stroke();
        c.restore();
      }

      c.restore();
    }
  }

  function renderHangingChains(c) {
    c.strokeStyle = PALETTE.ironDark;
    c.lineWidth = 3;
    for (const ch of game.entities.chains) {
      const sway = Math.sin(game.simTime * 0.75 + ch.swayPhase) * 6;
      const mx = (ch.x1 + ch.x2) * 0.5 + sway;
      const my = (ch.y1 + ch.y2) * 0.5 + ch.sag;

      // Dashed line approximates weathered iron links crisply
      c.save();
      c.setLineDash([7, 4]);
      c.beginPath();
      c.moveTo(ch.x1, ch.y1);
      c.quadraticCurveTo(mx, my, ch.x2, ch.y2);
      c.stroke();
      c.restore();
    }
  }

  function renderWaterPool(c) {
    const water = c.createLinearGradient(0, CONFIG.WATER_LEVEL_Y, 0, CONFIG.HEIGHT);
    water.addColorStop(0, PALETTE.waterTop);
    water.addColorStop(0.45, PALETTE.waterMid);
    water.addColorStop(1, PALETTE.waterDeep);
    c.fillStyle = water;
    c.fillRect(0, CONFIG.WATER_LEVEL_Y, CONFIG.WIDTH, CONFIG.HEIGHT - CONFIG.WATER_LEVEL_Y);

    // Anoxic sulfur scum shoreline highlight
    c.strokeStyle = PALETTE.waterScum;
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(0, CONFIG.WATER_LEVEL_Y + 1);
    c.lineTo(CONFIG.WIDTH, CONFIG.WATER_LEVEL_Y + 1);
    c.stroke();

    // Distorted brass & sulfur reflections under each geyser
    for (const vent of game.entities.geysers) {
      const halfW = vent.width * 0.5;
      for (let strip = 0; strip < 7; strip++) {
        const y = CONFIG.WATER_LEVEL_Y + 8 + strip * 12;
        const wobble = Math.sin(game.simTime * 2.1 + vent.phase + strip * 0.9) * (3 + strip * 1.1);
        const alpha = (0.14 - strip * 0.015) * (0.7 + vent.pulse * 0.45);
        c.fillStyle = `rgba(196, 172, 92, ${Math.max(0, alpha).toFixed(3)})`;
        c.fillRect(vent.x - halfW * 0.72 + wobble, y, vent.width * 0.72, 6);
      }
    }

    // Slow oily ripple bands
    c.strokeStyle = "rgba(130, 158, 132, 0.11)";
    c.lineWidth = 1.5;
    for (let i = 0; i < 6; i++) {
      const y = CONFIG.WATER_LEVEL_Y + 22 + i * 24;
      const shift = Math.sin(game.simTime * 0.7 + i * 1.2) * 28;
      c.beginPath();
      c.moveTo(180 + shift + i * 18, y);
      c.lineTo(CONFIG.WIDTH - 180 + shift - i * 18, y);
      c.stroke();
    }

    // Boiling surface bubbles popping into thin mineral rings
    for (const b of game.entities.bubbles) {
      const t = b.age / b.lifetime;
      if (t < 0.65) {
        const r = b.maxRadius * (t / 0.65);
        c.fillStyle = `rgba(148, 168, 118, ${(0.18 + t * 0.2).toFixed(3)})`;
        c.beginPath();
        c.ellipse(b.x, b.y, r, r * 0.42, 0, 0, Math.PI * 2);
        c.fill();
        c.strokeStyle = `rgba(218, 212, 132, ${(0.25 + t * 0.2).toFixed(3)})`;
        c.lineWidth = 1;
        c.stroke();
      } else {
        const popT = (t - 0.65) / 0.35;
        const r = b.maxRadius * (1 + popT * 1.5);
        c.strokeStyle = `rgba(196, 198, 138, ${((1 - popT) * 0.32).toFixed(3)})`;
        c.lineWidth = 1.2;
        c.beginPath();
        c.ellipse(b.x, b.y, r, r * 0.36, 0, 0, Math.PI * 2);
        c.stroke();
      }
    }
  }

  function renderPlatformSurface(c, plat) {
    if (plat.kind === "ground_bank") {
      const isLeft = plat.x < CONFIG.WIDTH * 0.5;
      const bodyGrad = c.createLinearGradient(0, plat.y, 0, plat.y + plat.height);
      bodyGrad.addColorStop(0, PALETTE.groundMid);
      bodyGrad.addColorStop(0.35, "#0d1313");
      bodyGrad.addColorStop(1, PALETTE.groundDeep);
      c.fillStyle = bodyGrad;

      c.beginPath();
      if (isLeft) {
        c.moveTo(plat.x, plat.y);
        c.lineTo(plat.x + plat.width - 14, plat.y + 4);
        c.lineTo(plat.x + plat.width, plat.y + 22);
        c.lineTo(plat.x + plat.width - 18, plat.y + 68);
        c.lineTo(plat.x + plat.width + 6, plat.y + 122);
        c.lineTo(plat.x + plat.width - 12, plat.y + plat.height);
        c.lineTo(plat.x, plat.y + plat.height);
      } else {
        c.moveTo(plat.x + 14, plat.y + 4);
        c.lineTo(plat.x + plat.width, plat.y);
        c.lineTo(plat.x + plat.width, plat.y + plat.height);
        c.lineTo(plat.x + 12, plat.y + plat.height);
        c.lineTo(plat.x - 8, plat.y + 132);
        c.lineTo(plat.x + 16, plat.y + 64);
        c.lineTo(plat.x, plat.y + 20);
      }
      c.closePath();
      c.fill();

      // Mineral crust top edge
      c.strokeStyle = PALETTE.groundEdge;
      c.lineWidth = 4;
      c.beginPath();
      if (isLeft) {
        c.moveTo(plat.x, plat.y + 2);
        c.lineTo(plat.x + plat.width - 14, plat.y + 5);
      } else {
        c.moveTo(plat.x + 14, plat.y + 5);
        c.lineTo(plat.x + plat.width, plat.y + 2);
      }
      c.stroke();

      // Glowing sulfur fissure vein etched into the rock face
      const veinPulse = 0.25 + 0.2 * Math.sin(game.simTime * 1.6 + (isLeft ? 0 : 2.1));
      c.strokeStyle = `rgba(196, 170, 74, ${veinPulse.toFixed(3)})`;
      c.lineWidth = 2;
      c.beginPath();
      if (isLeft) {
        c.moveTo(plat.x + 92, plat.y + 26);
        c.lineTo(plat.x + 128, plat.y + 72);
        c.lineTo(plat.x + 108, plat.y + 128);
      } else {
        c.moveTo(plat.x + 116, plat.y + 24);
        c.lineTo(plat.x + 84, plat.y + 74);
        c.lineTo(plat.x + 106, plat.y + 138);
      }
      c.stroke();
      return;
    }

    if (plat.kind === "catwalk") {
      // Iron truss support struts beneath the walkway
      c.strokeStyle = PALETTE.ironDark;
      c.lineWidth = 2.5;
      const bays = 6;
      const bayW = plat.width / bays;
      for (let i = 0; i < bays; i++) {
        const bx = plat.x + i * bayW;
        c.beginPath();
        c.moveTo(bx, plat.y + 4);
        c.lineTo(bx + bayW * 0.5, plat.y + plat.height);
        c.lineTo(bx + bayW, plat.y + 4);
        c.stroke();
      }

      // Main weathered iron deck
      c.fillStyle = PALETTE.ironMid;
      c.fillRect(plat.x, plat.y, plat.width, 7);
      c.fillStyle = PALETTE.ironRust;
      c.fillRect(plat.x + 8, plat.y + 2, 26, 3);
      c.fillRect(plat.x + plat.width - 44, plat.y + 2, 28, 3);

      // Railing posts & sagging top wire
      c.strokeStyle = PALETTE.ironDark;
      c.lineWidth = 2;
      for (let i = 0; i <= 3; i++) {
        const px = plat.x + 10 + ((plat.width - 20) / 3) * i;
        c.beginPath();
        c.moveTo(px, plat.y);
        c.lineTo(px, plat.y - 18);
        c.stroke();
      }
      c.beginPath();
      c.moveTo(plat.x + 10, plat.y - 17);
      c.quadraticCurveTo(plat.x + plat.width * 0.5, plat.y - 10, plat.x + plat.width - 10, plat.y - 17);
      c.stroke();

      // Subtle rim highlight for platform readability
      c.fillStyle = "rgba(182, 198, 174, 0.34)";
      c.fillRect(plat.x, plat.y, plat.width, 2);
      return;
    }

    // Rock-based platforms: basalt slabs, sinter ledges, and central altar
    const grad = c.createLinearGradient(0, plat.y, 0, plat.y + plat.height + 16);
    grad.addColorStop(0, PALETTE.basaltTop);
    grad.addColorStop(0.55, PALETTE.groundMid);
    grad.addColorStop(1, PALETTE.basaltDark);
    c.fillStyle = grad;

    c.beginPath();
    c.moveTo(plat.x + 6, plat.y);
    c.lineTo(plat.x + plat.width - 6, plat.y);
    c.lineTo(plat.x + plat.width, plat.y + 10);
    c.lineTo(plat.x + plat.width - 12, plat.y + plat.height + 6);
    c.lineTo(plat.x + plat.width * 0.65, plat.y + plat.height + 14);
    c.lineTo(plat.x + plat.width * 0.32, plat.y + plat.height + 8);
    c.lineTo(plat.x + 10, plat.y + plat.height + 10);
    c.lineTo(plat.x, plat.y + 10);
    c.closePath();
    c.fill();

    // Hanging sulfur stalactites beneath sinter ledges & altar
    if (plat.kind === "sinter_ledge" || plat.kind === "altar") {
      c.fillStyle = "#181d18";
      const count = 4;
      for (let i = 0; i < count; i++) {
        const sx = plat.x + 24 + ((plat.width - 48) / (count - 1)) * i;
        const sh = 14 + (i % 2) * 10;
        c.beginPath();
        c.moveTo(sx - 6, plat.y + plat.height + 6);
        c.lineTo(sx + 6, plat.y + plat.height + 6);
        c.lineTo(sx, plat.y + plat.height + 6 + sh);
        c.closePath();
        c.fill();
      }
    }

    // Playable top surface crust highlight
    c.fillStyle = plat.kind === "altar" ? "rgba(218, 192, 118, 0.45)" : "rgba(154, 170, 140, 0.36)";
    c.fillRect(plat.x + 6, plat.y, plat.width - 12, 3.5);

    // Subtle glowing under-lit sulfur reflection
    if (plat.glow > 0) {
      const pulse = 0.72 + 0.28 * Math.sin(game.simTime * 1.4 + plat.x * 0.02);
      const glow = c.createRadialGradient(
        plat.x + plat.width * 0.5,
        plat.y + plat.height + 6,
        4,
        plat.x + plat.width * 0.5,
        plat.y + plat.height + 6,
        plat.width * 0.48
      );
      glow.addColorStop(0, `rgba(180, 158, 70, ${(plat.glow * 0.2 * pulse).toFixed(3)})`);
      glow.addColorStop(1, "rgba(180, 158, 70, 0)");
      c.fillStyle = glow;
      c.fillRect(plat.x - 16, plat.y + plat.height - 8, plat.width + 32, 36);
    }

    // Carved altar emblem on the centerpiece stone
    if (plat.kind === "altar") {
      c.strokeStyle = "rgba(202, 168, 92, 0.45)";
      c.lineWidth = 1.5;
      c.beginPath();
      c.arc(plat.x + plat.width * 0.5, plat.y + 17, 9, 0, Math.PI * 2);
      c.stroke();
    }
  }

  function renderPlatformsAndGround(c) {
    for (const plat of game.entities.platforms) {
      renderPlatformSurface(c, plat);
    }
  }

  function renderAshAndEmbers(c) {
    for (const m of game.entities.ashMotes) {
      if (m.isEmber) {
        c.fillStyle = `rgba(232, 178, 86, ${m.alpha.toFixed(3)})`;
      } else {
        c.fillStyle = `rgba(196, 202, 186, ${m.alpha.toFixed(3)})`;
      }
      c.beginPath();
      c.arc(m.x, m.y, m.r, 0, Math.PI * 2);
      c.fill();
    }
  }

  function renderForegroundFraming(c) {
    c.save();
    c.translate(-game.camera.x * 1.15, -game.camera.y * 0.55);

    // Dark silhouetted foreground boulders framing the bottom corners
    c.fillStyle = PALETTE.foregroundDark;
    for (const rock of game.entities.foregroundRocks) {
      drawPolygonPath(c, rock.points);
      c.closePath();
      c.fill();
    }

    // Spindly blackened dead reeds at the lower corners
    c.strokeStyle = PALETTE.foregroundDark;
    c.lineWidth = 3;
    const reedBases = [66, 84, 128, 1148, 1188, 1212];
    reedBases.forEach((rx, idx) => {
      const sway = Math.sin(game.simTime * 0.9 + idx * 1.1) * 7;
      const h = 76 + (idx % 3) * 28;
      c.beginPath();
      c.moveTo(rx, CONFIG.HEIGHT + 10);
      c.quadraticCurveTo(rx + sway * 0.5, CONFIG.HEIGHT - h * 0.55, rx + sway, CONFIG.HEIGHT - h);
      c.stroke();
    });

    c.restore();
  }

  function renderAtmospherePost(c) {
    // Claustrophobic radial vignette
    const vignette = c.createRadialGradient(
      CONFIG.WIDTH * 0.5,
      CONFIG.HEIGHT * 0.46,
      CONFIG.WIDTH * 0.22,
      CONFIG.WIDTH * 0.5,
      CONFIG.HEIGHT * 0.5,
      CONFIG.WIDTH * 0.64
    );
    vignette.addColorStop(0, "rgba(0, 0, 0, 0)");
    vignette.addColorStop(0.72, "rgba(4, 7, 8, 0.26)");
    vignette.addColorStop(1, "rgba(2, 4, 5, 0.72)");
    c.fillStyle = vignette;
    c.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);

    // Subtle shifting film grain texture
    if (grainPattern) {
      c.save();
      const ox = Math.floor((game.simTime * 47) % 160);
      const oy = Math.floor((game.simTime * 31) % 160);
      c.translate(-ox, -oy);
      c.fillStyle = grainPattern;
      c.fillRect(ox, oy, CONFIG.WIDTH, CONFIG.HEIGHT);
      c.restore();
    }
  }

  function renderDebugOverlay(c) {
    if (!game.debug) return;

    // Highlight structured platform/ground collision bounds
    c.save();
    c.font = '10px ui-monospace, "Cascadia Code", Consolas, monospace';
    c.textBaseline = "bottom";
    for (const plat of game.entities.platforms) {
      c.strokeStyle = plat.kind === "ground_bank"
        ? "rgba(235, 198, 92, 0.85)"
        : "rgba(116, 214, 178, 0.85)";
      c.lineWidth = 1.5;
      c.strokeRect(plat.x, plat.y, plat.width, plat.height);
      c.fillStyle = "rgba(196, 232, 206, 0.9)";
      c.fillText(`${plat.id} (${plat.kind})`, Math.max(4, plat.x + 4), plat.y - 3);
    }
    c.restore();

    const lines = [
      `STATE: ${game.state}`,
      `FPS: ${game.fps.toFixed(0)}`,
      `LOGICAL: ${CONFIG.WIDTH}x${CONFIG.HEIGHT}`,
      `BUFFER: ${dom.canvas.width}x${dom.canvas.height} (DPR ${viewport.dpr.toFixed(2)})`,
      `CAM: ${game.camera.x.toFixed(1)}, ${game.camera.y.toFixed(1)}`,
      `PLATFORMS: ${game.entities.platforms.length}`,
      `TIME: ${game.elapsed.toFixed(2)}s`,
    ];

    const boxX = 16;
    const boxY = CONFIG.HEIGHT - lines.length * 18 - 26;
    c.fillStyle = PALETTE.hudDebugBg;
    c.fillRect(boxX, boxY, 300, lines.length * 18 + 14);

    c.font = '12px ui-monospace, "Cascadia Code", Consolas, monospace';
    c.fillStyle = PALETTE.hudDebugText;
    c.textBaseline = "top";
    lines.forEach((line, index) => {
      c.fillText(line, boxX + 10, boxY + 8 + index * 18);
    });
  }

  function render() {
    renderSkyAndMoon(ctx);
    renderBackgroundLayers(ctx);
    renderSteamPlumes(ctx);
    renderGeyserCarillons(ctx);
    renderHangingChains(ctx);
    renderWaterPool(ctx);
    renderFogLayer(ctx, "front");
    renderPlatformsAndGround(ctx);
    renderAshAndEmbers(ctx);
    renderForegroundFraming(ctx);
    renderAtmospherePost(ctx);
    renderDebugOverlay(ctx);
  }

  // ---------------------------------------------------------------------------
  // 9. Main Game Loop (requestAnimationFrame + fixed timestep accumulator)
  // ---------------------------------------------------------------------------

  let rafId = null;
  let lastTimestamp = 0;
  let accumulator = 0;

  function tick(timestamp) {
    if (lastTimestamp === 0) {
      lastTimestamp = timestamp;
    }

    const rawDt = (timestamp - lastTimestamp) / 1000;
    lastTimestamp = timestamp;
    const clampedDt = Math.min(Math.max(rawDt, 0), CONFIG.MAX_DT);

    game.frameCount += 1;
    game.fpsTimer += rawDt;
    if (game.fpsTimer >= 0.5) {
      game.fps = game.frameCount / game.fpsTimer;
      game.frameCount = 0;
      game.fpsTimer = 0;
    }

    accumulator += clampedDt;
    let substeps = 0;
    while (accumulator >= CONFIG.FIXED_STEP && substeps < CONFIG.MAX_SUBSTEPS) {
      update(CONFIG.FIXED_STEP);
      accumulator -= CONFIG.FIXED_STEP;
      substeps += 1;
    }
    if (substeps === CONFIG.MAX_SUBSTEPS) {
      accumulator = 0;
    }

    render();
    rafId = window.requestAnimationFrame(tick);
  }

  function startLoop() {
    if (rafId !== null) return;
    lastTimestamp = 0;
    accumulator = 0;
    rafId = window.requestAnimationFrame(tick);
  }

  // ---------------------------------------------------------------------------
  // 10. Event Wiring & Bootstrap
  // ---------------------------------------------------------------------------

  function bindEvents() {
    window.addEventListener("resize", configureCanvas);
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("blur", () => {
      input.clear();
      if (game.state === GAME_STATE.PLAYING) {
        setState(GAME_STATE.PAUSED);
      }
    });

    dom.canvas.addEventListener("pointermove", handlePointerMove);
    dom.canvas.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("pointerup", handlePointerUp);
    dom.canvas.addEventListener("pointerleave", handlePointerLeave);

    dom.startBtn.addEventListener("click", startGame);
    dom.pauseBtn.addEventListener("click", () => {
      if (game.state === GAME_STATE.PLAYING) {
        setState(GAME_STATE.PAUSED);
      }
    });
    dom.muteBtn.addEventListener("click", toggleMute);
    dom.resumeBtn.addEventListener("click", () => setState(GAME_STATE.PLAYING));
    dom.restartBtn.addEventListener("click", startGame);
    dom.playAgainBtn.addEventListener("click", startGame);
    dom.menuBtn.addEventListener("click", () => {
      resetGameState();
      setState(GAME_STATE.MENU);
    });
    dom.gameOverMenuBtn.addEventListener("click", () => {
      resetGameState();
      setState(GAME_STATE.MENU);
    });
  }

  function init() {
    configureCanvas();
    resetGameState();
    setState(GAME_STATE.MENU);
    bindEvents();
    startLoop();
  }

  window.GeyserCarillon = {
    CONFIG,
    GAME_STATE,
    game,
    input,
    viewport,
    setState,
    startGame,
    toggleMute,
    configureCanvas,
  };

  init();
})();
