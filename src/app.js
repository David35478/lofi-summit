// Lofi's Summit — Cozy Alpine Pixel-Art RPG Habit Tracker UI
import {
  DIFFICULTIES,
  REGIONS,
  CLASSES,
  GEAR_CATALOG,
  FOODS,
  EGGS,
  HATCHING_POTIONS,
  QUESTS,
  CHALLENGES,
  ACHIEVEMENTS,
  HERO_ROSTER,
  CHECKIN_REWARDS,
  BOUNTY_POOL,
  ALTITUDE_MILESTONES,
  getGearById,
  getFoodById,
  getEggById,
  getPotionById,
  getQuestById,
  getRegionById,
  getPetMeta,
} from './data.js';
import {
  MAX_HP,
  MOUNT_THRESHOLD,
  xpForNextLevel,
  taskValueTier,
  computeStats,
  localDateKey,
  isDailyDueOn,
  createInitialState,
  ensureRetentionState,
  scoreTask,
  toggleChecklistItem,
  buyReward,
  buyHealthPotion,
  buyArmoire,
  buyGear,
  equipGear,
  hatchPet,
  feedPet,
  allocateStat,
  chooseClass,
  castSkill,
  startQuest,
  runCron,
  advanceDateKey,
  joinChallenge,
  claimChallengePrize,
  buyRegion,
  getSuggestedNextGear,
  setLeader,
  claimCheckin,
  claimBounty,
  triggerLimitBreak,
  completeFocusSession,
  uid,
} from './rules.js';
import { sound } from './audio.js';
import { loadState, saveState, clearState, exportStateJson, parseImportedState } from './storage.js';
import { firebaseCloud } from './firebase.js';
import { AlpineStage } from './scene.js';

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

let state = loadState() || createInitialState(localDateKey());
// Ensure settings & new retention fields exist on older saves
state.settings = state.settings || { theme: 'night', sound: true, volume: 0.45, animations: true };
state.ui = state.ui || { tab: 'tasks' };
ensureRetentionState(state);
sound.enabled = state.settings.sound !== false;
sound.volume = state.settings.volume ?? 0.45;
document.documentElement.dataset.theme = state.settings.theme || 'night';

// Transient UI filter & Focus Camp timer state
let filterQuery = '';
let filterTag = 'all';
let dailyFilter = 'all'; // all | due | notdue
let todoFilter = 'active'; // active | scheduled | completed
let mobileCol = 'daily'; // habit | daily | todo | reward
let stage = null;
let focusMinutes = 15;
let focusRemaining = 15 * 60;
let focusRunning = false;
let focusInterval = null;
let remoteUpdatePending = false;
const INTRO_SEEN_KEY = 'lofi_summit_intro_seen_v1';

function formatCloudError(raw) {
  if (!raw) return '';
  try {
    const parsed = typeof raw === 'string' && raw.trim().startsWith('{') ? JSON.parse(raw) : null;
    if (parsed?.error) {
      const msg = String(parsed.error);
      if (/permission/i.test(msg)) return 'Could not access your cloud save. Please sign in again.';
      if (/offline|network|unavailable/i.test(msg)) return 'Network issue — your progress is safely saved on this device.';
      return 'Could not sync right now. Please try again in a moment.';
    }
  } catch {
    // ignore parse issues
  }
  const text = String(raw).trim();
  if (/firebase|firestore|googleapis|lofi-/i.test(text)) {
    return 'Cloud save encountered an issue. Your progress is safely stored on this device.';
  }
  return text;
}

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function persist() {
  state.updatedAtMs = Date.now();
  saveState(state);
  firebaseCloud.scheduleAutoPush(state);
}

function toast(msg, variant = '', icon = '') {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const el = document.createElement('div');
  el.className = `toast ${variant}`;
  el.innerHTML = `${icon ? `<img class="px" src="${esc(icon)}" alt="">` : ''}<span>${esc(msg)}</span>`;
  root.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.25s';
    setTimeout(() => el.remove(), 260);
  }, 3200);
}

function handleEvents(events = []) {
  const dropEv = events.find((e) => e.type === 'drop');
  for (const ev of events) {
    if (ev.type === 'taskUp') {
      sound.taskUp(ev.isCrit);
      stage?.playAttack(ev.bossDamage, ev.isCrit, ev.xp, ev.gold, dropEv?.icon || null, false);
      toast(
        `${ev.isCrit ? 'CRIT! ' : ''}${ev.combo > 1 ? `×${ev.combo} ` : ''}+${ev.xp} XP · +${ev.gold}g${ev.bossDamage ? ` · -${ev.bossDamage} Boss HP` : ''} · +${ev.meters || 0}m`,
        ev.isCrit ? 'gold' : 'sage',
        'assets/ui/star-xp.png'
      );
    } else if (ev.type === 'taskDown') {
      sound.taskDown();
      if (ev.hpLost > 0) {
        stage?.triggerHurt(ev.hpLost);
        toast(`-${ev.hpLost} HP from negative habit`, 'danger', 'assets/ui/heart.png');
      } else {
        stage?.playShield(1.4, 'INN GUARD!');
        toast('Sheltered at the Inn — no HP lost!', 'gold', 'assets/ui/shield-inn.png');
      }
    } else if (ev.type === 'checklistDone') {
      sound.blip();
      toast(`Sub-task done! +${ev.xp} XP · +${ev.mp} MP`, '', 'assets/ui/mana.png');
    } else if (ev.type === 'drop') {
      toast(`Found drop: ${ev.name}!`, 'gold', ev.icon || 'assets/items/item-gem-sapphire.png');
    } else if (ev.type === 'levelUp') {
      sound.levelUp();
      stage?.triggerCelebrate(`LEVEL ${ev.level}!`, 'assets/ui/star-xp.png');
      toast(`Lofi reached Level ${ev.level}! Full HP & MP restored +1 Stat Point!`, 'gold', 'assets/ui/star-xp.png');
    } else if (ev.type === 'questComplete') {
      sound.levelUp();
      stage?.triggerCelebrate('QUEST CLEAR!', 'assets/ui/scroll-quest.png');
      toast(`Quest Complete: ${ev.quest.name}! +${ev.quest.rewards.gold}g, +${ev.quest.rewards.gems} Gem(s)!`, 'sage', 'assets/ui/scroll-quest.png');
    } else if (ev.type === 'hatch') {
      sound.hatch();
      stage?.triggerCelebrate('NEW PET!', ev.pet.sprite);
      toast(`Hatched ${ev.pet.name}!`, 'sage', ev.pet.sprite);
    } else if (ev.type === 'mountRaised') {
      sound.levelUp();
      stage?.triggerCelebrate('MOUNT RAISED!', 'assets/ui/saddle.png');
      toast(`${ev.pet.name} evolved into a Mount!`, 'gold', 'assets/ui/saddle.png');
    } else if (ev.type === 'feedPet') {
      sound.blip();
      toast(`Fed ${ev.pet.name} (+${ev.gain}${ev.isFav ? ' Favorite!' : ''}) — ${ev.progress}/${MOUNT_THRESHOLD}`, ev.isFav ? 'sage' : '', ev.pet.sprite);
    } else if (ev.type === 'achievement') {
      sound.coin();
      toast(`Achievement: ${ev.achievement.name} (+${ev.achievement.gems} ${ev.achievement.gems === 1 ? 'Gem' : 'Gems'}!)`, 'gold', 'assets/ui/gem-aurora.png');
    } else if (ev.type === 'heal') {
      sound.heal();
      stage?.triggerHeal(ev.amount);
      toast(`Healed +${ev.amount} HP!`, 'sage', 'assets/items/potion-red.png');
    } else if (ev.type === 'armoire') {
      sound.coin();
      stage?.playPickup(ev.icon || 'assets/ui/chest-crate.png', ev.prize);
      toast(`Supply Crate: ${ev.prize}!`, 'gold', ev.icon);
    } else if (ev.type === 'buyGear') {
      sound.coin();
      stage?.playPickup(ev.gear.icon, ev.gear.name);
      toast(`Equipped ${ev.gear.name}!`, 'sage', ev.gear.icon);
    } else if (ev.type === 'buyReward') {
      sound.coin();
      stage?.playPickup('assets/ui/coin-gold.png', 'TREAT!');
      toast(`Enjoyed reward: ${ev.title} (-${ev.cost}g)`, 'gold', 'assets/ui/coin-gold.png');
    } else if (ev.type === 'faint') {
      sound.taskDown();
      stage?.triggerHurt(MAX_HP);
      toast(`Lofi fainted! Returned to Lv ${ev.level}. Rest in the Inn when away!`, 'danger', 'assets/ui/heart.png');
    } else if (ev.type === 'skill') {
      sound.taskUp(true);
      const isDefense = ['defensive-stance', 'intimidating-gaze', 'protective-aura', 'stealth', 'chilling-frost'].includes(ev.skillId);
      if (isDefense) stage?.playShield(1.8, 'SHIELD!');
      else if (ev.dmg) stage?.playAttack(ev.dmg, true, ev.xp || 0, ev.gold || 0, null, false);
      else if (ev.heal) stage?.triggerHeal(ev.heal);
      else stage?.playWave(1.5, 'BUFF!');
      toast(ev.message, 'gold', 'assets/ui/mana.png');
    } else if (ev.type === 'checkin') {
      sound.hatch();
      stage?.playPickup(ev.entry.icon, `DAY ${ev.day}!`);
      toast(`Day ${ev.day} Check-In: ${ev.entry.label}!`, 'gold', ev.entry.icon);
    } else if (ev.type === 'bountyReady') {
      sound.coin();
      toast(`Bounty Ready to Claim: ${ev.bounty.title}!`, 'gold', ev.bounty.icon);
    } else if (ev.type === 'bountyClaim') {
      sound.levelUp();
      stage?.playPickup(ev.bounty.icon, 'BOUNTY!');
      toast(`Claimed ${ev.bounty.title}!`, 'sage', ev.bounty.icon);
    } else if (ev.type === 'altitude') {
      sound.levelUp();
      stage?.triggerCelebrate(`${ev.milestone.meters}m!`, 'assets/ui/gem-aurora.png');
      toast(`Reached ${ev.milestone.meters}m — ${ev.milestone.name}! Region unlocked & reward claimed!`, 'gold', 'assets/ui/gem-aurora.png');
    } else if (ev.type === 'limitBreak') {
      sound.levelUp();
      stage?.playAttack(ev.dmg, true, ev.xp, ev.gold, 'assets/ui/gem-aurora.png', true);
      stage?.triggerCelebrate('AURORA BREAK!');
      toast(`AURORA LIMIT BREAK! -${ev.dmg} Boss HP · +${ev.xp} XP · +${ev.gold}g!`, 'gold', 'assets/ui/gem-aurora.png');
    } else if (ev.type === 'focusComplete') {
      sound.levelUp();
      stage?.playPickup(dropEv?.icon || 'assets/ui/chest-crate.png', `${ev.minutes}m DONE!`);
      toast(`Focus Camp (${ev.minutes}m) complete! +${ev.xp} XP · +${ev.gold}g · -${ev.dmg} Boss HP`, 'sage', 'assets/items/item-torch.png');
    }
  }
}

function starsStr(diff) {
  const n = (DIFFICULTIES[diff] || DIFFICULTIES.easy).stars;
  return '★'.repeat(n);
}

function checkAutoCron() {
  const today = localDateKey(new Date(), state.dayStartHour || 0);
  if (state.lastCronDate && state.lastCronDate < today) {
    const summary = runCron(state, today);
    persist();
    showCronModal(summary);
  }
}

/* ==================== RENDERERS ==================== */
function renderTopbar() {
  const tab = state.ui.tab || 'tasks';
  const unalloc = state.hero.statPoints || 0;
  const eggCount = Object.values(state.inventory.eggs || {}).reduce((a, b) => a + b, 0);
  const el = document.getElementById('topbar');
  el.innerHTML = `
    <div class="brand">
      <div class="brand-avatar"><div class="brand-avatar-sprite"></div></div>
      <div>
        <h1 class="brand-title">LOFI'S SUMMIT</h1>
        <span class="brand-sub">Alpine Habit RPG</span>
      </div>
    </div>
    <nav class="nav-tabs" aria-label="Main sections">
      ${[
        ['tasks', 'Tasks', 0],
        ['inventory', 'Inventory', 0],
        ['stable', 'Stable', eggCount > 0 && Object.keys(state.stable.pets).length === 0 ? '!' : 0],
        ['market', 'Market', 0],
        ['quests', 'Quests & Party', 0],
        ['character', 'Character', unalloc > 0 ? unalloc : 0],
        ['challenges', 'Challenges', 0],
        ['settings', 'Settings', 0],
      ].map(([id, label, badge]) => `
        <button class="nav-btn ${tab === id ? 'active' : ''}" data-nav="${id}">
          ${esc(label)}${badge ? `<span class="nav-badge">${badge}</span>` : ''}
        </button>
      `).join('')}
    </nav>
    <div class="top-actions">
      <span class="currency-chip" title="Gold">
        <img class="px" src="assets/ui/coin-gold.png" alt="Gold"> ${Math.floor(state.hero.gold)}
      </span>
      <span class="currency-chip" title="Aurora Gems">
        <img class="px" src="assets/ui/gem-aurora.png" alt="Gems"> ${state.hero.gems}
      </span>
      <button class="btn btn-sm ${state.hero.inn ? 'btn-inn-active' : ''}" id="btn-toggle-inn" title="Pause Damage (Rest in the Inn)">
        <img class="px" src="assets/ui/shield-inn.png" width="15" height="15" alt=""> ${state.hero.inn ? 'In Inn' : 'Inn'}
      </button>
      <button class="btn btn-sm btn-amber" id="btn-run-cron" title="Trigger New Day Reset">Next Day</button>
      ${(() => {
        const fb = firebaseCloud.getSnapshot();
        const dot = fb.user && remoteUpdatePending ? ' •' : '';
        const label = fb.user ? `☁ ${esc((fb.user.email || 'Account').split('@')[0].slice(0, 10))}${dot}` : '☁ Sign In';
        return `<button class="btn btn-sm ${fb.user ? 'btn-sage' : ''}" id="btn-open-auth" title="${fb.user ? `Signed in as ${esc(fb.user.email || 'Account')}${remoteUpdatePending ? ' (New cloud save available)' : ''}` : 'Sign in with email and password to sync your save online'}">${label}</button>`;
      })()}
      <button class="btn btn-sm btn-icon" id="btn-open-guide" title="Game Guide &amp; How to Play" aria-label="Game Guide">?</button>
      <button class="btn btn-sm btn-icon" id="btn-theme" title="Toggle Night / Day Camp theme">
        ${state.settings.theme === 'day' ? '🌙' : '☀️'}
      </button>
    </div>
  `;
}

