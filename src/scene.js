// Live HTML5 Canvas pixel-art alpine stage with a 6-state Lofi animation machine
// (walk, wave, attack, shield, hurt, pickup), dynamic equipped weapon hand tracking,
// physical item-grab overhead lifts, 3 animated 6-frame party companions, and combat juice.
import { getRegionById, getQuestById, getPetMeta, getGearById } from './data.js';

// Hand/item anchor coordinates relative to a 64x64 Lofi cell (origin top-left)
// Tuned specifically to our extracted 6-frame sheets!
const ATTACK_WEAPON_ANCHORS = [
  { x: 46, y: 34, angle: -0.7 },  // f0: ready crouch
  { x: 24, y: 12, angle: -1.85 }, // f1: high wind-up behind shoulder
  { x: 48, y: 36, angle: 0.35 },  // f2: impact lunge swing!
  { x: 56, y: 29, angle: 0.85 },  // f3: full follow-through punch
  { x: 46, y: 28, angle: -0.35 }, // f4: hop recovery
  { x: 48, y: 34, angle: -0.65 }, // f5: ready stance
];

const PICKUP_ITEM_ANCHORS = [
  { x: 49, y: 49, scale: 0.9 },  // f0: reaching down
  { x: 44, y: 52, scale: 0.95 }, // f1: crouching scooping from ground
  { x: 44, y: 31, scale: 1.0 },  // f2: cradling chest-high
  { x: 32, y: 4,  scale: 1.15 }, // f3: held HIGH overhead triumphant!
  { x: 32, y: 1,  scale: 1.18 }, // f4: hopping high overhead!
  { x: 44, y: 34, scale: 0.7 },  // f5: stashing away
];

const BOSS_TAUNTS = [
  'Finish a task if you dare!',
  'Your Dailies fear me!',
  'Hmph! Cold feet yet?',
  'I guard this alpine pass!',
  'Tick a checklist... I dare ya!',
];

export class AlpineStage {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.w = 640;
    this.h = 200;
    this.dpr = 1;
    this.raf = null;
    this.lastTime = 0;
    this.t = 0;

    // Animation state machine
    this.mode = 'walk'; // resting idle = 'walk' (renders lofi-idle.png), plus 'waterbend','dance','sui','wave','attack','shield','hurt','pickup'
    this.modeTimer = 0;
    this.modeDuration = 0;
    this.modeFrame = 0;
    this.queue = []; // queued follow-up animations e.g. pickup after attack!
    this.impactFired = false;
    this.pendingHit = null;
    this.pickupItemSrc = null;

    // Autonomous ambient idle schedulers (organic personality!)
    this.nextIdleTimer = 2.6 + Math.random() * 1.8;
    this.lastAmbient = '';
    this.noteTimer = 0;
    this.suiSparkTimer = 0;
    this.companionStates = {
      pip:  { mode: 'idle', timer: 0, dur: 1.5, next: 2.8 + Math.random() * 2.5 },
      kael: { mode: 'idle', timer: 0, dur: 1.6, next: 4.0 + Math.random() * 2.8 },
      mina: { mode: 'idle', timer: 0, dur: 1.6, next: 5.2 + Math.random() * 2.8 },
    };

    // Motion & juice
    this.lofiOffsetX = 0;
    this.lofiHop = 0;
    this.lofiHurtFlash = 0;
    this.bossHitFlash = 0;
    this.bossShake = 0;
    this.hitStop = 0;
    this.screenShake = 0;
    this.slashTimer = 0;
    this.shieldPulse = 0;
    this.limitFlash = 0;
    this.focusActive = false;

    this.particles = [];
    this.floaters = [];
    this.confetti = [];
    this.ambient = [];
    this.stateRef = null;
    this.images = new Map();
    this.animationsEnabled = true;

