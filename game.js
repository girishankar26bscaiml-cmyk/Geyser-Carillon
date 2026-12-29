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
    // Logical viewport (1280 x 720) inside a larger 2560px scrolling basin
    WIDTH: 1280,
    WORLD_WIDTH: 2560,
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
    MAX_HEALTH: 3,
    BELL_SCORE: 100,
    CHORD_BONUS: 250,
    BELL_INTERACT_RADIUS: 78,
    BELL_NOTES: [220.0, 261.63, 293.66, 329.63, 392.0], // Haunting A-minor pentatonic
    BELL_LABELS: ["A3", "C4", "D4", "E4", "G4"],
    CHORD_SEQUENCES: [
      { name: "Sulfur Triad", notes: [0, 1, 3] },
      { name: "Basin Fifths", notes: [0, 3, 4] },
      { name: "Carillon Crown", notes: [1, 2, 4] },
      { name: "Abyssal Octave", notes: [0, 2, 4] },
      { name: "Grand Carillon", notes: [0, 1, 2, 3, 4] },
    ],
    CHORD_STEP_TIMEOUT: 7.5,
    ROOMS: [
      {
        id: "room_normal",
        label: "Basalt Entry",
        stateLabel: "NORMAL FRICTION",
        mode: "normal",
        xMin: 0,
        xMax: 640,
        accent: "#9eb9a8",
        tint: "rgba(0, 0, 0, 0)",
      },
      {
        id: "room_high_friction",
        label: "Sulfur Mire",
        stateLabel: "HIGH FRICTION",
        mode: "high_friction",
        xMin: 640,
        xMax: 1280,
        accent: "#d9924c",
        tint: "rgba(138, 78, 32, 0.08)",
      },
      {
        id: "room_zero_friction",
        label: "Sinter Glaze",
        stateLabel: "ZERO FRICTION",
        mode: "zero_friction",
        xMin: 1280,
        xMax: 1920,
        accent: "#6dd3d8",
        tint: "rgba(76, 178, 192, 0.08)",
      },
      {
        id: "room_deep_caldera",
        label: "Deep Caldera",
        stateLabel: "EXTREME · ZERO FRICTION",
        mode: "zero_friction",
        xMin: 1920,
        xMax: 2560,
        accent: "#e06d5a",
        tint: "rgba(168, 52, 42, 0.09)",
      },
    ],
  });

  const PLAYER_CONFIG = Object.freeze({
    WIDTH: 28,
    HEIGHT: 50,
    SPAWN_X: 96,
    SPAWN_Y: 456, // Rests flush on ground_left_bank (y: 506)
    MOVE_SPEED: 285,
    GROUND_ACCEL: 3200,
    GROUND_TURN_ACCEL: 5400, // Snap-turn counter-acceleration on ground
    GROUND_FRICTION: 3400,
    AIR_ACCEL: 2050,
    AIR_TURN_ACCEL: 3000, // Crisp mid-air direction reversals
    AIR_DRAG: 520,
    APEX_THRESHOLD: 95, // |vy| band treated as jump apex
    APEX_GRAVITY_MULT: 0.72,
    APEX_AIR_ACCEL_MULT: 1.14,
    GRAVITY: 1520,
    FALL_GRAVITY_MULT: 1.35,
    MAX_FALL_SPEED: 840,
    JUMP_VELOCITY: -620,
    JUMP_CUT_MULT: 0.48,
    COYOTE_TIME: 0.12,
    JUMP_BUFFER_TIME: 0.13,
    FOOT_INSET: 3, // Forgiving horizontal overhang on ledges
    GROUND_PROBE_DEPTH: 3, // Foot sensor depth for reliable ground detection
    ONE_WAY_SNAP_TOLERANCE: 6, // Max downward swept tolerance for one-way tops
    DROP_THROUGH_TIME: 0.22,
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

    // Playable wanderer character
    playerCloak: "#1d2726",
    playerCloakShade: "#0e1515",
    playerCloakRim: "#4d6157",
    playerBoot: "#121515",
    playerHoodVoid: "#060909",
    playerEye: "#e8e3be",
    playerLanternGlow: "rgba(232, 198, 108, 0.34)",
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
    hudControlsBar: document.getElementById("hudControlsBar"),
    healthPips: document.getElementById("healthPips"),
    healthValue: document.getElementById("healthValue"),
    progressTrack: document.getElementById("progressTrack"),
    progressFill: document.getElementById("progressFill"),
    progressValue: document.getElementById("progressValue"),
    scoreValue: document.getElementById("scoreValue"),
    timeValue: document.getElementById("timeValue"),
    menuOverlay: document.getElementById("menuOverlay"),
    instructionsOverlay: document.getElementById("instructionsOverlay"),
    pauseOverlay: document.getElementById("pauseOverlay"),
    gameOverOverlay: document.getElementById("gameOverOverlay"),
    pauseHealth: document.getElementById("pauseHealth"),
    pauseProgress: document.getElementById("pauseProgress"),
    pauseTime: document.getElementById("pauseTime"),
    gameOverEyebrow: document.getElementById("gameOverEyebrow"),
    gameOverTitle: document.getElementById("gameOverTitle"),
    finalScore: document.getElementById("finalScore"),
    finalProgress: document.getElementById("finalProgress"),
    finalTime: document.getElementById("finalTime"),
    startBtn: document.getElementById("startBtn"),
    instructionsBtn: document.getElementById("instructionsBtn"),
    closeInstructionsBtn: document.getElementById("closeInstructionsBtn"),
    menuMuteBtn: document.getElementById("menuMuteBtn"),
    helpBtn: document.getElementById("helpBtn"),
    pauseBtn: document.getElementById("pauseBtn"),
    hudRestartBtn: document.getElementById("hudRestartBtn"),
    muteBtn: document.getElementById("muteBtn"),
    resumeBtn: document.getElementById("resumeBtn"),
    restartBtn: document.getElementById("restartBtn"),
    pauseHelpBtn: document.getElementById("pauseHelpBtn"),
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

  // Low-res offscreen darkness mask for fast dynamic lantern & bell cutouts
  const lightCanvas = document.createElement("canvas");
  lightCanvas.width = 320;
  lightCanvas.height = 180;
  const lightCtx = lightCanvas.getContext("2d");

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
    jumpBufferTimer: 0,
    jumpHeldPrev: false,
    pointer: {
      x: CONFIG.WIDTH * 0.5,
      y: CONFIG.HEIGHT * 0.5,
      down: false,
      inside: false,
    },
    isDown(code) {
      return this.keys.has(code);
    },
    getMoveAxis() {
      const left = this.isDown("ArrowLeft") || this.isDown("KeyA") ? 1 : 0;
      const right = this.isDown("ArrowRight") || this.isDown("KeyD") ? 1 : 0;
      return right - left;
    },
    isJumpHeld() {
      return (
        this.isDown("Space") ||
        this.isDown("ArrowUp") ||
        this.isDown("KeyW")
      );
    },
    isDropHeld() {
      return this.isDown("ArrowDown") || this.isDown("KeyS");
    },
    clear() {
      this.keys.clear();
      this.jumpBufferTimer = 0;
      this.jumpHeldPrev = false;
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

    if (code === "Backquote" || code === "F3") {
      event.preventDefault();
      game.debug = !game.debug;
      return;
    }

    if (code === "KeyH") {
      toggleInstructions();
      return;
    }

    // Close gameplay instructions overlay before handling other keys
    if (game.instructionsOpen) {
      if (code === "Escape" || code === "Enter" || code === "Space") {
        setInstructionsOpen(false);
      }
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
        return;
      }
      if (code === "KeyR") {
        startGame();
        return;
      }
      if (code === "KeyE" || code === "KeyF") {
        interactWithNearestBell();
        return;
      }
      if (code >= "Digit1" && code <= "Digit5") {
        const bellIndex = Number(code.slice(5)) - 1;
        const bell = game.entities.bells[bellIndex];
        if (bell) {
          ringBell(bell, 1);
        }
        return;
      }
      if (code === "Space" || code === "ArrowUp" || code === "KeyW") {
        input.jumpBufferTimer = PLAYER_CONFIG.JUMP_BUFFER_TIME;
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

    if (game.state === GAME_STATE.PLAYING) {
      const worldX = pos.x + game.camera.worldX;
      for (const bell of game.entities.bells) {
        const dist = Math.hypot(worldX - bell.x, pos.y - bell.y);
        if (dist <= bell.radius + 18) {
          ringBell(bell, worldX <= bell.x ? 1 : -1);
          break;
        }
      }
    }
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
    ambienceStarted: false,
    ambienceGain: null,
    unlock() {
      if (this.context) {
        if (this.context.state === "suspended") {
          this.context.resume().catch(() => {});
        }
        this.startAmbience();
        return;
      }
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.context = new AudioCtx();
        this.startAmbience();
      }
    },
    startAmbience() {
      if (this.ambienceStarted || !this.context) return;
      this.ambienceStarted = true;

      const master = this.context.createGain();
      master.gain.value = this.muted ? 0 : 1;
      master.connect(this.context.destination);
      this.ambienceGain = master;

      // Deep geothermal caldera rumble
      const drone = this.context.createOscillator();
      const droneGain = this.context.createGain();
      drone.type = "triangle";
      drone.frequency.value = 54;
      droneGain.gain.value = 0.028;
      drone.connect(droneGain);
      droneGain.connect(master);
      drone.start();

      // Haunting horror background music pad (slowly breathing A-diminished drone)
      [110.0, 130.81, 155.56].forEach((freq, idx) => {
        const pad = this.context.createOscillator();
        const padGain = this.context.createGain();
        pad.type = "sine";
        pad.frequency.value = freq;
        padGain.gain.value = idx === 0 ? 0.018 : 0.012;
        pad.connect(padGain);
        padGain.connect(master);
        pad.start();
      });

      // Soft filtered steam hiss
      const bufSize = this.context.sampleRate * 2;
      const noiseBuf = this.context.createBuffer(1, bufSize, this.context.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      const noise = this.context.createBufferSource();
      noise.buffer = noiseBuf;
      noise.loop = true;

      const filter = this.context.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = 880;
      filter.Q.value = 0.9;

      const noiseGain = this.context.createGain();
      noiseGain.gain.value = 0.014;

      noise.connect(filter);
      filter.connect(noiseGain);
      noiseGain.connect(master);
      noise.start();
    },
    setMuted(muted) {
      this.muted = muted;
      if (this.ambienceGain && this.context) {
        this.ambienceGain.gain.setTargetAtTime(muted ? 0 : 1, this.context.currentTime, 0.08);
      }
      const label = muted ? "Muted" : "Sound On";
      dom.muteBtn.textContent = label;
      dom.muteBtn.setAttribute("aria-pressed", String(muted));
      dom.menuMuteBtn.textContent = label;
      dom.menuMuteBtn.setAttribute("aria-pressed", String(muted));
    },
    playBell(freq, duration = 2.1, volume = 0.14) {
      if (this.muted || !this.context || this.context.state !== "running") return;
      const now = this.context.currentTime;
      const partials = [
        { mult: 1.0, type: "sine", vol: volume },
        { mult: 2.005, type: "triangle", vol: volume * 0.42 },
        { mult: 3.0, type: "sine", vol: volume * 0.18 },
      ];
      for (const part of partials) {
        const osc = this.context.createOscillator();
        const gain = this.context.createGain();
        osc.type = part.type;
        osc.frequency.setValueAtTime(freq * part.mult, now);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.exponentialRampToValueAtTime(part.vol, now + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0006, now + duration);
        osc.connect(gain);
        gain.connect(this.context.destination);
        osc.start(now);
        osc.stop(now + duration + 0.05);
      }
    },
    playEruption() {
      if (this.muted || !this.context || this.context.state !== "running") return;
      const now = this.context.currentTime;
      const osc = this.context.createOscillator();
      const gain = this.context.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(92, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.65);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.065, now + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.68);
      osc.connect(gain);
      gain.connect(this.context.destination);
      osc.start(now);
      osc.stop(now + 0.7);
      this.playSteamDisturbance();
    },
    playHazard() {
      this.playBell(88, 0.55, 0.18);
    },
    playChord(indices) {
      indices.forEach((idx, i) => {
        const freq = CONFIG.BELL_NOTES[idx] || 220;
        setTimeout(() => this.playBell(freq * 1.5, 1.4, 0.1), i * 70);
      });
    },
    playDiscord() {
      this.playBell(103.83, 0.45, 0.16);
      this.playBell(110.0, 0.45, 0.16);
    },
    playSuspenseCue() {
      if (this.muted || !this.context || this.context.state !== "running") return;
      const now = this.context.currentTime;
      [146.83, 151.5].forEach((freq) => {
        const osc = this.context.createOscillator();
        const gain = this.context.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, now);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.045, now + 0.6);
        gain.gain.exponentialRampToValueAtTime(0.0008, now + 2.4);
        osc.connect(gain);
        gain.connect(this.context.destination);
        osc.start(now);
        osc.stop(now + 2.5);
      });
    },
    playSteamDisturbance() {
      if (this.muted || !this.context || this.context.state !== "running") return;
      const now = this.context.currentTime;
      const bufSize = Math.floor(this.context.sampleRate * 0.8);
      const buf = this.context.createBuffer(1, bufSize, this.context.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      const src = this.context.createBufferSource();
      src.buffer = buf;

      const filter = this.context.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(420, now);
      filter.frequency.exponentialRampToValueAtTime(1350, now + 0.5);

      const gain = this.context.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.06, now + 0.12);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.78);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.context.destination);
      src.start(now);
      src.stop(now + 0.8);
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
    level: 1,
    level1Completed: false,
    score: 0,
    health: CONFIG.MAX_HEALTH,
    maxHealth: CONFIG.MAX_HEALTH,
    progress: 0,
    totalBells: CONFIG.GEYSER_COUNT,
    won: false,
    elapsed: 0,
    simTime: 0,
    lastHudSecond: -1,
    instructionsOpen: false,
    instructionsReturnState: null,
    damageFlash: 0,
    shakeTime: 0,
    transitionAlpha: 1,
    victoryTimer: 0,
    currentRoom: null,
    chord: {
      index: 0,
      step: 0,
      stepTimer: 0,
      completed: 0,
      feedbackText: "",
      feedbackType: "none", // "success" | "error" | "none"
      feedbackTimer: 0,
    },
    debug: false,
    fps: 0,
    frameCount: 0,
    fpsTimer: 0,
    camera: {
      x: 0,
      y: 0,
      targetX: 0,
      targetY: 0,
      worldX: 0,
    },
    atmosphere: {
      lightningFlash: 0,
      lightningCooldown: 7.5,
      thunderPulse: 0,
      mysteryCooldown: 7.0,
      shadowFigure: null,
    },
    player: null,
    entities: {
      stars: [],
      calderaFarPoints: [],
      calderaMidPoints: [],
      terracePoints: [],
      distantFumaroles: [],
      deadTrees: [],
      geysers: [],
      bells: [],
      stations: [],
      gates: [],
      bellWaves: [],
      bellPopups: [],
      platforms: [],
      chains: [],
      steamParticles: [],
      dustParticles: [],
      ashMotes: [],
      bubbles: [],
      fogBanks: [],
      foregroundRocks: [],
    },
  };

  function createPlayer() {
    return {
      x: PLAYER_CONFIG.SPAWN_X,
      y: PLAYER_CONFIG.SPAWN_Y,
      width: PLAYER_CONFIG.WIDTH,
      height: PLAYER_CONFIG.HEIGHT,
      vx: 0,
      vy: 0,
      facing: 1, // 1 = right, -1 = left
      onGround: false,
      standingPlatform: null,
      touchingWall: 0, // -1 = left wall, 1 = right wall, 0 = none
      touchingCeiling: false,
      groundContact: {
        grounded: false,
        platformId: null,
        platformKind: null,
        surfaceY: null,
        distanceToGround: Infinity,
      },
      coyoteTimer: 0,
      dropThroughTimer: 0,
      dropThroughPlatformId: null,
      respawnFlash: 0,
      eruptionHitCooldown: 0,

      // Animation state
      animState: "idle", // idle | run | jump | fall | land
      animTime: 0,
      runCycle: 0,
      stepDustAccum: 0,
      landTimer: 0,
      strikeTimer: 0,
      scaleX: 1,
      scaleY: 1,
      cloakAngle: 0,
      lanternSwing: 0,
      blinkTimer: 2.8,
      isBlinking: false,
    };
  }

  function spawnDustBurst(x, y, count, options = {}) {
    const spreadX = options.spreadX ?? 75;
    const minVy = options.minVy ?? -85;
    const maxVy = options.maxVy ?? -20;
    const color = options.color ?? "178, 188, 156";
    const baseRadius = options.radius ?? 4;

    for (let i = 0; i < count; i++) {
      const side = count > 1 ? (i / (count - 1)) * 2 - 1 : 0;
      game.entities.dustParticles.push({
        x: x + side * 6 + (Math.random() - 0.5) * 6,
        y: y - Math.random() * 4,
        vx: side * spreadX * (0.5 + Math.random() * 0.7) + (Math.random() - 0.5) * 24,
        vy: minVy + Math.random() * (maxVy - minVy),
        radius: baseRadius + Math.random() * 3.5,
        age: 0,
        lifetime: 0.28 + Math.random() * 0.24,
        color,
      });
    }
  }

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
    const bellYPositions = [386, 374, 406, 370, 382];

    const geysers = ventPositions.map((x, i) => ({
      index: i,
      x,
      baseY: CONFIG.WATER_LEVEL_Y + 18,
      height: ventHeights[i],
      width: ventWidths[i],
      phase: i * 1.28,
      pulse: 0,
      steamSurge: 0,
      cycleDuration: (i >= 3 ? 3.2 : i >= 1 ? 4.8 : 6.5) * (game.level === 2 ? 0.78 : 1), // Progressive eruption speed
      cycleTimer: i * 1.3,
      pressurePhase: "idle", // "idle" | "warning" | "erupting"
      pressureRatio: 0,
      gentle: game.level === 1 && i === 0, // All vents active in Level 2
      tilt: (i - 2) * 0.018, // Slight unsettling inward lean
      hasBell: true,
      attuned: false,
      attuneFlash: 0,
    }));

    // Interactive tuned carillon bells suspended on each vent rig
    const bells = geysers.map((vent, i) => ({
      index: i,
      ventIndex: i,
      x: vent.x,
      y: bellYPositions[i],
      radius: 20,
      note: CONFIG.BELL_NOTES[i],
      label: CONFIG.BELL_LABELS[i],
      attuned: false,
      inRange: false,
      hovered: false,
      swingAngle: 0,
      swingVel: 0,
      strikeScale: 1,
      ringTimer: 0,
      cooldown: 0,
    }));

    // Structured playable ground surfaces & platforms (ready for collision physics)
    const platforms = game.level === 2
      ? [
          { id: "l2_left_bank", kind: "ground_bank", label: "Obsidian Bank", x: -20, y: 516, width: 210, height: 220, solid: true, oneWay: false, glow: 0.25 },
          { id: "l2_slab_1", kind: "basalt_slab", label: "Cinder Slab I", x: 240, y: 472, width: 120, height: 26, solid: true, oneWay: false, glow: 0.5 },
          { id: "l2_catwalk_1", kind: "catwalk", label: "Abyssal Catwalk I", x: 420, y: 392, width: 170, height: 16, solid: false, oneWay: true, glow: 0.2, baseX: 420, moveAmpX: 55, moveSpeed: 1.5, movePhase: 0 },
          { id: "l2_slab_2", kind: "basalt_slab", label: "Sump Slab", x: 660, y: 520, width: 130, height: 28, solid: true, oneWay: false, glow: 0.65 },
          { id: "l2_altar_mid", kind: "altar", label: "Sump Altar", x: 860, y: 430, width: 160, height: 30, solid: false, oneWay: true, glow: 0.85 },
          { id: "l2_ledge_high", kind: "sinter_ledge", label: "Fracture Ledge", x: 1100, y: 340, width: 170, height: 24, solid: false, oneWay: true, glow: 0.4 },
          { id: "l2_slab_3", kind: "basalt_slab", label: "Fracture Slab", x: 1360, y: 490, width: 130, height: 28, solid: true, oneWay: false, glow: 0.6 },
          { id: "l2_catwalk_2", kind: "catwalk", label: "Abyssal Catwalk II", x: 1580, y: 390, width: 190, height: 16, solid: false, oneWay: true, glow: 0.3, baseX: 1580, moveAmpX: 65, moveSpeed: 1.8, movePhase: 1.6 },
          { id: "l2_slab_4", kind: "basalt_slab", label: "Crown Approach", x: 1850, y: 460, width: 130, height: 28, solid: true, oneWay: false, glow: 0.7 },
          { id: "l2_crown_altar", kind: "altar", label: "Abyssal Crown", x: 2140, y: 310, width: 240, height: 32, solid: false, oneWay: true, glow: 0.95 },
        ]
      : [
      // Ground banks anchoring the basin left & right (fully solid)
      {
        id: "ground_left_bank",
        kind: "ground_bank",
        label: "Left Basalt Bank",
        x: -20,
        y: 506,
        width: 222,
        height: 230,
        solid: true,
        oneWay: false,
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
        solid: true,
        oneWay: false,
        edgeStyle: "cragged",
        glow: 0.4,
      },
      // Elevated sinter ledges flanking the basin cliffs (one-way jump-through)
      {
        id: "ledge_left_upper",
        kind: "sinter_ledge",
        label: "West Sinter Ledge",
        x: 68,
        y: 398,
        width: 176,
        height: 26,
        solid: false,
        oneWay: true,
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
        solid: false,
        oneWay: true,
        glow: 0.3,
      },
      // Stepping wet basalt slabs anchored in the pool (fully solid stone)
      {
        id: "slab_west",
        kind: "basalt_slab",
        label: "West Stepping Slab",
        x: 224,
        y: 548,
        width: 146,
        height: 30,
        solid: true,
        oneWay: false,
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
        solid: true,
        oneWay: false,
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
        solid: true,
        oneWay: false,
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
        solid: true,
        oneWay: false,
        glow: 0.5,
      },
      // Central ritual/carillon altar stone rising around the middle vent (one-way)
      {
        id: "altar_center",
        kind: "altar",
        label: "Carillon Altar",
        x: 562,
        y: 472,
        width: 156,
        height: 34,
        solid: false,
        oneWay: true,
        glow: 0.85,
      },
      // Weathered riveted-iron catwalk bridges connecting the mid-level ledges (one-way)
      {
        id: "catwalk_west",
        kind: "catwalk",
        label: "West Iron Catwalk",
        x: 282,
        y: 432,
        width: 196,
        height: 16,
        solid: false,
        oneWay: true,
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
        solid: false,
        oneWay: true,
        glow: 0.15,
      },
      // Newly unlockable East Sanctum platforms behind the East Acoustic Gate
      {
        id: "sanctum_east_bridge",
        kind: "catwalk",
        label: "East Sanctum Bridge",
        x: 1030,
        y: 314,
        width: 140,
        height: 16,
        solid: false,
        oneWay: true,
        glow: 0.35,
      },
      {
        id: "sanctum_east_altar",
        kind: "altar",
        label: "East Sanctum Perch",
        x: 1126,
        y: 236,
        width: 130,
        height: 24,
        solid: false,
        oneWay: true,
        glow: 0.9,
      },
      // Extended eastern basin platforms (x: 1280..2560)
      {
        id: "glaze_slab_1",
        kind: "basalt_slab",
        label: "Glaze Slab I",
        x: 1330,
        y: 520,
        width: 140,
        height: 28,
        solid: true,
        oneWay: false,
        glow: 0.5,
      },
      {
        id: "glaze_catwalk",
        kind: "catwalk",
        label: "Glaze Catwalk",
        x: 1520,
        y: 430,
        width: 210,
        height: 16,
        solid: false,
        oneWay: true,
        glow: 0.25,
      },
      {
        id: "glaze_slab_2",
        kind: "basalt_slab",
        label: "Glaze Slab II",
        x: 1780,
        y: 510,
        width: 130,
        height: 28,
        solid: true,
        oneWay: false,
        glow: 0.6,
      },
      {
        id: "deep_caldera_ledge",
        kind: "sinter_ledge",
        label: "Deep Caldera Ledge",
        x: 1960,
        y: 420,
        width: 180,
        height: 24,
        solid: false,
        oneWay: true,
        glow: 0.45,
      },
      {
        id: "deep_caldera_altar",
        kind: "altar",
        label: "Deep Caldera Altar",
        x: 2220,
        y: 340,
        width: 220,
        height: 30,
        solid: false,
        oneWay: true,
        glow: 0.95,
      },
    ];

    // Multiple carillon stations forming interconnected puzzle routes
    const stations = [
      {
        id: "station_west",
        label: "West Basin Station",
        x: 136,
        y: 506,
        chordIndex: 0,
        gateId: "gate_west_altar",
        solved: false,
      },
      {
        id: "station_center",
        label: "Altar Station",
        x: 640,
        y: 472,
        chordIndex: 1,
        gateId: "gate_east_sanctum",
        solved: false,
      },
      {
        id: "station_east",
        label: "Sanctum Station",
        x: 1190,
        y: 236,
        chordIndex: 2,
        gateId: null,
        solved: false,
      },
      {
        id: "station_deep",
        label: "Deep Caldera Station",
        x: 2330,
        y: 340,
        chordIndex: 3,
        gateId: null,
        solved: false,
      },
    ];

    // Locked acoustic gates connected to chord combinations
    const gates = [
      {
        id: "gate_west_altar",
        x: 526,
        y: 312,
        width: 24,
        height: 214,
        chordIndex: 0,
        chordName: CONFIG.CHORD_SEQUENCES[0].name,
        unlocked: false,
        openProgress: 0,
      },
      {
        id: "gate_east_sanctum",
        x: 996,
        y: 242,
        width: 24,
        height: 256,
        chordIndex: 1,
        chordName: CONFIG.CHORD_SEQUENCES[1].name,
        unlocked: false,
        openProgress: 0,
      },
      {
        id: "gate_final_crown",
        x: 2180,
        y: 160,
        width: 28,
        height: 210,
        chordIndex: 3,
        chordName: CONFIG.CHORD_SEQUENCES[3].name,
        unlocked: false,
        openProgress: 0,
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
      bells,
      stations,
      gates,
      bellWaves: [],
      bellPopups: [],
      platforms,
      chains,
      steamParticles,
      dustParticles: [],
      ashMotes,
      bubbles,
      fogBanks,
      foregroundRocks,
    };
  }

  function formatTime(totalSeconds) {
    const secs = Math.max(0, Math.floor(totalSeconds));
    const mins = Math.floor(secs / 60);
    const rem = secs % 60;
    return `${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
  }

  function resetGameState() {
    game.score = 0;
    game.health = CONFIG.MAX_HEALTH;
    game.maxHealth = CONFIG.MAX_HEALTH;
    game.progress = 0;
    game.totalBells = CONFIG.GEYSER_COUNT;
    game.won = false;
    game.elapsed = 0;
    game.lastHudSecond = -1;
    game.damageFlash = 0;
    game.shakeTime = 0;
    game.victoryTimer = 0;
    game.chord = {
      index: 0,
      step: 0,
      completed: 0,
      feedbackText: "",
      feedbackType: "none",
      feedbackTimer: 0,
    };
    game.entities = createWorldEntities();
    game.player = createPlayer();
    updateGroundDetection(game.player, null);
    syncHud();
  }

  function setInstructionsOpen(open) {
    if (open === game.instructionsOpen) return;

    if (open) {
      game.instructionsReturnState = game.state;
      game.instructionsOpen = true;
      // Suspend active play cleanly while reading gameplay instructions
      if (game.state === GAME_STATE.PLAYING) {
        game.state = GAME_STATE.PAUSED;
        input.clear();
      }
      dom.menuOverlay.hidden = true;
      dom.pauseOverlay.hidden = true;
      dom.instructionsOverlay.hidden = false;
      dom.closeInstructionsBtn.focus({ preventScroll: true });
    } else {
      game.instructionsOpen = false;
      dom.instructionsOverlay.hidden = true;
      const ret = game.instructionsReturnState || game.state;
      game.instructionsReturnState = null;
      setState(ret);
    }
  }

  function toggleInstructions() {
    if (game.state === GAME_STATE.GAME_OVER && !game.instructionsOpen) return;
    setInstructionsOpen(!game.instructionsOpen);
  }

  function setState(nextState) {
    game.instructionsOpen = false;
    game.instructionsReturnState = null;
    dom.instructionsOverlay.hidden = true;

    game.state = nextState;

    dom.hud.hidden = nextState === GAME_STATE.MENU;
    dom.hudControlsBar.hidden = nextState !== GAME_STATE.PLAYING;
    dom.menuOverlay.hidden = nextState !== GAME_STATE.MENU;
    dom.pauseOverlay.hidden = nextState !== GAME_STATE.PAUSED;
    dom.gameOverOverlay.hidden = nextState !== GAME_STATE.GAME_OVER;

    syncHud();

    if (nextState === GAME_STATE.GAME_OVER) {
      dom.gameOverEyebrow.textContent = game.won ? `Level ${game.level} Complete` : "Run Failed";
      dom.gameOverTitle.textContent = game.won
        ? (game.level === 1 ? "Basin Attuned" : "Abyssal Sump Mastered")
        : "Claimed by the Basin";
      dom.playAgainBtn.textContent = game.won && game.level === 1 ? "Level 2" : "Restart";
      dom.finalScore.textContent = String(game.score);
      dom.finalProgress.textContent = `${game.progress}/${game.totalBells}`;
      dom.finalTime.textContent = formatTime(game.elapsed);
    }

    if (nextState === GAME_STATE.PLAYING) {
      dom.canvas.focus({ preventScroll: true });
    } else {
      input.clear();
    }
  }

  function startGame(level = game.level || 1) {
    game.level = level;
    audio.unlock();
    resetGameState();
    game.transitionAlpha = 1;
    setState(GAME_STATE.PLAYING);
  }

  function syncHud() {
    const formattedTime = formatTime(game.elapsed);
    dom.scoreValue.textContent = String(game.score);
    dom.timeValue.textContent = formattedTime;
    dom.healthValue.textContent = `${game.health}/${game.maxHealth}`;
    dom.progressValue.textContent = `${game.progress}/${game.totalBells}`;

    const pct = game.totalBells > 0 ? (game.progress / game.totalBells) * 100 : 0;
    dom.progressFill.style.width = `${pct.toFixed(1)}%`;
    dom.progressTrack.setAttribute("aria-valuenow", String(game.progress));
    dom.progressTrack.setAttribute("aria-valuemax", String(game.totalBells));

    dom.healthPips.setAttribute("aria-valuenow", String(game.health));
    const pips = dom.healthPips.children;
    for (let i = 0; i < pips.length; i++) {
      const active = i < game.health;
      pips[i].classList.toggle("active", active && game.health > 1);
      pips[i].classList.toggle("low", active && game.health === 1);
    }

    dom.pauseHealth.textContent = `${game.health}/${game.maxHealth}`;
    dom.pauseProgress.textContent = `${game.progress}/${game.totalBells}`;
    dom.pauseTime.textContent = formattedTime;
  }

  // ---------------------------------------------------------------------------
  // 7. Fixed-Timestep Simulation, Swept AABB Collisions & Ground Detection
  // ---------------------------------------------------------------------------

  function rectsOverlap(ax, ay, aw, ah, bx, by, bw, bh) {
    return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
  }

  function isPlatformIgnored(p, plat) {
    return plat.oneWay && p.dropThroughTimer > 0 && p.dropThroughPlatformId === plat.id;
  }

  function resolveHorizontalCollisions(p, prevX) {
    p.touchingWall = 0;

    // World horizontal boundaries across the 2560px basin
    if (p.x < 8) {
      p.x = 8;
      p.vx = Math.max(0, p.vx);
      p.touchingWall = -1;
    } else if (p.x + p.width > CONFIG.WORLD_WIDTH - 8) {
      p.x = CONFIG.WORLD_WIDTH - 8 - p.width;
      p.vx = Math.min(0, p.vx);
      p.touchingWall = 1;
    }

    const prevLeft = prevX;
    const prevRight = prevX + p.width;

    for (const plat of game.entities.platforms) {
      if (!plat.solid) continue;
      if (!rectsOverlap(p.x, p.y, p.width, p.height, plat.x, plat.y, plat.width, plat.height)) {
        continue;
      }

      // Skip tiny bottom-edge overlaps so landing on corners never snags sideways
      if (p.y + p.height - plat.y <= 4) {
        continue;
      }

      if (p.vx >= 0 && prevRight <= plat.x + 2) {
        p.x = plat.x - p.width;
        p.vx = 0;
        p.touchingWall = 1;
      } else if (p.vx <= 0 && prevLeft >= plat.x + plat.width - 2) {
        p.x = plat.x + plat.width;
        p.vx = 0;
        p.touchingWall = -1;
      } else {
        // Penetration fallback: push out along the shallowest horizontal side
        const pushLeft = p.x + p.width - plat.x;
        const pushRight = plat.x + plat.width - p.x;
        if (pushLeft < pushRight) {
          p.x = plat.x - p.width;
          if (p.vx > 0) p.vx = 0;
          p.touchingWall = 1;
        } else {
          p.x = plat.x + plat.width;
          if (p.vx < 0) p.vx = 0;
          p.touchingWall = -1;
        }
      }
    }

    // Solid collision against locked acoustic gates
    for (const gate of game.entities.gates) {
      if (gate.openProgress >= 0.85) continue;
      if (!rectsOverlap(p.x, p.y, p.width, p.height, gate.x, gate.y, gate.width, gate.height)) {
        continue;
      }
      if (p.vx >= 0 && prevRight <= gate.x + 2) {
        p.x = gate.x - p.width;
        p.vx = 0;
        p.touchingWall = 1;
      } else if (p.vx <= 0 && prevLeft >= gate.x + gate.width - 2) {
        p.x = gate.x + gate.width;
        p.vx = 0;
        p.touchingWall = -1;
      } else {
        const pushLeft = p.x + p.width - gate.x;
        const pushRight = gate.x + gate.width - p.x;
        if (pushLeft < pushRight) {
          p.x = gate.x - p.width;
          if (p.vx > 0) p.vx = 0;
          p.touchingWall = 1;
        } else {
          p.x = gate.x + gate.width;
          if (p.vx < 0) p.vx = 0;
          p.touchingWall = -1;
        }
      }
    }
  }

  function resolveVerticalCollisions(p, prevY) {
    p.touchingCeiling = false;

    // World ceiling clamp
    if (p.y < 0) {
      p.y = 0;
      if (p.vy < 0) p.vy = 0;
      p.touchingCeiling = true;
    }

    const prevTop = prevY;
    const prevBottom = prevY + p.height;
    const inset = PLAYER_CONFIG.FOOT_INSET;
    const footLeft = p.x + inset;
    const footRight = p.x + p.width - inset;

    let landedPlatform = null;

    for (const plat of game.entities.platforms) {
      if (isPlatformIgnored(p, plat)) continue;
      if (footRight <= plat.x || footLeft >= plat.x + plat.width) continue;

      if (p.vy >= 0) {
        const nextBottom = p.y + p.height;
        const snapLimit = plat.oneWay
          ? plat.y + PLAYER_CONFIG.ONE_WAY_SNAP_TOLERANCE
          : plat.y + Math.max(PLAYER_CONFIG.ONE_WAY_SNAP_TOLERANCE, p.vy * CONFIG.FIXED_STEP + 4);

        if (prevBottom <= snapLimit && nextBottom >= plat.y) {
          if (!landedPlatform || plat.y < landedPlatform.y) {
            p.y = plat.y - p.height;
            p.vy = 0;
            landedPlatform = plat;
          }
        }
      } else if (plat.solid) {
        // Solid ceiling collision prevents jumping up through solid rock overhangs
        if (prevTop >= plat.y + plat.height - 4 && p.y <= plat.y + plat.height) {
          p.y = plat.y + plat.height;
          p.vy = 0;
          p.touchingCeiling = true;
        }
      }
    }

    return landedPlatform;
  }

  function updateGroundDetection(p, landedPlatform) {
    const inset = PLAYER_CONFIG.FOOT_INSET;
    const probeX = p.x + inset;
    const probeW = p.width - inset * 2;
    const probeY = p.y + p.height;
    const probeH = PLAYER_CONFIG.GROUND_PROBE_DEPTH;

    let standing = landedPlatform;

    // Dedicated foot-probe sensor keeps ground detection rock-solid even when vy === 0
    if (!standing && p.vy >= 0) {
      for (const plat of game.entities.platforms) {
        if (isPlatformIgnored(p, plat)) continue;
        if (
          rectsOverlap(probeX, probeY - 1, probeW, probeH + 1, plat.x, plat.y, plat.width, 6) &&
          Math.abs(probeY - plat.y) <= probeH + 1
        ) {
          standing = plat;
          p.y = plat.y - p.height;
          p.vy = 0;
          break;
        }
      }
    }

    // Ray-probe downward for nearest surface beneath feet (shadow & distance readout)
    let nearestSurfaceY = CONFIG.WATER_LEVEL_Y + 4;
    let nearestPlat = null;
    for (const plat of game.entities.platforms) {
      if (isPlatformIgnored(p, plat)) continue;
      if (probeX + probeW <= plat.x || probeX >= plat.x + plat.width) continue;
      if (plat.y >= probeY - 1 && plat.y < nearestSurfaceY) {
        nearestSurfaceY = plat.y;
        nearestPlat = plat;
      }
    }

    p.onGround = standing !== null;
    p.standingPlatform = standing;
    p.groundContact.grounded = p.onGround;
    p.groundContact.platformId = standing ? standing.id : (nearestPlat ? nearestPlat.id : null);
    p.groundContact.platformKind = standing ? standing.kind : (nearestPlat ? nearestPlat.kind : "water");
    p.groundContact.surfaceY = standing ? standing.y : nearestSurfaceY;
    p.groundContact.distanceToGround = Math.max(0, p.groundContact.surfaceY - probeY);
  }

  function updatePlayer(dt) {
    const p = game.player;
    if (!p) return;

    const canControl = game.state === GAME_STATE.PLAYING;
    const moveAxis = canControl ? input.getMoveAxis() : 0;
    const jumpHeld = canControl ? input.isJumpHeld() : false;
    const dropHeld = canControl ? input.isDropHeld() : false;

    if (input.jumpBufferTimer > 0) {
      input.jumpBufferTimer = Math.max(0, input.jumpBufferTimer - dt);
    }
    if (p.dropThroughTimer > 0) {
      p.dropThroughTimer = Math.max(0, p.dropThroughTimer - dt);
      if (p.dropThroughTimer === 0) {
        p.dropThroughPlatformId = null;
      }
    }
    if (p.respawnFlash > 0) {
      p.respawnFlash = Math.max(0, p.respawnFlash - dt);
    }
    if (p.eruptionHitCooldown > 0) {
      p.eruptionHitCooldown = Math.max(0, p.eruptionHitCooldown - dt);
    }
    if (p.landTimer > 0) {
      p.landTimer = Math.max(0, p.landTimer - dt);
    }
    if (p.strikeTimer > 0) {
      p.strikeTimer = Math.max(0, p.strikeTimer - dt);
    }

    // Determine current room friction state (Deep Caldera alternates friction every 5.5s)
    const playerCenterX = p.x + p.width * 0.5;
    const baseRoom = CONFIG.ROOMS.find((r) => playerCenterX >= r.xMin && playerCenterX < r.xMax) || CONFIG.ROOMS[0];
    let effectiveMode = baseRoom.mode;
    let effectiveLabel = baseRoom.stateLabel;
    let effectiveAccent = baseRoom.accent;

    if (baseRoom.id === "room_deep_caldera") {
      const shiftHigh = Math.floor(game.simTime / 5.5) % 2 === 1;
      effectiveMode = shiftHigh ? "high_friction" : "zero_friction";
      effectiveLabel = shiftHigh ? "SHIFTING · HIGH FRICTION" : "SHIFTING · ZERO FRICTION";
      effectiveAccent = shiftHigh ? "#d9924c" : "#6dd3d8";
    }
    game.currentRoom = { ...baseRoom, mode: effectiveMode, stateLabel: effectiveLabel, accent: effectiveAccent };

    let maxMoveSpeed = PLAYER_CONFIG.MOVE_SPEED;
    let groundAccel = PLAYER_CONFIG.GROUND_ACCEL;
    let groundTurnAccel = PLAYER_CONFIG.GROUND_TURN_ACCEL;
    let groundFriction = PLAYER_CONFIG.GROUND_FRICTION;

    if (effectiveMode === "high_friction") {
      maxMoveSpeed *= 0.68;
      groundAccel *= 0.58;
      groundTurnAccel *= 0.85;
      groundFriction *= 2.6;
    } else if (effectiveMode === "zero_friction") {
      groundAccel *= 0.42;
      groundTurnAccel *= 0.32;
      groundFriction = 0;
    }

    // Responsive horizontal movement adapted to current room friction state
    const nearApex = !p.onGround && Math.abs(p.vy) < PLAYER_CONFIG.APEX_THRESHOLD;
    const reversing = moveAxis !== 0 && p.vx !== 0 && Math.sign(p.vx) !== moveAxis;
    let accel;
    if (p.onGround) {
      accel = reversing ? groundTurnAccel : groundAccel;
    } else {
      accel = reversing ? PLAYER_CONFIG.AIR_TURN_ACCEL : PLAYER_CONFIG.AIR_ACCEL;
      if (nearApex) accel *= PLAYER_CONFIG.APEX_AIR_ACCEL_MULT;
    }
    const decel = p.onGround ? groundFriction : PLAYER_CONFIG.AIR_DRAG;

    if (moveAxis !== 0) {
      p.vx += moveAxis * accel * dt;
      if (Math.abs(p.vx) > maxMoveSpeed) {
        p.vx = Math.sign(p.vx) * maxMoveSpeed;
      }
      p.facing = moveAxis;
    } else if (decel > 0) {
      if (Math.abs(p.vx) <= decel * dt) {
        p.vx = 0;
      } else {
        p.vx -= Math.sign(p.vx) * decel * dt;
      }
    }

    // Targeted one-way platform drop-through (only disables the platform beneath feet)
    if (
      canControl &&
      dropHeld &&
      p.onGround &&
      p.standingPlatform &&
      p.standingPlatform.oneWay
    ) {
      p.dropThroughPlatformId = p.standingPlatform.id;
      p.dropThroughTimer = PLAYER_CONFIG.DROP_THROUGH_TIME;
      p.onGround = false;
      p.standingPlatform = null;
      p.coyoteTimer = 0;
      p.y += 4;
      p.vy = 85;
    }

    // Coyote time allows forgiving jumps right after stepping off a ledge
    if (p.onGround) {
      p.coyoteTimer = PLAYER_CONFIG.COYOTE_TIME;
    } else {
      p.coyoteTimer = Math.max(0, p.coyoteTimer - dt);
    }

    // Execute buffered jump if grounded or inside coyote window
    if (canControl && input.jumpBufferTimer > 0 && p.coyoteTimer > 0) {
      p.vy = PLAYER_CONFIG.JUMP_VELOCITY;
      p.onGround = false;
      p.standingPlatform = null;
      p.coyoteTimer = 0;
      input.jumpBufferTimer = 0;
      p.scaleX = 0.82;
      p.scaleY = 1.2;
      p.landTimer = 0;
      spawnDustBurst(p.x + p.width * 0.5, p.y + p.height, 6, {
        spreadX: 85,
        minVy: -65,
        maxVy: -15,
      });
    }

    // Variable jump height (short-hop when releasing jump while ascending)
    if (!jumpHeld && input.jumpHeldPrev && p.vy < -180) {
      p.vy *= PLAYER_CONFIG.JUMP_CUT_MULT;
    }
    input.jumpHeldPrev = jumpHeld;

    // Asymmetric gravity with subtle apex hang-time for crisp platform landings
    let gravMult = 1;
    if (nearApex) {
      gravMult = PLAYER_CONFIG.APEX_GRAVITY_MULT;
    } else if (p.vy > 0) {
      gravMult = PLAYER_CONFIG.FALL_GRAVITY_MULT;
    }
    p.vy = Math.min(PLAYER_CONFIG.MAX_FALL_SPEED, p.vy + PLAYER_CONFIG.GRAVITY * gravMult * dt);

    // Axis-separated swept AABB movement & collision resolution
    const prevX = p.x;
    const prevY = p.y;
    const wasOnGround = p.onGround;
    const impactVy = p.vy;

    p.x += p.vx * dt;
    resolveHorizontalCollisions(p, prevX);

    p.y += p.vy * dt;
    const landedPlatform = resolveVerticalCollisions(p, prevY);

    // Dedicated foot-probe ground detection & downward surface projection
    updateGroundDetection(p, landedPlatform);

    // Landing impact squash & dust puff
    if (!wasOnGround && p.onGround && impactVy > 130) {
      const intensity = Math.min(1, impactVy / 680);
      p.scaleX = 1 + 0.24 * intensity;
      p.scaleY = 1 - 0.22 * intensity;
      p.landTimer = 0.14;
      spawnDustBurst(p.x + p.width * 0.5, p.y + p.height, Math.round(5 + intensity * 4), {
        spreadX: 95 + intensity * 40,
        minVy: -90,
        maxVy: -20,
      });
    }

    // Eruption route-blocking & damage consequences (skip gentle starter vent)
    if (canControl && p.eruptionHitCooldown <= 0) {
      for (const vent of game.entities.geysers) {
        if (vent.gentle || vent.pressurePhase !== "erupting") continue;
        const topY = vent.baseY - vent.height;
        const jetX = vent.x - 16;
        const jetY = topY - 140;
        const jetW = 32;
        const jetH = 140;
        if (rectsOverlap(p.x, p.y, p.width, p.height, jetX, jetY, jetW, jetH)) {
          const pushDir = p.x + p.width * 0.5 < vent.x ? -1 : 1;
          p.vx = pushDir * 320;
          p.vy = -260;
          p.onGround = false;
          p.eruptionHitCooldown = 1.1;
          p.respawnFlash = 0.7;
          game.health = Math.max(0, game.health - 1);
          game.damageFlash = 0.72;
          game.shakeTime = 0.28;
          audio.playHazard();
          syncHud();

          if (game.health <= 0) {
            game.won = false;
            setState(GAME_STATE.GAME_OVER);
            return;
          }
          break;
        }
      }
    }

    // Boiling pool hazard: lose 1 vitality, flash screen, respawn or end run
    if (canControl && p.y > CONFIG.WATER_LEVEL_Y + 26) {
      spawnDustBurst(p.x + p.width * 0.5, CONFIG.WATER_LEVEL_Y + 4, 14, {
        spreadX: 140,
        minVy: -220,
        maxVy: -60,
        color: "198, 210, 148",
        radius: 6,
      });
      audio.playHazard();
      game.health = Math.max(0, game.health - 1);
      game.damageFlash = 0.72;
      game.shakeTime = 0.28;
      syncHud();

      if (game.health <= 0) {
        game.won = false;
        setState(GAME_STATE.GAME_OVER);
        return;
      }

      p.x = PLAYER_CONFIG.SPAWN_X;
      p.y = PLAYER_CONFIG.SPAWN_Y;
      p.vx = 0;
      p.vy = 0;
      p.facing = 1;
      p.touchingWall = 0;
      p.touchingCeiling = false;
      p.dropThroughTimer = 0;
      p.dropThroughPlatformId = null;
      p.respawnFlash = 0.85;
      updateGroundDetection(p, null);
      p.coyoteTimer = PLAYER_CONFIG.COYOTE_TIME;
    }

    // Direct touch/jump strike on carillon bells
    if (canControl) {
      const centerX = p.x + p.width * 0.5;
      const centerY = p.y + p.height * 0.5;
      for (const bell of game.entities.bells) {
        const dist = Math.hypot(centerX - bell.x, centerY - bell.y);
        if (dist <= bell.radius + 16 && bell.cooldown <= 0) {
          ringBell(bell, centerX <= bell.x ? 1 : -1);
          if (game.state !== GAME_STATE.PLAYING) return;
        }
      }
    }

    // Smooth squash & stretch recovery toward (1, 1)
    const squashRate = Math.min(1, dt * 13);
    p.scaleX += (1 - p.scaleX) * squashRate;
    p.scaleY += (1 - p.scaleY) * squashRate;

    // Animation state machine & procedural limb/cloak motion
    p.animTime += dt;
    if (!p.onGround) {
      p.animState = p.vy < 0 ? "jump" : "fall";
    } else if (p.landTimer > 0 && Math.abs(p.vx) < 40) {
      p.animState = "land";
    } else if (Math.abs(p.vx) > 22) {
      p.animState = "run";
      const speedRatio = Math.abs(p.vx) / PLAYER_CONFIG.MOVE_SPEED;
      p.runCycle += dt * (8.5 + speedRatio * 5.2);
      p.stepDustAccum += dt * speedRatio;
      if (p.stepDustAccum >= 0.22) {
        p.stepDustAccum = 0;
        spawnDustBurst(p.x + p.width * 0.5 - p.facing * 5, p.y + p.height, 2, {
          spreadX: 38,
          minVy: -42,
          maxVy: -10,
          radius: 3,
        });
      }
    } else {
      p.animState = "idle";
      p.stepDustAccum = 0.16;
    }

    // Secondary motion in local facing space (+angle trails backward/left & up)
    const forwardSpeedNorm = Math.min(1, Math.abs(p.vx) / PLAYER_CONFIG.MOVE_SPEED);
    const windBreeze = Math.sin(game.simTime * 2.4) * 0.09;
    const targetCloak = p.onGround
      ? 0.08 + forwardSpeedNorm * 0.48 + windBreeze
      : Math.max(-0.18, Math.min(0.95, 0.25 + p.vy * 0.0011 + forwardSpeedNorm * 0.25));
    p.cloakAngle += (targetCloak - p.cloakAngle) * Math.min(1, dt * 10);

    const targetLantern = 0.06 + forwardSpeedNorm * 0.34 + Math.sin(game.simTime * 2.1) * 0.07;
    p.lanternSwing += (targetLantern - p.lanternSwing) * Math.min(1, dt * 8);

    // Occasional subtle eye blink
    p.blinkTimer -= dt;
    if (p.blinkTimer <= 0) {
      if (p.isBlinking) {
        p.isBlinking = false;
        p.blinkTimer = 2.4 + Math.random() * 3.8;
      } else {
        p.isBlinking = true;
        p.blinkTimer = 0.11;
      }
    }
  }

  function ringBell(bell, impulseDir = 1) {
    if (!bell || bell.cooldown > 0) return;

    const vent = game.entities.geysers[bell.ventIndex];
    bell.cooldown = 0.28;
    bell.ringTimer = 1.1;
    bell.strikeScale = 1.2;
    bell.swingVel += impulseDir * 6.5;
    if (game.player) {
      game.player.strikeTimer = 0.26;
    }

    if (vent) {
      vent.steamSurge = 1.0;
    }

    audio.playBell(bell.note);

    game.entities.bellWaves.push({
      x: bell.x,
      y: bell.y,
      radius: 14,
      maxRadius: 110,
      age: 0,
      lifetime: 0.7,
      attuned: bell.attuned,
    });

    game.entities.bellPopups.push({
      x: bell.x,
      y: bell.y - 36,
      text: `♪ ${bell.label}`,
      age: 0,
      lifetime: 0.95,
    });

    spawnDustBurst(bell.x, bell.y, 10, {
      spreadX: 110,
      minVy: -150,
      maxVy: -40,
      color: "242, 212, 124",
      radius: 4,
    });

    if (!bell.attuned) {
      bell.attuned = true;
      if (vent) {
        vent.attuned = true;
        vent.attuneFlash = 1.0;
      }
      game.progress += 1;
      game.score += CONFIG.BELL_SCORE;
      syncHud();

      if (game.progress >= game.totalBells) {
        game.won = true;
        setState(GAME_STATE.GAME_OVER);
        return;
      }
    }

    // Chord sequence detection & rejection
    const activeChord = CONFIG.CHORD_SEQUENCES[game.chord.index];
    if (activeChord) {
      const expectedBellIndex = activeChord.notes[game.chord.step];
      if (bell.index === expectedBellIndex) {
        game.chord.step += 1;
        game.chord.stepTimer = game.level === 2 ? 5.2 : CONFIG.CHORD_STEP_TIMEOUT;
        if (game.chord.step >= activeChord.notes.length) {
          const completedIdx = game.chord.index;
          game.chord.completed += 1;
          game.chord.step = 0;
          game.chord.stepTimer = 0;
          game.chord.index = (game.chord.index + 1) % CONFIG.CHORD_SEQUENCES.length;
          game.chord.feedbackText = `${activeChord.name.toUpperCase()}! +${CONFIG.CHORD_BONUS}`;
          game.chord.feedbackType = "success";
          game.chord.feedbackTimer = 1.9;
          game.score += CONFIG.CHORD_BONUS;
          audio.playChord(activeChord.notes);
          syncHud();

          // Mark matching carillon station solved & unlock its connected acoustic gate
          for (const st of game.entities.stations) {
            if (!st.solved && st.chordIndex === completedIdx) {
              st.solved = true;
            }
          }
          for (const gate of game.entities.gates) {
            if (!gate.unlocked && gate.chordIndex === completedIdx) {
              gate.unlocked = true;
              game.shakeTime = Math.max(game.shakeTime, 0.28);
              spawnDustBurst(gate.x + gate.width * 0.5, gate.y + gate.height, 14, {
                spreadX: 90,
                minVy: -140,
                maxVy: -30,
                color: "242, 212, 124",
                radius: 5,
              });
            }
          }

          if (game.chord.completed >= CONFIG.CHORD_SEQUENCES.length) {
            game.won = true;
            if (game.level === 1) {
              game.level1Completed = true;
            }
            game.victoryTimer = 2.2;
            game.shakeTime = 0.4;
            audio.playChord([0, 1, 2, 3, 4]);
            for (const b of game.entities.bells) {
              b.ringTimer = 1.6;
              game.entities.bellWaves.push({
                x: b.x,
                y: b.y,
                radius: 16,
                maxRadius: 150,
                age: 0,
                lifetime: 1.1,
                attuned: true,
              });
            }
            return;
          }
        }
      } else {
        game.chord.step = 0;
        game.chord.feedbackText = "DISCORD — SEQUENCE RESET";
        game.chord.feedbackType = "error";
        game.chord.feedbackTimer = 1.35;
        game.shakeTime = Math.max(game.shakeTime, 0.16);
        audio.playDiscord();
      }
    }
  }

  function interactWithNearestBell() {
    if (game.state !== GAME_STATE.PLAYING || !game.player) return;
    const p = game.player;
    const px = p.x + p.width * 0.5;
    const py = p.y + p.height * 0.5;

    let bestBell = null;
    let bestDist = CONFIG.BELL_INTERACT_RADIUS;
    for (const bell of game.entities.bells) {
      const d = Math.hypot(bell.x - px, bell.y - py);
      if (d <= bestDist) {
        bestDist = d;
        bestBell = bell;
      }
    }

    if (bestBell) {
      ringBell(bestBell, px <= bestBell.x ? 1 : -1);
      return;
    }

    // Independent carillon station interaction: focus that station's chord combination
    for (const st of game.entities.stations) {
      if (st.solved) continue;
      const d = Math.hypot(st.x - px, (st.y - 20) - py);
      if (d <= 68) {
        game.chord.index = st.chordIndex;
        game.chord.step = 0;
        game.chord.stepTimer = 0;
        const chordName = CONFIG.CHORD_SEQUENCES[st.chordIndex]?.name || "CHORD";
        game.chord.feedbackText = `${st.label.toUpperCase()} · ${chordName.toUpperCase()}`;
        game.chord.feedbackType = "success";
        game.chord.feedbackTimer = 1.6;
        audio.playBell(CONFIG.BELL_NOTES[st.chordIndex % CONFIG.BELL_NOTES.length], 1.2, 0.09);
        spawnDustBurst(st.x, st.y - 34, 8, {
          spreadX: 70,
          minVy: -100,
          maxVy: -30,
          color: "109, 211, 216",
          radius: 3.5,
        });
        break;
      }
    }
  }

  function updateBells(dt) {
    const p = game.player;
    const px = p ? p.x + p.width * 0.5 : -9999;
    const py = p ? p.y + p.height * 0.5 : -9999;

    for (const bell of game.entities.bells) {
      if (bell.cooldown > 0) bell.cooldown = Math.max(0, bell.cooldown - dt);
      if (bell.ringTimer > 0) bell.ringTimer = Math.max(0, bell.ringTimer - dt);
      if (bell.strikeScale > 1) {
        bell.strikeScale += (1 - bell.strikeScale) * Math.min(1, dt * 14);
      }

      // Damped pendulum swing physics
      const spring = -26 * bell.swingAngle - 3.6 * bell.swingVel;
      bell.swingVel += spring * dt;
      bell.swingAngle += bell.swingVel * dt;

      const dist = Math.hypot(bell.x - px, bell.y - py);
      bell.inRange = game.state === GAME_STATE.PLAYING && dist <= CONFIG.BELL_INTERACT_RADIUS;

      const mouseDist = input.pointer.inside
        ? Math.hypot(bell.x - (input.pointer.x + game.camera.worldX), bell.y - input.pointer.y)
        : Infinity;
      bell.hovered = game.state === GAME_STATE.PLAYING && mouseDist <= bell.radius + 18;
    }

    const anyHovered = game.entities.bells.some((b) => b.hovered);
    dom.canvas.style.cursor = anyHovered ? "pointer" : "default";

    const popups = game.entities.bellPopups;
    for (let i = popups.length - 1; i >= 0; i--) {
      const pop = popups[i];
      pop.age += dt;
      if (pop.age >= pop.lifetime) {
        popups.splice(i, 1);
      } else {
        pop.y -= 28 * dt;
      }
    }

    const waves = game.entities.bellWaves;
    for (let i = waves.length - 1; i >= 0; i--) {
      const w = waves[i];
      w.age += dt;
      if (w.age >= w.lifetime) {
        waves.splice(i, 1);
      } else {
        w.radius = 14 + (w.maxRadius - 14) * (w.age / w.lifetime);
      }
    }
  }

  function updateDustParticles(dt) {
    const list = game.entities.dustParticles;
    for (let i = list.length - 1; i >= 0; i--) {
      const d = list[i];
      d.age += dt;
      if (d.age >= d.lifetime) {
        list.splice(i, 1);
        continue;
      }
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.vx *= Math.max(0, 1 - dt * 4.5);
      d.vy += 120 * dt;
    }
  }

  function update(dt) {
    if (game.state === GAME_STATE.PAUSED) {
      return;
    }

    game.simTime += dt;

    if (game.state === GAME_STATE.PLAYING) {
      game.elapsed += dt;
      const wholeSec = Math.floor(game.elapsed);
      if (wholeSec !== game.lastHudSecond) {
        game.lastHudSecond = wholeSec;
        dom.timeValue.textContent = formatTime(game.elapsed);
      }
    }

    if (game.damageFlash > 0) {
      game.damageFlash = Math.max(0, game.damageFlash - dt * 1.8);
    }
    if (game.shakeTime > 0) {
      game.shakeTime = Math.max(0, game.shakeTime - dt);
    }
    if (game.transitionAlpha > 0) {
      game.transitionAlpha = Math.max(0, game.transitionAlpha - dt * 1.45);
    }
    if (game.victoryTimer > 0) {
      game.victoryTimer -= dt;
      if (game.victoryTimer <= 0) {
        game.victoryTimer = 0;
        setState(GAME_STATE.GAME_OVER);
        return;
      }
    }
    if (game.chord.feedbackTimer > 0) {
      game.chord.feedbackTimer = Math.max(0, game.chord.feedbackTimer - dt);
    }
    // Time-sensitive repositioning countdown when a chord is in progress
    if (game.state === GAME_STATE.PLAYING && game.chord.step > 0) {
      game.chord.stepTimer -= dt;
      if (game.chord.stepTimer <= 0) {
        game.chord.step = 0;
        game.chord.stepTimer = 0;
        game.chord.feedbackText = "RESONANCE FADED — REPOSITION";
        game.chord.feedbackType = "error";
        game.chord.feedbackTimer = 1.4;
        audio.playDiscord();
      }
    }

    updatePlayer(dt);
    updateBells(dt);
    updateGates(dt);
    updateDustParticles(dt);

    // Animate moving platforms (Level 2 Abyssal Catwalks)
    for (const plat of game.entities.platforms) {
      if (plat.moveAmpX) {
        plat.x = plat.baseX + Math.sin(game.simTime * plat.moveSpeed + plat.movePhase) * plat.moveAmpX;
      }
    }

    // Subtle parallax camera tracking (player bias + pointer + eerie breathing sway)
    const idleX = Math.sin(game.simTime * 0.22) * 8;
    const idleY = Math.cos(game.simTime * 0.17) * 2.5;
    const playerBiasX = game.player
      ? ((game.player.x + game.player.width * 0.5) / CONFIG.WIDTH - 0.5) * 2 * 18
      : 0;
    const playerBiasY = game.player
      ? ((game.player.y + game.player.height * 0.5) / CONFIG.HEIGHT - 0.65) * 8
      : 0;

    if (input.pointer.inside) {
      const nx = (input.pointer.x / CONFIG.WIDTH - 0.5) * 2;
      const ny = (input.pointer.y / CONFIG.HEIGHT - 0.5) * 2;
      game.camera.targetX = playerBiasX * 0.72 + nx * (CONFIG.PARALLAX_RANGE_X * 0.45) + idleX * 0.2;
      game.camera.targetY = playerBiasY * 0.6 + ny * (CONFIG.PARALLAX_RANGE_Y * 0.4) + idleY * 0.2;
    } else {
      game.camera.targetX = playerBiasX + idleX * 0.45;
      game.camera.targetY = playerBiasY + idleY * 0.45;
    }
    const lerp = Math.min(1, dt * 3.8);
    game.camera.x += (game.camera.targetX - game.camera.x) * lerp;
    game.camera.y += (game.camera.targetY - game.camera.y) * lerp;

    // Smooth horizontal world camera scroll across the 2560px basin
    const targetWorldX = game.player
      ? Math.max(0, Math.min(CONFIG.WORLD_WIDTH - CONFIG.WIDTH, game.player.x + game.player.width * 0.5 - CONFIG.WIDTH * 0.5))
      : 0;
    game.camera.worldX += (targetWorldX - game.camera.worldX) * Math.min(1, dt * 5.5);

    // Occasional distant volcanic heat-lightning flash behind the caldera
    game.atmosphere.lightningCooldown -= dt;
    if (game.atmosphere.lightningCooldown <= 0) {
      game.atmosphere.lightningFlash = 0.28 + Math.random() * 0.2;
      game.atmosphere.lightningCooldown = 8.5 + Math.random() * 9.0;
    }
    game.atmosphere.lightningFlash = Math.max(0, game.atmosphere.lightningFlash - dt * 1.45);
    game.atmosphere.thunderPulse = 0.5 + 0.5 * Math.sin(game.simTime * 0.85);

    // Mysterious environmental events (unexpected steam disturbances, distant shadows, phantom bells)
    game.atmosphere.mysteryCooldown -= dt;
    if (game.atmosphere.mysteryCooldown <= 0) {
      game.atmosphere.mysteryCooldown = 8.5 + Math.random() * 6.5;
      const roll = Math.random();
      if (roll < 0.4) {
        // Unexpected steam disturbance on the boiling pool
        const sx = 240 + Math.random() * 800;
        spawnDustBurst(sx, CONFIG.WATER_LEVEL_Y + 4, 16, {
          spreadX: 115,
          minVy: -190,
          maxVy: -50,
          color: "184, 202, 178",
          radius: 7,
        });
        audio.playSteamDisturbance();
      } else if (roll < 0.8) {
        // Distant shadow figure materializing on the caldera ridge
        game.atmosphere.shadowFigure = {
          x: 180 + Math.random() * 920,
          y: 428,
          age: 0,
          lifetime: 3.2 + Math.random() * 1.4,
        };
        audio.playSuspenseCue();
      } else {
        // Phantom bell sway & faint distant chime
        const bells = game.entities.bells;
        if (bells.length > 0) {
          const b = bells[Math.floor(Math.random() * bells.length)];
          b.swingVel += (Math.random() > 0.5 ? 1 : -1) * 2.4;
          audio.playBell(b.note, 1.8, 0.045);
        }
      }
    }

    if (game.atmosphere.shadowFigure) {
      game.atmosphere.shadowFigure.age += dt;
      if (game.atmosphere.shadowFigure.age >= game.atmosphere.shadowFigure.lifetime) {
        game.atmosphere.shadowFigure = null;
      }
    }

    // Pulse geyser resonators, timed pressure cycles & decay attunement/steam surge
    for (const vent of game.entities.geysers) {
      vent.pulse = 0.5 + 0.5 * Math.sin(game.simTime * 1.15 + vent.phase);
      if (vent.attuneFlash > 0) {
        vent.attuneFlash = Math.max(0, vent.attuneFlash - dt * 1.4);
      }
      if (vent.steamSurge > 0) {
        vent.steamSurge = Math.max(0, vent.steamSurge - dt * 0.9);
      }

      vent.cycleTimer = (vent.cycleTimer + dt) % vent.cycleDuration;
      const ratio = vent.cycleTimer / vent.cycleDuration;
      vent.pressureRatio = ratio;
      const prevPhase = vent.pressurePhase;
      if (vent.gentle) {
        vent.pressurePhase = "idle";
      } else if (ratio >= 0.82) {
        vent.pressurePhase = "erupting";
        if (prevPhase !== "erupting" && game.state === GAME_STATE.PLAYING) {
          game.shakeTime = Math.max(game.shakeTime, 0.14);
          audio.playEruption();
        }
      } else if (ratio >= 0.6) {
        vent.pressurePhase = "warning";
      } else {
        vent.pressurePhase = "idle";
      }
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
    // Deep sulfurous night sky gradient (darker obsidian tone in Level 2)
    const sky = c.createLinearGradient(0, 0, 0, CONFIG.HORIZON_Y + 60);
    sky.addColorStop(0, game.level === 2 ? "#020304" : PALETTE.skyTop);
    sky.addColorStop(0.45, game.level === 2 ? "#050809" : PALETTE.skyUpper);
    sky.addColorStop(0.78, game.level === 2 ? "#0a1012" : PALETTE.skyMid);
    sky.addColorStop(1, game.level === 2 ? "#121815" : PALETTE.skyHorizon);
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
    if (game.atmosphere.shadowFigure) {
      const sf = game.atmosphere.shadowFigure;
      const t = sf.age / sf.lifetime;
      const alpha = Math.sin(t * Math.PI) * 0.78;
      c.save();
      c.translate(sf.x, sf.y);
      c.fillStyle = `rgba(5, 8, 9, ${alpha.toFixed(3)})`;
      c.beginPath();
      c.moveTo(-10, 12);
      c.lineTo(-7, -34);
      c.quadraticCurveTo(0, -48, 7, -34);
      c.lineTo(10, 12);
      c.closePath();
      c.fill();
      // Faint pale eyes watching from the ridge
      c.fillStyle = `rgba(222, 226, 198, ${(alpha * 0.75).toFixed(3)})`;
      c.fillRect(-3, -36, 2, 2);
      c.fillRect(2, -36, 2, 2);
      c.restore();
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

      // Vent glow (intensifies to radiant golden beacon once attuned)
      const glowRadius = (vent.attuned ? 86 : 52) + vent.pulse * 24 + vent.attuneFlash * 46;
      const mouthGlow = c.createRadialGradient(vent.x, topY, 4, vent.x, topY, glowRadius);
      if (vent.attuned) {
        mouthGlow.addColorStop(0, `rgba(248, 224, 134, ${(0.58 + vent.pulse * 0.22).toFixed(3)})`);
        mouthGlow.addColorStop(0.5, "rgba(218, 182, 88, 0.2)");
        mouthGlow.addColorStop(1, "rgba(180, 148, 62, 0)");
      } else {
        mouthGlow.addColorStop(0, `rgba(216, 194, 102, ${(0.22 + vent.pulse * 0.16).toFixed(3)})`);
        mouthGlow.addColorStop(1, "rgba(120, 128, 72, 0)");
      }
      c.fillStyle = mouthGlow;
      c.beginPath();
      c.arc(vent.x, topY, glowRadius, 0, Math.PI * 2);
      c.fill();

      // Subtle rising harmonic beam when attuned
      if (vent.attuned) {
        const beam = c.createLinearGradient(vent.x, topY - 260, vent.x, topY);
        beam.addColorStop(0, "rgba(242, 212, 122, 0)");
        beam.addColorStop(1, `rgba(242, 212, 122, ${(0.12 + vent.attuneFlash * 0.28).toFixed(3)})`);
        c.fillStyle = beam;
        c.fillRect(vent.x - halfW * 0.48, topY - 260, vent.width * 0.48, 260);
      }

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
      c.fillStyle = vent.pressurePhase === "erupting"
        ? "rgba(255, 198, 108, 0.92)"
        : vent.pressurePhase === "warning"
          ? `rgba(242, 134, 78, ${(0.55 + 0.4 * Math.sin(game.simTime * 18)).toFixed(3)})`
          : vent.attuned
            ? `rgba(255, 232, 148, ${(0.72 + vent.pulse * 0.26).toFixed(3)})`
            : `rgba(218, 192, 102, ${(0.28 + vent.pulse * 0.32).toFixed(3)})`;
      c.fillRect(vent.x - 4, topY + 26, 8, glowH);

      // Steam emission jet animation during eruption or bell strike surge
      const jetIntensity = vent.pressurePhase === "erupting"
        ? 1.0
        : vent.steamSurge;
      if (jetIntensity > 0.05) {
        const jetH = (135 + Math.sin(game.simTime * 24 + vent.phase) * 18) * jetIntensity;
        const jetW = vent.width * 0.52;
        const jet = c.createLinearGradient(vent.x, topY - jetH, vent.x, topY);
        jet.addColorStop(0, "rgba(214, 232, 224, 0)");
        jet.addColorStop(0.65, `rgba(196, 220, 208, ${(0.32 * jetIntensity).toFixed(3)})`);
        jet.addColorStop(1, `rgba(232, 242, 236, ${(0.62 * jetIntensity).toFixed(3)})`);
        c.fillStyle = jet;
        c.beginPath();
        c.moveTo(vent.x - jetW * 0.45, topY);
        c.lineTo(vent.x + jetW * 0.45, topY);
        c.lineTo(vent.x + jetW * 1.15, topY - jetH);
        c.lineTo(vent.x - jetW * 1.15, topY - jetH);
        c.closePath();
        c.fill();
      }

      // Environmental warning indicator with live eruption countdown
      if (vent.pressurePhase === "warning") {
        const countdown = Math.max(0, vent.cycleDuration * 0.82 - vent.cycleTimer);
        const blink = 0.55 + 0.45 * Math.sin(game.simTime * 16);
        c.save();
        c.strokeStyle = `rgba(235, 118, 72, ${blink.toFixed(3)})`;
        c.lineWidth = 2;
        c.beginPath();
        c.arc(vent.x, topY - 12, 14 + blink * 5, 0, Math.PI * 2);
        c.stroke();

        c.font = 'bold 10px ui-monospace, "Cascadia Code", Consolas, monospace';
        c.textAlign = "center";
        c.fillStyle = `rgba(248, 152, 96, ${blink.toFixed(3)})`;
        c.fillText(`▲ ${countdown.toFixed(1)}s`, vent.x, topY - 32);
        c.restore();
      }

      // Pulsing beacon ring above un-attuned vents during active play
      if (!vent.attuned && game.state === GAME_STATE.PLAYING) {
        const ringR = 10 + vent.pulse * 6;
        c.strokeStyle = `rgba(224, 192, 106, ${(0.28 + (1 - vent.pulse) * 0.34).toFixed(3)})`;
        c.lineWidth = 1.6;
        c.beginPath();
        c.arc(vent.x, topY - 18, ringR, 0, Math.PI * 2);
        c.stroke();
      }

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

  function updateGates(dt) {
    for (const gate of game.entities.gates) {
      if (gate.unlocked && gate.openProgress < 1) {
        gate.openProgress = Math.min(1, gate.openProgress + dt * 1.15);
      }
    }
  }

  function renderStarterGuide(c) {
    if (game.state !== GAME_STATE.PLAYING || game.chord.completed > 0) return;
    const p = game.player;
    if (!p || p.x > 380) return;

    const fade = Math.max(0, Math.min(1, (380 - p.x) / 120));
    c.save();
    c.font = 'bold 10px ui-monospace, "Cascadia Code", Consolas, monospace';
    c.textAlign = "left";
    c.fillStyle = `rgba(228, 233, 225, ${(0.75 * fade).toFixed(3)})`;
    c.fillText("1. MOVE [A/D]  2. JUMP [W/SPACE]  3. RING BELLS [E] OR [1-5]", 24, 488);
    c.restore();
  }

  function renderCarillonStations(c) {
    const p = game.player;
    const px = p ? p.x + p.width * 0.5 : -9999;
    const py = p ? p.y + p.height * 0.5 : -9999;

    for (const st of game.entities.stations) {
      const active = !st.solved && st.chordIndex === game.chord.index;
      const near = game.state === GAME_STATE.PLAYING && !st.solved && Math.hypot(st.x - px, (st.y - 20) - py) <= 68;
      c.save();
      // Pedestal base
      c.fillStyle = PALETTE.ironDark;
      c.fillRect(st.x - 14, st.y - 26, 28, 26);
      c.fillStyle = st.solved ? PALETTE.brassHighlight : PALETTE.brassMid;
      c.fillRect(st.x - 16, st.y - 28, 32, 4);

      // Resonance crystal / lantern atop pedestal
      const glowColor = st.solved
        ? "rgba(248, 224, 134, 0.9)"
        : active
          ? "rgba(109, 211, 216, 0.9)"
          : "rgba(154, 178, 162, 0.35)";
      c.fillStyle = glowColor;
      c.beginPath();
      c.arc(st.x, st.y - 36, active ? 6 + Math.sin(game.simTime * 5) * 1.5 : 5, 0, Math.PI * 2);
      c.fill();

      if (near) {
        c.font = 'bold 10px ui-monospace, "Cascadia Code", Consolas, monospace';
        c.textAlign = "center";
        c.fillStyle = "#6dd3d8";
        c.fillText("[E] ACTIVATE STATION", st.x, st.y - 50);
      }
      c.restore();
    }
  }

  function renderGates(c) {
    for (const gate of game.entities.gates) {
      const ease = 1 - Math.pow(1 - gate.openProgress, 3);
      const liftY = ease * (gate.height - 18);
      const visibleH = Math.max(0, gate.height - liftY);

      // Overhead stone lintel housing
      c.fillStyle = PALETTE.ironDark;
      c.fillRect(gate.x - 5, gate.y - 12, gate.width + 10, 14);
      c.fillStyle = PALETTE.brassMid;
      c.fillRect(gate.x - 5, gate.y - 12, gate.width + 10, 3);

      if (visibleH > 2) {
        // Retracting acoustic gate bars
        c.fillStyle = "rgba(18, 24, 24, 0.92)";
        c.fillRect(gate.x, gate.y, gate.width, visibleH);

        c.strokeStyle = gate.unlocked ? PALETTE.brassHighlight : PALETTE.brassMid;
        c.lineWidth = 2;
        c.strokeRect(gate.x + 1, gate.y, gate.width - 2, visibleH);

        // Vertical tuning bars
        c.fillStyle = PALETTE.ironMid;
        c.fillRect(gate.x + 6, gate.y + 4, 3, Math.max(0, visibleH - 8));
        c.fillRect(gate.x + gate.width - 9, gate.y + 4, 3, Math.max(0, visibleH - 8));

        // Glowing acoustic lock sigil while still closed
        if (!gate.unlocked) {
          const pulse = 0.65 + 0.35 * Math.sin(game.simTime * 3.2);
          const cy = gate.y + gate.height * 0.5;
          c.fillStyle = `rgba(228, 180, 95, ${(0.28 * pulse).toFixed(3)})`;
          c.beginPath();
          c.arc(gate.x + gate.width * 0.5, cy, 16, 0, Math.PI * 2);
          c.fill();

          c.strokeStyle = `rgba(242, 212, 124, ${(0.85 * pulse).toFixed(3)})`;
          c.lineWidth = 1.6;
          c.beginPath();
          c.arc(gate.x + gate.width * 0.5, cy, 7, 0, Math.PI * 2);
          c.stroke();

          // Required chord label
          c.save();
          c.font = 'bold 9px ui-monospace, "Cascadia Code", Consolas, monospace';
          c.textAlign = "center";
          c.fillStyle = "rgba(242, 223, 176, 0.88)";
          c.fillText(gate.chordName.toUpperCase(), gate.x + gate.width * 0.5, gate.y - 18);
          c.restore();
        }
      }
    }
  }

  function renderInteractiveBells(c) {
    // Expanding harmonic shockwave rings
    for (const w of game.entities.bellWaves) {
      const t = w.age / w.lifetime;
      const alpha = (1 - t) * 0.65;
      c.strokeStyle = `rgba(244, 214, 126, ${alpha.toFixed(3)})`;
      c.lineWidth = 2.2 * (1 - t * 0.5);
      c.beginPath();
      c.arc(w.x, w.y, w.radius, 0, Math.PI * 2);
      c.stroke();
    }

    for (const bell of game.entities.bells) {
      const vent = game.entities.geysers[bell.ventIndex];
      const topY = vent ? vent.baseY - vent.height : bell.y + 30;

      // Overhead carillon rig yoke connecting vent pipe to suspended bell
      c.strokeStyle = PALETTE.ironDark;
      c.lineWidth = 3;
      c.beginPath();
      c.moveTo(bell.x - 22, topY);
      c.lineTo(bell.x - 22, bell.y - 26);
      c.lineTo(bell.x + 22, bell.y - 26);
      c.lineTo(bell.x + 22, topY);
      c.stroke();

      // Guided target ring on the next expected bell in the active chord
      const activeChord = CONFIG.CHORD_SEQUENCES[game.chord.index];
      const isNextTarget =
        game.state === GAME_STATE.PLAYING &&
        activeChord &&
        activeChord.notes[game.chord.step] === bell.index;
      if (isNextTarget && !bell.inRange && !bell.hovered) {
        const guideR = bell.radius + 7 + Math.sin(game.simTime * 5) * 2.5;
        c.strokeStyle = "rgba(109, 211, 216, 0.52)";
        c.lineWidth = 1.4;
        c.setLineDash([3, 4]);
        c.beginPath();
        c.arc(bell.x, bell.y, guideR, 0, Math.PI * 2);
        c.stroke();
        c.setLineDash([]);
      }

      // Proximity / hover interaction reticle ring
      if (bell.inRange || bell.hovered) {
        const pulseR = bell.radius + 9 + Math.sin(game.simTime * 6) * 3;
        c.strokeStyle = bell.hovered ? "rgba(242, 212, 124, 0.92)" : "rgba(109, 211, 216, 0.85)";
        c.lineWidth = 1.6;
        c.setLineDash([4, 3]);
        c.beginPath();
        c.arc(bell.x, bell.y, pulseR, 0, Math.PI * 2);
        c.stroke();
        c.setLineDash([]);
      }

      // Swinging tuned bell body (with post-strike flash glow & recoil scale)
      c.save();
      c.translate(bell.x, bell.y - 24);
      c.rotate(bell.swingAngle);
      c.scale(bell.strikeScale, 2 - bell.strikeScale);
      c.translate(0, 24);

      const strikeGlow = Math.min(1, bell.ringTimer / 0.5);
      c.fillStyle = strikeGlow > 0.1
        ? `rgba(242, 212, 124, ${(0.45 + strikeGlow * 0.5).toFixed(3)})`
        : bell.attuned
          ? "#9e7c3b"
          : "#2b281c";
      c.beginPath();
      c.moveTo(-10, -14);
      c.lineTo(10, -14);
      c.lineTo(18, 12);
      c.lineTo(-18, 12);
      c.closePath();
      c.fill();

      c.strokeStyle = bell.attuned || strikeGlow > 0.1 ? PALETTE.brassHighlight : PALETTE.brassMid;
      c.lineWidth = 2;
      c.stroke();

      // Clapper
      c.fillStyle = PALETTE.brassHighlight;
      c.beginPath();
      c.arc(0, 14, 3.2, 0, Math.PI * 2);
      c.fill();

      c.restore();

      // Interaction indicator prompt above nearby or hovered bells
      if (bell.inRange || bell.hovered) {
        const verb = bell.hovered ? "Click" : "E";
        const label = bell.attuned ? `[${verb}] Ring ${bell.label}` : `[${verb}] Attune ${bell.label}`;
        c.save();
        c.font = 'bold 11px ui-monospace, "Cascadia Code", Consolas, monospace';
        const textW = c.measureText(label).width;
        const boxW = textW + 16;
        const boxH = 22;
        const bx = bell.x - boxW * 0.5;
        const by = bell.y - 54;

        c.fillStyle = "rgba(8, 13, 14, 0.86)";
        c.strokeStyle = "rgba(228, 180, 95, 0.75)";
        c.lineWidth = 1.2;
        c.beginPath();
        c.roundRect(bx, by, boxW, boxH, 5);
        c.fill();
        c.stroke();

        c.fillStyle = "#f2dfb0";
        c.textAlign = "center";
        c.textBaseline = "middle";
        c.fillText(label, bell.x, by + boxH * 0.5 + 0.5);
        c.restore();
      }
    }

    // Floating musical note popups after striking
    for (const pop of game.entities.bellPopups) {
      const t = pop.age / pop.lifetime;
      const alpha = 1 - t;
      c.save();
      c.font = 'bold 14px ui-monospace, "Cascadia Code", Consolas, monospace';
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillStyle = `rgba(248, 224, 134, ${alpha.toFixed(3)})`;
      c.fillText(pop.text, pop.x, pop.y);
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

  function renderDustParticles(c) {
    for (const d of game.entities.dustParticles) {
      const t = d.age / d.lifetime;
      const alpha = (1 - t) * 0.42;
      const r = d.radius * (0.7 + t * 0.9);
      c.fillStyle = `rgba(${d.color}, ${alpha.toFixed(3)})`;
      c.beginPath();
      c.arc(d.x, d.y, r, 0, Math.PI * 2);
      c.fill();
    }
  }

  function renderPlayer(c) {
    const p = game.player;
    if (!p) return;

    const footX = p.x + p.width * 0.5;
    const footY = p.y + p.height;

    // Subtle flickering lantern glow projected around the wanderer
    const flicker = 0.88 + 0.12 * Math.sin(game.simTime * 9.5) + 0.05 * Math.sin(game.simTime * 17.3);
    const lanternWorldX = footX + p.facing * 15;
    const lanternWorldY = footY - 24;
    const lanternRadius = 112 * flicker;
    const halo = c.createRadialGradient(
      lanternWorldX,
      lanternWorldY,
      3,
      lanternWorldX,
      lanternWorldY,
      lanternRadius
    );
    halo.addColorStop(0, `rgba(240, 210, 122, ${(0.3 * flicker).toFixed(3)})`);
    halo.addColorStop(0.35, `rgba(182, 162, 78, ${(0.12 * flicker).toFixed(3)})`);
    halo.addColorStop(1, "rgba(182, 162, 78, 0)");
    c.fillStyle = halo;
    c.beginPath();
    c.arc(lanternWorldX, lanternWorldY, lanternRadius, 0, Math.PI * 2);
    c.fill();

    // Projected ground contact shadow (shrinks & fades with height above surface)
    if (p.groundContact.surfaceY !== null) {
      const dist = Math.min(180, p.groundContact.distanceToGround);
      const t = 1 - dist / 180;
      const shadowAlpha = 0.12 + t * 0.34;
      const shadowRx = 6 + t * 8;
      const shadowRy = 1.8 + t * 2;
      c.fillStyle = `rgba(0, 0, 0, ${shadowAlpha.toFixed(3)})`;
      c.beginPath();
      c.ellipse(footX, p.groundContact.surfaceY + 1, shadowRx, shadowRy, 0, 0, Math.PI * 2);
      c.fill();
    }

    // Brief respawn flicker after falling into the boiling pool
    if (p.respawnFlash > 0 && Math.floor(p.respawnFlash * 16) % 2 === 0) {
      return;
    }

    // Procedural animation offsets
    const speedRatio = Math.min(1, Math.abs(p.vx) / PLAYER_CONFIG.MOVE_SPEED);
    let bodyBob = Math.sin(p.animTime * 2.6) * 1.4;
    let bodyLean = (Math.abs(p.vx) / PLAYER_CONFIG.MOVE_SPEED) * 0.14;
    let leftLegAngle = 0;
    let rightLegAngle = 0;
    let armAngle = 0;

    if (p.animState === "run") {
      bodyBob = -Math.abs(Math.sin(p.runCycle)) * 4.2;
      bodyLean = 0.16 * speedRatio;
      leftLegAngle = Math.sin(p.runCycle) * 0.68;
      rightLegAngle = -Math.sin(p.runCycle) * 0.68;
      armAngle = -Math.sin(p.runCycle) * 0.25;
    } else if (p.animState === "jump") {
      bodyBob = -2;
      bodyLean = 0.08 * speedRatio;
      leftLegAngle = -0.45;
      rightLegAngle = 0.35;
      armAngle = -0.35;
    } else if (p.animState === "fall") {
      bodyBob = 0;
      bodyLean = -0.05;
      leftLegAngle = 0.28;
      rightLegAngle = -0.22;
      armAngle = -0.5;
    } else if (p.animState === "land") {
      bodyBob = 2.5;
      bodyLean = 0.1;
      leftLegAngle = 0.2;
      rightLegAngle = -0.2;
    }

    if (p.strikeTimer > 0) {
      const strikeT = Math.sin((p.strikeTimer / 0.26) * Math.PI);
      armAngle -= strikeT * 0.95;
      bodyLean += strikeT * 0.12;
    }

    c.save();
    c.translate(footX, footY);
    c.scale(p.facing * p.scaleX, p.scaleY);

    // Back leg
    c.save();
    c.translate(-2, -16 + bodyBob * 0.4);
    c.rotate(leftLegAngle);
    c.fillStyle = "#0b0e0e";
    c.fillRect(-3.5, 0, 7, 14);
    c.fillRect(-3.5, 11, 9, 5);
    c.restore();

    // Front leg
    c.save();
    c.translate(2, -16 + bodyBob * 0.4);
    c.rotate(rightLegAngle);
    c.fillStyle = PALETTE.playerBoot;
    c.fillRect(-3.5, 0, 7, 14);
    c.fillRect(-3.5, 11, 9.5, 5);
    c.restore();

    // Torso, tattered cloak & hood tilted slightly with motion
    c.save();
    c.translate(0, -18 + bodyBob);
    c.rotate(bodyLean);

    // Fluttering tattered cloak tail behind the shoulders
    c.save();
    c.translate(-6, -15);
    c.rotate(p.cloakAngle);
    c.fillStyle = PALETTE.playerCloakShade;
    c.beginPath();
    c.moveTo(0, 0);
    c.quadraticCurveTo(-14, 14, -18, 28);
    c.lineTo(-9, 25);
    c.lineTo(-4, 30);
    c.lineTo(6, 18);
    c.closePath();
    c.fill();
    c.restore();

    // Main hooded mantle / torso silhouette
    c.fillStyle = PALETTE.playerCloak;
    c.beginPath();
    c.moveTo(-10, 4);
    c.lineTo(-8, -16);
    c.quadraticCurveTo(0, -20, 8, -15);
    c.lineTo(10, 5);
    c.lineTo(3, 3);
    c.lineTo(-2, 7);
    c.closePath();
    c.fill();

    // Subtle moonlight / sulfur rim highlight along the forward cloak edge
    c.strokeStyle = PALETTE.playerCloakRim;
    c.lineWidth = 1.4;
    c.beginPath();
    c.moveTo(8, -15);
    c.lineTo(10, 4);
    c.stroke();

    // Tarnished brass shoulder clasp
    c.fillStyle = PALETTE.brassHighlight;
    c.beginPath();
    c.arc(5, -14, 2.4, 0, Math.PI * 2);
    c.fill();

    // Deep pointed hood
    c.fillStyle = PALETTE.playerCloak;
    c.beginPath();
    c.moveTo(-9, -15);
    c.quadraticCurveTo(-11, -31, 1, -33);
    c.quadraticCurveTo(11, -31, 10, -16);
    c.closePath();
    c.fill();

    // Shadowed hood cavity
    c.fillStyle = PALETTE.playerHoodVoid;
    c.beginPath();
    c.ellipse(4.2, -22.5, 5.2, 6.2, 0.1, 0, Math.PI * 2);
    c.fill();

    // Faint pale eyes peering from beneath the hood
    if (!p.isBlinking) {
      c.fillStyle = PALETTE.playerEye;
      c.fillRect(5.2, -24, 2.4, 2);
      c.fillStyle = "rgba(232, 227, 190, 0.65)";
      c.fillRect(2.2, -23.6, 1.8, 1.6);
    }

    // Outstretched lantern arm & swinging brass bell-lantern
    c.save();
    c.translate(6, -12);
    c.rotate(armAngle);
    c.strokeStyle = PALETTE.playerCloakShade;
    c.lineWidth = 4;
    c.lineCap = "round";
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(9, 4);
    c.stroke();

    c.translate(9, 4);
    c.rotate(p.lanternSwing);
    // Lantern bail & housing
    c.strokeStyle = PALETTE.brassMid;
    c.lineWidth = 1.2;
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(0, 5);
    c.stroke();
    c.fillStyle = PALETTE.brassDark;
    c.fillRect(-3.5, 4, 7, 2.5);
    c.fillRect(-3.5, 11.5, 7, 2.2);
    // Warm flickering lantern glass core
    c.fillStyle = `rgba(248, 224, 134, ${(0.82 + flicker * 0.18).toFixed(3)})`;
    c.fillRect(-2.6, 6.5, 5.2, 5);
    c.restore();

    c.restore(); // torso
    c.restore(); // player root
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

  function renderDarknessLighting(c) {
    if (!lightCtx) return;
    const scaleX = lightCanvas.width / CONFIG.WIDTH;
    const scaleY = lightCanvas.height / CONFIG.HEIGHT;

    lightCtx.globalCompositeOperation = "source-over";
    lightCtx.clearRect(0, 0, lightCanvas.width, lightCanvas.height);
    lightCtx.fillStyle = "rgba(3, 5, 6, 0.54)";
    lightCtx.fillRect(0, 0, lightCanvas.width, lightCanvas.height);

    lightCtx.globalCompositeOperation = "destination-out";

    const punchLight = (wx, wy, radius, strength = 1) => {
      const lx = wx * scaleX;
      const ly = wy * scaleY;
      const lr = radius * scaleX;
      const grad = lightCtx.createRadialGradient(lx, ly, lr * 0.1, lx, ly, lr);
      grad.addColorStop(0, `rgba(0, 0, 0, ${strength.toFixed(3)})`);
      grad.addColorStop(1, "rgba(0, 0, 0, 0)");
      lightCtx.fillStyle = grad;
      lightCtx.beginPath();
      lightCtx.arc(lx, ly, lr, 0, Math.PI * 2);
      lightCtx.fill();
    };

    // Player lantern cutout
    if (game.player) {
      const p = game.player;
      const flicker = 0.92 + 0.08 * Math.sin(game.simTime * 11.2);
      punchLight(
        p.x + p.width * 0.5 + p.facing * 14,
        p.y + p.height - 24,
        175 * flicker,
        0.95
      );
    }

    // Attuned bells & erupting vents carve light out of the darkness
    for (const bell of game.entities.bells) {
      if (bell.attuned || bell.ringTimer > 0) {
        punchLight(bell.x, bell.y, bell.attuned ? 120 : 95, 0.72);
      }
    }
    for (const vent of game.entities.geysers) {
      if (vent.pressurePhase === "erupting") {
        punchLight(vent.x, vent.baseY - vent.height - 40, 130, 0.6);
      }
    }

    c.drawImage(lightCanvas, 0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);
  }

  function renderAtmospherePost(c) {
    renderDarknessLighting(c);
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

    // Brief crimson vignette pulse after boiling pool damage
    if (game.damageFlash > 0.01) {
      const dmg = c.createRadialGradient(
        CONFIG.WIDTH * 0.5,
        CONFIG.HEIGHT * 0.5,
        CONFIG.WIDTH * 0.16,
        CONFIG.WIDTH * 0.5,
        CONFIG.HEIGHT * 0.5,
        CONFIG.WIDTH * 0.65
      );
      dmg.addColorStop(0, "rgba(180, 42, 32, 0)");
      dmg.addColorStop(1, `rgba(196, 52, 38, ${(game.damageFlash * 0.62).toFixed(3)})`);
      c.fillStyle = dmg;
      c.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);
    }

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

    // Suspenseful fade-in transition curtain
    if (game.transitionAlpha > 0.005) {
      c.fillStyle = `rgba(3, 5, 6, ${game.transitionAlpha.toFixed(3)})`;
      c.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);
    }
  }

  function renderRoomZonesAndIndicator(c) {
    // Subtle environmental tint & boundary lines for each friction room
    for (const room of CONFIG.ROOMS) {
      if (room.mode !== "normal") {
        c.fillStyle = room.tint;
        c.fillRect(room.xMin, 0, room.xMax - room.xMin, CONFIG.HEIGHT);
      }
      if (room.xMin > 0) {
        c.save();
        c.strokeStyle = "rgba(182, 198, 174, 0.16)";
        c.lineWidth = 1;
        c.setLineDash([6, 8]);
        c.beginPath();
        c.moveTo(room.xMin, 60);
        c.lineTo(room.xMin, CONFIG.WATER_LEVEL_Y);
        c.stroke();
        c.restore();
      }
    }

    if (game.state !== GAME_STATE.PLAYING || !game.currentRoom) return;

    const room = game.currentRoom;
    c.save();
    c.font = 'bold 11px ui-monospace, "Cascadia Code", Consolas, monospace';
    const text = `${room.stateLabel} · ${room.label.toUpperCase()}`;
    const boxW = c.measureText(text).width + 32;
    const boxH = 26;
    const bx = 16;
    const by = 58;

    c.fillStyle = "rgba(8, 13, 14, 0.82)";
    c.strokeStyle = room.accent;
    c.lineWidth = 1.2;
    c.beginPath();
    c.roundRect(bx, by, boxW, boxH, 7);
    c.fill();
    c.stroke();

    c.fillStyle = room.accent;
    c.beginPath();
    c.arc(bx + 12, by + boxH * 0.5, 4, 0, Math.PI * 2);
    c.fill();

    c.fillStyle = "#e4e9e1";
    c.textAlign = "left";
    c.textBaseline = "middle";
    c.fillText(text, bx + 22, by + boxH * 0.5 + 0.5);
    c.restore();
  }

  function renderChordHud(c) {
    if (game.state !== GAME_STATE.PLAYING) return;

    const activeChord = CONFIG.CHORD_SEQUENCES[game.chord.index];
    if (!activeChord) return;

    const cx = CONFIG.WIDTH * 0.5;
    const topY = 58;

    c.save();
    c.font = 'bold 11px ui-monospace, "Cascadia Code", Consolas, monospace';
    c.textAlign = "center";
    c.textBaseline = "middle";

    // Compact chord sequence pill
    const pillW = 290;
    const pillH = 38;
    c.fillStyle = "rgba(8, 13, 14, 0.78)";
    c.strokeStyle = "rgba(201, 161, 90, 0.35)";
    c.lineWidth = 1.2;
    c.beginPath();
    c.roundRect(cx - pillW * 0.5, topY, pillW, pillH, 8);
    c.fill();
    c.stroke();

    c.fillStyle = "#8b9a90";
    const timerSuffix = game.chord.step > 0 ? ` (${game.chord.stepTimer.toFixed(1)}s)` : "";
    c.fillText(
      `PUZZLE ${Math.min(game.chord.completed + 1, CONFIG.CHORD_SEQUENCES.length)}/${CONFIG.CHORD_SEQUENCES.length} · ${activeChord.name.toUpperCase()}${timerSuffix}`,
      cx,
      topY + 11
    );

    // Note sequence pips with key numbers
    const startX = cx - ((activeChord.notes.length - 1) * 62) * 0.5;
    activeChord.notes.forEach((bellIdx, i) => {
      const nx = startX + i * 62;
      const ny = topY + 26;
      const done = i < game.chord.step;
      const current = i === game.chord.step;

      c.fillStyle = done
        ? "#e3c96e"
        : current
          ? "#6dd3d8"
          : "rgba(154, 178, 162, 0.45)";
      c.fillText(`[${bellIdx + 1}] ${CONFIG.BELL_LABELS[bellIdx]}`, nx, ny);
      if (i < activeChord.notes.length - 1) {
        c.fillStyle = "rgba(154, 178, 162, 0.35)";
        c.fillText("→", nx + 31, ny);
      }
    });

    // Contextual gameplay hint beneath the chord pill
    if (game.chord.feedbackTimer <= 0) {
      const hintText =
        game.chord.completed === 0
          ? "Hint: Strike [1] → [2] → [4] to unlock the West Gate"
          : game.chord.completed === 1
            ? "Hint: Strike [1] → [4] → [5] to unlock the East Sanctum"
            : "Hint: Strike [2] → [3] → [5] to complete Level 1";
      c.font = '10px ui-monospace, "Cascadia Code", Consolas, monospace';
      c.fillStyle = "rgba(158, 185, 168, 0.78)";
      c.fillText(hintText, cx, topY + pillH + 14);
    }

    // Successful chord or rejection feedback banner
    if (game.chord.feedbackTimer > 0) {
      const alpha = Math.min(1, game.chord.feedbackTimer * 1.4);
      const isSuccess = game.chord.feedbackType === "success";
      c.font = 'bold 15px ui-monospace, "Cascadia Code", Consolas, monospace';
      c.fillStyle = isSuccess
        ? `rgba(248, 224, 134, ${alpha.toFixed(3)})`
        : `rgba(229, 115, 98, ${alpha.toFixed(3)})`;
      c.fillText(game.chord.feedbackText, cx, topY + pillH + 18);
    }
    c.restore();
  }

  function renderDebugOverlay(c) {
    if (!game.debug) return;

    // Highlight structured platform/ground collision bounds (solid vs one-way)
    c.save();
    c.font = '10px ui-monospace, "Cascadia Code", Consolas, monospace';
    c.textBaseline = "bottom";
    for (const plat of game.entities.platforms) {
      c.strokeStyle = plat.solid
        ? "rgba(235, 198, 92, 0.9)"
        : "rgba(116, 214, 178, 0.85)";
      c.lineWidth = plat.solid ? 1.8 : 1.3;
      if (!plat.solid) {
        c.setLineDash([5, 3]);
      } else {
        c.setLineDash([]);
      }
      c.strokeRect(plat.x, plat.y, plat.width, plat.height);
      c.fillStyle = plat.solid ? "rgba(244, 216, 134, 0.92)" : "rgba(186, 232, 210, 0.9)";
      c.fillText(`${plat.id} [${plat.solid ? "SOLID" : "1-WAY"}]`, Math.max(4, plat.x + 4), plat.y - 3);
    }
    c.setLineDash([]);
    // Highlight playable character hitbox, foot ground-probe & velocity vector
    if (game.player) {
      const p = game.player;
      c.strokeStyle = "rgba(242, 200, 112, 0.9)";
      c.lineWidth = 1.5;
      c.strokeRect(p.x, p.y, p.width, p.height);

      // Foot ground-detection sensor box
      const inset = PLAYER_CONFIG.FOOT_INSET;
      c.fillStyle = p.onGround
        ? "rgba(92, 240, 144, 0.65)"
        : "rgba(255, 110, 100, 0.55)";
      c.fillRect(
        p.x + inset,
        p.y + p.height,
        p.width - inset * 2,
        PLAYER_CONFIG.GROUND_PROBE_DEPTH
      );

      c.beginPath();
      c.moveTo(p.x + p.width * 0.5, p.y + p.height * 0.5);
      c.lineTo(p.x + p.width * 0.5 + p.vx * 0.12, p.y + p.height * 0.5 + p.vy * 0.08);
      c.strokeStyle = "rgba(255, 128, 108, 0.9)";
      c.stroke();
    }
    c.restore();

    const p = game.player;
    const contactText = p
      ? `${p.onGround ? "GND" : "AIR"} (${p.groundContact.platformKind || "none"} d=${Math.round(p.groundContact.distanceToGround)}px)`
      : "-";
    const lines = [
      `STATE: ${game.state}`,
      `FPS: ${game.fps.toFixed(0)}`,
      `PLAYER: ${p ? `${Math.round(p.x)},${Math.round(p.y)} [${p.animState}]` : "-"}`,
      `VEL: ${p ? `${Math.round(p.vx)}, ${Math.round(p.vy)} WALL:${p.touchingWall}` : "-"}`,
      `GROUND: ${contactText}`,
      `COYOTE: ${p ? p.coyoteTimer.toFixed(2) : "0.00"}s  BUF: ${input.jumpBufferTimer.toFixed(2)}s`,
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
    ctx.save();
    if (game.shakeTime > 0) {
      const mag = game.shakeTime * 18;
      ctx.translate(
        (Math.random() - 0.5) * mag,
        (Math.random() - 0.5) * mag
      );
    }

    renderSkyAndMoon(ctx);
    renderBackgroundLayers(ctx);

    ctx.save();
    ctx.translate(-game.camera.worldX, 0);
    renderSteamPlumes(ctx);
    renderGeyserCarillons(ctx);
    renderHangingChains(ctx);
    renderInteractiveBells(ctx);
    renderWaterPool(ctx);
    renderFogLayer(ctx, "front");
    renderPlatformsAndGround(ctx);
    renderStarterGuide(ctx);
    renderCarillonStations(ctx);
    renderGates(ctx);
    renderDustParticles(ctx);
    renderPlayer(ctx);
    renderAshAndEmbers(ctx);
    ctx.restore();

    renderForegroundFraming(ctx);
    renderAtmospherePost(ctx);
    renderRoomZonesAndIndicator(ctx);
    renderChordHud(ctx);
    renderDebugOverlay(ctx);
    ctx.restore();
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
    dom.instructionsBtn.addEventListener("click", () => setInstructionsOpen(true));
    dom.closeInstructionsBtn.addEventListener("click", () => setInstructionsOpen(false));
    dom.menuMuteBtn.addEventListener("click", toggleMute);
    dom.helpBtn.addEventListener("click", () => setInstructionsOpen(true));
    dom.pauseBtn.addEventListener("click", () => {
      if (game.state === GAME_STATE.PLAYING) {
        setState(GAME_STATE.PAUSED);
      }
    });
    dom.hudRestartBtn.addEventListener("click", startGame);
    dom.muteBtn.addEventListener("click", toggleMute);
    dom.resumeBtn.addEventListener("click", () => setState(GAME_STATE.PLAYING));
    dom.restartBtn.addEventListener("click", startGame);
    dom.pauseHelpBtn.addEventListener("click", () => setInstructionsOpen(true));
    dom.playAgainBtn.addEventListener("click", () => {
      if (game.won && game.level === 1) {
        startGame(2);
      } else {
        startGame(game.level);
      }
    });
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