function renderHeroStage() {
  const el = document.getElementById('hero-stage');
  const stats = computeStats(state);
  const klass = CLASSES[state.hero.klass] || CLASSES.adventurer;
  const needXp = xpForNextLevel(state.hero.level);
  const hpPct = Math.max(0, Math.min(100, (state.hero.hp / MAX_HP) * 100));
  const xpPct = Math.max(0, Math.min(100, (state.hero.xp / needXp) * 100));
  const mpPct = Math.max(0, Math.min(100, (state.hero.mp / Math.max(1, stats.maxMp)) * 100));
  const reg = getRegionById(state.hero.region);
  const q = state.quest.activeId ? getQuestById(state.quest.activeId) : null;
  const activePet = state.hero.equippedPet ? getPetMeta(state.hero.equippedPet) : null;
  const activeMount = state.hero.equippedMount ? getPetMeta(state.hero.equippedMount) : null;

  const existingCanvas = document.getElementById('alpine-canvas');
  const slotHtml = (slot, fallbackLabel) => {
    const gid = state.hero.equipped[slot];
    const g = gid ? getGearById(gid) : null;
    if (g) {
      return `<div class="mini-slot" title="${esc(g.name)} (${slot})"><img class="px" src="${esc(g.icon)}" alt="${esc(g.name)}"></div>`;
    }
    return `<div class="mini-slot empty" title="Empty ${slot}">${fallbackLabel}</div>`;
  };

  if (!existingCanvas) {
    el.innerHTML = `
      <div class="hero-panel" id="hero-panel"></div>
      <div class="stage-col">
        <div class="stage-frame">
          <canvas id="alpine-canvas" class="stage-canvas px"></canvas>
          <div class="stage-hud-top" id="stage-hud-top"></div>
          <div class="stage-buff-strip" id="stage-buff-strip"></div>
        </div>
        <div class="stage-action-bar" id="stage-action-bar"></div>
      </div>
    `;
    const canvas = document.getElementById('alpine-canvas');
    stage = new AlpineStage(canvas);
    stage.updateState(state);
    stage.start();
    window.addEventListener('resize', () => stage?.resize());
  }

  ensureRetentionState(state);
  const altMeters = state.altitude?.meters || 1200;
  const altPct = Math.min(100, Math.round(((altMeters - 1200) / (4600 - 1200)) * 100));
  const combo = state.momentum?.combo || 0;
  const gauge = state.momentum?.gauge || 0;

  const leaderMeta = HERO_ROSTER.find((h) => h.id === (state.hero.leader || 'lofi')) || HERO_ROSTER[0];
  document.getElementById('hero-panel').innerHTML = `
    <div class="hero-head">
      <div class="hero-portrait">
        <div class="roster-sprite" style="background-image:url('${leaderMeta.sheet}');"></div>
        <span class="hero-lvl-pill">L${state.hero.level}</span>
      </div>
      <div class="hero-identity">
        <div class="hero-name-row">
          <span class="hero-name">${esc(leaderMeta.name)}</span>
          <span class="class-tag" style="color:${klass.color}">${esc(klass.name)}</span>
        </div>
        <div class="hero-sub">
          ${activePet ? `Pet: ${esc(activePet.name)}` : 'No pet equipped'}
          ${activeMount ? ` · Mount: ${esc(activeMount.name)}` : ''}
        </div>
        <div class="alt-track" style="margin-top:4px;" title="Summit Altitude — complete tasks to climb higher!">
          <span>⛰ ${altMeters}m</span>
          <div class="alt-bar"><div class="alt-fill" style="width:${altPct}%"></div></div>
          <span>4600m</span>
        </div>
      </div>
    </div>
    <div class="bars-wrap">
      <div class="stat-bar-row">
        <img class="px" src="assets/ui/heart.png" alt="HP" title="Health Points">
        <div class="bar-track hp"><div class="bar-fill" style="width:${hpPct}%"></div></div>
        <span class="bar-label">${state.hero.hp.toFixed(0)}/${MAX_HP} HP</span>
      </div>
      <div class="stat-bar-row">
        <img class="px" src="assets/ui/star-xp.png" alt="XP" title="Experience Points">
        <div class="bar-track xp"><div class="bar-fill" style="width:${xpPct}%"></div></div>
        <span class="bar-label">${Math.floor(state.hero.xp)}/${needXp} XP</span>
      </div>
      <div class="stat-bar-row">
        <img class="px" src="assets/ui/mana.png" alt="MP" title="Mana Points">
        <div class="bar-track mp"><div class="bar-fill" style="width:${mpPct}%"></div></div>
        <span class="bar-label">${Math.floor(state.hero.mp)}/${stats.maxMp} MP</span>
      </div>
    </div>
    <div class="hero-quick-gear">
      ${slotHtml('weapon', 'W')}
      ${slotHtml('head', 'H')}
      ${slotHtml('body', 'B')}
      ${slotHtml('charm', 'C')}
      <div class="hero-stats-mini" title="STR / INT / CON / PER">
        <span>S <strong>${stats.total.str}</strong></span>
        <span>I <strong>${stats.total.int}</strong></span>
        <span>C <strong>${stats.total.con}</strong></span>
        <span>P <strong>${stats.total.per}</strong></span>
      </div>
    </div>
  `;

  document.getElementById('stage-action-bar').innerHTML = `
    <div class="action-btns">
      <button class="btn btn-sm btn-primary" data-action="act-attack" title="Swing equipped weapon! (or cast Snowball)">⚔ Strike</button>
      <button class="btn btn-sm" data-action="act-shield" title="Play defensive shield barrier stance">🛡 Guard</button>
      <button class="btn btn-sm" data-action="act-waterbend" title="Lofi bends icy water ribbons!">💧 Bend</button>
      <button class="btn btn-sm" data-action="act-dance" title="Lofi does a happy yeti dance!">💃 Dance</button>
      <button class="btn btn-sm" data-action="act-sui" title="Lofi writes &quot;sui&quot; in the air!">✨ "sui"</button>
      <button class="btn btn-sm" data-action="act-pickup" title="Hoist a treasure item overhead!">🎁 Grab</button>
    </div>
    <div class="momentum-wrap">
      ${combo > 1 ? `<span class="combo-badge">×${combo}</span>` : `<span class="combo-badge" style="opacity:0.65;">${combo > 0 ? '×1' : '0 HIT'}</span>`}
      ${gauge >= 100
        ? `<button class="btn btn-sm btn-limit-ready" data-action="limit-break">⚡ LIMIT BREAK!</button>`
        : `<div class="momentum-bar" title="Momentum ${gauge}% — fill to 100% for Aurora Limit Break!"><div class="momentum-fill" style="width:${gauge}%"></div></div><span style="font-size:10.5px; font-weight:800; color:var(--text-muted);">${gauge}%</span>`}
    </div>
  `;

  document.getElementById('stage-hud-top').innerHTML = `
    <button class="stage-pill" data-nav="market" title="Switch alpine region">
      <span>🏔 ${esc(reg.name)}</span>
    </button>
    ${q ? `
      <div class="stage-boss-hud" data-nav="quests" style="cursor:pointer" title="View Quest details">
        <div class="boss-name-line">
          <span>${esc(q.bossName)}</span>
          <span class="boss-hp-num">
            ${q.type === 'boss'
              ? `${Math.max(0, state.quest.bossHp).toFixed(0)}/${state.quest.bossMaxHp} HP`
              : `${state.quest.collected}/${q.collectTarget} ${esc(q.collectName)}`}
          </span>
        </div>
        <div class="bar-track boss">
          <div class="bar-fill" style="width:${q.type === 'boss'
            ? Math.max(0, (state.quest.bossHp / Math.max(1, state.quest.bossMaxHp)) * 100)
            : Math.min(100, (state.quest.collected / Math.max(1, q.collectTarget)) * 100)}%"></div>
        </div>
      </div>
    ` : `
      <button class="stage-pill" data-nav="quests">📜 Start a Quest</button>
    `}
  `;

  const buffBadges = [];
  if (state.hero.inn) buffBadges.push(`<span class="buff-badge inn">Resting in Inn (Damage Paused)</span>`);
  if (state.hero.frostStreaks) buffBadges.push(`<span class="buff-badge frost">Streaks Frozen</span>`);
  if (state.hero.stealthLeft > 0) buffBadges.push(`<span class="buff-badge">Snow Veil: ${state.hero.stealthLeft}</span>`);
  const sumBuff = Object.values(state.hero.buffs || {}).reduce((a, b) => a + b, 0);
  if (sumBuff > 0) buffBadges.push(`<span class="buff-badge">Buffs Active (+${state.hero.buffs.str}S/+${state.hero.buffs.int}I/+${state.hero.buffs.con}C/+${state.hero.buffs.per}P)</span>`);
  document.getElementById('stage-buff-strip').innerHTML = buffBadges.join('');

  stage?.updateState(state);
}

/* ==================== TASKS BOARD VIEW ==================== */
function matchesFilter(task) {
  if (filterTag !== 'all' && !(task.tags || []).includes(filterTag)) return false;
  if (filterQuery.trim()) {
    const q = filterQuery.trim().toLowerCase();
    const hay = `${task.title} ${task.notes || ''} ${(task.tags || []).join(' ')}`.toLowerCase();
    if (!hay.includes(q)) return false;
  }
  return true;
}

function renderTaskCard(task) {
  const tier = taskValueTier(task.value || 0);
  const dueDateObj = new Date((state.lastCronDate || localDateKey()) + 'T12:00:00');

  if (task.kind === 'habit') {
    return `
      <article class="task-card" data-task-id="${esc(task.id)}">
        <button class="task-control ${task.up ? '' : 'disabled'}" style="background:${task.up ? tier.color : ''}"
          data-action="habit-up" data-id="${esc(task.id)}" title="Positive habit (+)" ${task.up ? '' : 'disabled'}>+</button>
        <div class="task-body" data-action="edit-task" data-id="${esc(task.id)}">
          <div class="task-title">${esc(task.title)}</div>
          ${task.notes ? `<div class="task-notes">${esc(task.notes)}</div>` : ''}
          <div class="task-meta">
            <span class="meta-chip stars" title="${esc(task.difficulty)}">${starsStr(task.difficulty)}</span>
            <span class="meta-chip">+${task.counterUp || 0} / -${task.counterDown || 0}</span>
            ${(task.tags || []).map((tg) => `<span class="meta-chip">${esc(tg)}</span>`).join('')}
          </div>
        </div>
        <button class="task-control right ${task.down ? '' : 'disabled'}" style="background:${task.down ? tier.color : ''}"
          data-action="habit-down" data-id="${esc(task.id)}" title="Negative habit (-)" ${task.down ? '' : 'disabled'}>−</button>
      </article>
    `;
  }

  if (task.kind === 'daily') {
    const due = isDailyDueOn(task, dueDateObj, state.dayStartHour || 0);
    const chk = task.checklist || [];
    return `
      <article class="task-card ${task.completed ? 'done' : ''}" data-task-id="${esc(task.id)}">
        <button class="task-control" style="background:${due ? tier.color : '#5a6b80'}"
          data-action="toggle-task" data-id="${esc(task.id)}" title="${task.completed ? 'Undo Daily' : 'Complete Daily'}">
          <span class="task-checkbox">${task.completed ? '✓' : ''}</span>
        </button>
        <div class="task-body" data-action="edit-task" data-id="${esc(task.id)}">
          <div class="task-title">${esc(task.title)}</div>
          ${task.notes ? `<div class="task-notes">${esc(task.notes)}</div>` : ''}
          ${chk.length ? `
            <div class="checklist">
              ${chk.map((c) => `
                <div class="chk-item ${c.done ? 'done' : ''}" data-action="toggle-chk" data-id="${esc(task.id)}" data-chk="${esc(c.id)}">
                  <span class="chk-box">${c.done ? '✓' : ''}</span><span>${esc(c.text)}</span>
                </div>
              `).join('')}
            </div>
          ` : ''}
          <div class="task-meta">
            <span class="meta-chip stars">${starsStr(task.difficulty)}</span>
            ${!due ? `<span class="meta-chip">Not Due</span>` : ''}
            ${task.streak > 0 ? `<span class="meta-chip streak"><img class="px" src="assets/ui/streak-flame.png" alt="">${task.streak}</span>` : ''}
            ${(task.tags || []).map((tg) => `<span class="meta-chip">${esc(tg)}</span>`).join('')}
          </div>
        </div>
      </article>
    `;
  }

  if (task.kind === 'todo') {
    const today = state.lastCronDate || localDateKey();
    const overdue = task.dueDate && !task.completed && task.dueDate < today;
    const chk = task.checklist || [];
    return `
      <article class="task-card ${task.completed ? 'done' : ''}" data-task-id="${esc(task.id)}">
        <button class="task-control" style="background:${tier.color}"
          data-action="toggle-task" data-id="${esc(task.id)}" title="${task.completed ? 'Undo To-Do' : 'Complete To-Do'}">
          <span class="task-checkbox">${task.completed ? '✓' : ''}</span>
        </button>
        <div class="task-body" data-action="edit-task" data-id="${esc(task.id)}">
          <div class="task-title">${esc(task.title)}</div>
          ${task.notes ? `<div class="task-notes">${esc(task.notes)}</div>` : ''}
          ${chk.length ? `
            <div class="checklist">
              ${chk.map((c) => `
                <div class="chk-item ${c.done ? 'done' : ''}" data-action="toggle-chk" data-id="${esc(task.id)}" data-chk="${esc(c.id)}">
                  <span class="chk-box">${c.done ? '✓' : ''}</span><span>${esc(c.text)}</span>
                </div>
              `).join('')}
            </div>
          ` : ''}
          <div class="task-meta">
            <span class="meta-chip stars">${starsStr(task.difficulty)}</span>
            ${task.dueDate ? `<span class="meta-chip ${overdue ? 'overdue' : ''}">📅 ${esc(task.dueDate)}${overdue ? ' (Past due)' : ''}</span>` : ''}
            ${(task.tags || []).map((tg) => `<span class="meta-chip">${esc(tg)}</span>`).join('')}
          </div>
        </div>
      </article>
    `;
  }

  // Reward
  return `
    <article class="task-card" data-task-id="${esc(task.id)}">
      <div class="task-body" data-action="edit-task" data-id="${esc(task.id)}">
        <div class="task-title">${esc(task.title)}</div>
        ${task.notes ? `<div class="task-notes">${esc(task.notes)}</div>` : ''}
        <div class="task-meta">
          ${(task.tags || []).map((tg) => `<span class="meta-chip">${esc(tg)}</span>`).join('')}
        </div>
      </div>
      <button class="reward-buy-btn" data-action="buy-reward" data-id="${esc(task.id)}" title="Buy reward">
        <img class="px" src="assets/ui/coin-gold.png" alt="">
        <span>${Number(task.cost) || 0}</span>
      </button>
    </article>
  `;
}

