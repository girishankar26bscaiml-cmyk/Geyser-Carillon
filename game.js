/* ============================================================================
   Geyser Carillon — Main Game Architecture
   Sets up the HTML5 canvas, DPR-aware logical dimensions, input handling,
   state machine, audio hook, fixed-safe animation loop, and base renderer.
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
    MAX_DT: 0.05, // Clamp delta time (seconds) to avoid physics spikes
    FIXED_STEP: 1 / 60, // Fixed simulation tick for deterministic updates
    MAX_SUBSTEPS: 5,
    GEYSER_COUNT: 5,
    HORIZON_Y: 500,
    WATER_LEVEL_Y: 560,
  });

  const GAME_STATE = Object.freeze({
    MENU: "MENU",
    PLAYING: "PLAYING",
    PAUSED: "PAUSED",
    GAME_OVER: "GAME_OVER",
  });

  const PALETTE = Object.freeze({
    skyTop: "#09131a",
    skyMid: "#132934",
    skyGlow: "#234452",
    ridgeFar: "#0f2029",
    ridgeNear: "#13242b",
    waterTop: "#1a424d",
    waterBottom: "#0a1c24",
    brassLight: "#f0c874",
    brassMid: "#c9923d",
    brassDark: "#6a4718",
    steam: "rgba(202, 240, 245, 0.28)",
    hudDebugBg: "rgba(7, 13, 18, 0.72)",
    hudDebugText: "#c6e9ee",
  });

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
  // 3. Canvas Dimensions & DPR Scaling
  // ---------------------------------------------------------------------------

  const viewport = {
    logicalWidth: CONFIG.WIDTH,
    logicalHeight: CONFIG.HEIGHT,
    dpr: 1,
    displayWidth: CONFIG.WIDTH,
    displayHeight: CONFIG.HEIGHT,
  };

  /**
   * Configures the canvas backing store for sharp rendering on high-DPI screens
   * while keeping all drawing code in the fixed 1280x720 logical coordinate space.
   */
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

    // Reset transform and map logical space (1280x720) directly to backing buffer
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  /**
   * Converts a client pointer event into logical canvas coordinates (0..1280, 0..720).
   */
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
  // 6. Main Game State & Entity Scaffold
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
    entities: {
      geysers: [],
      steamParticles: [],
    },
  };

  function createInitialEntities() {
    const span = CONFIG.WIDTH * 0.68;
    const startX = (CONFIG.WIDTH - span) * 0.5;
    const stepX = span / (CONFIG.GEYSER_COUNT - 1);

    // Pentatonic spacing placeholder for the five geyser-carillon vents
    const geysers = Array.from({ length: CONFIG.GEYSER_COUNT }, (_, i) => ({
      index: i,
      x: startX + i * stepX,
      baseY: CONFIG.WATER_LEVEL_Y + 8,
      height: 150 + i * 24,
      width: 46,
      phase: i * 1.15,
      pulse: 0,
    }));

    const steamParticles = Array.from({ length: 24 }, (_, i) => {
      const vent = geysers[i % geysers.length];
      return {
        x: vent.x + ((i * 19) % 24) - 12,
        y: CONFIG.WATER_LEVEL_Y - ((i * 37) % 260),
        radius: 10 + (i % 5) * 6,
        speedY: 20 + (i % 4) * 9,
        driftPhase: i * 0.8,
        alpha: 0.08 + (i % 4) * 0.04,
      };
    });

    return { geysers, steamParticles };
  }

  function resetGameState() {
    game.score = 0;
    game.elapsed = 0;
    game.entities = createInitialEntities();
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
    // Keep ambient motion alive on the title screen, freeze simulation when paused
    if (game.state === GAME_STATE.PAUSED) {
      return;
    }

    game.simTime += dt;

    if (game.state === GAME_STATE.PLAYING) {
      game.elapsed += dt;
    }

    // Update placeholder geyser vents
    for (const vent of game.entities.geysers) {
      vent.pulse = 0.5 + 0.5 * Math.sin(game.simTime * 1.4 + vent.phase);
    }

    // Drift ambient steam particles upward and recycle
    for (const p of game.entities.steamParticles) {
      p.y -= p.speedY * dt;
      p.x += Math.sin(game.simTime * 0.9 + p.driftPhase) * 10 * dt;
      if (p.y < 140) {
        p.y = CONFIG.WATER_LEVEL_Y - 6;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 8. Canvas Renderer
  // ---------------------------------------------------------------------------

  function renderBackground(c) {
    // Twilight geothermal sky
    const sky = c.createLinearGradient(0, 0, 0, CONFIG.HORIZON_Y);
    sky.addColorStop(0, PALETTE.skyTop);
    sky.addColorStop(0.65, PALETTE.skyMid);
    sky.addColorStop(1, PALETTE.skyGlow);
    c.fillStyle = sky;
    c.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);

    // Subtle atmospheric horizon glow
    const glow = c.createRadialGradient(
      CONFIG.WIDTH * 0.5,
      CONFIG.HORIZON_Y,
      40,
      CONFIG.WIDTH * 0.5,
      CONFIG.HORIZON_Y,
      540
    );
    glow.addColorStop(0, "rgba(109, 211, 216, 0.2)");
    glow.addColorStop(1, "rgba(109, 211, 216, 0)");
    c.fillStyle = glow;
    c.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);

    // Distant volcanic ridge silhouette
    c.fillStyle = PALETTE.ridgeFar;
    c.beginPath();
    c.moveTo(0, CONFIG.HORIZON_Y);
    c.lineTo(140, 420);
    c.lineTo(310, 465);
    c.lineTo(520, 390);
    c.lineTo(740, 455);
    c.lineTo(940, 385);
    c.lineTo(1140, 440);
    c.lineTo(CONFIG.WIDTH, 410);
    c.lineTo(CONFIG.WIDTH, CONFIG.WATER_LEVEL_Y);
    c.lineTo(0, CONFIG.WATER_LEVEL_Y);
    c.closePath();
    c.fill();

    // Near basalt shelf
    c.fillStyle = PALETTE.ridgeNear;
    c.beginPath();
    c.moveTo(0, 520);
    c.lineTo(200, 488);
    c.lineTo(440, 515);
    c.lineTo(680, 492);
    c.lineTo(960, 518);
    c.lineTo(CONFIG.WIDTH, 496);
    c.lineTo(CONFIG.WIDTH, CONFIG.WATER_LEVEL_Y);
    c.lineTo(0, CONFIG.WATER_LEVEL_Y);
    c.closePath();
    c.fill();
  }

  function renderWater(c) {
    const water = c.createLinearGradient(0, CONFIG.WATER_LEVEL_Y, 0, CONFIG.HEIGHT);
    water.addColorStop(0, PALETTE.waterTop);
    water.addColorStop(1, PALETTE.waterBottom);
    c.fillStyle = water;
    c.fillRect(0, CONFIG.WATER_LEVEL_Y, CONFIG.WIDTH, CONFIG.HEIGHT - CONFIG.WATER_LEVEL_Y);

    // Gentle shoreline highlight
    c.strokeStyle = "rgba(170, 232, 238, 0.28)";
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(0, CONFIG.WATER_LEVEL_Y);
    c.lineTo(CONFIG.WIDTH, CONFIG.WATER_LEVEL_Y);
    c.stroke();

    // Animated ripple lines
    c.strokeStyle = "rgba(148, 224, 232, 0.12)";
    c.lineWidth = 1.5;
    for (let i = 0; i < 6; i++) {
      const y = CONFIG.WATER_LEVEL_Y + 24 + i * 24;
      const shift = Math.sin(game.simTime * 0.8 + i * 1.3) * 32;
      c.beginPath();
      c.moveTo(120 + shift + i * 20, y);
      c.lineTo(CONFIG.WIDTH - 120 + shift - i * 20, y);
      c.stroke();
    }
  }

  function renderSteam(c) {
    for (const p of game.entities.steamParticles) {
      c.fillStyle = `rgba(202, 240, 245, ${p.alpha.toFixed(3)})`;
      c.beginPath();
      c.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      c.fill();
    }
  }

  function renderGeyserCarillonPlaceholder(c) {
    for (const vent of game.entities.geysers) {
      const halfW = vent.width * 0.5;
      const topY = vent.baseY - vent.height;

      // Subtle vertical steam column indicator
      const plumeH = 60 + vent.pulse * 85;
      const plume = c.createLinearGradient(0, topY - plumeH, 0, topY);
      plume.addColorStop(0, "rgba(160, 235, 240, 0)");
      plume.addColorStop(1, `rgba(160, 235, 240, ${(0.12 + vent.pulse * 0.14).toFixed(3)})`);
      c.fillStyle = plume;
      c.fillRect(vent.x - halfW * 0.45, topY - plumeH, vent.width * 0.45, plumeH);

      // Brass carillon resonator column
      const brass = c.createLinearGradient(vent.x - halfW, 0, vent.x + halfW, 0);
      brass.addColorStop(0, PALETTE.brassDark);
      brass.addColorStop(0.42, PALETTE.brassLight);
      brass.addColorStop(0.75, PALETTE.brassMid);
      brass.addColorStop(1, PALETTE.brassDark);
      c.fillStyle = brass;

      c.beginPath();
      c.moveTo(vent.x - halfW * 0.65, topY);
      c.lineTo(vent.x + halfW * 0.65, topY);
      c.lineTo(vent.x + halfW, vent.baseY);
      c.lineTo(vent.x - halfW, vent.baseY);
      c.closePath();
      c.fill();

      // Bell rim
      c.fillStyle = PALETTE.brassLight;
      c.fillRect(vent.x - halfW * 0.78, topY - 6, vent.width * 0.78, 8);
    }
  }

  function renderWaterReflections(c) {
    for (const vent of game.entities.geysers) {
      const halfW = vent.width * 0.5;
      c.fillStyle = `rgba(240, 200, 116, ${(0.1 + vent.pulse * 0.08).toFixed(3)})`;
      c.fillRect(vent.x - halfW * 0.72, CONFIG.WATER_LEVEL_Y + 6, vent.width * 0.72, 48);
    }
  }

  function renderDebugOverlay(c) {
    if (!game.debug) return;

    const lines = [
      `STATE: ${game.state}`,
      `FPS: ${game.fps.toFixed(0)}`,
      `LOGICAL: ${CONFIG.WIDTH}x${CONFIG.HEIGHT}`,
      `BUFFER: ${dom.canvas.width}x${dom.canvas.height} (DPR ${viewport.dpr.toFixed(2)})`,
      `DISPLAY: ${viewport.displayWidth}x${viewport.displayHeight}`,
      `POINTER: ${Math.round(input.pointer.x)}, ${Math.round(input.pointer.y)}`,
      `TIME: ${game.elapsed.toFixed(2)}s`,
    ];

    const boxX = 16;
    const boxY = CONFIG.HEIGHT - lines.length * 18 - 26;
    c.fillStyle = PALETTE.hudDebugBg;
    c.fillRect(boxX, boxY, 310, lines.length * 18 + 14);

    c.font = '12px ui-monospace, "Cascadia Code", Consolas, monospace';
    c.fillStyle = PALETTE.hudDebugText;
    c.textBaseline = "top";
    lines.forEach((line, index) => {
      c.fillText(line, boxX + 10, boxY + 8 + index * 18);
    });
  }

  function render() {
    renderBackground(ctx);
    renderSteam(ctx);
    renderGeyserCarillonPlaceholder(ctx);
    renderWater(ctx);
    renderWaterReflections(ctx);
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

    // FPS measurement
    game.frameCount += 1;
    game.fpsTimer += rawDt;
    if (game.fpsTimer >= 0.5) {
      game.fps = game.frameCount / game.fpsTimer;
      game.frameCount = 0;
      game.fpsTimer = 0;
    }

    // Fixed-timestep simulation updates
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

  // Expose minimal read-only handle for debugging/future modules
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