    // Preload ALL 9 Lofi sheets + ALL 6 companion sheets (idle + random action)
    [
      'assets/lofi-idle.png',
      'assets/lofi-waterbend.png',
      'assets/lofi-dance.png',
      'assets/lofi-sui.png',
      'assets/lofi-wave.png',
      'assets/lofi-attack.png',
      'assets/lofi-shield.png',
      'assets/lofi-hurt.png',
      'assets/lofi-pickup.png',
      'assets/pip-idle.png',
      'assets/pip-action.png',
      'assets/kael-idle.png',
      'assets/kael-action.png',
      'assets/mina-idle.png',
      'assets/mina-action.png',
    ].forEach((s) => this.preload(s));
    this.initAmbient();
    this.bindPointer();
  }

  bindPointer() {
    this.canvas.addEventListener('click', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      if (Math.abs(x - this.lofiX()) < 54 && y > this.h * 0.25) {
        this.playWave(1.5, 'Hi!');
      } else if (Math.abs(x - this.bossX()) < 60 && y > this.h * 0.2) {
        const msg = BOSS_TAUNTS[Math.floor(Math.random() * BOSS_TAUNTS.length)];
        this.bossShake = 0.2;
        this.spawnFloater(this.bossX(), this.groundY() - 96, msg, '#ffcf99', 11);
      }
    });
    this.canvas.style.cursor = 'pointer';
  }

  preload(src) {
    if (!src) return null;
    if (this.images.has(src)) return this.images.get(src);
    const img = new Image();
    img.src = src;
    this.images.set(src, img);
    return img;
  }

  initAmbient() {
    this.ambient = [];
    for (let i = 0; i < 42; i++) {
      this.ambient.push({
        x: Math.random() * this.w,
        y: Math.random() * this.h,
        s: 1 + Math.floor(Math.random() * 2.4),
        vx: -10 - Math.random() * 14,
        vy: 14 + Math.random() * 26,
        alpha: 0.35 + Math.random() * 0.55,
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  resize() {
    const rect = this.canvas.parentElement?.getBoundingClientRect();
    const cw = Math.max(300, Math.round(rect?.width || 640));
    const ch = Math.max(176, Math.min(238, Math.round(cw * 0.26)));
    this.w = cw;
    this.h = ch;
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(cw * this.dpr);
    this.canvas.height = Math.round(ch * this.dpr);
    this.canvas.style.height = `${ch}px`;
  }

  updateState(state) {
    this.stateRef = state;
    this.animationsEnabled = state?.settings?.animations !== false;
    const reg = getRegionById(state?.hero?.region);
    this.preload(reg.bg);
    const q = state?.quest?.activeId ? getQuestById(state.quest.activeId) : null;
    if (q) this.preload(q.sprite);
    if (state?.hero?.equippedPet) this.preload(getPetMeta(state.hero.equippedPet).sprite);
    const wId = state?.hero?.equipped?.weapon;
    const wObj = wId ? getGearById(wId) : null;
    if (wObj) this.preload(wObj.icon);
  }

  setFocusActive(active) {
    this.focusActive = !!active;
  }

  setMode(mode, duration, opts = {}) {
    this.mode = mode;
    this.modeTimer = 0;
    this.modeDuration = duration;
    this.modeFrame = 0;
    this.impactFired = false;
    if (opts.itemSrc) this.pickupItemSrc = opts.itemSrc;
    if (opts.hit) this.pendingHit = opts.hit;
  }

  playAttack(dmg = 0, isCrit = false, xp = 0, gold = 0, dropIcon = null, bigLimit = false) {
    const dur = bigLimit ? 0.92 : 0.72;
    this.setMode('attack', dur, { hit: { dmg, isCrit, xp, gold, bigLimit } });
    if (bigLimit) this.limitFlash = 0.5;
    if (dropIcon) {
      this.queue.push({ mode: 'pickup', duration: 1.55, itemSrc: dropIcon });
    }
  }

  playPickup(itemSrc = 'assets/ui/chest-crate.png', label = '') {
    this.preload(itemSrc);
    this.setMode('pickup', 1.65, { itemSrc });
    if (label) {
      this.spawnFloater(this.lofiX(), this.groundY() - 96, label, '#ffe066', 13);
    }
    this.spawnBurst(this.lofiX(), this.groundY() - 56, '#ffe066', 14);
  }

  playShield(duration = 1.6, label = 'GUARD!') {
    this.setMode('shield', duration);
    this.shieldPulse = 1.0;
    if (label) this.spawnFloater(this.lofiX() + 14, this.groundY() - 88, label, '#7ee3ff', 13);
    this.spawnBurst(this.lofiX() + 18, this.groundY() - 40, '#7ee3ff', 12);
  }

  playWave(duration = 1.5, label = '') {
    this.setMode('wave', duration);
    this.lofiHop = 0.7;
    if (label) this.spawnFloater(this.lofiX(), this.groundY() - 92, label, '#aef2ff', 14);
  }

  playWaterbend(duration = 2.4) {
    this.setMode('waterbend', duration);
    this.spawnBurst(this.lofiX() + 10, this.groundY() - 48, '#6ce5ff', 10);
  }

  playDance(duration = 2.4) {
    this.setMode('dance', duration);
    this.noteTimer = 0;
  }

  playSui(duration = 3.2) {
    this.setMode('sui', duration);
    this.suiSparkTimer = 0;
  }

  // Compatibility helpers called by app.js
  triggerTaskUp(dmg = 0, isCrit = false, xp = 0, gold = 0, dropIcon = null) {
    this.playAttack(dmg, isCrit, xp, gold, dropIcon, false);
  }

  triggerHurt(amount) {
    this.setMode('hurt', 0.95);
    this.lofiHurtFlash = 0.5;
    this.screenShake = 0.22;
    this.spawnFloater(this.lofiX(), this.groundY() - 86, `-${amount} HP`, '#ff6b6b', 15);
    this.spawnBurst(this.lofiX(), this.groundY() - 40, '#ff6b6b', 14);
  }

  triggerHeal(amount) {
    this.setMode('wave', 1.45);
    this.lofiHop = 0.65;
    this.spawnFloater(this.lofiX(), this.groundY() - 90, `+${amount} HP`, '#62e69c', 15);
    this.spawnBurst(this.lofiX(), this.groundY() - 42, '#62e69c', 16);
  }

  triggerCelebrate(label = 'LEVEL UP!', itemSrc = null) {
    if (itemSrc) {
      this.playPickup(itemSrc, label);
    } else {
      this.setMode('wave', 2.6);
      this.lofiHop = 1.0;
      this.spawnFloater(this.w * 0.5, this.h * 0.34, label, '#ffe066', 19);
    }
    const colors = ['#ffe066', '#7cc4fa', '#57d9b6', '#ff8c7a', '#eef6ff'];
    for (let i = 0; i < 42; i++) {
      this.confetti.push({
        x: this.w * (0.2 + Math.random() * 0.6),
        y: this.h * 0.22,
        vx: (Math.random() - 0.5) * 210,
        vy: -80 - Math.random() * 140,
        s: 3 + Math.random() * 3.5,
        c: colors[i % colors.length],
        life: 1.4 + Math.random() * 0.9,
      });
    }
  }

  spawnFloater(x, y, text, color, size = 13) {
    this.floaters.push({ x, y, text, color, size, life: 1.4, maxLife: 1.4 });
  }

  spawnBurst(x, y, color, count = 10) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 45 + Math.random() * 115;
      this.particles.push({
        x, y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 35,
        s: 2 + Math.random() * 3,
        color,
        life: 0.45 + Math.random() * 0.35,
      });
    }
  }

  groundY() { return Math.round(this.h * 0.87); }
  lofiX() { return Math.round(this.w * (this.w < 500 ? 0.33 : 0.32)); }
  bossX() { return Math.round(this.w * (this.w < 500 ? 0.77 : 0.76)); }

  start() {
    this.resize();
    this.lastTime = performance.now();
    const tick = (now) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
      this.lastTime = now;
      this.step(dt);
      this.render();
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  stop() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = null;
  }

  step(dt) {
    if (this.hitStop > 0) {
      this.hitStop -= dt;
      return;
    }
    this.t += dt;
    if (this.lofiHop > 0) this.lofiHop = Math.max(0, this.lofiHop - dt * 2.4);
    if (this.lofiHurtFlash > 0) this.lofiHurtFlash = Math.max(0, this.lofiHurtFlash - dt);
    if (this.bossHitFlash > 0) this.bossHitFlash = Math.max(0, this.bossHitFlash - dt);
    if (this.bossShake > 0) this.bossShake = Math.max(0, this.bossShake - dt);
    if (this.slashTimer > 0) this.slashTimer = Math.max(0, this.slashTimer - dt);
    if (this.shieldPulse > 0) this.shieldPulse = Math.max(0, this.shieldPulse - dt * 1.4);
    if (this.screenShake > 0) this.screenShake = Math.max(0, this.screenShake - dt);
    if (this.limitFlash > 0) this.limitFlash = Math.max(0, this.limitFlash - dt);

    // State machine frame stepping
    if (this.mode !== 'walk') {
      this.modeTimer += dt;
      const p = Math.min(1, this.modeTimer / Math.max(0.01, this.modeDuration));
      this.modeFrame = Math.min(5, Math.floor(p * 6));

      // Attack dash lunge + impact trigger EXACTLY on frame 2-3!
      if (this.mode === 'attack') {
        const dashDist = Math.min(130, (this.bossX() - this.lofiX()) * 0.62);
        if (p < 0.35) this.lofiOffsetX = dashDist * (p / 0.35) * 0.55;
        else if (p < 0.6) this.lofiOffsetX = dashDist * (0.55 + 0.45 * ((p - 0.35) / 0.25));
        else this.lofiOffsetX = dashDist * (1 - (p - 0.6) / 0.4);

        if (!this.impactFired && this.modeFrame >= 3) {
          this.impactFired = true;
          const h = this.pendingHit;
          if (h) {
            this.slashTimer = h.bigLimit ? 0.42 : 0.28;
            if (h.dmg > 0) {
              this.hitStop = h.bigLimit ? 0.08 : 0.045;
              this.bossHitFlash = 0.34;
              this.bossShake = 0.38;
              if (h.isCrit || h.bigLimit) this.screenShake = h.bigLimit ? 0.35 : 0.16;
              this.spawnFloater(
                this.bossX(),
                this.groundY() - 78,
                `-${h.dmg}${h.bigLimit ? ' LIMIT!' : h.isCrit ? ' CRIT!' : ''}`,
                h.bigLimit ? '#59e3cf' : h.isCrit ? '#ffd166' : '#ff9486',
                h.bigLimit ? 20 : h.isCrit ? 16 : 14
              );
              this.spawnBurst(this.bossX(), this.groundY() - 36, h.bigLimit ? '#59e3cf' : h.isCrit ? '#ffd166' : '#9ee5ff', h.bigLimit ? 28 : 14);
            }
            if (h.xp > 0 || h.gold > 0) {
              this.spawnFloater(this.lofiX() + 18, this.groundY() - 94, `+${h.xp} XP  +${h.gold}g`, '#96f2c7', 12);
            }
            this.pendingHit = null;
          }
        }
      } else if (this.mode === 'hurt') {
        this.lofiOffsetX = -Math.sin(p * Math.PI) * 20;
      } else {
        this.lofiOffsetX *= 0.85;
      }

      // Playful ambient particle emitters during dance & air-writing "sui"
      if (this.mode === 'dance') {
        this.noteTimer -= dt;
        if (this.noteTimer <= 0) {
          this.noteTimer = 0.55;
          const note = Math.random() < 0.5 ? '♪' : '♫';
          this.spawnFloater(this.lofiX() + (Math.random() - 0.5) * 44, this.groundY() - 78, note, Math.random() < 0.5 ? '#ffe066' : '#80ecff', 15);
        }
      } else if (this.mode === 'sui') {
        this.suiSparkTimer -= dt;
        if (this.suiSparkTimer <= 0 && p < 0.72) {
          this.suiSparkTimer = 0.14;
          const prog = p / 0.72;
          this.spawnBurst(this.lofiX() + 34 + prog * 46, this.groundY() - 62 - Math.sin(prog * Math.PI * 2) * 10, '#88f0ff', 2);
        }
      }

      if (this.modeTimer >= this.modeDuration) {
        this.lofiOffsetX = 0;
        const next = this.queue.shift();
        if (next) {
          this.setMode(next.mode, next.duration, next);
          if (next.mode === 'pickup') this.spawnBurst(this.lofiX(), this.groundY() - 56, '#ffe066', 14);
        } else {
          this.mode = 'walk';
          this.modeTimer = 0;
          this.pickupItemSrc = null;
          this.nextIdleTimer = 2.8 + Math.random() * 2.6;
        }
      }
    } else {
      this.lofiOffsetX *= 0.85;
      // Trigger random playful Lofi emote when standing still calmly (unless resting in Inn)
      const isInn = !!this.stateRef?.hero?.inn;
      if (this.animationsEnabled && !isInn) {
        this.nextIdleTimer -= dt;
        if (this.nextIdleTimer <= 0) {
          const choices = ['waterbend', 'dance', 'sui', 'waterbend', 'sui', 'dance', 'wave']
            .filter((c) => c !== this.lastAmbient);
          const pick = choices[Math.floor(Math.random() * choices.length)];
          this.lastAmbient = pick;
          if (pick === 'waterbend') this.playWaterbend(2.4);
          else if (pick === 'dance') this.playDance(2.2);
          else if (pick === 'sui') this.playSui(3.2);
          else this.playWave(1.6, '');
        }
      }
    }

    // Independent random action schedulers for Pip, Kael, and Mina!
    if (this.animationsEnabled) {
      for (const [cid, st] of Object.entries(this.companionStates)) {
        if (st.mode === 'idle') {
          st.next -= dt;
          if (st.next <= 0) {
            st.mode = 'action';
            st.timer = 0;
            st.dur = cid === 'pip' ? 1.4 : 1.55;
          }
        } else {
          st.timer += dt;
          if (st.timer >= st.dur) {
            st.mode = 'idle';
            st.timer = 0;
            st.next = 3.8 + Math.random() * 4.4;
          }
        }
      }
    }

    const reg = getRegionById(this.stateRef?.hero?.region);
    const windMul = reg.particle === 'wind' ? 3.2 : reg.particle === 'sparkle' ? 0.35 : 1;
    for (const p of this.ambient) {
      if (!this.animationsEnabled) break;
      p.x += (p.vx * windMul + Math.sin(this.t * 1.4 + p.phase) * 8) * dt;
      p.y += (reg.particle === 'sparkle' ? Math.sin(this.t * 2 + p.phase) * 9 : p.vy * (reg.particle === 'frost' ? 0.65 : 0.9)) * dt;
      if (p.x < -4) p.x = this.w + 4;
      if (p.y > this.h + 4) { p.y = -4; p.x = Math.random() * this.w; }
      if (p.y < -6) p.y = this.h + 2;
    }

    for (const p of this.particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 200 * dt; p.life -= dt; }
    this.particles = this.particles.filter((p) => p.life > 0);
    for (const c of this.confetti) { c.x += c.vx * dt; c.y += c.vy * dt; c.vy += 220 * dt; c.vx *= 0.985; c.life -= dt; }
    this.confetti = this.confetti.filter((c) => c.life > 0);
    for (const f of this.floaters) { f.y -= 28 * dt; f.life -= dt; }
    this.floaters = this.floaters.filter((f) => f.life > 0);
  }

  render() {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);
    ctx.imageSmoothingEnabled = false;

    if (this.screenShake > 0) {
      const mag = this.screenShake * 14;
      ctx.translate((Math.random() - 0.5) * mag, (Math.random() - 0.5) * mag);
    }

    const state = this.stateRef;
    const reg = getRegionById(state?.hero?.region);
    const gy = this.groundY();

    // 1. Alpine background
    const bgImg = this.preload(reg.bg);
    if (bgImg && bgImg.complete && bgImg.naturalWidth > 0) {
      const scale = Math.max(this.w / bgImg.naturalWidth, this.h / bgImg.naturalHeight);
      const dw = bgImg.naturalWidth * scale;
      const dh = bgImg.naturalHeight * scale;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(bgImg, (this.w - dw) / 2, (this.h - dh) * 0.78, dw, dh);
      ctx.imageSmoothingEnabled = false;
    } else {
      ctx.fillStyle = '#162334';
      ctx.fillRect(0, 0, this.w, this.h);
    }

    const vig = ctx.createLinearGradient(0, 0, 0, this.h);
    vig.addColorStop(0, 'rgba(12, 18, 28, 0.22)');
    vig.addColorStop(0.55, 'rgba(12, 18, 28, 0.04)');
    vig.addColorStop(1, 'rgba(12, 18, 28, 0.44)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, this.w, this.h);

    if (this.limitFlash > 0) {
      ctx.fillStyle = `rgba(89, 227, 207, ${this.limitFlash * 0.45})`;
      ctx.fillRect(0, 0, this.w, this.h);
    }

    // 2. Ambient particles
    for (const p of this.ambient) {
      if (reg.particle === 'aurora') ctx.fillStyle = `rgba(124, 245, 214, ${p.alpha * 0.8})`;
      else if (reg.particle === 'sparkle') ctx.fillStyle = `rgba(130, 232, 255, ${p.alpha * 0.85})`;
      else if (reg.particle === 'wind') {
        ctx.fillStyle = `rgba(255, 236, 208, ${p.alpha * 0.7})`;
        ctx.fillRect(Math.round(p.x), Math.round(p.y), p.s * 3.5, 1.5);
        continue;
      } else ctx.fillStyle = `rgba(240, 248, 255, ${p.alpha})`;
      ctx.fillRect(Math.round(p.x), Math.round(p.y), p.s, p.s);
    }

    const drawShadow = (cx, y, rx, ry) => {
      ctx.fillStyle = 'rgba(10, 16, 26, 0.42)';
      ctx.beginPath();
      ctx.ellipse(cx, y, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    };

    const lxBase = this.lofiX();
    const lx = lxBase + this.lofiOffsetX;
    const isInn = !!state?.hero?.inn;
    const leaderId = state?.hero?.leader || 'lofi';

    // 3. Inn or Focus Camp warm hearth glow
    if (isInn || this.focusActive) {
      const pulse = 0.22 + 0.08 * Math.sin(this.t * 4.5);
      const rg = ctx.createRadialGradient(lx, gy - 32, 8, lx, gy - 32, 82);
      rg.addColorStop(0, `rgba(245, 178, 70, ${pulse})`);
      rg.addColorStop(1, 'rgba(245, 178, 70, 0)');
      ctx.fillStyle = rg;
      ctx.fillRect(lx - 82, gy - 114, 164, 128);
    }

    // 4. Party Companions standing calmly in formation, randomly playing their action sheets!
    const members = (state?.party?.members || []).filter((m) => m.enabled && m.id !== leaderId);
    const companionSlots = this.w < 500
      ? [[-56, 0.92], [-96, 0.85], [-132, 0.8]]
      : [[-66, 1.0], [-116, 0.94], [-164, 0.88]];
    const compActionSheets = {
      pip: 'assets/pip-action.png',
      kael: 'assets/kael-action.png',
      mina: 'assets/mina-action.png',
    };
    const compIdleSheets = {
      pip: 'assets/pip-idle.png',
      kael: 'assets/kael-idle.png',
      mina: 'assets/mina-idle.png',
    };
    members.forEach((m, idx) => {
      const slot = companionSlots[idx];
      if (!slot) return;
      const mx = Math.max(24, lxBase + slot[0]);
      const cst = this.companionStates[m.id];
      const isActing = cst && cst.mode === 'action';
      const src = isActing ? (compActionSheets[m.id] || m.sprite) : (compIdleSheets[m.id] || m.sprite);
      const cImg = this.preload(src);
      const size = Math.round((this.h < 185 ? 58 : 66) * slot[1]);
      drawShadow(mx, gy + 2, size * 0.26, 4);
      if (cImg && cImg.complete && cImg.naturalWidth >= 384) {
        const frame = isActing
          ? Math.min(5, Math.floor((cst.timer / Math.max(0.01, cst.dur)) * 6))
          : (this.animationsEnabled ? Math.floor(this.t * 4.2 + idx * 1.7) % 6 : 0);
        const hop = this.mode === 'attack' ? Math.sin(Math.min(1, this.modeTimer / 0.5) * Math.PI) * 10 : 0;
        ctx.drawImage(cImg, frame * 64, 0, 64, 64, mx - size / 2, gy - size - hop + 6, size, size);
      }
    });

    // 5. Equipped Pet companion standing beside leader
    if (state?.hero?.equippedPet) {
      const meta = getPetMeta(state.hero.equippedPet);
      const pImg = this.preload(meta.sprite);
      if (pImg && pImg.complete && pImg.naturalWidth > 0) {
        const px = lxBase + 46;
        const bounce = this.animationsEnabled ? Math.abs(Math.sin(this.t * 3.0)) * 2.5 : 0;
        const size = this.h < 185 ? 36 : 44;
        drawShadow(px, gy + 3, 14, 3.5);
        ctx.save();
        ctx.filter = meta.filter || 'none';
        ctx.drawImage(pImg, px - size / 2, gy - size - bounce + 5, size, size);
        ctx.restore();
      }
    }

    // 6. Active Leader Character (Lofi stands still, randomly water bends, dances, or air-writes "sui"!)
    const leaderScale = this.h < 185 ? 1.48 : 1.66;
    const lw = Math.round(64 * leaderScale);
    const lh = Math.round(64 * leaderScale);
    const hopY = Math.sin(this.lofiHop * Math.PI) * 16;
    drawShadow(lx, gy + 2, 26, 5.5);

    const drawY = gy - lh - hopY + 5;
    let activeMode = this.mode;
    if (activeMode === 'walk' && isInn) activeMode = 'shield'; // Resting at Inn holds calm defensive/hearth guard!

    if (leaderId !== 'lofi') {
      const cst = this.companionStates[leaderId];
      const isActing = (cst && cst.mode === 'action') || activeMode === 'attack' || activeMode === 'wave' || activeMode === 'dance';
      const src = isActing ? (compActionSheets[leaderId] || compIdleSheets.pip) : (compIdleSheets[leaderId] || compIdleSheets.pip);
      const sheet = this.preload(src);
      if (sheet && sheet.complete && sheet.naturalWidth >= 384) {
        const frame = (cst && cst.mode === 'action' && activeMode === 'walk')
          ? Math.min(5, Math.floor((cst.timer / Math.max(0.01, cst.dur)) * 6))
          : (this.animationsEnabled ? Math.floor(this.t * (activeMode === 'attack' ? 9 : 4.5)) % 6 : 0);
        ctx.save();
        if (this.lofiHurtFlash > 0) ctx.filter = 'brightness(1.4) sepia(1) hue-rotate(-40deg) saturate(4)';
        ctx.drawImage(sheet, frame * 64, 0, 64, 64, lx - lw / 2, drawY, lw, lh);
        ctx.restore();
      }
    } else {
      const sheetMap = {
        walk: 'assets/lofi-idle.png',
        waterbend: 'assets/lofi-waterbend.png',
        dance: 'assets/lofi-dance.png',
        sui: 'assets/lofi-sui.png',
        wave: 'assets/lofi-wave.png',
        attack: 'assets/lofi-attack.png',
        shield: 'assets/lofi-shield.png',
        hurt: 'assets/lofi-hurt.png',
        pickup: 'assets/lofi-pickup.png',
      };
      const sheet = this.preload(sheetMap[activeMode] || sheetMap.walk);
      const frame = activeMode === 'walk'
        ? (this.animationsEnabled ? Math.floor(this.t * 4.2) % 6 : 0)
        : (activeMode === 'shield' && isInn && this.mode === 'walk')
          ? (this.animationsEnabled ? Math.floor(this.t * 3.2) % 6 : 2)
          : (activeMode === 'waterbend' || activeMode === 'dance')
            ? Math.floor((this.modeTimer / Math.max(0.01, this.modeDuration)) * 12) % 6 // 2 smooth loops!
            : this.modeFrame;

      // Subtle glowing icy-cyan water-bending aura shimmer behind Lofi when bending
      if (activeMode === 'waterbend') {
        const wp = 0.22 + 0.08 * Math.sin(this.t * 5.0);
        const wg = ctx.createRadialGradient(lx + 4, gy - lh * 0.42, 4, lx + 4, gy - lh * 0.42, lw * 0.56);
        wg.addColorStop(0, `rgba(92, 224, 255, ${wp})`);
        wg.addColorStop(1, 'rgba(92, 224, 255, 0)');
        ctx.fillStyle = wg;
        ctx.fillRect(lx - lw * 0.6, gy - lh, lw * 1.2, lh);
      }

      if (sheet && sheet.complete && sheet.naturalWidth >= 384) {
        ctx.save();
        if (this.lofiHurtFlash > 0) ctx.filter = 'brightness(1.4) sepia(1) hue-rotate(-40deg) saturate(4)';
        ctx.drawImage(sheet, frame * 64, 0, 64, 64, lx - lw / 2, drawY, lw, lh);
        ctx.restore();
      }

      // Luminous sky-written "sui" traced progressively in mid-air beside Lofi's pointing finger!
      if (activeMode === 'sui') {
        const p = Math.min(1, this.modeTimer / Math.max(0.01, this.modeDuration));
        const drawProg = Math.min(1, p / 0.62); // draws s -> u -> i + dot over first 62% of duration
        const fadeAlpha = p > 0.82 ? Math.max(0, 1 - (p - 0.82) / 0.18) : 1;
        const floatY = p > 0.72 ? (p - 0.72) * 28 : 0;
        const tx = lx + lw * 0.44;
        const ty = drawY + lh * 0.24 - floatY;

        ctx.save();
        ctx.globalAlpha = fadeAlpha;
        ctx.font = 'bold 26px "Silkscreen", ui-monospace, monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';

        // Reveal characters progressively: "s" -> "su" -> "sui"
        const letters = drawProg < 0.34 ? 's' : drawProg < 0.68 ? 'su' : 'sui';
        const glowPulse = 10 + Math.sin(this.t * 14) * 3;
        ctx.shadowColor = '#4de8ff';
        ctx.shadowBlur = glowPulse;
        // Soft water-glow outline
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(26, 132, 186, 0.85)';
        ctx.strokeText(letters, tx, ty);
        // Luminous white-cyan core
        ctx.fillStyle = '#e6fbff';
        ctx.fillText(letters, tx, ty);

        // Little trailing spark right at the active writing tip
        if (drawProg < 1) {
          const tipX = tx + ctx.measureText(letters).width + 2;
          const tipY = ty + Math.sin(this.t * 18) * 5;
          ctx.shadowBlur = 14;
          ctx.fillStyle = '#7ef3ff';
          ctx.beginPath();
          ctx.arc(tipX, tipY, 3.5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // Dynamic equipped WEAPON held right in Lofi's hand during ATTACK!
      const wId = state?.hero?.equipped?.weapon;
      const wGear = wId ? getGearById(wId) : null;
      const wImg = wGear ? this.preload(wGear.icon) : null;
      if (wImg && wImg.complete && wImg.naturalWidth > 0 && activeMode === 'attack') {
        const anchor = ATTACK_WEAPON_ANCHORS[frame] || ATTACK_WEAPON_ANCHORS[2];
        const wx = (lx - lw / 2) + anchor.x * leaderScale;
        const wy = drawY + anchor.y * leaderScale;
        const wSize = 26 * leaderScale * 0.85;
        ctx.save();
        ctx.translate(wx, wy);
        ctx.rotate(anchor.angle);
        ctx.drawImage(wImg, -wSize * 0.25, -wSize * 0.82, wSize, wSize);
        ctx.restore();
      }

      // Glowing Frost SHIELD BARRIER in front of Lofi during shield/guard/Inn!
      if (activeMode === 'shield') {
        const pulse = 0.7 + 0.25 * Math.sin(this.t * 6);
        const sx = lx + lw * 0.27;
        const sy = drawY + lh * 0.56;
        ctx.save();
        ctx.strokeStyle = isInn ? `rgba(255, 212, 118, ${pulse})` : `rgba(124, 224, 255, ${pulse})`;
        ctx.fillStyle = isInn ? `rgba(245, 178, 70, ${pulse * 0.2})` : `rgba(92, 198, 255, ${pulse * 0.22})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(sx, sy, lh * 0.34, -Math.PI * 0.45, Math.PI * 0.45);
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(sx + 4, sy, 10, lh * 0.3, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Physical GRABBED ITEM lifted cleanly from ground to OVERHEAD during PICKUP!
      if (activeMode === 'pickup' && this.pickupItemSrc) {
        const itemImg = this.preload(this.pickupItemSrc);
        if (itemImg && itemImg.complete && itemImg.naturalWidth > 0) {
          const anchor = PICKUP_ITEM_ANCHORS[frame] || PICKUP_ITEM_ANCHORS[3];
          const ix = (lx - lw / 2) + anchor.x * leaderScale;
          const iy = drawY + anchor.y * leaderScale;
          const iSize = Math.round(22 * leaderScale * anchor.scale);
          // Radiant golden glow when held high overhead (frames 3-4)
          if (frame === 3 || frame === 4) {
            const g = ctx.createRadialGradient(ix, iy, 4, ix, iy, iSize * 0.95);
            g.addColorStop(0, 'rgba(255, 232, 128, 0.72)');
            g.addColorStop(1, 'rgba(255, 232, 128, 0)');
            ctx.fillStyle = g;
            ctx.fillRect(ix - iSize, iy - iSize, iSize * 2, iSize * 2);
          }
          ctx.drawImage(itemImg, ix - iSize / 2, iy - iSize / 2, iSize, iSize);
        }
      }
    }

    // 7. Quest Boss on right
    const q = state?.quest?.activeId ? getQuestById(state.quest.activeId) : null;
    const bx = this.bossX() + (this.bossShake > 0 ? Math.sin(this.t * 90) * 6 : 0);
    if (q) {
      const mImg = this.preload(q.sprite);
      const bob = this.animationsEnabled ? Math.sin(this.t * 2.6) * 4 : 0;
      const bSize = q.type === 'boss' ? (this.h < 185 ? 82 : 102) : (this.h < 185 ? 66 : 80);
      drawShadow(bx, gy + 2, 28, 6);
      if (mImg && mImg.complete && mImg.naturalWidth > 0) {
        ctx.save();
        if (this.bossHitFlash > 0) ctx.filter = 'brightness(2.5) saturate(0.2)';
        ctx.translate(bx, gy - bSize - bob + 10);
        ctx.scale(-1, 1);
        ctx.drawImage(mImg, -bSize / 2, 0, bSize, bSize);
        ctx.restore();
      }
      if (this.slashTimer > 0) {
        const p = 1 - this.slashTimer / 0.35;
        ctx.save();
        ctx.strokeStyle = `rgba(255, 244, 184, ${Math.max(0, 1 - p)})`;
        ctx.lineWidth = 4.5;
        ctx.beginPath();
        ctx.moveTo(bx - 38 + p * 18, gy - 76 + p * 14);
        ctx.lineTo(bx + 32 + p * 10, gy - 12 - p * 8);
        ctx.stroke();
        ctx.restore();
      }
    } else {
      ctx.fillStyle = 'rgba(24, 34, 48, 0.72)';
      ctx.fillRect(bx - 64, gy - 44, 128, 28);
      ctx.strokeStyle = 'rgba(124, 196, 250, 0.5)';
      ctx.strokeRect(bx - 64, gy - 44, 128, 28);
      ctx.fillStyle = '#d7e9fc';
      ctx.font = 'bold 11px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('No Active Quest', bx, gy - 26);
    }

    // 8. Particles, confetti, floaters
    for (const p of this.particles) {
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle = p.color;
      ctx.fillRect(Math.round(p.x), Math.round(p.y), p.s, p.s);
    }
    for (const c of this.confetti) {
      ctx.globalAlpha = Math.max(0, Math.min(1, c.life));
      ctx.fillStyle = c.c;
      ctx.fillRect(Math.round(c.x), Math.round(c.y), c.s, c.s);
    }
    ctx.globalAlpha = 1;

    ctx.textAlign = 'center';
    for (const f of this.floaters) {
      const a = Math.max(0, f.life / f.maxLife);
      ctx.globalAlpha = a;
      ctx.font = `bold ${f.size}px "Silkscreen", ui-monospace, monospace`;
      ctx.fillStyle = '#0e1520';
      ctx.fillText(f.text, Math.round(f.x) + 1.5, Math.round(f.y) + 1.5);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, Math.round(f.x), Math.round(f.y));
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }
}