function renderTasksView() {
  const dueDateObj = new Date((state.lastCronDate || localDateKey()) + 'T12:00:00');
  const habits = state.tasks.filter((t) => t.kind === 'habit' && matchesFilter(t));
  const allDailies = state.tasks.filter((t) => t.kind === 'daily' && matchesFilter(t));
  const dailies = allDailies.filter((t) => {
    const due = isDailyDueOn(t, dueDateObj, state.dayStartHour || 0);
    if (dailyFilter === 'due') return due;
    if (dailyFilter === 'notdue') return !due;
    return true;
  });
  const allTodos = state.tasks.filter((t) => t.kind === 'todo' && matchesFilter(t));
  const todos = allTodos.filter((t) => {
    if (todoFilter === 'active') return !t.completed;
    if (todoFilter === 'scheduled') return !t.completed && !!t.dueDate;
    return !!t.completed;
  });
  const rewards = state.tasks.filter((t) => t.kind === 'reward' && matchesFilter(t));
  const nextGear = getSuggestedNextGear(state);

  ensureRetentionState(state);
  const todayKey = state.lastCronDate || localDateKey();
  const canCheckin = state.checkin.lastClaimDate !== todayKey;
  const nextCheckDay = (state.checkin.day % CHECKIN_REWARDS.length) + 1;
  const mm = String(Math.floor(focusRemaining / 60)).padStart(2, '0');
  const ss = String(focusRemaining % 60).padStart(2, '0');

  return `
    <div class="basecamp-hub">
      <div class="hub-card">
        <div class="hub-head">
          <h3 class="hub-title">🎁 7-Day Summit Check-In</h3>
          <button class="btn btn-sm ${canCheckin ? 'btn-amber' : 'btn-ghost'}" data-action="claim-checkin" ${canCheckin ? '' : 'disabled'}>
            ${canCheckin ? `Claim Day ${nextCheckDay}` : 'Claimed ✓'}
          </button>
        </div>
        <div class="checkin-row">
          ${CHECKIN_REWARDS.map((cr) => {
            const done = cr.day <= state.checkin.day && !(state.checkin.day === 7 && canCheckin);
            const isNext = canCheckin && cr.day === nextCheckDay;
            return `
              <div class="checkin-day ${done ? 'claimed' : ''} ${isNext ? 'next' : ''}" title="Day ${cr.day}: ${esc(cr.label)}">
                <span>D${cr.day}</span>
                <img class="px" src="${esc(cr.icon)}" alt="Day ${cr.day}">
              </div>
            `;
          }).join('')}
        </div>
        <div class="hub-sub">Next reward: <strong>${esc(CHECKIN_REWARDS[nextCheckDay - 1].label)}</strong></div>
      </div>

      <div class="hub-card">
        <div class="hub-head">
          <h3 class="hub-title">📜 Daily Bounties</h3>
          <span class="hub-sub">${state.bounties.filter((b) => b.claimed).length}/3 claimed</span>
        </div>
        <div class="task-list" style="gap:5px;">
          ${state.bounties.map((entry) => {
            const def = BOUNTY_POOL.find((b) => b.id === entry.id);
            if (!def) return '';
            const ready = !entry.claimed && entry.progress >= def.target;
            return `
              <div class="bounty-item ${ready ? 'ready' : ''} ${entry.claimed ? 'claimed' : ''}">
                <img class="px" src="${esc(def.icon)}" alt="">
                <div class="bounty-info">
                  <div class="bounty-name">${esc(def.title)} <span style="color:var(--text-muted); font-weight:700;">(${entry.progress}/${def.target})</span></div>
                  <div class="bounty-prog"><div style="width:${Math.min(100, (entry.progress / def.target) * 100)}%"></div></div>
                </div>
                ${entry.claimed
                  ? `<span class="stat-chip" style="color:var(--sage);">Done</span>`
                  : ready
                    ? `<button class="btn btn-sm btn-amber" data-action="claim-bounty" data-id="${esc(def.id)}">Claim</button>`
                    : `<span class="hub-sub">+${def.reward.gold || 0}g</span>`}
              </div>
            `;
          }).join('')}
        </div>
      </div>

      <div class="hub-card">
        <div class="hub-head">
          <h3 class="hub-title">🔥 Focus Camp</h3>
          <span class="hub-sub">${state.focus.sessions} sprint${state.focus.sessions === 1 ? '' : 's'} · ${state.focus.totalMinutes}m</span>
        </div>
        <div class="focus-display">
          <span class="focus-clock" id="focus-clock">${mm}:${ss}</span>
          <div style="display:flex; gap:5px;">
            <button class="btn btn-sm ${focusRunning ? 'btn-amber' : 'btn-sage'}" data-action="focus-toggle">${focusRunning ? 'Pause' : 'Start'}</button>
            <button class="btn btn-sm btn-primary" data-action="focus-finish" title="Complete sprint & claim bonus chest!">Done</button>
            <button class="btn btn-sm btn-ghost" data-action="focus-reset" title="Reset timer">↺</button>
          </div>
        </div>
        <div class="focus-presets">
          ${[1, 5, 15, 25, 45].map((m) => `
            <button class="tag-pill ${focusMinutes === m ? 'active' : ''}" data-action="focus-preset" data-min="${m}">${m}m</button>
          `).join('')}
        </div>
      </div>
    </div>

    <div class="toolbar">
      <input class="search-input" id="search-input" type="search" placeholder="Search tasks, notes, tags..." value="${esc(filterQuery)}" />
      <div class="tag-pills">
        <button class="tag-pill ${filterTag === 'all' ? 'active' : ''}" data-tag="all">All Tags</button>
        ${(state.tags || []).map((tg) => `
          <button class="tag-pill ${filterTag === tg ? 'active' : ''}" data-tag="${esc(tg)}">${esc(tg)}</button>
        `).join('')}
      </div>
      <button class="btn btn-primary btn-sm" data-action="open-new-task" data-kind="todo" style="margin-left:auto">+ New Task</button>
    </div>

    <div class="mobile-col-tabs">
      ${[['habit', 'Habits'], ['daily', 'Dailies'], ['todo', 'To-Dos'], ['reward', 'Rewards']].map(([k, l]) => `
        <button class="mobile-col-tab ${mobileCol === k ? 'active' : ''}" data-mcol="${k}">${l}</button>
      `).join('')}
    </div>

    <div class="board-grid">
      <section class="task-col" data-mobile-hidden="${mobileCol !== 'habit'}">
        <div class="col-header">
          <h2 class="col-title">Habits <span class="col-count">${habits.length}</span></h2>
          <button class="btn btn-sm btn-ghost" data-action="open-new-task" data-kind="habit">+ Full</button>
        </div>
        <form class="quick-add-form" data-quick="habit">
          <input class="quick-add-input" name="title" placeholder="Add a Habit..." />
          <button class="btn btn-sm btn-primary" type="submit">+</button>
        </form>
        <div class="task-list">
          ${habits.length ? habits.map(renderTaskCard).join('') : `<div class="empty-col">No matching Habits. Add a positive or negative habit above!</div>`}
        </div>
      </section>

      <section class="task-col" data-mobile-hidden="${mobileCol !== 'daily'}">
        <div class="col-header">
          <h2 class="col-title">Dailies <span class="col-count">${dailies.length}</span></h2>
          <div class="col-filters">
            <button class="mini-filter ${dailyFilter === 'all' ? 'active' : ''}" data-dfilter="all">All</button>
            <button class="mini-filter ${dailyFilter === 'due' ? 'active' : ''}" data-dfilter="due">Due</button>
            <button class="mini-filter ${dailyFilter === 'notdue' ? 'active' : ''}" data-dfilter="notdue">Later</button>
          </div>
        </div>
        <form class="quick-add-form" data-quick="daily">
          <input class="quick-add-input" name="title" placeholder="Add a Daily..." />
          <button class="btn btn-sm btn-primary" type="submit">+</button>
        </form>
        <div class="task-list">
          ${dailies.length ? dailies.map(renderTaskCard).join('') : `<div class="empty-col">All clear here! Add scheduled tasks to build streaks.</div>`}
        </div>
      </section>

      <section class="task-col" data-mobile-hidden="${mobileCol !== 'todo'}">
        <div class="col-header">
          <h2 class="col-title">To-Dos <span class="col-count">${todos.length}</span></h2>
          <div class="col-filters">
            <button class="mini-filter ${todoFilter === 'active' ? 'active' : ''}" data-tfilter="active">Active</button>
            <button class="mini-filter ${todoFilter === 'scheduled' ? 'active' : ''}" data-tfilter="scheduled">Dated</button>
            <button class="mini-filter ${todoFilter === 'completed' ? 'active' : ''}" data-tfilter="completed">Done</button>
          </div>
        </div>
        <form class="quick-add-form" data-quick="todo">
          <input class="quick-add-input" name="title" placeholder="Add a To-Do..." />
          <button class="btn btn-sm btn-primary" type="submit">+</button>
        </form>
        <div class="task-list">
          ${todos.length ? todos.map(renderTaskCard).join('') : `<div class="empty-col">No To-Dos in this view.</div>`}
        </div>
      </section>

      <section class="task-col" data-mobile-hidden="${mobileCol !== 'reward'}">
        <div class="col-header">
          <h2 class="col-title">Rewards <span class="col-count">${rewards.length}</span></h2>
          <button class="btn btn-sm btn-ghost" data-action="open-new-task" data-kind="reward">+ Custom</button>
        </div>
        <form class="quick-add-form" data-quick="reward">
          <input class="quick-add-input" name="title" placeholder="Add custom treat (20g)..." />
          <button class="btn btn-sm btn-amber" type="submit">+</button>
        </form>
        <div class="task-list">
          ${rewards.map(renderTaskCard).join('')}
        </div>

        <div class="shop-mini-divider">Camp Outfitter</div>
        <div class="task-list">
          <div class="shop-mini-card">
            <img class="px item-ico" src="assets/items/potion-red.png" alt="Health Potion">
            <div class="shop-mini-info">
              <div class="shop-mini-name">Hearthwarm Tonic</div>
              <div class="shop-mini-desc">Restores +15 HP instantly</div>
            </div>
            <button class="btn btn-sm btn-amber" data-action="buy-hp-potion">25g</button>
          </div>
          <div class="shop-mini-card">
            <img class="px item-ico" src="assets/ui/chest-crate.png" alt="Supply Crate">
            <div class="shop-mini-info">
              <div class="shop-mini-name">Supply Crate</div>
              <div class="shop-mini-desc">Random gear, food or XP</div>
            </div>
            <button class="btn btn-sm btn-amber" data-action="buy-armoire">100g</button>
          </div>
          ${nextGear.map((g) => `
            <div class="shop-mini-card">
              <img class="px item-ico" src="${esc(g.icon)}" alt="${esc(g.name)}">
              <div class="shop-mini-info">
                <div class="shop-mini-name">${esc(g.name)}</div>
                <div class="shop-mini-desc">${Object.entries(g.stats).map(([k, v]) => `+${v} ${k.toUpperCase()}`).join(' ')}</div>
              </div>
              <button class="btn btn-sm btn-amber" data-action="buy-gear" data-id="${esc(g.id)}">${g.cost}g</button>
            </div>
          `).join('')}
        </div>
      </section>
    </div>
  `;
}

/* ==================== INVENTORY VIEW ==================== */
function renderInventoryView() {
  const ownedGear = GEAR_CATALOG.filter((g) => state.hero.ownedGear.includes(g.id));
  return `
    <div class="panel">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">Equipped Gear</h2>
          <p class="panel-sub">Click any owned item below to equip or unequip it. Matching class gear receives a +50% stat bonus!</p>
        </div>
      </div>
      <div class="card-grid">
        ${ownedGear.map((g) => {
          const isEq = state.hero.equipped[g.slot] === g.id;
          return `
            <div class="item-card ${isEq ? 'equipped' : ''}">
              <div class="item-card-top">
                <div class="sprite-box"><img class="px" src="${esc(g.icon)}" alt="${esc(g.name)}"></div>
                <div>
                  <div class="item-title">${esc(g.name)}</div>
                  <div class="item-desc">${esc(g.slot.toUpperCase())} · ${esc(g.klass)}</div>
                </div>
              </div>
              <div class="item-stats">
                ${Object.entries(g.stats).map(([k, v]) => `<span class="stat-chip">+${v} ${k.toUpperCase()}</span>`).join('')}
              </div>
              <div class="item-footer">
                <span class="item-desc">${isEq ? 'Equipped' : 'In pack'}</span>
                <button class="btn btn-sm ${isEq ? 'btn-sage' : 'btn-primary'}" data-action="equip-gear" data-id="${esc(g.id)}">
                  ${isEq ? 'Unequip' : 'Equip'}
                </button>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    </div>

    <div class="two-col">
      <div class="panel">
        <div class="panel-head"><h2 class="panel-title">Eggs &amp; Hatching Potions</h2></div>
        <div class="card-grid tight">
          ${EGGS.map((e) => {
            const qty = state.inventory.eggs[e.id] || 0;
            return qty > 0 ? `
              <div class="item-card">
                <div class="item-card-top">
                  <div class="sprite-box"><img class="px" src="${esc(e.icon)}" alt="${esc(e.name)}"></div>
                  <div><div class="item-title">${esc(e.name)}</div><div class="qty-badge">×${qty}</div></div>
                </div>
                <div class="item-desc">${esc(e.desc)}</div>
              </div>
            ` : '';
          }).join('') || '<div class="empty-col">No eggs yet — complete tasks or visit Market!</div>'}
          ${HATCHING_POTIONS.map((p) => {
            const qty = state.inventory.hpotion[p.id] || 0;
            return qty > 0 ? `
              <div class="item-card">
                <div class="item-card-top">
                  <div class="sprite-box"><img class="px" src="${esc(p.icon)}" alt="${esc(p.name)}"></div>
                  <div><div class="item-title">${esc(p.name)}</div><div class="qty-badge">×${qty}</div></div>
                </div>
                <div class="item-desc">Tints a hatched pet ${esc(p.label)}.</div>
              </div>
            ` : '';
          }).join('')}
        </div>
      </div>

      <div class="panel">
        <div class="panel-head"><h2 class="panel-title">Food &amp; Tonics</h2></div>
        <div class="card-grid tight">
          ${FOODS.map((f) => {
            const qty = state.inventory.food[f.id] || 0;
            return qty > 0 ? `
              <div class="item-card">
                <div class="item-card-top">
                  <div class="sprite-box"><img class="px" src="${esc(f.icon)}" alt="${esc(f.name)}"></div>
                  <div><div class="item-title">${esc(f.name)}</div><div class="qty-badge">×${qty}</div></div>
                </div>
                <div class="item-desc">${esc(f.desc)}</div>
                ${f.mpRestore ? `<button class="btn btn-sm btn-primary" data-action="drink-tonic" data-id="${esc(f.id)}">Drink (+${f.mpRestore} MP)</button>` : ''}
              </div>
            ` : '';
          }).join('') || '<div class="empty-col">No food in pack yet.</div>'}
          <div class="item-card">
            <div class="item-card-top">
              <div class="sprite-box"><img class="px" src="assets/items/item-torch.png" alt="Night Torch"></div>
              <div><div class="item-title">Night Torch</div><div class="qty-badge">Use anytime</div></div>
            </div>
            <div class="item-desc">Grants +2 to all stats until next Cron (30g).</div>
            <button class="btn btn-sm btn-amber" data-action="buy-torch">Light Torch (30g)</button>
          </div>
        </div>
      </div>
    </div>
  `;
}

/* ==================== STABLE VIEW ==================== */
function renderStableView() {
  const ownedEggs = EGGS.filter((e) => (state.inventory.eggs[e.id] || 0) > 0);
  const ownedPots = HATCHING_POTIONS.filter((p) => (state.inventory.hpotion[p.id] || 0) > 0);
  const petEntries = Object.entries(state.stable.pets || {});
  const totalPossible = EGGS.length * HATCHING_POTIONS.length;
  const ownedFoods = FOODS.filter((f) => (state.inventory.food[f.id] || 0) > 0);

  return `
    <div class="panel">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">Lofi's Alpine Stable</h2>
          <p class="panel-sub">Hatch Eggs with Potions to collect up to ${totalPossible} Pets! Feed a Pet to 50 growth to raise it into a Mount.</p>
        </div>
        <div class="kpi-strip" style="margin:0; min-width:220px;">
          <div class="kpi-box"><div class="kpi-val">${petEntries.length}/${totalPossible}</div><div class="kpi-lbl">Pets</div></div>
          <div class="kpi-box"><div class="kpi-val">${Object.keys(state.stable.mounts || {}).length}/${totalPossible}</div><div class="kpi-lbl">Mounts</div></div>
        </div>
      </div>

      <div class="hatch-bar">
        <strong style="font-size:12px;">Hatch New Pet:</strong>
        <select id="hatch-egg" class="select-input" ${ownedEggs.length ? '' : 'disabled'}>
          ${ownedEggs.length ? ownedEggs.map((e) => `<option value="${esc(e.id)}">${esc(e.name)} (×${state.inventory.eggs[e.id]})</option>`).join('') : '<option>No eggs</option>'}
        </select>
        <span>+</span>
        <select id="hatch-potion" class="select-input" ${ownedPots.length ? '' : 'disabled'}>
          ${ownedPots.length ? ownedPots.map((p) => `<option value="${esc(p.id)}">${esc(p.name)} (×${state.inventory.hpotion[p.id]})</option>`).join('') : '<option>No potions</option>'}
        </select>
        <button class="btn btn-amber btn-sm" id="btn-hatch" ${ownedEggs.length && ownedPots.length ? '' : 'disabled'}>Hatch!</button>
      </div>

      ${petEntries.length === 0 ? `
        <div class="empty-col">No pets hatched yet! Use the starter Bramble Egg + Frost Potion above to hatch Lofi's first companion!</div>
      ` : `
        <div class="card-grid">
          ${petEntries.map(([key, progress]) => {
            const meta = getPetMeta(key);
            const isMount = !!state.stable.mounts[key];
            const eqPet = state.hero.equippedPet === key;
            const eqMount = state.hero.equippedMount === key;
            const fav = getFoodById(meta.favFood);
            return `
              <div class="item-card ${eqPet || eqMount ? 'equipped' : ''}">
                <div class="item-card-top">
                  <div class="sprite-box lg">
                    <img class="px" src="${esc(meta.sprite)}" alt="${esc(meta.name)}" style="filter:${esc(meta.filter)}">
                  </div>
                  <div>
                    <div class="item-title">${esc(meta.name)}</div>
                    <div class="item-desc">${isMount ? '🏆 Mount Ready!' : `Growth: ${progress}/${MOUNT_THRESHOLD}`}</div>
                    <div class="item-desc">Loves: ${esc(fav?.name || 'Apples')}</div>
                  </div>
                </div>
                <div class="pet-bar"><div class="pet-bar-fill" style="width:${(progress / MOUNT_THRESHOLD) * 100}%"></div></div>
                ${!isMount && ownedFoods.length ? `
                  <div style="display:flex; gap:4px;">
                    <select class="select-input" style="flex:1; font-size:11.5px;" data-feed-sel="${esc(key)}">
                      ${ownedFoods.map((f) => `<option value="${esc(f.id)}" ${f.id === meta.favFood ? 'selected' : ''}>${esc(f.name)} (×${state.inventory.food[f.id]})${f.id === meta.favFood ? ' ★' : ''}</option>`).join('')}
                    </select>
                    <button class="btn btn-sm btn-primary" data-action="feed-pet" data-key="${esc(key)}">Feed</button>
                  </div>
                ` : ''}
                <div class="item-footer">
                  <button class="btn btn-sm ${eqPet ? 'btn-sage' : 'btn-ghost'}" data-action="equip-pet" data-key="${esc(key)}">${eqPet ? 'Pet Active' : 'Use Pet'}</button>
                  ${isMount ? `<button class="btn btn-sm ${eqMount ? 'btn-amber' : 'btn-ghost'}" data-action="equip-mount" data-key="${esc(key)}">${eqMount ? 'Riding' : 'Ride Mount'}</button>` : ''}
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `}
    </div>
  `;
}

/* ==================== MARKET & REGIONS VIEW ==================== */
function renderMarketView() {
  return `
    <div class="panel">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">Alpine Regions &amp; Backgrounds</h2>
          <p class="panel-sub">Unlock and switch Lofi's live battle stage scenery.</p>
        </div>
      </div>
      <div class="card-grid">
        ${REGIONS.map((r) => {
          const unlocked = state.hero.unlockedRegions.includes(r.id);
          const active = state.hero.region === r.id;
          return `
            <div class="region-card ${active ? 'active' : ''}">
              <img class="region-thumb" src="${esc(r.bg)}" alt="${esc(r.name)}">
              <div class="region-body">
                <div class="item-title">${esc(r.name)}</div>
                <div class="item-desc">${esc(r.desc)}</div>
                <div class="item-footer">
                  <span class="qty-badge">${unlocked ? (active ? 'Active' : 'Unlocked') : `${r.cost} ${r.currency === 'gems' ? 'Gems' : 'Gold'}`}</span>
                  <button class="btn btn-sm ${active ? 'btn-sage' : unlocked ? 'btn-primary' : 'btn-amber'}" data-action="select-region" data-id="${esc(r.id)}">
                    ${active ? 'Here Now' : unlocked ? 'Travel' : 'Unlock'}
                  </button>
                </div>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    </div>

    <div class="panel">
      <div class="panel-head"><h2 class="panel-title">Equipment Shop</h2></div>
      <div class="card-grid">
        ${GEAR_CATALOG.map((g) => {
          const owned = state.hero.ownedGear.includes(g.id);
          return `
            <div class="item-card ${owned ? 'equipped' : ''}">
              <div class="item-card-top">
                <div class="sprite-box"><img class="px" src="${esc(g.icon)}" alt="${esc(g.name)}"></div>
                <div>
                  <div class="item-title">${esc(g.name)}</div>
                  <div class="item-desc">${esc(g.slot.toUpperCase())} · ${esc(g.klass)}</div>
                </div>
              </div>
              <div class="item-desc">${esc(g.desc)}</div>
              <div class="item-stats">
                ${Object.entries(g.stats).map(([k, v]) => `<span class="stat-chip">+${v} ${k.toUpperCase()}</span>`).join('')}
              </div>
              <div class="item-footer">
                <span class="qty-badge">${owned ? 'Owned' : `${g.cost} Gold`}</span>
                ${owned
                  ? `<button class="btn btn-sm btn-ghost" data-action="equip-gear" data-id="${esc(g.id)}">${state.hero.equipped[g.slot] === g.id ? 'Equipped' : 'Equip'}</button>`
                  : `<button class="btn btn-sm btn-amber" data-action="buy-gear" data-id="${esc(g.id)}">Buy</button>`}
              </div>
            </div>
          `;
        }).join('')}
      </div>
    </div>

    <div class="two-col">
      <div class="panel">
        <div class="panel-head"><h2 class="panel-title">Eggs &amp; Potions</h2></div>
        <div class="card-grid tight">
          ${EGGS.map((e) => `
            <div class="item-card">
              <div class="item-card-top">
                <div class="sprite-box"><img class="px" src="${esc(e.icon)}" alt="${esc(e.name)}"></div>
                <div><div class="item-title">${esc(e.name)}</div><div class="item-desc">Own: ${state.inventory.eggs[e.id] || 0}</div></div>
              </div>
              <button class="btn btn-sm btn-amber" data-action="buy-egg" data-id="${esc(e.id)}">Buy (${e.cost}g)</button>
            </div>
          `).join('')}
          ${HATCHING_POTIONS.map((p) => `
            <div class="item-card">
              <div class="item-card-top">
                <div class="sprite-box"><img class="px" src="${esc(p.icon)}" alt="${esc(p.name)}"></div>
                <div><div class="item-title">${esc(p.name)}</div><div class="item-desc">Own: ${state.inventory.hpotion[p.id] || 0}</div></div>
              </div>
              <button class="btn btn-sm btn-amber" data-action="buy-hpotion" data-id="${esc(p.id)}">Buy (${p.cost}g)</button>
            </div>
          `).join('')}
        </div>
      </div>

      <div class="panel">
        <div class="panel-head"><h2 class="panel-title">Provisions &amp; Food</h2></div>
        <div class="card-grid tight">
          ${FOODS.map((f) => `
            <div class="item-card">
              <div class="item-card-top">
                <div class="sprite-box"><img class="px" src="${esc(f.icon)}" alt="${esc(f.name)}"></div>
                <div><div class="item-title">${esc(f.name)}</div><div class="item-desc">Own: ${state.inventory.food[f.id] || 0}</div></div>
              </div>
              <button class="btn btn-sm btn-amber" data-action="buy-food" data-id="${esc(f.id)}">Buy (${f.cost}g)</button>
            </div>
          `).join('')}
        </div>
      </div>
    </div>
  `;
}

/* ==================== QUESTS & PARTY VIEW ==================== */
function renderQuestsView() {
  const activeQ = state.quest.activeId ? getQuestById(state.quest.activeId) : null;
  return `
    <div class="two-col">
      <div class="panel">
        <div class="panel-head">
          <h2 class="panel-title">Active Quest</h2>
          ${activeQ ? `<button class="btn btn-sm btn-danger" data-action="cancel-quest">Abandon</button>` : ''}
        </div>
        ${activeQ ? `
          <div class="item-card equipped">
            <div class="item-card-top">
              <div class="sprite-box lg"><img class="px" src="${esc(activeQ.sprite)}" alt="${esc(activeQ.bossName)}"></div>
              <div style="flex:1">
                <div class="item-title">${esc(activeQ.name)}</div>
                <div class="item-desc">${esc(activeQ.desc)}</div>
                <div class="item-stats" style="margin-top:6px;">
                  <span class="stat-chip">${activeQ.type === 'boss' ? `Boss STR ${activeQ.bossStr}` : 'Collection Quest'}</span>
                  <span class="stat-chip">+${activeQ.rewards.gold}g · +${activeQ.rewards.xp} XP · +${activeQ.rewards.gems} Gem</span>
                </div>
              </div>
            </div>
            <div style="margin-top:6px;">
              <div style="display:flex; justify-content:space-between; font-size:12px; font-weight:800; margin-bottom:3px;">
                <span>${activeQ.type === 'boss' ? activeQ.bossName : activeQ.collectName}</span>
                <span>${activeQ.type === 'boss' ? `${Math.max(0, state.quest.bossHp).toFixed(1)}/${state.quest.bossMaxHp} HP` : `${state.quest.collected}/${activeQ.collectTarget}`}</span>
              </div>
              <div class="bar-track boss" style="height:14px;">
                <div class="bar-fill" style="width:${activeQ.type === 'boss'
                  ? Math.max(0, (state.quest.bossHp / Math.max(1, state.quest.bossMaxHp)) * 100)
                  : Math.min(100, (state.quest.collected / Math.max(1, activeQ.collectTarget)) * 100)}%"></div>
              </div>
            </div>
          </div>
        ` : `<div class="empty-col">No quest active! Pick a scroll from the Quest Board below.</div>`}

        <div class="panel-head" style="margin-top:16px;">
          <h2 class="panel-title">Playable Party &amp; Leader</h2>
          <label style="font-size:12px; font-weight:700; display:flex; align-items:center; gap:6px; cursor:pointer;">
            <input type="checkbox" id="toggle-party" ${state.party.enabled ? 'checked' : ''}> Active in Cron
          </label>
        </div>
        <div class="card-grid" style="grid-template-columns:repeat(2, minmax(0, 1fr)); margin-bottom:10px;">
          ${HERO_ROSTER.map((h) => {
            const isLead = (state.hero.leader || 'lofi') === h.id;
            return `
              <div class="item-card ${isLead ? 'equipped' : ''}" style="padding:8px; align-items:center; text-align:center;">
                <div class="roster-sprite" style="background-image:url('${esc(h.sheet)}');"></div>
                <div class="item-title">${esc(h.name)}</div>
                <div class="item-desc" style="font-size:10.5px;">${esc(h.title)}</div>
                <button class="btn btn-sm ${isLead ? 'btn-sage' : 'btn-primary'}" data-action="set-leader" data-id="${esc(h.id)}">
                  ${isLead ? 'Leading ★' : 'Lead'}
                </button>
              </div>
            `;
          }).join('')}
        </div>
        <div class="task-list">
          ${state.party.members.map((m) => `
            <div class="shop-mini-card">
              <div class="roster-sprite sm" style="background-image:url('${esc(m.sprite)}');"></div>
              <div class="shop-mini-info">
                <div class="shop-mini-name">${esc(m.name)} · ${esc(m.klass)}</div>
                <div class="shop-mini-desc">${esc(m.role)}</div>
              </div>
              <button class="btn btn-sm ${m.enabled ? 'btn-sage' : 'btn-ghost'}" data-action="toggle-member" data-id="${esc(m.id)}">
                ${m.enabled ? 'On Stage' : 'Invite'}
              </button>
            </div>
          `).join('')}
        </div>
      </div>

      <div class="panel">
        <div class="panel-head"><h2 class="panel-title">Party &amp; Battle Log</h2></div>
        <div class="log-list">
          ${(state.party.log || []).map((l) => `
            <div class="log-entry ${esc(l.kind)}">${esc(l.text)}</div>
          `).join('')}
        </div>
      </div>
    </div>

    <div class="panel">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">Quest Scrolls</h2>
          <p class="panel-sub">Boss quests take damage from completed tasks; collection quests find relics as drops!</p>
        </div>
      </div>
      <div class="card-grid">
        ${QUESTS.map((q) => {
          const cleared = state.quest.completedIds.includes(q.id);
          const scrollQty = state.inventory.scrolls[q.id] || 0;
          return `
            <div class="item-card ${state.quest.activeId === q.id ? 'equipped' : ''}">
              <div class="item-card-top">
                <div class="sprite-box lg"><img class="px" src="${esc(q.sprite)}" alt="${esc(q.bossName)}"></div>
                <div>
                  <div class="item-title">${esc(q.name)}</div>
                  <div class="item-desc">${q.type === 'boss' ? `Boss · ${q.bossHp} HP` : `Collect ${q.collectTarget} ${q.collectName}`}</div>
                  ${cleared ? `<span class="stat-chip" style="color:var(--sage);">Cleared ✓</span>` : ''}
                </div>
              </div>
              <div class="item-desc">${esc(q.desc)}</div>
              <div class="item-stats">
                <span class="stat-chip">+${q.rewards.gold}g</span>
                <span class="stat-chip">+${q.rewards.xp} XP</span>
                <span class="stat-chip">+${q.rewards.gems} Gems</span>
              </div>
              <div class="item-footer">
                <span class="qty-badge">${scrollQty > 0 ? `Scroll ×${scrollQty}` : q.cost === 0 ? 'Free' : `${q.cost} ${q.currency === 'gems' ? 'Gems' : 'Gold'}`}</span>
                <button class="btn btn-sm btn-primary" data-action="start-quest" data-id="${esc(q.id)}" ${state.quest.activeId ? 'disabled' : ''}>Start Quest</button>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;
}

/* ==================== CHARACTER, CLASSES, SKILLS & ANALYTICS ==================== */
function renderCharacterView() {
  const stats = computeStats(state);
  const klass = CLASSES[state.hero.klass] || CLASSES.adventurer;
  const maxRate = Math.max(1, ...state.statsLog.history.map((h) => h.due || 1));

  return `
    <div class="two-col">
      <div class="panel">
        <div class="panel-head">
          <div>
            <h2 class="panel-title">Attributes &amp; Allocation</h2>
            <p class="panel-sub">Unallocated points: <strong>${state.hero.statPoints}</strong></p>
          </div>
          <label style="font-size:12px; font-weight:700; display:flex; align-items:center; gap:5px; cursor:pointer;">
            <input type="checkbox" id="toggle-autoalloc" ${state.hero.autoAllocate ? 'checked' : ''}> Auto-allocate
          </label>
        </div>
        <div class="task-list">
          ${[
            ['str', 'STR — Strength', 'Boosts Boss damage & crit bonus'],
            ['int', 'INT — Intelligence', 'Boosts Max MP, XP bonus & MP regen'],
            ['con', 'CON — Constitution', 'Reduces HP lost from missed Dailies'],
            ['per', 'PER — Perception', 'Boosts Gold earned & item drop rate'],
          ].map(([k, lbl, desc]) => `
            <div class="shop-mini-card">
              <div class="shop-mini-info">
                <div class="shop-mini-name">${lbl} <span style="color:var(--accent); font-family:var(--font-pixel); margin-left:6px;">${stats.total[k]}</span></div>
                <div class="shop-mini-desc">Base ${stats.base} + Alloc ${stats.alloc[k] || 0} + Gear ${stats.gear[k]} + Class ${stats.classBonus[k]} + Buff ${stats.buffs[k] || 0} · ${desc}</div>
              </div>
              <button class="btn btn-sm btn-primary" data-action="alloc-stat" data-stat="${k}" ${state.hero.statPoints > 0 ? '' : 'disabled'}>+1</button>
            </div>
          `).join('')}
        </div>
      </div>

      <div class="panel">
        <div class="panel-head">
          <div>
            <h2 class="panel-title">Skills (${esc(klass.name)})</h2>
            <p class="panel-sub">Current MP: <strong>${Math.floor(state.hero.mp)}/${stats.maxMp}</strong></p>
          </div>
        </div>
        <div class="task-list">
          ${klass.skills.map((s) => `
            <div class="shop-mini-card">
              <img class="px item-ico" src="assets/ui/mana.png" alt="MP">
              <div class="shop-mini-info">
                <div class="shop-mini-name">${esc(s.name)} <span style="color:var(--mp); font-size:11px;">(${s.mp} MP)</span></div>
                <div class="shop-mini-desc">${esc(s.desc)}</div>
              </div>
              <button class="btn btn-sm btn-primary" data-action="cast-skill" data-id="${esc(s.id)}" ${state.hero.mp >= s.mp ? '' : 'disabled'}>Cast</button>
            </div>
          `).join('')}
        </div>
      </div>
    </div>

    <div class="panel">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">Alpine Classes</h2>
          <p class="panel-sub">${state.hero.level >= 10 ? 'Choose or switch Lofi\'s RPG class anytime!' : `Reach Level 10 to unlock classes (currently Level ${state.hero.level}). Need to test now? Use Settings → Jump to Level 10.`}</p>
        </div>
      </div>
      <div class="card-grid">
        ${['warrior', 'mage', 'healer', 'rogue'].map((id) => {
          const c = CLASSES[id];
          const active = state.hero.klass === id;
          return `
            <div class="item-card ${active ? 'equipped' : ''}">
              <div class="item-title" style="color:${c.color}">${esc(c.name)}</div>
              <div class="item-desc">${esc(c.desc)}</div>
              <div class="item-stats"><span class="stat-chip">Primary: ${c.primary.toUpperCase()}</span><span class="stat-chip">Secondary: ${c.secondary.toUpperCase()}</span></div>
              <button class="btn btn-sm ${active ? 'btn-sage' : 'btn-primary'}" data-action="choose-class" data-id="${id}" ${state.hero.level < 10 && !active ? 'disabled' : ''}>
                ${active ? 'Active Class' : `Choose ${c.name}`}
              </button>
            </div>
          `;
        }).join('')}
      </div>
    </div>

    <div class="panel">
      <div class="panel-head"><h2 class="panel-title">Summit Progress &amp; Analytics</h2></div>
      <div class="kpi-strip">
        <div class="kpi-box"><div class="kpi-val">${state.statsLog.totalCompleted}</div><div class="kpi-lbl">Tasks Done</div></div>
        <div class="kpi-box"><div class="kpi-val">${state.statsLog.totalGoldEarned}</div><div class="kpi-lbl">Gold Earned</div></div>
        <div class="kpi-box"><div class="kpi-val">${state.statsLog.totalXpEarned}</div><div class="kpi-lbl">XP Earned</div></div>
        <div class="kpi-box"><div class="kpi-val">${state.statsLog.totalBossDefeated}</div><div class="kpi-lbl">Quests Clear</div></div>
        <div class="kpi-box"><div class="kpi-val">${state.statsLog.perfectDays}</div><div class="kpi-lbl">Perfect Days</div></div>
        <div class="kpi-box"><div class="kpi-val">${state.statsLog.totalCrits}</div><div class="kpi-lbl">Critical Hits</div></div>
      </div>
      ${state.statsLog.history.length ? `
        <div class="hist-chart">
          ${state.statsLog.history.slice(-14).map((h) => `
            <div class="hist-bar-col" title="${h.date}: ${h.completed}/${h.due} Dailies">
              <div class="hist-bar ${h.perfect ? 'perfect' : ''}" style="height:${Math.max(8, Math.round((h.completed / maxRate) * 78))}px"></div>
              <span class="hist-lbl">${h.date.slice(5)}</span>
            </div>
          `).join('')}
        </div>
      ` : `<div class="empty-col">Click "Next Day" (Cron) after finishing Dailies to populate your daily climb chart!</div>`}
    </div>

    <div class="panel">
      <div class="panel-head"><h2 class="panel-title">Achievements (${Object.keys(state.achievements || {}).length}/${ACHIEVEMENTS.length})</h2></div>
      <div class="card-grid tight">
        ${ACHIEVEMENTS.map((a) => {
          const got = !!state.achievements?.[a.id];
          return `
            <div class="item-card ${got ? 'equipped' : 'locked'}">
              <div class="item-title">${got ? '🏆 ' : '🔒 '}${esc(a.name)}</div>
              <div class="item-desc">${esc(a.desc)}</div>
              <div class="qty-badge">+${a.gems} Gem(s)</div>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;
}

/* ==================== CHALLENGES VIEW ==================== */
function renderChallengesView() {
  return `
    <div class="panel">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">Alpine Challenges</h2>
          <p class="panel-sub">Join curated habit bundles to auto-add tasks to your board and earn bonus Aurora Gems when complete!</p>
        </div>
      </div>
      <div class="card-grid">
        ${CHALLENGES.map((c) => {
          const joined = state.joinedChallenges.includes(c.id);
          return `
            <div class="item-card ${joined ? 'equipped' : ''}">
              <div class="item-title">${esc(c.name)}</div>
              <div class="item-desc">${esc(c.desc)}</div>
              <div class="item-stats">
                <span class="stat-chip">${esc(c.tag)}</span>
                <span class="stat-chip">${c.tasks.length} tasks</span>
                <span class="stat-chip" style="color:var(--gem)">+${c.gemPrize} Gems</span>
              </div>
              <ul style="margin:2px 0 4px 16px; padding:0; font-size:11.5px; color:var(--text-muted);">
                ${c.tasks.map((t) => `<li><strong>${t.kind.toUpperCase()}:</strong> ${esc(t.title)}</li>`).join('')}
              </ul>
              <div class="item-footer">
                ${joined
                  ? `<button class="btn btn-sm btn-sage" data-action="claim-challenge" data-id="${esc(c.id)}">Claim +${c.gemPrize} Gems</button>`
                  : `<button class="btn btn-sm btn-primary" data-action="join-challenge" data-id="${esc(c.id)}">Join Challenge</button>`}
              </div>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;
}

/* ==================== SETTINGS VIEW ==================== */
function renderSettingsView() {
  return `
    <div class="two-col">
      <div class="panel">
        <div class="panel-head"><h2 class="panel-title">Camp &amp; Preferences</h2></div>
        <div class="task-list">
          <div class="shop-mini-card">
            <div class="shop-mini-info">
              <div class="shop-mini-name">Rest in the Inn (Pause Damage)</div>
              <div class="shop-mini-desc">Prevent HP loss from negative habits &amp; missed Dailies.</div>
            </div>
            <button class="btn btn-sm ${state.hero.inn ? 'btn-inn-active' : ''}" id="set-inn">${state.hero.inn ? 'Resting' : 'Turn On'}</button>
          </div>
          <div class="shop-mini-card">
            <div class="shop-mini-info">
              <div class="shop-mini-name">Sound Effects (Chiptune Web Audio)</div>
              <div class="shop-mini-desc">Play retro chimes for task check-offs, crits, and level-ups.</div>
            </div>
            <button class="btn btn-sm ${state.settings.sound ? 'btn-sage' : 'btn-ghost'}" id="set-sound">${state.settings.sound ? 'On' : 'Off'}</button>
          </div>
          <div class="shop-mini-card">
            <div class="shop-mini-info">
              <div class="shop-mini-name">Stage Animations</div>
              <div class="shop-mini-desc">Snowfall, sprite bounce, and floating combat numbers.</div>
            </div>
            <button class="btn btn-sm ${state.settings.animations ? 'btn-sage' : 'btn-ghost'}" id="set-anim">${state.settings.animations ? 'On' : 'Off'}</button>
          </div>
          <div class="shop-mini-card">
            <div class="shop-mini-info">
              <div class="shop-mini-name">Theme</div>
              <div class="shop-mini-desc">Switch between Twilight Pine (Night) and Day Camp (Light).</div>
            </div>
            <button class="btn btn-sm btn-primary" id="set-theme">${state.settings.theme === 'day' ? 'Day Camp' : 'Night Pine'}</button>
          </div>
          <div class="shop-mini-card">
            <div class="shop-mini-info">
              <div class="shop-mini-name">Custom Day Start Hour</div>
              <div class="shop-mini-desc">When a new day begins (0 = midnight).</div>
            </div>
            <select id="set-daystart" class="select-input">
              ${[0,1,2,3,4,5,6].map((h) => `<option value="${h}" ${(state.dayStartHour || 0) === h ? 'selected' : ''}>${String(h).padStart(2,'0')}:00</option>`).join('')}
            </select>
          </div>
          <div class="shop-mini-card">
            <div class="shop-mini-info">
              <div class="shop-mini-name">Game Guide &amp; Mechanics</div>
              <div class="shop-mini-desc">Reopen the welcome overview, goal, and how-to-play guide anytime.</div>
            </div>
            <button class="btn btn-sm" id="btn-open-guide-settings">Open Guide</button>
          </div>
          <div class="shop-mini-card">
            <div class="shop-mini-info">
              <div class="shop-mini-name">Sandbox: Jump to Level 10</div>
              <div class="shop-mini-desc">Immediately unlock all 4 Alpine Classes (Warrior, Mage, Healer, Rogue).</div>
            </div>
            <button class="btn btn-sm btn-amber" id="set-lv10" ${state.hero.level >= 10 ? 'disabled' : ''}>Unlock Lv 10</button>
          </div>
        </div>
      </div>

      <div class="panel">
        <div class="panel-head"><h2 class="panel-title">Save Data &amp; Backup</h2></div>
        <p class="panel-sub" style="margin-bottom:10px;">Your progress saves automatically to local browser storage. Export a JSON backup anytime.</p>
        <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:12px;">
          <button class="btn btn-primary" id="btn-export-json">Export JSON Backup</button>
          <label class="btn" style="cursor:pointer;">
            Import JSON Backup
            <input type="file" id="input-import-json" accept="application/json,.json" hidden />
          </label>
          <button class="btn btn-danger" id="btn-reset-save">Reset All Data</button>
        </div>
        <div class="shop-mini-divider">Credits</div>
        <p class="item-desc" style="margin-top:6px;">
          <strong>Lofi</strong> character sprites extracted from user-provided art.
          Item icons from <em>16x16 RPG Items (DB32)</em> by ARoachIFoundOnMyPillow (CC0 1.0).
          Creatures &amp; pets from <em>32x32 Pixel Art Creatures Vol. 3</em> by AndHeGames (CC0 1.0).
          Alpine region paintings, UI pixel icons, &amp; chiptune SFX crafted for Lofi's Summit.
        </p>
      </div>
    </div>

    ${(() => {
      const fb = firebaseCloud.getSnapshot();
      const statusLabel = {
        disconnected: fb.user ? 'Signed In' : 'Local Only',
        connecting: 'Connecting...',
        ready: 'Synced / Ready',
        syncing: 'Syncing...',
        error: 'Sync Issue',
      }[fb.status] || 'Local Only';
      const statusColor = fb.status === 'ready' ? 'var(--sage)' : fb.status === 'error' ? 'var(--hp)' : fb.status === 'syncing' || fb.status === 'connecting' ? 'var(--hearth)' : 'var(--text-muted)';
      const errText = formatCloudError(fb.lastAuthError || fb.lastError);
      return `
        <div class="panel" id="cloud-sync-panel">
          <div class="panel-head">
            <div>
              <h2 class="panel-title">☁ Cloud Save &amp; Account Sync</h2>
              <p class="panel-sub">Back up your habits, pets, gear, and summit progress so you can keep playing on any device.</p>
            </div>
            <span class="stat-chip" style="color:${statusColor}; border:1px solid ${statusColor};">${esc(statusLabel)}</span>
          </div>

          ${errText ? `
            <div role="alert" style="background:rgba(224,94,94,0.14); border:1.5px solid var(--hp); border-radius:6px; padding:8px 10px; font-size:11.5px; margin-bottom:10px; word-break:break-word;">
              <strong>Cloud Notice:</strong> ${esc(errText)}
            </div>
          ` : ''}

          <div class="kpi-strip" style="margin-bottom:12px;">
            <div class="kpi-box"><div class="kpi-lbl">Mode</div><div style="font-weight:800; font-size:12px;">${fb.user ? 'Cloud Sync' : 'This Device'}</div></div>
            <div class="kpi-box"><div class="kpi-lbl">Account</div><div style="font-weight:800; font-size:12px;">${fb.user ? esc(fb.user.email || 'Signed In') : 'Signed out'}</div></div>
            <div class="kpi-box"><div class="kpi-lbl">Last Sync</div><div style="font-weight:800; font-size:12px;">${fb.lastSyncAt ? esc(fb.lastSyncAt.slice(11, 19) + 'Z') : 'Never'}</div></div>
            <div class="kpi-box"><div class="kpi-lbl">Auto-Sync</div><div style="font-weight:800; font-size:12px;">${fb.user ? (fb.autoSync ? 'On' : 'Paused') : 'Off'}</div></div>
          </div>

          ${!fb.user ? `
            <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:10px;">
              <button class="btn btn-primary" id="btn-open-auth-settings">Sign In / Create Account</button>
            </div>
          ` : `
            <div style="display:flex; gap:7px; flex-wrap:wrap; align-items:center; margin-bottom:10px;">
              <button class="btn btn-sm btn-primary" id="fb-push">Save to Cloud</button>
              <button class="btn btn-sm btn-sage" id="fb-pull">${remoteUpdatePending ? 'Load New Cloud Save!' : 'Load Cloud Save'}</button>
              <label style="font-size:12px; font-weight:700; display:flex; align-items:center; gap:5px; cursor:pointer; margin-left:4px;">
                <input type="checkbox" id="fb-autosync" ${fb.autoSync ? 'checked' : ''}> Auto-sync
              </label>
              <button class="btn btn-sm btn-ghost" id="fb-signout" style="margin-left:auto;">Sign Out</button>
            </div>
          `}

          <div class="item-desc" style="line-height:1.55;">
            Progress always saves automatically on this device. Creating a free account with your email and password lets you sync your climb across phones, tablets, and computers.
          </div>
        </div>
      `;
    })()}
  `;
}

function renderMain() {
  const main = document.getElementById('main-view');
  const tab = state.ui.tab || 'tasks';
  if (tab === 'tasks') main.innerHTML = renderTasksView();
  else if (tab === 'inventory') main.innerHTML = renderInventoryView();
  else if (tab === 'stable') main.innerHTML = renderStableView();
  else if (tab === 'market') main.innerHTML = renderMarketView();
  else if (tab === 'quests') main.innerHTML = renderQuestsView();
  else if (tab === 'character') main.innerHTML = renderCharacterView();
  else if (tab === 'challenges') main.innerHTML = renderChallengesView();
  else if (tab === 'settings') main.innerHTML = renderSettingsView();
}

function renderAll() {
  renderTopbar();
  renderHeroStage();
  renderMain();
}

/* ==================== MODALS ==================== */
function openModal(html) {
  const root = document.getElementById('modal-root');
  root.innerHTML = `<div class="modal-card">${html}</div>`;
  root.classList.remove('hidden');
}

function closeModal() {
  const root = document.getElementById('modal-root');
  root.classList.add('hidden');
  root.innerHTML = '';
}

function showCronModal(summary) {
  sound.cron();
  openModal(`
    <div class="modal-header">
      <h3 class="modal-title">🌅 New Day Dawn (${esc(summary.date)})</h3>
      <button class="btn btn-sm btn-ghost" data-action="close-modal">✕</button>
    </div>
    <div class="kpi-strip cron-kpis">
      <div class="kpi-box"><div class="kpi-val">${summary.completedCount}/${summary.dueCount}</div><div class="kpi-lbl">Dailies Done</div></div>
      <div class="kpi-box"><div class="kpi-val" style="color:var(--hp)">-${summary.totalHpLost}</div><div class="kpi-lbl">HP Lost</div></div>
      <div class="kpi-box"><div class="kpi-val" style="color:var(--mp)">+${summary.manaRegen}</div><div class="kpi-lbl">MP Regen</div></div>
      <div class="kpi-box"><div class="kpi-val" style="color:var(--sage)">${summary.partyBossDmg}</div><div class="kpi-lbl">Party Dmg</div></div>
    </div>
    ${summary.inn ? `<p class="item-desc" style="color:var(--hearth); font-weight:700;">Lofi rested safely in the Inn — zero HP damage taken!</p>` : ''}
    ${summary.perfectDay ? `<p class="item-desc" style="color:var(--sage); font-weight:800;">🎉 PERFECT DAY! You earned +2 to all stats today!</p>` : ''}
    ${summary.stealthUsed ? `<p class="item-desc">Snow Veil dodged damage from ${summary.stealthUsed} missed Daily(ies).</p>` : ''}
    ${summary.missedNames.length ? `
      <div style="margin-top:8px;">
        <div style="font-size:12px; font-weight:800; color:var(--hp);">Missed Dailies (${summary.missedCount}):</div>
        <ul style="margin:4px 0 0 18px; font-size:12px; color:var(--text-muted);">
          ${summary.missedNames.map((n) => `<li>${esc(n)}</li>`).join('')}
        </ul>
      </div>
    ` : ''}
    ${summary.partyHeal > 0 ? `<p class="item-desc" style="color:var(--sage);">Mina healed Lofi for +${summary.partyHeal} HP!</p>` : ''}
    ${summary.fainted ? `<p class="item-desc" style="color:var(--hp); font-weight:800;">Lofi fainted! Level dropped by 1 and gold was lost.</p>` : ''}
    <div class="modal-actions">
      <button class="btn btn-primary" data-action="close-modal">Start Climbing!</button>
    </div>
  `);
}

function openTaskModal(kind = 'todo', existing = null) {
  const t = existing || {
    id: null, kind, title: '', notes: '', difficulty: 'easy',
    up: true, down: false, repeat: 'daily', everyX: 1, days: [0,1,2,3,4,5,6], monthDay: 1,
    dueDate: '', cost: 20, tags: [], checklist: [],
  };
  const isEdit = !!existing;
  const selTags = new Set(t.tags || []);
  const selDays = new Set(t.days || [0,1,2,3,4,5,6]);

  openModal(`
    <div class="modal-header">
      <h3 class="modal-title">${isEdit ? 'Edit' : 'New'} ${esc(t.kind.toUpperCase())}</h3>
      <button class="btn btn-sm btn-ghost" data-action="close-modal">✕</button>
    </div>
    <form id="task-modal-form">
      <input type="hidden" name="id" value="${esc(t.id || '')}" />
      <input type="hidden" name="kind" value="${esc(t.kind)}" />
      <div class="field">
        <label>Title</label>
        <input name="title" required value="${esc(t.title)}" placeholder="Task title..." />
      </div>
      <div class="field">
        <label>Notes</label>
        <textarea name="notes" placeholder="Optional details...">${esc(t.notes || '')}</textarea>
      </div>
      <div class="field-row">
        <div class="field">
          <label>Difficulty</label>
          <select name="difficulty">
            ${Object.values(DIFFICULTIES).map((d) => `<option value="${d.id}" ${t.difficulty === d.id ? 'selected' : ''}>${d.label} (${'★'.repeat(d.stars)})</option>`).join('')}
          </select>
        </div>
        ${t.kind === 'reward' ? `
          <div class="field">
            <label>Gold Cost</label>
            <input name="cost" type="number" min="1" value="${Number(t.cost) || 20}" />
          </div>
        ` : t.kind === 'todo' ? `
          <div class="field">
            <label>Due Date (Optional)</label>
            <input name="dueDate" type="date" value="${esc(t.dueDate || '')}" />
          </div>
        ` : t.kind === 'daily' ? `
          <div class="field">
            <label>Repeat Schedule</label>
            <select name="repeat">
              <option value="daily" ${t.repeat === 'daily' ? 'selected' : ''}>Daily</option>
              <option value="weekly" ${t.repeat === 'weekly' ? 'selected' : ''}>Weekly (pick days)</option>
              <option value="monthly" ${t.repeat === 'monthly' ? 'selected' : ''}>Monthly</option>
            </select>
          </div>
        ` : `
          <div class="field">
            <label>Habit Polarity</label>
            <div style="display:flex; gap:10px; padding-top:6px;">
              <label style="display:flex; align-items:center; gap:4px;"><input type="checkbox" name="up" ${t.up ? 'checked' : ''}> + Positive</label>
              <label style="display:flex; align-items:center; gap:4px;"><input type="checkbox" name="down" ${t.down ? 'checked' : ''}> − Negative</label>
            </div>
          </div>
        `}
      </div>
      ${t.kind === 'daily' ? `
        <div class="field">
          <label>Active Days (for Weekly schedule)</label>
          <div class="day-picker">
            ${DAY_NAMES.map((dn, idx) => `
              <button type="button" class="day-btn ${selDays.has(idx) ? 'active' : ''}" data-day="${idx}">${dn}</button>
            `).join('')}
          </div>
        </div>
      ` : ''}
      ${t.kind === 'daily' || t.kind === 'todo' ? `
        <div class="field">
          <label>Checklist (one item per line)</label>
          <textarea name="checklist" placeholder="Sub-task 1\nSub-task 2">${esc((t.checklist || []).map((c) => c.text).join('\n'))}</textarea>
        </div>
      ` : ''}
      <div class="field">
        <label>Tags (comma-separated)</label>
        <input name="tags" value="${esc([...selTags].join(', '))}" placeholder="Health, Work, Focus" />
      </div>
      <div class="modal-actions">
        ${isEdit ? `<button type="button" class="btn btn-danger" style="margin-right:auto;" id="btn-delete-task" data-id="${esc(t.id)}">Delete</button>` : ''}
        <button type="button" class="btn btn-ghost" data-action="close-modal">Cancel</button>
        <button type="submit" class="btn btn-primary">${isEdit ? 'Save Changes' : 'Create'}</button>
      </div>
    </form>
  `);

  document.querySelectorAll('.day-btn').forEach((btn) => {
    btn.addEventListener('click', () => btn.classList.toggle('active'));
  });
  document.getElementById('btn-delete-task')?.addEventListener('click', (e) => {
    const id = e.currentTarget.dataset.id;
    state.tasks = state.tasks.filter((x) => x.id !== id);
    persist();
    closeModal();
    renderAll();
    toast('Task deleted.');
  });
  document.getElementById('task-modal-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const title = String(fd.get('title') || '').trim();
    if (!title) return;
    const rawTags = String(fd.get('tags') || '').split(',').map((s) => s.trim()).filter(Boolean);
    rawTags.forEach((tg) => { if (!state.tags.includes(tg)) state.tags.push(tg); });
    const chkLines = String(fd.get('checklist') || '').split('\n').map((s) => s.trim()).filter(Boolean);
    const prevChkMap = new Map(((existing?.checklist) || []).map((c) => [c.text, c.done]));
    const checklist = chkLines.map((text) => ({ id: uid('c'), text, done: prevChkMap.get(text) || false }));
    const activeDays = [...document.querySelectorAll('.day-btn.active')].map((b) => Number(b.dataset.day));

    if (existing) {
      existing.title = title;
      existing.notes = String(fd.get('notes') || '').trim();
      existing.difficulty = String(fd.get('difficulty') || 'easy');
      existing.tags = rawTags;
      if (existing.kind === 'habit') {
        existing.up = fd.get('up') === 'on';
        existing.down = fd.get('down') === 'on';
        if (!existing.up && !existing.down) existing.up = true;
      } else if (existing.kind === 'daily') {
        existing.repeat = String(fd.get('repeat') || 'daily');
        existing.days = activeDays.length ? activeDays : [0,1,2,3,4,5,6];
        existing.checklist = checklist;
      } else if (existing.kind === 'todo') {
        existing.dueDate = String(fd.get('dueDate') || '');
        existing.checklist = checklist;
      } else if (existing.kind === 'reward') {
        existing.cost = Math.max(1, Number(fd.get('cost')) || 20);
      }
      toast('Task updated.');
    } else {
      const k = String(fd.get('kind'));
      state.tasks.unshift({
        id: uid(k[0]),
        kind: k,
        title,
        notes: String(fd.get('notes') || '').trim(),
        difficulty: String(fd.get('difficulty') || 'easy'),
        tags: rawTags,
        up: fd.get('up') === 'on' || k !== 'habit',
        down: fd.get('down') === 'on',
        counterUp: 0,
        counterDown: 0,
        repeat: String(fd.get('repeat') || 'daily'),
        everyX: 1,
        days: activeDays.length ? activeDays : [0,1,2,3,4,5,6],
        monthDay: 1,
        dueDate: String(fd.get('dueDate') || ''),
        cost: Math.max(1, Number(fd.get('cost')) || 20),
        completed: false,
        streak: 0,
        value: 0,
        checklist,
      });
      toast(`Added ${k}: ${title}`);
    }
    sound.blip();
    persist();
    closeModal();
    renderAll();
  });
}

/* ==================== GLOBAL EVENT DELEGATION ==================== */
document.addEventListener('click', (e) => {
  // Nav tabs
  const navBtn = e.target.closest('[data-nav]');
  if (navBtn) {
    state.ui.tab = navBtn.dataset.nav;
    sound.blip();
    persist();
    renderAll();
    return;
  }

  // Modal backdrop close
  if (e.target.id === 'modal-root') {
    closeModal();
    return;
  }

  // Tag filters
  const tagBtn = e.target.closest('[data-tag]');
  if (tagBtn) {
    filterTag = tagBtn.dataset.tag;
    renderMain();
    return;
  }

  // Daily / Todo mini filters / Mobile col tabs
  const df = e.target.closest('[data-dfilter]');
  if (df) { dailyFilter = df.dataset.dfilter; renderMain(); return; }
  const tf = e.target.closest('[data-tfilter]');
  if (tf) { todoFilter = tf.dataset.tfilter; renderMain(); return; }
  const mc = e.target.closest('[data-mcol]');
  if (mc) { mobileCol = mc.dataset.mcol; renderMain(); return; }

  // Topbar quick toggles
  if (e.target.closest('#btn-toggle-inn') || e.target.closest('#set-inn')) {
    state.hero.inn = !state.hero.inn;
    sound.blip();
    toast(state.hero.inn ? 'Lofi is resting in the Inn (damage paused).' : 'Lofi stepped back onto the alpine trail!', 'gold', 'assets/ui/shield-inn.png');
    persist();
    renderAll();
    return;
  }
  if (e.target.closest('#btn-run-cron')) {
    const nextDate = advanceDateKey(state.lastCronDate || localDateKey(), 1);
    const summary = runCron(state, nextDate);
    persist();
    renderAll();
    showCronModal(summary);
    return;
  }
  if (e.target.closest('#btn-theme') || e.target.closest('#set-theme')) {
    state.settings.theme = state.settings.theme === 'day' ? 'night' : 'day';
    document.documentElement.dataset.theme = state.settings.theme;
    sound.blip();
    persist();
    renderAll();
    return;
  }

  // Settings controls
  if (e.target.closest('#set-sound')) {
    state.settings.sound = !state.settings.sound;
    sound.enabled = state.settings.sound;
    if (sound.enabled) sound.blip();
    persist();
    renderMain();
    return;
  }
  if (e.target.closest('#set-anim')) {
    state.settings.animations = !state.settings.animations;
    persist();
    renderAll();
    return;
  }
  if (e.target.closest('#set-lv10')) {
    state.hero.level = Math.max(10, state.hero.level);
    state.hero.statPoints += 9;
    sound.levelUp();
    stage?.triggerCelebrate('LEVEL 10!');
    toast('Level 10 unlocked! Head to Character to choose a Class.', 'gold');
    persist();
    renderAll();
    return;
  }
  if (e.target.closest('#btn-export-json')) {
    const blob = new Blob([exportStateJson(state)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lofi-summit-save-${localDateKey()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast('Exported JSON save backup!', 'sage');
    return;
  }
  if (e.target.closest('#btn-reset-save')) {
    if (confirm('Reset all Lofi\'s Summit progress back to Level 1?')) {
      clearState();
      state = createInitialState(localDateKey());
      document.documentElement.dataset.theme = state.settings.theme;
      persist();
      renderAll();
      toast('Fresh camp started!');
    }
    return;
  }

  // Hatcher button
  if (e.target.closest('#btn-hatch')) {
    const eggId = document.getElementById('hatch-egg')?.value;
    const potId = document.getElementById('hatch-potion')?.value;
    const r = hatchPet(state, eggId, potId);
    if (!r.ok) return toast(r.error, 'danger');
    handleEvents(r.events);
    persist();
    renderAll();
    return;
  }

  // Data-action handlers
  const actEl = e.target.closest('[data-action]');
  if (!actEl) return;
  const action = actEl.dataset.action;
  const id = actEl.dataset.id;

  if (action === 'close-modal') { closeModal(); return; }
  if (action === 'open-new-task') { openTaskModal(actEl.dataset.kind || 'todo'); return; }
  if (action === 'edit-task') {
    if (e.target.closest('[data-action="toggle-chk"]')) return;
    const task = state.tasks.find((t) => t.id === id);
    if (task) openTaskModal(task.kind, task);
    return;
  }
  if (action === 'toggle-chk') {
    e.stopPropagation();
    const r = toggleChecklistItem(state, id, actEl.dataset.chk);
    handleEvents(r.events);
    persist();
    renderAll();
    return;
  }
  if (action === 'habit-up') {
    const r = scoreTask(state, id, 'up');
    handleEvents(r.events);
    persist();
    renderAll();
    return;
  }
  if (action === 'habit-down') {
    const r = scoreTask(state, id, 'down');
    handleEvents(r.events);
    persist();
    renderAll();
    return;
  }
  if (action === 'toggle-task') {
    const task = state.tasks.find((t) => t.id === id);
    if (!task) return;
    const r = scoreTask(state, id, task.completed ? 'down' : 'up');
    handleEvents(r.events);
    persist();
    renderAll();
    return;
  }
  if (action === 'buy-reward') {
    const r = buyReward(state, id);
    if (!r.ok) return toast(r.error, 'danger');
    handleEvents(r.events);
    persist();
    renderAll();
    return;
  }
  if (action === 'buy-hp-potion') {
    const r = buyHealthPotion(state);
    if (!r.ok) return toast(r.error, 'danger');
    handleEvents(r.events);
    persist();
    renderAll();
    return;
  }
  if (action === 'buy-armoire') {
    const r = buyArmoire(state);
    if (!r.ok) return toast(r.error, 'danger');
    handleEvents(r.events);
    persist();
    renderAll();
    return;
  }
  if (action === 'buy-gear') {
    const r = buyGear(state, id);
    if (!r.ok) return toast(r.error, 'danger');
    handleEvents(r.events);
    persist();
    renderAll();
    return;
  }
  if (action === 'equip-gear') {
    equipGear(state, id);
    sound.blip();
    persist();
    renderAll();
    return;
  }
  if (action === 'buy-egg') {
    const egg = getEggById(id);
    if (!egg || state.hero.gold < egg.cost) return toast(`Need ${egg?.cost || 0} Gold.`, 'danger');
    state.hero.gold -= egg.cost;
    state.inventory.eggs[id] = (state.inventory.eggs[id] || 0) + 1;
    sound.coin();
    toast(`Bought ${egg.name}!`, 'gold', egg.icon);
    persist();
    renderAll();
    return;
  }
  if (action === 'buy-hpotion') {
    const pot = getPotionById(id);
    if (!pot || state.hero.gold < pot.cost) return toast(`Need ${pot?.cost || 0} Gold.`, 'danger');
    state.hero.gold -= pot.cost;
    state.inventory.hpotion[id] = (state.inventory.hpotion[id] || 0) + 1;
    sound.coin();
    toast(`Bought ${pot.name}!`, 'gold', pot.icon);
    persist();
    renderAll();
    return;
  }
  if (action === 'buy-food') {
    const f = getFoodById(id);
    if (!f || state.hero.gold < f.cost) return toast(`Need ${f?.cost || 0} Gold.`, 'danger');
    state.hero.gold -= f.cost;
    state.inventory.food[id] = (state.inventory.food[id] || 0) + 1;
    sound.coin();
    toast(`Bought ${f.name}!`, 'gold', f.icon);
    persist();
    renderAll();
    return;
  }
  if (action === 'drink-tonic') {
    const f = getFoodById(id);
    if (!f || (state.inventory.food[id] || 0) < 1) return;
    state.inventory.food[id] -= 1;
    const { maxMp } = computeStats(state);
    state.hero.mp = Math.min(maxMp, state.hero.mp + (f.mpRestore || 20));
    sound.heal();
    toast(`Restored +${f.mpRestore || 20} MP!`, 'sage', f.icon);
    persist();
    renderAll();
    return;
  }
  if (action === 'buy-torch') {
    if (state.hero.gold < 30) return toast('Need 30 Gold.', 'danger');
    state.hero.gold -= 30;
    state.hero.buffs.str += 2;
    state.hero.buffs.int += 2;
    state.hero.buffs.con += 2;
    state.hero.buffs.per += 2;
    sound.heal();
    toast('Night Torch lit! +2 all stats until next Cron.', 'gold', 'assets/items/item-torch.png');
    persist();
    renderAll();
    return;
  }
  if (action === 'feed-pet') {
    const key = actEl.dataset.key;
    const sel = document.querySelector(`[data-feed-sel="${CSS.escape(key)}"]`);
    const foodId = sel?.value;
    if (!foodId) return;
    const r = feedPet(state, key, foodId);
    if (!r.ok) return toast(r.error, 'danger');
    handleEvents(r.events);
    persist();
    renderAll();
    return;
  }
  if (action === 'equip-pet') {
    const key = actEl.dataset.key;
    state.hero.equippedPet = state.hero.equippedPet === key ? null : key;
    sound.blip();
    persist();
    renderAll();
    return;
  }
  if (action === 'equip-mount') {
    const key = actEl.dataset.key;
    state.hero.equippedMount = state.hero.equippedMount === key ? null : key;
    sound.blip();
    persist();
    renderAll();
    return;
  }
  if (action === 'select-region') {
    const r = buyRegion(state, id);
    if (!r.ok) return toast(r.error, 'danger');
    sound.coin();
    toast(r.unlocked ? `Unlocked & traveled to ${getRegionById(id).name}!` : `Traveled to ${getRegionById(id).name}!`, 'sage');
    persist();
    renderAll();
    return;
  }
  if (action === 'start-quest') {
    const r = startQuest(state, id);
    if (!r.ok) return toast(r.error, 'danger');
    sound.cron();
    toast(`Started quest: ${r.quest.name}!`, 'sage', r.quest.sprite);
    persist();
    renderAll();
    return;
  }
  if (action === 'cancel-quest') {
    state.quest.activeId = null;
    state.quest.bossHp = 0;
    state.quest.collected = 0;
    persist();
    renderAll();
    toast('Quest abandoned.');
    return;
  }
  if (action === 'toggle-member') {
    const m = state.party.members.find((x) => x.id === id);
    if (m) m.enabled = !m.enabled;
    sound.blip();
    persist();
    renderAll();
    return;
  }
  if (action === 'set-leader') {
    const r = setLeader(state, id);
    if (!r.ok) return toast(r.error, 'danger');
    sound.coin();
    stage?.playWave(1.4, `${r.leader.name.toUpperCase()}!`);
    toast(`${r.leader.name} is now leading the party!`, 'sage');
    persist();
    renderAll();
    return;
  }
  if (action === 'act-attack') {
    const klass = CLASSES[state.hero.klass] || CLASSES.adventurer;
    const starterSkill = klass.skills[0];
    if (starterSkill && state.hero.mp >= starterSkill.mp) {
      const r = castSkill(state, starterSkill.id);
      if (r.ok) {
        handleEvents(r.events);
        persist();
        renderAll();
        return;
      }
    }
    sound.hit();
    stage?.playAttack(0, false, 0, 0, null, false);
    toast('Lofi practiced a weapon swing! (Need 10 MP for boss dmg)');
    return;
  }
  if (action === 'act-shield') {
    sound.blip();
    stage?.playShield(2.0, 'SHIELD UP!');
    toast('Lofi raised a frost shield barrier!', '', 'assets/ui/shield-inn.png');
    return;
  }
  if (action === 'act-wave') {
    sound.blip();
    stage?.playWave(1.6, 'HEY TEAM!');
    return;
  }
  if (action === 'act-waterbend') {
    sound.heal();
    stage?.playWaterbend(2.4);
    return;
  }
  if (action === 'act-dance') {
    sound.coin();
    stage?.playDance(2.4);
    return;
  }
  if (action === 'act-sui') {
    sound.blip();
    stage?.playSui(3.2);
    return;
  }
  if (action === 'act-pickup') {
    sound.coin();
    const icons = ['assets/items/item-gem-sapphire.png', 'assets/items/food-apple.png', 'assets/ui/chest-crate.png', 'assets/ui/coin-gold.png', 'assets/items/potion-purple.png'];
    const pick = icons[Math.floor(Math.random() * icons.length)];
    stage?.playPickup(pick, 'GOT LOOT!');
    return;
  }
  if (action === 'limit-break') {
    const r = triggerLimitBreak(state);
    if (!r.ok) return toast(r.error, 'danger');
    handleEvents(r.events);
    persist();
    renderAll();
    return;
  }
  if (action === 'claim-checkin') {
    const r = claimCheckin(state);
    if (!r.ok) return toast(r.error, 'danger');
    handleEvents(r.events);
    persist();
    renderAll();
    return;
  }
  if (action === 'claim-bounty') {
    const r = claimBounty(state, id);
    if (!r.ok) return toast(r.error, 'danger');
    handleEvents(r.events);
    persist();
    renderAll();
    return;
  }
  if (action === 'focus-preset') {
    if (focusRunning) { clearInterval(focusInterval); focusInterval = null; focusRunning = false; stage?.setFocusActive(false); }
    focusMinutes = Number(actEl.dataset.min) || 15;
    focusRemaining = focusMinutes * 60;
    sound.blip();
    renderMain();
    return;
  }
  if (action === 'focus-toggle') {
    if (focusRunning) {
      focusRunning = false;
      clearInterval(focusInterval);
      focusInterval = null;
      stage?.setFocusActive(false);
    } else {
      focusRunning = true;
      stage?.setFocusActive(true);
      sound.blip();
      focusInterval = setInterval(() => {
        if (focusRemaining > 0) {
          focusRemaining -= 1;
          const clk = document.getElementById('focus-clock');
          if (clk) {
            clk.textContent = `${String(Math.floor(focusRemaining / 60)).padStart(2, '0')}:${String(focusRemaining % 60).padStart(2, '0')}`;
          }
        } else {
          clearInterval(focusInterval);
          focusInterval = null;
          focusRunning = false;
          stage?.setFocusActive(false);
          const r = completeFocusSession(state, focusMinutes);
          focusRemaining = focusMinutes * 60;
          handleEvents(r.events);
          persist();
          renderAll();
        }
      }, 1000);
    }
    renderMain();
    return;
  }
  if (action === 'focus-finish') {
    if (focusInterval) { clearInterval(focusInterval); focusInterval = null; }
    focusRunning = false;
    stage?.setFocusActive(false);
    const r = completeFocusSession(state, focusMinutes);
    focusRemaining = focusMinutes * 60;
    handleEvents(r.events);
    persist();
    renderAll();
    return;
  }
  if (action === 'focus-reset') {
    if (focusInterval) { clearInterval(focusInterval); focusInterval = null; }
    focusRunning = false;
    stage?.setFocusActive(false);
    focusRemaining = focusMinutes * 60;
    sound.blip();
    renderMain();
    return;
  }
  if (action === 'alloc-stat') {
    const r = allocateStat(state, actEl.dataset.stat);
    if (!r.ok) return toast(r.error, 'danger');
    sound.blip();
    persist();
    renderAll();
    return;
  }
  if (action === 'choose-class') {
    const r = chooseClass(state, id);
    if (!r.ok) return toast(r.error, 'danger');
    sound.levelUp();
    stage?.triggerCelebrate(`${CLASSES[id].name.toUpperCase()}!`);
    toast(`Lofi is now a ${CLASSES[id].name}!`, 'gold');
    persist();
    renderAll();
    return;
  }
  if (action === 'cast-skill') {
    const r = castSkill(state, id);
    if (!r.ok) return toast(r.error, 'danger');
    handleEvents(r.events);
    persist();
    renderAll();
    return;
  }
  if (action === 'join-challenge') {
    const ch = CHALLENGES.find((c) => c.id === id);
    if (!ch) return;
    const r = joinChallenge(state, ch);
    if (!r.ok) return toast(r.error, 'danger');
    sound.coin();
    toast(`Joined "${ch.name}" — tasks added to your board!`, 'sage');
    persist();
    renderAll();
    return;
  }
  if (action === 'claim-challenge') {
    const ch = CHALLENGES.find((c) => c.id === id);
    if (!ch) return;
    const r = claimChallengePrize(state, ch);
    if (!r.ok) return toast(r.error, 'danger');
    sound.levelUp();
    toast(`Challenge complete! +${r.gems} Aurora Gems!`, 'gold', 'assets/ui/gem-aurora.png');
    persist();
    renderAll();
    return;
  }
});

// Quick-add forms
document.addEventListener('submit', (e) => {
  const form = e.target.closest('[data-quick]');
  if (!form) return;
  e.preventDefault();
  const kind = form.dataset.quick;
  const input = form.querySelector('input[name="title"]');
  const title = (input?.value || '').trim();
  if (!title) return;
  state.tasks.unshift({
    id: uid(kind[0]),
    kind,
    title,
    notes: '',
    difficulty: 'easy',
    up: true,
    down: false,
    counterUp: 0,
    counterDown: 0,
    repeat: 'daily',
    everyX: 1,
    days: [0,1,2,3,4,5,6],
    monthDay: 1,
    dueDate: '',
    cost: 20,
    completed: false,
    streak: 0,
    value: 0,
    tags: filterTag !== 'all' ? [filterTag] : [],
    checklist: [],
  });
  sound.blip();
  persist();
  renderAll();
});

// Search, checkboxes, selects
document.addEventListener('input', (e) => {
  if (e.target.id === 'search-input') {
    filterQuery = e.target.value;
    const caret = e.target.selectionStart;
    renderMain();
    const next = document.getElementById('search-input');
    if (next) { next.focus(); next.setSelectionRange(caret, caret); }
  }
});

document.addEventListener('change', (e) => {
  if (e.target.id === 'toggle-party') {
    state.party.enabled = e.target.checked;
    persist();
  } else if (e.target.id === 'toggle-autoalloc') {
    state.hero.autoAllocate = e.target.checked;
    persist();
  } else if (e.target.id === 'set-daystart') {
    state.dayStartHour = Number(e.target.value) || 0;
    persist();
    toast(`Day start set to ${String(state.dayStartHour).padStart(2,'0')}:00.`);
  } else if (e.target.id === 'fb-autosync') {
    firebaseCloud.setAutoSync(e.target.checked);
    toast(e.target.checked ? 'Cloud auto-sync enabled!' : 'Cloud auto-sync paused.');
  } else if (e.target.id === 'input-import-json') {
    const file = e.target.files?.[0];
    if (!file) return;
    file.text().then((txt) => {
      try {
        state = parseImportedState(txt);
        ensureRetentionState(state);
        document.documentElement.dataset.theme = state.settings?.theme || 'night';
        persist();
        renderAll();
        toast('Backup imported successfully!', 'sage');
      } catch (err) {
        toast(err.message || 'Invalid JSON save file.', 'danger');
      }
    });
  }
});

// Welcome Intro & How-to-Play Guide (shown before first start & via "?" button)
function closeIntroScreen() {
  const root = document.getElementById('intro-root');
  if (!root || root.classList.contains('hidden')) return;
  try {
    window.localStorage.setItem(INTRO_SEEN_KEY, '1');
  } catch {
    // ignore
  }
  root.classList.add('closing');
  setTimeout(() => {
    root.classList.add('hidden');
    root.classList.remove('closing');
    root.innerHTML = '';
  }, 180);
}

function openIntroScreen(isFirstVisit = false) {
  const root = document.getElementById('intro-root');
  if (!root) return;
  root.classList.remove('hidden', 'closing');
  root.innerHTML = `
    <div class="intro-card">
      <div class="intro-hero">
        <div class="intro-hero-overlay"></div>
        <div class="intro-hero-content">
          <div class="intro-party-strip" aria-hidden="true">
            <div class="roster-sprite sm intro-pip"></div>
            <div class="roster-sprite sm intro-kael"></div>
            <div class="intro-lofi-hero"></div>
            <div class="roster-sprite sm intro-mina"></div>
          </div>
          <div class="intro-kicker">Alpine Pixel-Art RPG Habit Tracker</div>
          <h2 id="intro-title" class="intro-title">LOFI'S SUMMIT</h2>
          <p class="intro-lead">
            Turn your real-life routines into a cozy mountain expedition with <strong>Lofi</strong> and companions <strong>Pip</strong>, <strong>Kael</strong>, and <strong>Mina</strong>.
          </p>
        </div>
      </div>

      <div class="intro-body">
        <div class="intro-goal-banner">
          <img class="px" src="assets/ui/star-xp.png" alt="">
          <div>
            <div class="intro-section-label">Your Goal</div>
            <div class="intro-goal-text">
              Build daily consistency to earn <strong>XP, Gold, Gems, and Altitude</strong>. Ascend 5 painted alpine regions from <strong>Pine Camp (1200m)</strong> &rarr; <strong>Frozen Lake</strong> &rarr; <strong>Ice Cave</strong> &rarr; <strong>Windy Ridge</strong> &rarr; <strong>Aurora Summit (4600m)</strong> while defeating quest bosses, unlocking 4 classes at Level 10, hatching pets, and evolving mounts!
            </div>
          </div>
        </div>

        <div class="intro-section-label" style="margin:12px 0 8px;">Game Mechanics</div>
        <div class="intro-mech-grid">
          <div class="intro-mech-card">
            <img class="px" src="assets/ui/coin-gold.png" alt="">
            <div>
              <div class="intro-mech-title">Habits (+ / &minus;)</div>
              <p>Track flexible routines anytime. Hit <strong>+</strong> for XP &amp; Gold; hitting <strong>&minus;</strong> deals HP damage so you stay accountable.</p>
            </div>
          </div>
          <div class="intro-mech-card">
            <img class="px" src="assets/ui/streak-flame.png" alt="">
            <div>
              <div class="intro-mech-title">Dailies &amp; Streaks</div>
              <p>Finish scheduled tasks before <strong>New Day</strong> to grow streaks. Missed dailies cost HP and let quest bosses strike back.</p>
            </div>
          </div>
          <div class="intro-mech-card">
            <img class="px" src="assets/ui/chest-crate.png" alt="">
            <div>
              <div class="intro-mech-title">To-Dos &amp; Rewards</div>
              <p>Check off one-time goals (with checklists for bonus XP &amp; MP), then spend Gold on custom rewards, gear, and Armoire loot.</p>
            </div>
          </div>
          <div class="intro-mech-card">
            <img class="px" src="assets/ui/heart.png" alt="">
            <div>
              <div class="intro-mech-title">Stats, Skills &amp; Inn</div>
              <p>Manage <strong>HP, XP &amp; MP</strong>, trigger <strong>Combo Limit Breaks</strong>, unlock 4 classes at Lv. 10, or toggle <strong>Inn</strong> to pause damage while resting.</p>
            </div>
          </div>
          <div class="intro-mech-card">
            <img class="px" src="assets/ui/egg-aurora.png" alt="">
            <div>
              <div class="intro-mech-title">Pets, Mounts &amp; Quests</div>
              <p>Hatch eggs with potions, feed pets until they evolve into mounts, battle bosses, and claim Daily Check-In &amp; Bounty rewards.</p>
            </div>
          </div>
          <div class="intro-mech-card">
            <img class="px" src="assets/ui/shield-inn.png" alt="">
            <div>
              <div class="intro-mech-title">Local &amp; Cloud Save</div>
              <p>Saves automatically on this device. Optionally create a free <strong>Email &amp; Password</strong> account to sync progress across devices.</p>
            </div>
          </div>
        </div>
      </div>

      <div class="intro-footer">
        <span class="intro-tip">Tip: Reopen this guide anytime with the <strong>?</strong> button in the top bar.</span>
        <button class="btn btn-primary intro-cta" id="btn-start-adventure">${isFirstVisit ? 'Start Adventure ▸' : 'Back to Game ▸'}</button>
      </div>
    </div>
  `;

  document.getElementById('btn-start-adventure')?.addEventListener('click', () => {
    sound.blip();
    closeIntroScreen();
  });
  setTimeout(() => document.getElementById('btn-start-adventure')?.focus(), 20);
}

// Cloud Save & Account Sync helpers
function applyCloudState(nextState, updatedMs = Date.now()) {
  state = nextState;
  ensureRetentionState(state);
  state.updatedAtMs = Number(updatedMs) || Date.now();
  document.documentElement.dataset.theme = state.settings?.theme || 'night';
  saveState(state);
  remoteUpdatePending = false;
  renderAll();
}

function formatSyncTime(ms) {
  if (!ms) return 'Unknown';
  try {
    return new Date(ms).toLocaleString();
  } catch {
    return 'Unknown';
  }
}

function openSyncConflictModal(remoteResult) {
  const remote = remoteResult.state || {};
  const remoteMeta = remoteResult.meta || {};
  const localLvl = Number(state.hero?.level) || 1;
  const localAlt = Number(state.altitude?.meters) || 1200;
  const localDone = Number(state.statsLog?.totalCompleted) || 0;
  const remoteLvl = Number(remoteMeta.heroLevel ?? remote.hero?.level) || 1;
  const remoteAlt = Number(remoteMeta.altitudeMeters ?? remote.altitude?.meters) || 1200;
  const remoteDone = Number(remoteMeta.totalCompleted ?? remote.statsLog?.totalCompleted) || 0;

  openModal(`
    <div class="modal-header">
      <h3 class="modal-title">☁ Choose Which Save to Keep</h3>
      <button class="btn btn-sm btn-ghost" data-action="close-modal" aria-label="Close">✕</button>
    </div>
    <p class="item-desc" style="margin-bottom:12px;">
      Both this device and your cloud save have progress. Pick which version should be your active save:
    </p>
    <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-bottom:14px;">
      <div style="padding:10px; border-radius:8px; border:1.5px solid var(--border); background:var(--bg-surface-2);">
        <div style="font-weight:800; font-size:12px; margin-bottom:6px;">💻 This Device</div>
        <div style="font-size:11.5px; line-height:1.55;">
          Level <strong>${localLvl}</strong><br>
          Altitude <strong>${localAlt}m</strong><br>
          Tasks done <strong>${localDone}</strong><br>
          <span style="color:var(--text-muted);">${esc(formatSyncTime(state.updatedAtMs))}</span>
        </div>
      </div>
      <div style="padding:10px; border-radius:8px; border:1.5px solid var(--sage); background:var(--bg-surface-2);">
        <div style="font-weight:800; font-size:12px; margin-bottom:6px;">☁ Cloud Save</div>
        <div style="font-size:11.5px; line-height:1.55;">
          Level <strong>${remoteLvl}</strong><br>
          Altitude <strong>${remoteAlt}m</strong><br>
          Tasks done <strong>${remoteDone}</strong><br>
          <span style="color:var(--text-muted);">${esc(formatSyncTime(remoteResult.updatedMs))}</span>
        </div>
      </div>
    </div>
    <div class="modal-actions" style="justify-content:flex-end;">
      <button class="btn btn-primary" id="sync-keep-local">Keep Local &amp; Sync</button>
      <button class="btn btn-sage" id="sync-load-cloud">Load Cloud Save</button>
    </div>
  `);

  document.getElementById('sync-load-cloud')?.addEventListener('click', () => {
    applyCloudState(remote, remoteResult.updatedMs);
    closeModal();
    toast('Loaded your cloud save!', 'sage');
  });
  document.getElementById('sync-keep-local')?.addEventListener('click', async () => {
    const btn = document.getElementById('sync-keep-local');
    if (btn) { btn.disabled = true; btn.textContent = 'Saving...'; }
    try {
      await firebaseCloud.pushSave(state);
      remoteUpdatePending = false;
      closeModal();
      renderTopbar();
      if (state.ui.tab === 'settings') renderMain();
      toast('Kept local progress and updated your cloud save!', 'sage', 'assets/ui/star-xp.png');
    } catch {
      if (btn) { btn.disabled = false; btn.textContent = 'Keep Local & Sync'; }
      toast('Cloud save failed — check Settings for details.', 'danger');
    }
  });
}

function openAuthModal(initialMode = 'signin') {
  const fb = firebaseCloud.getSnapshot();
  if (fb.user) {
    openModal(`
      <div class="modal-header">
        <h3 class="modal-title">☁ Cloud Account</h3>
        <button class="btn btn-sm btn-ghost" data-action="close-modal" aria-label="Close">✕</button>
      </div>
      <div class="kpi-strip" style="margin-bottom:12px;">
        <div class="kpi-box"><div class="kpi-lbl">Signed In As</div><div style="font-weight:800; font-size:12px; word-break:break-all;">${esc(fb.user.email || 'Account')}</div></div>
        <div class="kpi-box"><div class="kpi-lbl">Auto-Sync</div><div style="font-weight:800; font-size:12px;">${fb.autoSync ? 'On' : 'Paused'}</div></div>
        <div class="kpi-box"><div class="kpi-lbl">Last Sync</div><div style="font-weight:800; font-size:12px;">${fb.lastSyncAt ? esc(fb.lastSyncAt.slice(11, 19) + 'Z') : 'Pending'}</div></div>
        <div class="kpi-box"><div class="kpi-lbl">Email Verified</div><div style="font-weight:800; font-size:12px;">${fb.user.emailVerified ? 'Yes ✓' : 'Not yet'}</div></div>
      </div>
      ${remoteUpdatePending ? `
        <div style="background:rgba(104,193,129,0.14); border:1.5px solid var(--sage); border-radius:6px; padding:8px 10px; font-size:11.5px; margin-bottom:12px;">
          A newer cloud save is available! Click <strong>Load Cloud Save</strong> to update this device.
        </div>
      ` : ''}
      <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:12px;">
        <button class="btn btn-sm btn-primary" id="modal-fb-push">Save to Cloud</button>
        <button class="btn btn-sm btn-sage" id="modal-fb-pull">${remoteUpdatePending ? 'Load New Cloud Save!' : 'Load Cloud Save'}</button>
        <button class="btn btn-sm btn-ghost" id="modal-fb-settings">Open Settings</button>
      </div>
      <div class="modal-actions" style="justify-content:space-between;">
        <span style="font-size:11px; color:var(--text-muted);">Cloud sync is ${fb.autoSync ? 'ON' : 'PAUSED'}</span>
        <button class="btn btn-sm btn-danger" id="modal-fb-signout">Sign Out</button>
      </div>
    `);
    document.getElementById('modal-fb-push')?.addEventListener('click', async () => {
      try {
        await firebaseCloud.pushSave(state);
        remoteUpdatePending = false;
        closeModal();
        renderTopbar();
        if (state.ui.tab === 'settings') renderMain();
        toast('Progress saved to the cloud!', 'sage', 'assets/ui/star-xp.png');
      } catch {
        toast('Cloud save failed — check Settings for details.', 'danger');
      }
    });
    document.getElementById('modal-fb-pull')?.addEventListener('click', async () => {
      try {
        const r = await firebaseCloud.pullSave();
        if (!r.ok && r.empty) {
          toast('No cloud save found yet — click Save to Cloud first!');
        } else if (r.ok && r.state) {
          applyCloudState(r.state, r.updatedMs);
          closeModal();
          toast('Loaded latest cloud save!', 'sage');
        }
      } catch {
        toast('Could not load cloud save — check Settings for details.', 'danger');
      }
    });
    document.getElementById('modal-fb-settings')?.addEventListener('click', () => {
      closeModal();
      state.ui.tab = 'settings';
      renderAll();
    });
    document.getElementById('modal-fb-signout')?.addEventListener('click', async () => {
      await firebaseCloud.signOut();
      remoteUpdatePending = false;
      closeModal();
      renderTopbar();
      if (state.ui.tab === 'settings') renderMain();
      toast('Signed out of your cloud account.');
    });
    return;
  }

  let mode = initialMode === 'signup' ? 'signup' : 'signin';
  const renderAuthContent = (errMsg = '', infoMsg = '', preservedEmail = '') => {
    const isSignup = mode === 'signup';
    openModal(`
      <div class="modal-header">
        <h3 class="modal-title">☁ ${isSignup ? 'Create Cloud Account' : 'Sign In to Cloud Save'}</h3>
        <button class="btn btn-sm btn-ghost" data-action="close-modal" aria-label="Close">✕</button>
      </div>
      <div style="display:flex; gap:6px; margin-bottom:12px;">
        <button type="button" class="btn btn-sm ${!isSignup ? 'btn-primary' : 'btn-ghost'}" id="auth-tab-signin" style="flex:1;">Sign In</button>
        <button type="button" class="btn btn-sm ${isSignup ? 'btn-primary' : 'btn-ghost'}" id="auth-tab-signup" style="flex:1;">Create Account</button>
      </div>
      <p class="item-desc" style="margin-bottom:10px;">
        Sync your habits, pets, gear, and summit progress across devices. Your password is encrypted and never stored on this device.
      </p>
      <div id="auth-error" role="alert" style="${errMsg ? '' : 'display:none;'} background:rgba(224,94,94,0.14); border:1.5px solid var(--hp); border-radius:6px; padding:8px 10px; font-size:11.5px; margin-bottom:10px; word-break:break-word;">${esc(errMsg)}</div>
      <div id="auth-info" role="status" style="${infoMsg ? '' : 'display:none;'} background:rgba(104,193,129,0.14); border:1.5px solid var(--sage); border-radius:6px; padding:8px 10px; font-size:11.5px; margin-bottom:10px; word-break:break-word;">${esc(infoMsg)}</div>
      <form id="auth-form" novalidate>
        <div class="field">
          <label for="auth-email">Email Address</label>
          <input id="auth-email" type="email" autocomplete="email" placeholder="you@example.com" value="${esc(preservedEmail)}" required />
        </div>
        <div class="field">
          <label for="auth-password">Password${isSignup ? ' (min 6 characters)' : ''}</label>
          <input id="auth-password" type="password" autocomplete="${isSignup ? 'new-password' : 'current-password'}" placeholder="••••••" required />
        </div>
        <div class="modal-actions" style="justify-content:space-between; align-items:center; margin-top:12px;">
          <button type="button" class="btn btn-sm btn-ghost" id="auth-forgot" style="${isSignup ? 'visibility:hidden;' : ''}">Forgot Password?</button>
          <button type="submit" class="btn btn-primary" id="auth-submit">${isSignup ? 'Create Account' : 'Sign In'}</button>
        </div>
      </form>
    `);

    const emailEl = document.getElementById('auth-email');
    const passEl = document.getElementById('auth-password');
    const errEl = document.getElementById('auth-error');
    const infoEl = document.getElementById('auth-info');
    const submitBtn = document.getElementById('auth-submit');

    const showErr = (msg) => {
      if (infoEl) infoEl.style.display = 'none';
      if (errEl) { errEl.textContent = msg; errEl.style.display = 'block'; }
    };
    const showInfo = (msg) => {
      if (errEl) errEl.style.display = 'none';
      if (infoEl) { infoEl.textContent = msg; infoEl.style.display = 'block'; }
    };

    document.getElementById('auth-tab-signin')?.addEventListener('click', () => {
      mode = 'signin';
      renderAuthContent('', '', emailEl?.value || '');
    });
    document.getElementById('auth-tab-signup')?.addEventListener('click', () => {
      mode = 'signup';
      renderAuthContent('', '', emailEl?.value || '');
    });
    document.getElementById('auth-forgot')?.addEventListener('click', async () => {
      const email = emailEl?.value?.trim() || '';
      if (!email || !email.includes('@')) {
        return showErr('Enter your email address first to receive a password reset link.');
      }
      try {
        await firebaseCloud.resetPassword(email);
        showInfo(`Password reset email sent to ${email}. Check your inbox!`);
      } catch (err) {
        showErr(err.message || 'Could not send password reset email.');
      }
    });
    document.getElementById('auth-form')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const email = emailEl?.value?.trim() || '';
      const pass = passEl?.value || '';
      if (!email || !email.includes('@')) {
        return showErr('Please enter a valid email address.');
      }
      if (isSignup && pass.length < 6) {
        return showErr('Password must be at least 6 characters long.');
      }
      if (!pass) {
        return showErr('Please enter your password.');
      }
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = isSignup ? 'Creating...' : 'Signing in...';
      }
      try {
        if (isSignup) {
          await firebaseCloud.signUpWithEmail(email, pass);
          closeModal();
          toast('Account created! Syncing your save to the cloud...', 'sage');
        } else {
          await firebaseCloud.signInWithEmail(email, pass);
          closeModal();
          toast(`Signed in as ${email}!`, 'sage');
        }
        renderTopbar();
        if (state.ui.tab === 'settings') renderMain();
      } catch (err) {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = isSignup ? 'Create Account' : 'Sign In';
        }
        showErr(err.message || 'Sign-in failed. Please try again.');
      }
    });
    setTimeout(() => (emailEl?.value ? passEl : emailEl)?.focus(), 10);
  };

  renderAuthContent();
}

// Topbar & Settings Guide + Cloud Save buttons
document.addEventListener('click', async (e) => {
  if (e.target.closest('#btn-open-guide') || e.target.closest('#btn-open-guide-settings')) {
    openIntroScreen(false);
    return;
  }
  if (e.target.closest('#btn-open-auth') || e.target.closest('#btn-open-auth-settings')) {
    openAuthModal('signin');
    return;
  }
  if (e.target.closest('#fb-push')) {
    try {
      await firebaseCloud.pushSave(state);
      remoteUpdatePending = false;
      toast('Progress saved to the cloud!', 'sage', 'assets/ui/star-xp.png');
    } catch {
      toast('Cloud save failed — check Settings for details.', 'danger');
    }
    renderTopbar();
    if (state.ui.tab === 'settings') renderMain();
    return;
  }
  if (e.target.closest('#fb-pull')) {
    try {
      const r = await firebaseCloud.pullSave();
      if (!r.ok && r.empty) {
        toast('No cloud save found yet — click Save to Cloud first!');
      } else if (r.ok && r.state) {
        applyCloudState(r.state, r.updatedMs);
        toast('Loaded latest cloud save!', 'sage');
      }
    } catch {
      toast('Could not load cloud save — check Settings for details.', 'danger');
    }
    if (state.ui.tab === 'settings') renderMain();
    return;
  }
  if (e.target.closest('#fb-signout')) {
    await firebaseCloud.signOut();
    remoteUpdatePending = false;
    toast('Signed out of your cloud account.');
    renderTopbar();
    if (state.ui.tab === 'settings') renderMain();
    return;
  }
});

firebaseCloud.onSignedIn = async () => {
  try {
    const r = await firebaseCloud.pullSave();
    if (!r.ok && r.empty) {
      await firebaseCloud.pushSave(state);
      remoteUpdatePending = false;
      toast('Cloud save created for your account!', 'sage', 'assets/ui/star-xp.png');
      return;
    }
    if (r.ok && r.state) {
      const localCompleted = Number(state.statsLog?.totalCompleted) || 0;
      const localUpdatedMs = Number(state.updatedAtMs) || 0;
      const remoteMs = Number(r.updatedMs) || 0;
      if (localCompleted === 0 || remoteMs >= localUpdatedMs) {
        applyCloudState(r.state, remoteMs);
        toast('Loaded your cloud save!', 'sage');
      } else {
        openSyncConflictModal(r);
      }
    }
  } catch {
    // Error recorded and surfaced in Settings panel
  } finally {
    firebaseCloud.markInitialSyncDone();
    renderTopbar();
    if (state.ui.tab === 'settings') renderMain();
  }
};

firebaseCloud.onChange = () => {
  renderTopbar();
  if (state.ui.tab === 'settings') renderMain();
};

firebaseCloud.onRemoteSave = () => {
  remoteUpdatePending = true;
  toast('Newer cloud save available — click ☁ to load.', 'sage');
  renderTopbar();
  if (state.ui.tab === 'settings') renderMain();
};

// Keyboard Escape closes modal or intro guide
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    const intro = document.getElementById('intro-root');
    if (intro && !intro.classList.contains('hidden')) closeIntroScreen();
    else closeModal();
  }
});

// Boot!
renderAll();
checkAutoCron();
try {
  if (window.localStorage.getItem(INTRO_SEEN_KEY) !== '1') {
    openIntroScreen(true);
  }
} catch {
  openIntroScreen(true);
}
firebaseCloud.init().catch(() => {});
