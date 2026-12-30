// Pure DOM-free Habitica mechanics & formulas engine for Lofi's Summit.
// Safe to run in Node (`node --test`) and the browser.

import {
  DIFFICULTIES,
  CLASSES,
  GEAR_CATALOG,
  FOODS,
  EGGS,
  HATCHING_POTIONS,
  QUESTS,
  REGIONS,
  PARTY_COMPANIONS,
  HERO_ROSTER,
  CHECKIN_REWARDS,
  BOUNTY_POOL,
  ALTITUDE_MILESTONES,
  ACHIEVEMENTS,
  getGearById,
  getFoodById,
  getEggById,
  getPotionById,
  getQuestById,
  getPetMeta,
  petKey,
} from './data.js';

export const MAX_HP = 50;
export const MOUNT_THRESHOLD = 50;
export const DAILY_DROP_CAP_BASE = 5;

export function xpForNextLevel(level) {
  // Faithful to Habitica's smooth quadratic leveling curve (scaled cleanly for rewarding pacing)
  if (level < 1) return 100;
  return Math.round(((0.25 * level * level) + (10 * level) + 100) / 10) * 10;
}

export function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export function taskValueTier(value) {
  // Habitica task color spectrum: red (worse/higher reward) -> yellow (0) -> blue (better/habitual)
  if (value <= -10) return { id: 'deep-red', label: 'Critical', color: '#cf4848' };
  if (value <= -3)  return { id: 'red',      label: 'Overdue',  color: '#e06753' };
  if (value < -0.5) return { id: 'orange',   label: 'Slipping', color: '#e69448' };
  if (value <= 1)   return { id: 'yellow',   label: 'Neutral',  color: '#e6c24c' };
  if (value <= 5)   return { id: 'green',    label: 'Steady',   color: '#6ec47d' };
  if (value <= 10)  return { id: 'teal',     label: 'Strong',   color: '#4ebcb8' };
  return { id: 'blue', label: 'Mastered', color: '#5b9fe6' };
}

export function computeStats(state) {
  const lvl = state.hero.level;
  const basePerStat = Math.floor(Math.min(lvl, 100) / 2);
  const alloc = state.hero.stats || { str: 0, int: 0, con: 0, per: 0 };
  const buffs = state.hero.buffs || { str: 0, int: 0, con: 0, per: 0 };
  const gear = { str: 0, int: 0, con: 0, per: 0 };
  const classBonus = { str: 0, int: 0, con: 0, per: 0 };
  const klass = CLASSES[state.hero.klass] || CLASSES.adventurer;

  Object.values(state.hero.equipped || {}).forEach((gid) => {
    const item = getGearById(gid);
    if (!item) return;
    const bonusMult = (item.klass === state.hero.klass && state.hero.klass !== 'adventurer') ? 1.5 : 1;
    for (const k of ['str', 'int', 'con', 'per']) {
      gear[k] += Math.round((item.stats[k] || 0) * bonusMult);
    }
  });

  if (state.hero.klass !== 'adventurer') {
    classBonus[klass.primary] += Math.max(2, Math.floor(lvl * 0.2));
    classBonus[klass.secondary] += Math.max(1, Math.floor(lvl * 0.1));
  }

  // Equipped mount gives a gentle alpine pride bonus
  if (state.hero.equippedMount) {
    classBonus.str += 1;
    classBonus.con += 1;
  }

  const total = {};
  for (const k of ['str', 'int', 'con', 'per']) {
    total[k] = Math.max(0, basePerStat + (alloc[k] || 0) + gear[k] + classBonus[k] + (buffs[k] || 0));
  }

  const maxMp = Math.round(total.int * 2 + 30);
  return { base: basePerStat, alloc, gear, classBonus, buffs, total, maxMp };
}

export function createRng(seed = null) {
  if (seed === null || seed === undefined) return Math.random;
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

export function localDateKey(date = new Date(), dayStartHour = 0) {
  const d = new Date(date.getTime());
  if (dayStartHour > 0) d.setHours(d.getHours() - dayStartHour);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function isDailyDueOn(task, date = new Date(), dayStartHour = 0) {
  const d = new Date(date.getTime());
  if (dayStartHour > 0) d.setHours(d.getHours() - dayStartHour);
  const repeat = task.repeat || 'daily';
  if (repeat === 'daily') {
    const every = Math.max(1, task.everyX || 1);
    if (every === 1 || !task.startDate) return true;
    const start = new Date(task.startDate + 'T00:00:00');
    const diffDays = Math.floor((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - start) / 86400000);
    return diffDays >= 0 && diffDays % every === 0;
  }
  if (repeat === 'weekly') {
    const days = Array.isArray(task.days) && task.days.length ? task.days : [0, 1, 2, 3, 4, 5, 6];
    return days.includes(d.getDay());
  }
  if (repeat === 'monthly') {
    const dayOfMonth = Number(task.monthDay) || 1;
    return d.getDate() === dayOfMonth;
  }
  return true;
}

export function getHabiticaDelta(value) {
  // Faithful to Habitica: capped value in [-47.27, 21.27], delta = 0.9747^val
  const clamped = clamp(value || 0, -47.27, 21.27);
  return Math.pow(0.9747, clamped);
}

export function calcTaskPayout(task, statsTotal, rng = Math.random) {
  const diff = (DIFFICULTIES[task.difficulty] || DIFFICULTIES.easy).mult;
  const val = clamp(task.value || 0, -47.27, 21.27);
  const delta = getHabiticaDelta(val);

  // Critical hit: 3% base + INT/STR scaling
  const critChance = 0.03 + (statsTotal.str * 0.0025) + (statsTotal.int * 0.0015);
  const isCrit = rng() < Math.min(0.45, critChance);
  const critBonus = isCrit ? 1.5 + (4 * statsTotal.str) / (statsTotal.str + 200) : 1;

  // Habitica formulas adapted faithfully
  const perBonus = 1 + statsTotal.per * 0.02;
  const intBonus = 1 + statsTotal.int * 0.025;
  const streak = task.kind === 'daily' ? Math.max(0, task.streak || 0) : 0;
  const streakBonus = streak > 0 ? Math.max(1, Math.round(streak * 0.05)) : 0;

  // Keep payouts rewarding & readable (min 1g/2xp for trivial, strong scaling for red/hard)
  const rawXp = (6 * delta * diff * intBonus * critBonus) + (streak * 0.35);
  const rawGold = (3.5 * delta * diff * perBonus * critBonus) + streakBonus;
  const xp = Math.max(diff < 0.5 ? 2 : 4, Math.round(rawXp));
  const gold = Math.max(diff < 0.5 ? 1 : 2, Math.round(rawGold));
  const mp = task.kind === 'habit' ? 0.5 : 1.5;

  // Boss damage (Habitica: STR mult * crit * delta, scaled for lively solo/party pace)
  const strMult = 1 + statsTotal.str * 0.02;
  const bossDamage = Number((4.5 * delta * strMult * critBonus).toFixed(1));

  return { xp, gold, mp, delta, isCrit, critBonus, bossDamage };
}

export function calcNegativeDamage(task, statsTotal) {
  const diff = (DIFFICULTIES[task.difficulty] || DIFFICULTIES.easy).mult;
  const delta = getHabiticaDelta(task.value || 0);
  // Habitica CON defense cap
  const conFactor = clamp(1 - statsTotal.con / 250, 0.25, 1);
  const dmg = Math.max(0.5, Number((Math.abs(delta) * diff * conFactor * 1.4).toFixed(1)));
  return dmg;
}

export function uid(prefix = 't') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function createInitialState(todayStr = localDateKey()) {
  const state = {
    version: 1,
    createdAt: new Date().toISOString(),
    lastCronDate: todayStr,
    dayStartHour: 0,
      hero: {
      name: 'Lofi',
      leader: 'lofi',
      title: 'Pine Trail Explorer',
      level: 1,
      hp: MAX_HP,
      xp: 0,
      mp: 30,
      gold: 35,
      gems: 5,
      klass: 'adventurer',
      statPoints: 0,
      autoAllocate: false,
      stats: { str: 0, int: 0, con: 0, per: 0 },
      buffs: { str: 0, int: 0, con: 0, per: 0 },
      frostStreaks: false,
      stealthLeft: 0,
      inn: false,
      region: 'pine-camp',
      unlockedRegions: ['pine-camp'],
      ownedGear: ['sword-iron'],
      equipped: { weapon: 'sword-iron', head: null, body: null, charm: null },
      equippedPet: null,
      equippedMount: null,
    },
    inventory: {
      eggs: { 'pet-fawn': 1 },
      hpotion: { frost: 1 },
      food: { 'food-apple': 2, 'food-bread': 1 },
      scrolls: { 'quest-cairn': 1 },
      items: { 'potion-red': 1, 'item-gem-sapphire': 0, 'item-paper-map': 0 },
    },
    stable: {
      pets: {},   // key -> feed progress (0..50), 50 means grown into mount!
      mounts: {}, // key -> true
    },
    quest: {
      activeId: 'quest-cairn',
      bossHp: 120,
      bossMaxHp: 120,
      pendingDamage: 0,
      collected: 0,
      completedIds: [],
    },
    party: {
      enabled: true,
      members: PARTY_COMPANIONS.map((m) => ({ ...m })),
      log: [
        { ts: Date.now(), kind: 'system', text: 'Lofi pitched camp at Pine Camp. Complete tasks to deal damage to Cairnling!' },
      ],
    },
    dropsToday: 0,
    dropCap: DAILY_DROP_CAP_BASE,
    tasks: [
      // Habits
      { id: 'h1', kind: 'habit', title: 'Drink water', notes: 'Take a crisp sip whenever you notice thirst.', difficulty: 'trivial', up: true, down: false, value: 1.5, counterUp: 2, counterDown: 0, resetEvery: 'daily', tags: ['Health'] },
      { id: 'h2', kind: 'habit', title: 'Posture & stretch break', notes: 'Unroll shoulders for 30 seconds.', difficulty: 'easy', up: true, down: false, value: 0.5, counterUp: 1, counterDown: 0, resetEvery: 'daily', tags: ['Health', 'Work'] },
      { id: 'h3', kind: 'habit', title: 'Focused work vs distractions', notes: 'Click + for 15 min focused, - for drifting off.', difficulty: 'medium', up: true, down: true, value: 0, counterUp: 0, counterDown: 0, resetEvery: 'daily', tags: ['Work', 'Focus'] },
      { id: 'h4', kind: 'habit', title: 'Late-night doomscrolling', notes: 'Try to keep this low before bedtime.', difficulty: 'easy', up: false, down: true, value: -1, counterUp: 0, counterDown: 1, resetEvery: 'daily', tags: ['Mindfulness'] },

      // Dailies
      { id: 'd1', kind: 'daily', title: 'Morning walk or exercise', notes: 'Move for at least 15 minutes.', difficulty: 'medium', repeat: 'daily', everyX: 1, days: [0,1,2,3,4,5,6], monthDay: 1, completed: false, streak: 3, value: 3, tags: ['Health'], checklist: [{ id: 'dc1', text: 'Warm up 3 min', done: false }, { id: 'dc2', text: 'Move 15 min', done: false }] },
      { id: 'd2', kind: 'daily', title: 'Review top 3 priorities', notes: 'Pick what matters most on today\'s climb.', difficulty: 'easy', repeat: 'daily', everyX: 1, days: [0,1,2,3,4,5,6], monthDay: 1, completed: false, streak: 5, value: 5, tags: ['Work', 'Focus'], checklist: [] },
      { id: 'd3', kind: 'daily', title: 'Read or study 20 minutes', notes: 'Keep building momentum slowly every day.', difficulty: 'easy', repeat: 'weekly', everyX: 1, days: [1,2,3,4,5,6,0], monthDay: 1, completed: false, streak: 1, value: 1, tags: ['Study'], checklist: [] },
      { id: 'd4', kind: 'daily', title: '10-minute cabin tidy-up', notes: 'Clear the desk and reset tomorrow\'s trail.', difficulty: 'easy', repeat: 'daily', everyX: 1, days: [0,1,2,3,4,5,6], monthDay: 1, completed: false, streak: 0, value: -1.5, tags: ['Chores'], checklist: [] },

      // To-Dos
      { id: 't1', kind: 'todo', title: 'Organize notes for this week', notes: 'Clear out old sticky tabs and summarize next steps.', difficulty: 'medium', dueDate: todayStr, completed: false, value: -1, createdAt: todayStr, tags: ['Work'], checklist: [{ id: 'tc1', text: 'Sort desk notes', done: false }, { id: 'tc2', text: 'Pick top goal', done: false }] },
      { id: 't2', kind: 'todo', title: 'Hatch your starter Bramble Egg!', notes: 'Visit Stable → click Hatch with Frost Potion.', difficulty: 'easy', dueDate: '', completed: false, value: 0, createdAt: todayStr, tags: ['Mindfulness'], checklist: [] },
      { id: 't3', kind: 'todo', title: 'Plan a relaxing weekend break', notes: 'Pick one fun activity off screens.', difficulty: 'easy', dueDate: '', completed: false, value: -3.5, createdAt: todayStr, tags: ['Health'], checklist: [] },

      // Rewards
      { id: 'r1', kind: 'reward', title: 'Warm tea or specialty coffee', notes: 'Enjoy slowly with zero guilt.', cost: 15, tags: ['Wellness'] },
      { id: 'r2', kind: 'reward', title: '30 min cozy game / show break', notes: 'Earned from steady trail progress.', cost: 25, tags: ['Wellness'] },
      { id: 'r3', kind: 'reward', title: 'Guilt-free treat or snack', notes: 'Pick something delicious today.', cost: 35, tags: ['Health'] },
    ],
    tags: ['Health', 'Work', 'Focus', 'Study', 'Mindfulness', 'Chores', 'Wellness'],
    joinedChallenges: [],
    achievements: {},
    statsLog: {
      totalCompleted: 0,
      totalGoldEarned: 35,
      totalXpEarned: 0,
      totalCrits: 0,
      totalBossDefeated: 0,
      totalDamageDealt: 0,
      perfectDays: 0,
      history: [], // [{ date, completed, due, xp, gold }]
    },
    settings: {
      theme: 'night', // 'night' | 'day'
      sound: true,
      volume: 0.45,
      animations: true,
    },
    ui: {
      tab: 'tasks',
    },
  };
  return state;
}

function pushLog(state, kind, text) {
  state.party.log.unshift({ ts: Date.now(), kind, text });
  if (state.party.log.length > 60) state.party.log.length = 60;
}

function applyLevelUp(state, events) {
  let levelsGained = 0;
  while (state.hero.xp >= xpForNextLevel(state.hero.level)) {
    state.hero.xp -= xpForNextLevel(state.hero.level);
    state.hero.level += 1;
    levelsGained += 1;
    state.hero.hp = MAX_HP;
    state.hero.statPoints += 1;
    if (state.hero.autoAllocate) {
      const k = (CLASSES[state.hero.klass] || CLASSES.adventurer).primary;
      state.hero.stats[k] = (state.hero.stats[k] || 0) + 1;
      state.hero.statPoints -= 1;
    }
    const { maxMp } = computeStats(state);
    state.hero.mp = maxMp;
    pushLog(state, 'level', `Lofi reached Level ${state.hero.level}! Full HP & MP restored.`);
    events.push({ type: 'levelUp', level: state.hero.level });
  }
  return levelsGained;
}

function applyFaint(state, events) {
  if (state.hero.hp > 0) return false;
  state.hero.level = Math.max(1, state.hero.level - 1);
  state.hero.gold = 0;
  state.hero.xp = 0;
  state.hero.hp = MAX_HP;
  // Lose one random piece of owned gear (except if none)
  let lostGear = null;
  if (state.hero.ownedGear.length > 0) {
    const idx = Math.floor(Math.random() * state.hero.ownedGear.length);
    lostGear = state.hero.ownedGear.splice(idx, 1)[0];
    for (const slot of Object.keys(state.hero.equipped)) {
      if (state.hero.equipped[slot] === lostGear) state.hero.equipped[slot] = null;
    }
  }
  const gName = lostGear ? (getGearById(lostGear)?.name || lostGear) : null;
  pushLog(state, 'faint', `Lofi fainted in the blizzard! Returned to Level ${state.hero.level}, gold lost${gName ? `, dropped ${gName}` : ''}.`);
  events.push({ type: 'faint', level: state.hero.level, lostGear: gName });
  return true;
}

function maybeDropItem(state, statsTotal, events, rng = Math.random) {
  const cap = state.dropCap + Math.floor(statsTotal.per / 20);
  if (state.dropsToday >= cap) return null;

  // Collection quest item chance
  const q = state.quest.activeId ? getQuestById(state.quest.activeId) : null;
  if (q && q.type === 'collection' && rng() < 0.45 + statsTotal.per * 0.005) {
    state.dropsToday += 1;
    state.quest.collected += 1;
    state.inventory.items[q.collectItem] = (state.inventory.items[q.collectItem] || 0) + 1;
    const ev = { type: 'drop', kind: 'quest', id: q.collectItem, name: q.collectName.replace(/s$/, '') };
    events.push(ev);
    checkQuestComplete(state, events);
    return ev;
  }

  const dropChance = clamp(0.24 + statsTotal.per * 0.006, 0.2, 0.72);
  if (rng() > dropChance) return null;

  state.dropsToday += 1;
  const roll = rng();
  let ev = null;
  if (roll < 0.48) {
    const f = FOODS[Math.floor(rng() * Math.min(5, FOODS.length))];
    state.inventory.food[f.id] = (state.inventory.food[f.id] || 0) + 1;
    ev = { type: 'drop', kind: 'food', id: f.id, name: f.name, icon: f.icon };
  } else if (roll < 0.78) {
    const p = HATCHING_POTIONS[Math.floor(rng() * 4)];
    state.inventory.hpotion[p.id] = (state.inventory.hpotion[p.id] || 0) + 1;
    ev = { type: 'drop', kind: 'hpotion', id: p.id, name: p.name, icon: p.icon };
  } else {
    const e = EGGS[Math.floor(rng() * EGGS.length)];
    state.inventory.eggs[e.id] = (state.inventory.eggs[e.id] || 0) + 1;
    ev = { type: 'drop', kind: 'egg', id: e.id, name: e.name, icon: e.icon };
  }
  events.push(ev);
  return ev;
}

export function checkQuestComplete(state, events = []) {
  const q = state.quest.activeId ? getQuestById(state.quest.activeId) : null;
  if (!q) return false;
  const done = q.type === 'boss' ? state.quest.bossHp <= 0 : state.quest.collected >= q.collectTarget;
  if (!done) return false;

  state.hero.gold += q.rewards.gold;
  state.hero.xp += q.rewards.xp;
  state.hero.gems += q.rewards.gems;
  state.statsLog.totalGoldEarned += q.rewards.gold;
  state.statsLog.totalXpEarned += q.rewards.xp;
  state.statsLog.totalBossDefeated += 1;
  if (q.rewards.egg) {
    state.inventory.eggs[q.rewards.egg] = (state.inventory.eggs[q.rewards.egg] || 0) + 1;
  }
  if (q.rewards.hpotion) {
    state.inventory.hpotion[q.rewards.hpotion] = (state.inventory.hpotion[q.rewards.hpotion] || 0) + 1;
  }
  if (!state.quest.completedIds.includes(q.id)) state.quest.completedIds.push(q.id);

  pushLog(state, 'quest', `Victory! Completed "${q.name}" — earned ${q.rewards.gold}g, ${q.rewards.xp} XP, ${q.rewards.gems} Gem(s)!`);
  events.push({ type: 'questComplete', quest: q });

  state.quest.activeId = null;
  state.quest.bossHp = 0;
  state.quest.pendingDamage = 0;
  state.quest.collected = 0;
  applyLevelUp(state, events);
  evaluateAchievements(state, events);
  return true;
}

export function evaluateAchievements(state, events = []) {
  const unlocked = state.achievements || (state.achievements = {});
  const maxStreak = state.tasks
    .filter((t) => t.kind === 'daily')
    .reduce((m, t) => Math.max(m, t.streak || 0), 0);
  const checks = {
    'first-task':    state.statsLog.totalCompleted >= 1,
    'streak-7':      maxStreak >= 7,
    'perfect-day':   state.statsLog.perfectDays >= 1,
    'first-hatch':   Object.keys(state.stable.pets).length >= 1,
    'pet-collector': Object.keys(state.stable.pets).length >= 5,
    'first-mount':   Object.keys(state.stable.mounts).length >= 1,
    'boss-slayer':   state.statsLog.totalBossDefeated >= 1,
    'gearsmith':     state.hero.ownedGear.length >= 4,
    'level-10':      state.hero.level >= 10,
    'tasks-25':      state.statsLog.totalCompleted >= 25,
  };
  for (const a of ACHIEVEMENTS) {
    if (!unlocked[a.id] && checks[a.id]) {
      unlocked[a.id] = new Date().toISOString();
      state.hero.gems += a.gems;
      events.push({ type: 'achievement', achievement: a });
      pushLog(state, 'achievement', `Achievement Unlocked: ${a.name} (+${a.gems} ${a.gems === 1 ? 'Gem' : 'Gems'})!`);
    }
  }
}

export function scoreTask(state, taskId, direction = 'up', rng = Math.random) {
  const task = state.tasks.find((t) => t.id === taskId);
  if (!task) return { ok: false, events: [] };
  const events = [];
  const { total, maxMp } = computeStats(state);

  if (direction === 'up') {
    const payout = calcTaskPayout(task, total, rng);

    // Update task state
    if (task.kind === 'habit') {
      task.counterUp = (task.counterUp || 0) + 1;
      task.value = clamp((task.value || 0) + payout.delta, -47.27, 21.27);
    } else if (task.kind === 'daily') {
      if (task.completed) return { ok: false, events: [] };
      task.completed = true;
      task.streak = (task.streak || 0) + 1;
      task.value = clamp((task.value || 0) + payout.delta, -47.27, 21.27);
    } else if (task.kind === 'todo') {
      if (task.completed) return { ok: false, events: [] };
      task.completed = true;
      task.completedAt = new Date().toISOString();
      task.value = clamp((task.value || 0) + payout.delta, -47.27, 21.27);
    }

    ensureRetentionState(state);
    // Combo Momentum multiplier (up to +50% at 5+ consecutive completions!)
    state.momentum.combo = Math.min(10, (state.momentum.combo || 0) + 1);
    const comboMult = 1 + Math.min(0.5, (state.momentum.combo - 1) * 0.1);
    const bonusXp = Math.round(payout.xp * comboMult);
    const bonusGold = Math.round(payout.gold * comboMult);
    state.momentum.gauge = Math.min(100, (state.momentum.gauge || 0) + (task.kind === 'habit' ? 12 : 22));

    // Apply rewards
    state.hero.xp += bonusXp;
    state.hero.gold += bonusGold;
    state.hero.mp = Math.min(maxMp, Number((state.hero.mp + payout.mp).toFixed(2)));
    state.statsLog.totalCompleted += 1;
    state.statsLog.totalGoldEarned += bonusGold;
    state.statsLog.totalXpEarned += bonusXp;
    if (payout.isCrit) state.statsLog.totalCrits += 1;

    // Immediate lively boss damage + pending damage summary
    const q = state.quest.activeId ? getQuestById(state.quest.activeId) : null;
    let hitBoss = 0;
    if (q && q.type === 'boss') {
      hitBoss = Number((payout.bossDamage * comboMult).toFixed(1));
      state.quest.bossHp = Math.max(0, Number((state.quest.bossHp - hitBoss).toFixed(1)));
      state.statsLog.totalDamageDealt = Number(((state.statsLog.totalDamageDealt || 0) + hitBoss).toFixed(1));
    }

    const metersGain = task.kind === 'habit' ? 20 : task.kind === 'daily' ? 45 : 55;
    addAltitude(state, metersGain, events);
    bumpBounty(state, task.kind, 1, events);

    events.push({
      type: 'taskUp',
      taskId: task.id,
      title: task.title,
      xp: bonusXp,
      gold: bonusGold,
      mp: payout.mp,
      isCrit: payout.isCrit,
      bossDamage: hitBoss,
      combo: state.momentum.combo,
      meters: metersGain,
    });

    maybeDropItem(state, total, events, rng);
    checkQuestComplete(state, events);
    applyLevelUp(state, events);
    evaluateAchievements(state, events);
    return { ok: true, payout: { ...payout, xp: bonusXp, gold: bonusGold, bossDamage: hitBoss }, events };
  }

  // Down (negative habit OR undo Daily/To-Do)
  if (task.kind === 'habit') {
    const dmg = calcNegativeDamage(task, total);
    task.counterDown = (task.counterDown || 0) + 1;
    task.value = clamp((task.value || 0) - getHabiticaDelta(task.value || 0), -47.27, 21.27);
    if (!state.hero.inn) {
      state.hero.hp = Math.max(0, Number((state.hero.hp - dmg).toFixed(1)));
    }
    events.push({ type: 'taskDown', taskId: task.id, title: task.title, hpLost: state.hero.inn ? 0 : dmg });
    if (!state.hero.inn) applyFaint(state, events);
    return { ok: true, dmg, events };
  }

  // Undo completed Daily / To-Do
  if ((task.kind === 'daily' || task.kind === 'todo') && task.completed) {
    task.completed = false;
    if (task.kind === 'daily') task.streak = Math.max(0, (task.streak || 0) - 1);
    const refund = calcTaskPayout(task, total, () => 1);
    state.hero.xp = Math.max(0, state.hero.xp - Math.round(refund.xp * 0.8));
    state.hero.gold = Math.max(0, state.hero.gold - Math.round(refund.gold * 0.8));
    events.push({ type: 'taskUndo', taskId: task.id, title: task.title });
    return { ok: true, events };
  }

  return { ok: false, events: [] };
}

export function toggleChecklistItem(state, taskId, itemId) {
  const task = state.tasks.find((t) => t.id === taskId);
  if (!task || !Array.isArray(task.checklist)) return { ok: false, events: [] };
  const item = task.checklist.find((c) => c.id === itemId);
  if (!item) return { ok: false, events: [] };
  item.done = !item.done;
  const { maxMp } = computeStats(state);
  const events = [];
  if (item.done) {
    state.hero.mp = Math.min(maxMp, Number((state.hero.mp + 1).toFixed(2)));
    state.hero.xp += 2;
    events.push({ type: 'checklistDone', taskId, itemId, mp: 1, xp: 2 });
    applyLevelUp(state, events);
  }
  return { ok: true, item, events };
}

export function buyReward(state, rewardId) {
  const r = state.tasks.find((t) => t.id === rewardId && t.kind === 'reward');
  if (!r) return { ok: false, error: 'Reward not found.' };
  const cost = Math.max(0, Number(r.cost) || 0);
  if (state.hero.gold < cost) return { ok: false, error: `Need ${cost} Gold.` };
  state.hero.gold -= cost;
  return { ok: true, events: [{ type: 'buyReward', title: r.title, cost }] };
}

export function buyHealthPotion(state) {
  const cost = 25;
  if (state.hero.gold < cost) return { ok: false, error: `Need ${cost} Gold.` };
  if (state.hero.hp >= MAX_HP) return { ok: false, error: 'HP is already full!' };
  state.hero.gold -= cost;
  const healed = Math.min(15, MAX_HP - state.hero.hp);
  state.hero.hp = Number((state.hero.hp + healed).toFixed(1));
  return { ok: true, events: [{ type: 'heal', amount: healed }] };
}

export function buyArmoire(state, rng = Math.random) {
  const cost = 100;
  if (state.hero.gold < cost) return { ok: false, error: `Need ${cost} Gold for the Supply Crate.` };
  state.hero.gold -= cost;
  const events = [];
  // Unowned gear first (40% chance)
  const unowned = GEAR_CATALOG.filter((g) => !state.hero.ownedGear.includes(g.id));
  const roll = rng();
  if (unowned.length > 0 && roll < 0.4) {
    const g = unowned[Math.floor(rng() * unowned.length)];
    state.hero.ownedGear.push(g.id);
    events.push({ type: 'armoire', prize: g.name, icon: g.icon, kind: 'gear' });
    evaluateAchievements(state, events);
  } else if (roll < 0.7) {
    const f = FOODS[Math.floor(rng() * FOODS.length)];
    state.inventory.food[f.id] = (state.inventory.food[f.id] || 0) + 2;
    events.push({ type: 'armoire', prize: `2× ${f.name}`, icon: f.icon, kind: 'food' });
  } else {
    const xpGain = 35 + Math.floor(rng() * 40);
    state.hero.xp += xpGain;
    events.push({ type: 'armoire', prize: `${xpGain} XP`, icon: 'assets/ui/star-xp.png', kind: 'xp' });
    applyLevelUp(state, events);
  }
  return { ok: true, events };
}

export function buyGear(state, gearId) {
  const g = getGearById(gearId);
  if (!g) return { ok: false, error: 'Gear not found.' };
  if (state.hero.ownedGear.includes(gearId)) return { ok: false, error: 'Already owned.' };
  if (state.hero.gold < g.cost) return { ok: false, error: `Need ${g.cost} Gold.` };
  state.hero.gold -= g.cost;
  state.hero.ownedGear.push(g.id);
  state.hero.equipped[g.slot] = g.id;
  const events = [{ type: 'buyGear', gear: g }];
  evaluateAchievements(state, events);
  return { ok: true, events };
}

export function equipGear(state, gearId) {
  const g = getGearById(gearId);
  if (!g || !state.hero.ownedGear.includes(gearId)) return { ok: false };
  state.hero.equipped[g.slot] = state.hero.equipped[g.slot] === gearId ? null : gearId;
  return { ok: true };
}

export function hatchPet(state, eggId, potionId) {
  if ((state.inventory.eggs[eggId] || 0) < 1) return { ok: false, error: 'No egg available.' };
  if ((state.inventory.hpotion[potionId] || 0) < 1) return { ok: false, error: 'No hatching potion available.' };
  const key = petKey(eggId, potionId);
  if (state.stable.pets[key] !== undefined) return { ok: false, error: 'You already have that pet!' };

  state.inventory.eggs[eggId] -= 1;
  state.inventory.hpotion[potionId] -= 1;
  state.stable.pets[key] = 5; // starts happy at 5/50
  if (!state.hero.equippedPet) state.hero.equippedPet = key;
  const meta = getPetMeta(key);
  const events = [{ type: 'hatch', pet: meta }];
  bumpBounty(state, 'feed', 1, events);
  pushLog(state, 'pet', `Hatched a brand-new ${meta.name}!`);
  evaluateAchievements(state, events);
  return { ok: true, pet: meta, events };
}

export function feedPet(state, key, foodId) {
  const progress = state.stable.pets[key];
  if (progress === undefined) return { ok: false, error: 'Pet not in stable.' };
  if (state.stable.mounts[key]) return { ok: false, error: 'Already raised into a Mount!' };
  if ((state.inventory.food[foodId] || 0) < 1) return { ok: false, error: 'No food left.' };

  const meta = getPetMeta(key);
  const isFav = foodId === meta.favFood;
  const gain = isFav ? 10 : 4; // 5 fav foods from 5 -> 50 Mount!
  state.inventory.food[foodId] -= 1;
  const next = Math.min(MOUNT_THRESHOLD, progress + gain);
  state.stable.pets[key] = next;
  const events = [{ type: 'feedPet', pet: meta, gain, isFav, progress: next }];
  bumpBounty(state, 'feed', 1, events);
  if (next >= MOUNT_THRESHOLD) {
    state.stable.mounts[key] = true;
    state.hero.equippedMount = key;
    events.push({ type: 'mountRaised', pet: meta });
    pushLog(state, 'mount', `${meta.name} grew strong enough to carry Lofi as a Mount!`);
    evaluateAchievements(state, events);
  }
  return { ok: true, progress: next, isFav, raised: next >= MOUNT_THRESHOLD, events };
}

export function allocateStat(state, stat) {
  if (!['str', 'int', 'con', 'per'].includes(stat)) return { ok: false };
  if (state.hero.statPoints <= 0) return { ok: false, error: 'No unallocated stat points.' };
  state.hero.statPoints -= 1;
  state.hero.stats[stat] = (state.hero.stats[stat] || 0) + 1;
  return { ok: true };
}

export function chooseClass(state, klassId, force = false) {
  if (!CLASSES[klassId]) return { ok: false, error: 'Unknown class.' };
  if (!force && state.hero.level < 10) return { ok: false, error: 'Reach Level 10 to pick a class (or use Sandbox unlock in Settings).' };
  state.hero.klass = klassId;
  pushLog(state, 'class', `Lofi became a ${CLASSES[klassId].name}!`);
  return { ok: true };
}

export function castSkill(state, skillId, rng = Math.random) {
  const klass = CLASSES[state.hero.klass] || CLASSES.adventurer;
  const skill = klass.skills.find((s) => s.id === skillId);
  if (!skill) return { ok: false, error: 'Skill not available for your class.' };
  if (state.hero.mp < skill.mp) return { ok: false, error: `Need ${skill.mp} MP.` };

  state.hero.mp = Number((state.hero.mp - skill.mp).toFixed(1));
  const { total, maxMp } = computeStats(state);
  const events = [];
  const q = state.quest.activeId ? getQuestById(state.quest.activeId) : null;
  let message = `${skill.name} cast!`;

  switch (skillId) {
    case 'snowball-toss': {
      const dmg = Number((12 + total.str * 1.4).toFixed(1));
      if (q && q.type === 'boss') {
        state.quest.bossHp = Math.max(0, Number((state.quest.bossHp - dmg).toFixed(1)));
        message = `Snowball Toss hit ${q.bossName} for ${dmg} dmg!`;
      } else {
        state.hero.xp += 12;
        message = 'Snowball Toss splashed a pine tree (+12 XP)!';
      }
      events.push({ type: 'skill', skillId, dmg, message });
      break;
    }
    case 'brutal-smash': {
      const dmg = Number(((55 * Math.max(10, total.str)) / (Math.max(10, total.str) + 70) + 10).toFixed(1));
      if (q && q.type === 'boss') state.quest.bossHp = Math.max(0, Number((state.quest.bossHp - dmg).toFixed(1)));
      message = `Brutal Smash dealt ${dmg} dmg!`;
      events.push({ type: 'skill', skillId, dmg, message });
      break;
    }
    case 'defensive-stance':
      state.hero.buffs.con += Math.max(4, Math.round(total.con * 0.35));
      message = `CON boosted! Damage reduced until next Cron.`;
      events.push({ type: 'skill', skillId, message });
      break;
    case 'valorous-presence':
      state.hero.buffs.str += Math.max(4, Math.round(total.str * 0.25));
      message = `Party STR rallied for today!`;
      events.push({ type: 'skill', skillId, message });
      break;
    case 'intimidating-gaze':
      state.hero.buffs.con += Math.max(4, Math.round(total.con * 0.25));
      message = `Party CON fortified!`;
      events.push({ type: 'skill', skillId, message });
      break;
    case 'burst-of-flames': {
      const dmg = Number((14 + total.int * 1.1).toFixed(1));
      const xp = Math.round(12 + total.int * 0.7);
      if (q && q.type === 'boss') state.quest.bossHp = Math.max(0, Number((state.quest.bossHp - dmg).toFixed(1)));
      state.hero.xp += xp;
      message = `Hearth Burst: ${dmg} boss dmg + ${xp} XP!`;
      events.push({ type: 'skill', skillId, dmg, xp, message });
      break;
    }
    case 'ethereal-surge': {
      const gain = Math.round(10 + total.int * 0.5);
      state.hero.mp = Math.min(maxMp, state.hero.mp + gain);
      message = `Aurora Surge restored ${gain} MP!`;
      events.push({ type: 'skill', skillId, message });
      break;
    }
    case 'earthquake':
      state.hero.buffs.int += Math.max(5, Math.round(total.int * 0.3));
      message = `Avalanche boosted party INT!`;
      events.push({ type: 'skill', skillId, message });
      break;
    case 'chilling-frost':
      state.hero.frostStreaks = true;
      message = `Chilling Frost froze all Daily streaks through next Cron!`;
      events.push({ type: 'skill', skillId, message });
      break;
    case 'healing-light': {
      const heal = Number((12 + (total.con + total.int) * 0.3).toFixed(1));
      state.hero.hp = Math.min(MAX_HP, Number((state.hero.hp + heal).toFixed(1)));
      message = `Healing Light restored ${heal} HP!`;
      events.push({ type: 'skill', skillId, heal, message });
      break;
    }
    case 'searing-brightness': {
      state.tasks.forEach((t) => { if (t.kind !== 'reward') t.value = clamp((t.value || 0) + 1.2, -47.27, 21.27); });
      message = `Dawn Brightness shifted every task toward blue!`;
      events.push({ type: 'skill', skillId, message });
      break;
    }
    case 'protective-aura':
      state.hero.buffs.con += Math.max(5, Math.round(total.con * 0.4));
      message = `Protective Aura shielded the party!`;
      events.push({ type: 'skill', skillId, message });
      break;
    case 'blessing': {
      const heal = Number((16 + (total.con + total.int) * 0.35).toFixed(1));
      state.hero.hp = Math.min(MAX_HP, Number((state.hero.hp + heal).toFixed(1)));
      message = `Alpine Blessing healed Lofi (+${heal} HP) & party!`;
      events.push({ type: 'skill', skillId, heal, message });
      break;
    }
    case 'pickpocket': {
      const gold = Math.round(10 + total.per * 0.8 + rng() * 6);
      state.hero.gold += gold;
      state.statsLog.totalGoldEarned += gold;
      message = `Treasure Sniff uncovered ${gold} Gold!`;
      events.push({ type: 'skill', skillId, gold, message });
      break;
    }
    case 'backstab': {
      const dmg = Number((16 + total.per * 0.9 + total.str * 0.5).toFixed(1));
      const gold = Math.round(6 + total.per * 0.5);
      if (q && q.type === 'boss') state.quest.bossHp = Math.max(0, Number((state.quest.bossHp - dmg).toFixed(1)));
      state.hero.gold += gold;
      message = `Crag Ambush: ${dmg} dmg + ${gold} Gold!`;
      events.push({ type: 'skill', skillId, dmg, gold, message });
      break;
    }
    case 'tools-of-trade':
      state.hero.buffs.per += Math.max(5, Math.round(total.per * 0.35));
      message = `Trailcraft boosted party PER!`;
      events.push({ type: 'skill', skillId, message });
      break;
    case 'stealth':
      state.hero.stealthLeft = Math.max(state.hero.stealthLeft, Math.max(2, Math.round(2 + total.per * 0.08)));
      message = `Snow Veil hides you from ${state.hero.stealthLeft} missed Dailies!`;
      events.push({ type: 'skill', skillId, message });
      break;
  }

  ensureRetentionState(state);
  state.momentum.combo = Math.min(10, (state.momentum.combo || 0) + 1);
  state.momentum.gauge = Math.min(100, (state.momentum.gauge || 0) + 10);
  bumpBounty(state, 'skill', 1, events);
  pushLog(state, 'skill', message);
  checkQuestComplete(state, events);
  applyLevelUp(state, events);
  return { ok: true, message, events };
}

export function startQuest(state, questId) {
  const q = getQuestById(questId);
  if (!q) return { ok: false, error: 'Quest not found.' };
  if (state.quest.activeId) return { ok: false, error: 'Finish or cancel your active quest first.' };
  if ((state.inventory.scrolls[questId] || 0) < 1) {
    if (q.currency === 'gems') {
      if (state.hero.gems < q.cost) return { ok: false, error: `Need ${q.cost} Gems.` };
      state.hero.gems -= q.cost;
    } else {
      if (state.hero.gold < q.cost) return { ok: false, error: `Need ${q.cost} Gold.` };
      state.hero.gold -= q.cost;
    }
  } else {
    state.inventory.scrolls[questId] -= 1;
  }
  state.quest.activeId = q.id;
  state.quest.bossHp = q.bossHp || 0;
  state.quest.bossMaxHp = q.bossHp || 0;
  state.quest.collected = 0;
  state.quest.pendingDamage = 0;
  pushLog(state, 'quest', `Quest Started: "${q.name}"!`);
  return { ok: true, quest: q };
}

export function runCron(state, targetDateStr = null, rng = Math.random) {
  const prevDate = state.lastCronDate || localDateKey();
  const nextDate = targetDateStr || prevDate;
  const cronDateObj = new Date(nextDate + 'T12:00:00');
  const { total, maxMp } = computeStats(state);
  const events = [];

  const dailies = state.tasks.filter((t) => t.kind === 'daily');
  const dueDailies = dailies.filter((t) => isDailyDueOn(t, cronDateObj, state.dayStartHour || 0));

  let missedCount = 0;
  let completedCount = 0;
  let checklistRatioSum = 0;
  let hpDamage = 0;
  let stealthUsed = 0;
  const missedNames = [];

  for (const d of dueDailies) {
    if (d.completed) {
      completedCount += 1;
      checklistRatioSum += 1;
    } else {
      // Partial checklist credit toward MP regen (real Habitica rule!)
      if (Array.isArray(d.checklist) && d.checklist.length > 0) {
        const ticked = d.checklist.filter((c) => c.done).length;
        checklistRatioSum += ticked / d.checklist.length;
      }
      missedCount += 1;
      missedNames.push(d.title);

      if (!state.hero.inn) {
        if (state.hero.stealthLeft > 0) {
          state.hero.stealthLeft -= 1;
          stealthUsed += 1;
        } else {
          const dmg = calcNegativeDamage(d, total);
          hpDamage += dmg;
          d.value = clamp((d.value || 0) - getHabiticaDelta(d.value || 0), -47.27, 21.27);
          if (!state.hero.frostStreaks) d.streak = 0;
        }
      }
    }
  }

  // Party companion assistance during Cron!
  let partyBossDmg = 0;
  let partyHeal = 0;
  const q = state.quest.activeId ? getQuestById(state.quest.activeId) : null;
  let bossCounterDmg = 0;
  if (state.party.enabled) {
    for (const m of state.party.members) {
      if (!m.enabled) continue;
      if (q && q.type === 'boss') {
        partyBossDmg += m.baseDmg * (0.8 + rng() * 0.45);
      }
      if (m.klass === 'Healer' && state.hero.hp < MAX_HP) {
        partyHeal += 4;
      }
    }
  }
  partyBossDmg = Number(partyBossDmg.toFixed(1));
  if (q && q.type === 'boss' && partyBossDmg > 0) {
    state.quest.bossHp = Math.max(0, Number((state.quest.bossHp - partyBossDmg).toFixed(1)));
  }

  // Boss counterattack for missed dailies
  if (q && q.type === 'boss' && missedCount > 0 && !state.hero.inn) {
    bossCounterDmg = Number((missedCount * q.bossStr * clamp(1 - total.con / 260, 0.35, 1)).toFixed(1));
  }

  const totalHpLost = Number((hpDamage + bossCounterDmg).toFixed(1));
  if (!state.hero.inn && totalHpLost > 0) {
    state.hero.hp = Math.max(0, Number((state.hero.hp - totalHpLost).toFixed(1)));
  }
  if (partyHeal > 0) {
    state.hero.hp = Math.min(MAX_HP, Number((state.hero.hp + partyHeal).toFixed(1)));
  }

  // Perfect day buff & MP regen
  const perfectDay = dueDailies.length > 0 && missedCount === 0;
  const completionPct = dueDailies.length > 0 ? checklistRatioSum / dueDailies.length : 1;
  const perfectMana = Math.max(10, Math.round(maxMp * 0.1));
  const manaRegen = Math.round(perfectMana * completionPct);
  state.hero.mp = Math.min(maxMp, Number((state.hero.mp + manaRegen).toFixed(1)));

  // Expire temporary buffs, apply Perfect Day buff for the new day
  state.hero.buffs = perfectDay ? { str: 2, int: 2, con: 2, per: 2 } : { str: 0, int: 0, con: 0, per: 0 };
  if (perfectDay) state.statsLog.perfectDays += 1;
  state.hero.frostStreaks = false;

  // Single-direction Habits decay halfway toward 0 (Habitica Cron rule!)
  for (const h of state.tasks.filter((t) => t.kind === 'habit')) {
    if ((h.up && !h.down) || (!h.up && h.down)) {
      h.value = Number(((h.value || 0) * 0.5).toFixed(2));
    }
  }

  // Unfinished To-Dos age slightly redder
  for (const td of state.tasks.filter((t) => t.kind === 'todo' && !t.completed)) {
    td.value = clamp(Number(((td.value || 0) - 0.5).toFixed(2)), -47.27, 21.27);
  }

  // Reset Dailies & checklist checkboxes
  for (const d of dailies) {
    d.completed = false;
    if (Array.isArray(d.checklist)) d.checklist.forEach((c) => { c.done = false; });
  }

  // Reset daily drops & refresh daily rotating bounties
  state.dropsToday = 0;
  ensureRetentionState(state);
  state.momentum.combo = 0;
  state.bounties = rollDailyBounties();

  // Record analytics snapshot
  state.statsLog.history.push({
    date: prevDate,
    completed: completedCount,
    due: dueDailies.length,
    perfect: perfectDay,
    hpLost: state.hero.inn ? 0 : totalHpLost,
  });
  if (state.statsLog.history.length > 30) state.statsLog.history.shift();

  // Advance cron date
  state.lastCronDate = nextDate;

  const fainted = (!state.hero.inn) ? applyFaint(state, events) : false;
  checkQuestComplete(state, events);
  evaluateAchievements(state, events);

  const summary = {
    date: nextDate,
    inn: state.hero.inn,
    dueCount: dueDailies.length,
    completedCount,
    missedCount,
    missedNames,
    stealthUsed,
    hpDamage: state.hero.inn ? 0 : Number(hpDamage.toFixed(1)),
    bossCounterDmg: state.hero.inn ? 0 : bossCounterDmg,
    totalHpLost: state.hero.inn ? 0 : totalHpLost,
    partyBossDmg,
    partyHeal,
    manaRegen,
    perfectDay,
    fainted,
    events,
  };
  pushLog(
    state,
    'cron',
    `New day dawn (${nextDate}): ${completedCount}/${dueDailies.length} Dailies done${perfectDay ? ' — PERFECT DAY (+2 all stats)!' : ''}${summary.totalHpLost > 0 ? `, -${summary.totalHpLost} HP` : ''}${partyBossDmg > 0 ? `, party hit boss for ${partyBossDmg}` : ''}.`
  );
  return summary;
}

export function advanceDateKey(dateStr, days = 1) {
  const d = new Date(dateStr + 'T12:00:00');
  d.setDate(d.getDate() + days);
  return localDateKey(d, 0);
}

export function joinChallenge(state, challenge) {
  if (state.joinedChallenges.includes(challenge.id)) return { ok: false, error: 'Already joined!' };
  state.joinedChallenges.push(challenge.id);
  for (const t of challenge.tasks) {
    state.tasks.push({
      id: uid(t.kind[0]),
      kind: t.kind,
      title: t.title,
      notes: t.notes || `From challenge: ${challenge.name}`,
      difficulty: t.difficulty || 'easy',
      tags: Array.isArray(t.tags) ? [...t.tags] : [],
      up: t.up !== undefined ? t.up : true,
      down: t.down !== undefined ? t.down : false,
      repeat: 'daily',
      everyX: 1,
      days: [0,1,2,3,4,5,6],
      completed: false,
      streak: 0,
      value: 0,
      counterUp: 0,
      counterDown: 0,
      checklist: (t.checklist || []).map((text) => ({ id: uid('c'), text, done: false })),
      challengeId: challenge.id,
    });
    if (Array.isArray(t.tags)) {
      t.tags.forEach((tg) => { if (!state.tags.includes(tg)) state.tags.push(tg); });
    }
  }
  pushLog(state, 'challenge', `Joined challenge "${challenge.name}"!`);
  return { ok: true };
}

export function claimChallengePrize(state, challenge) {
  if (!state.joinedChallenges.includes(challenge.id)) return { ok: false, error: 'Join first.' };
  state.hero.gems += challenge.gemPrize;
  state.joinedChallenges = state.joinedChallenges.filter((id) => id !== challenge.id);
  pushLog(state, 'challenge', `Completed challenge "${challenge.name}" (+${challenge.gemPrize} ${challenge.gemPrize === 1 ? 'Gem' : 'Gems'})!`);
  return { ok: true, gems: challenge.gemPrize };
}

export function buyRegion(state, regionId) {
  const reg = REGIONS.find((r) => r.id === regionId);
  if (!reg) return { ok: false, error: 'Region not found.' };
  if (state.hero.unlockedRegions.includes(regionId)) {
    state.hero.region = regionId;
    return { ok: true, switched: true };
  }
  if (reg.currency === 'gems') {
    if (state.hero.gems < reg.cost) return { ok: false, error: `Need ${reg.cost} Gems.` };
    state.hero.gems -= reg.cost;
  } else {
    if (state.hero.gold < reg.cost) return { ok: false, error: `Need ${reg.cost} Gold.` };
    state.hero.gold -= reg.cost;
  }
  state.hero.unlockedRegions.push(regionId);
  state.hero.region = regionId;
  pushLog(state, 'region', `Lofi reached ${reg.name}!`);
  return { ok: true, unlocked: true };
}

export function getSuggestedNextGear(state) {
  return GEAR_CATALOG.filter((g) => !state.hero.ownedGear.includes(g.id))
    .sort((a, b) => a.cost - b.cost)
    .slice(0, 3);
}

/* ==================== RETENTION & ENGAGEMENT SYSTEMS ==================== */
export function rollDailyBounties(rng = Math.random) {
  const pool = [...BOUNTY_POOL];
  const picked = [];
  // Always include 1 Habit or Daily bounty + 2 variety
  const coreIdx = pool.findIndex((b) => b.kind === 'daily');
  if (coreIdx >= 0) picked.push(pool.splice(coreIdx, 1)[0]);
  while (picked.length < 3 && pool.length > 0) {
    const idx = Math.floor(rng() * pool.length);
    picked.push(pool.splice(idx, 1)[0]);
  }
  return picked.map((b) => ({ id: b.id, progress: 0, claimed: false }));
}

export function ensureRetentionState(state) {
  if (!state.hero.leader) state.hero.leader = 'lofi';
  if (!state.momentum) state.momentum = { combo: 0, gauge: 0, limitBreaks: 0 };
  if (!state.altitude) state.altitude = { meters: 1200, claimed: [1200] };
  if (!state.checkin) state.checkin = { day: 0, lastClaimDate: '' };
  if (!Array.isArray(state.bounties) || state.bounties.length === 0) {
    state.bounties = rollDailyBounties();
  }
  if (!state.focus) state.focus = { sessions: 0, totalMinutes: 0 };
  // Migrate old party companion static sprites -> new 6-frame animated sprites
  if (state.party && Array.isArray(state.party.members)) {
    for (const m of state.party.members) {
      const fresh = PARTY_COMPANIONS.find((p) => p.id === m.id);
      if (fresh) {
        m.sprite = fresh.sprite;
        m.animated = true;
        m.frames = fresh.frames;
        m.role = fresh.role;
      }
    }
  }
  return state;
}

export function bumpBounty(state, kind, amount = 1, events = []) {
  ensureRetentionState(state);
  for (const entry of state.bounties) {
    if (entry.claimed) continue;
    const def = BOUNTY_POOL.find((b) => b.id === entry.id);
    if (!def || def.kind !== kind) continue;
    const prev = entry.progress;
    entry.progress = Math.min(def.target, entry.progress + amount);
    if (prev < def.target && entry.progress >= def.target) {
      events.push({ type: 'bountyReady', bounty: def });
    }
  }
}

export function addAltitude(state, meters, events = []) {
  ensureRetentionState(state);
  state.altitude.meters = Math.min(4600, (state.altitude.meters || 1200) + meters);
  for (const ms of ALTITUDE_MILESTONES) {
    if (state.altitude.meters >= ms.meters && !state.altitude.claimed.includes(ms.meters)) {
      state.altitude.claimed.push(ms.meters);
      if (ms.reward.gold) { state.hero.gold += ms.reward.gold; state.statsLog.totalGoldEarned += ms.reward.gold; }
      if (ms.reward.xp) { state.hero.xp += ms.reward.xp; state.statsLog.totalXpEarned += ms.reward.xp; }
      if (ms.reward.gems) state.hero.gems += ms.reward.gems;
      if (ms.reward.egg) state.inventory.eggs[ms.reward.egg] = (state.inventory.eggs[ms.reward.egg] || 0) + 1;
      if (ms.reward.hpotion) state.inventory.hpotion[ms.reward.hpotion] = (state.inventory.hpotion[ms.reward.hpotion] || 0) + 1;
      if (!state.hero.unlockedRegions.includes(ms.region)) {
        state.hero.unlockedRegions.push(ms.region);
      }
      events.push({ type: 'altitude', milestone: ms });
      pushLog(state, 'level', `Reached ${ms.meters}m — ${ms.name}! Milestone reward claimed!`);
    }
  }
}

export function setLeader(state, leaderId) {
  const found = HERO_ROSTER.find((h) => h.id === leaderId);
  if (!found) return { ok: false, error: 'Character not found.' };
  ensureRetentionState(state);
  state.hero.leader = found.id;
  pushLog(state, 'system', `${found.name} stepped forward to lead the party!`);
  return { ok: true, leader: found };
}

export function claimCheckin(state, todayStr = null) {
  ensureRetentionState(state);
  const dateKey = todayStr || state.lastCronDate || localDateKey();
  if (state.checkin.lastClaimDate === dateKey) {
    return { ok: false, error: 'Already claimed today! Come back tomorrow (or hit Next Day).' };
  }
  const nextDay = (state.checkin.day % CHECKIN_REWARDS.length) + 1;
  const entry = CHECKIN_REWARDS[nextDay - 1];
  const r = entry.reward;
  if (r.gold) { state.hero.gold += r.gold; state.statsLog.totalGoldEarned += r.gold; }
  if (r.xp) { state.hero.xp += r.xp; state.statsLog.totalXpEarned += r.xp; }
  if (r.gems) state.hero.gems += r.gems;
  if (r.food) Object.entries(r.food).forEach(([id, n]) => { state.inventory.food[id] = (state.inventory.food[id] || 0) + n; });
  if (r.egg) Object.entries(r.egg).forEach(([id, n]) => { state.inventory.eggs[id] = (state.inventory.eggs[id] || 0) + n; });
  if (r.hpotion) Object.entries(r.hpotion).forEach(([id, n]) => { state.inventory.hpotion[id] = (state.inventory.hpotion[id] || 0) + n; });

  state.checkin.day = nextDay;
  state.checkin.lastClaimDate = dateKey;
  const events = [{ type: 'checkin', day: nextDay, entry }];
  pushLog(state, 'quest', `Day ${nextDay} Check-In Chest claimed: ${entry.label}!`);
  applyLevelUp(state, events);
  return { ok: true, entry, events };
}

export function claimBounty(state, bountyId) {
  ensureRetentionState(state);
  const entry = state.bounties.find((b) => b.id === bountyId);
  const def = BOUNTY_POOL.find((b) => b.id === bountyId);
  if (!entry || !def) return { ok: false, error: 'Bounty not found.' };
  if (entry.claimed) return { ok: false, error: 'Already claimed.' };
  if (entry.progress < def.target) return { ok: false, error: `Progress: ${entry.progress}/${def.target}` };

  entry.claimed = true;
  if (def.reward.gold) { state.hero.gold += def.reward.gold; state.statsLog.totalGoldEarned += def.reward.gold; }
  if (def.reward.xp) { state.hero.xp += def.reward.xp; state.statsLog.totalXpEarned += def.reward.xp; }
  if (def.reward.gems) state.hero.gems += def.reward.gems;
  const events = [{ type: 'bountyClaim', bounty: def }];
  pushLog(state, 'quest', `Bounty Complete: ${def.title} (+${def.reward.gold || 0}g, +${def.reward.xp || 0} XP)!`);
  applyLevelUp(state, events);
  return { ok: true, bounty: def, events };
}

export function triggerLimitBreak(state) {
  ensureRetentionState(state);
  if (state.momentum.gauge < 100) return { ok: false, error: `Charge Momentum to 100% first (${state.momentum.gauge}%).` };
  state.momentum.gauge = 0;
  state.momentum.limitBreaks = (state.momentum.limitBreaks || 0) + 1;
  const { total } = computeStats(state);
  const dmg = Number((38 + total.str * 2.5 + total.int * 1.2).toFixed(1));
  const gold = 25 + state.hero.level * 2;
  const xp = 30 + state.hero.level * 3;
  state.hero.gold += gold;
  state.hero.xp += xp;
  state.statsLog.totalGoldEarned += gold;
  state.statsLog.totalXpEarned += xp;

  const q = state.quest.activeId ? getQuestById(state.quest.activeId) : null;
  if (q && q.type === 'boss') {
    state.quest.bossHp = Math.max(0, Number((state.quest.bossHp - dmg).toFixed(1)));
  }
  const events = [{ type: 'limitBreak', dmg, gold, xp }];
  addAltitude(state, 90, events);
  pushLog(state, 'level', `AURORA LIMIT BREAK! Dealt ${dmg} dmg (+${xp} XP, +${gold}g)!`);
  checkQuestComplete(state, events);
  applyLevelUp(state, events);
  return { ok: true, dmg, gold, xp, events };
}

export function completeFocusSession(state, minutes = 25, rng = Math.random) {
  ensureRetentionState(state);
  const { total, maxMp } = computeStats(state);
  const m = Math.max(1, Number(minutes) || 1);
  const xp = Math.round(12 + m * 2.2);
  const gold = Math.round(8 + m * 1.4);
  const mp = Math.min(maxMp, Math.round(4 + m * 0.4));
  const dmg = Number((6 + m * 0.7 + total.str * 0.5).toFixed(1));

  state.focus.sessions += 1;
  state.focus.totalMinutes += m;
  state.hero.xp += xp;
  state.hero.gold += gold;
  state.hero.mp = Math.min(maxMp, Number((state.hero.mp + mp).toFixed(1)));
  state.statsLog.totalGoldEarned += gold;
  state.statsLog.totalXpEarned += xp;
  state.momentum.gauge = Math.min(100, (state.momentum.gauge || 0) + 30);

  const q = state.quest.activeId ? getQuestById(state.quest.activeId) : null;
  if (q && q.type === 'boss') {
    state.quest.bossHp = Math.max(0, Number((state.quest.bossHp - dmg).toFixed(1)));
  }
  const events = [{ type: 'focusComplete', minutes: m, xp, gold, dmg }];
  addAltitude(state, Math.round(15 + m * 2), events);
  bumpBounty(state, 'focus', 1, events);
  // Guarantee a fun loot drop on Focus Camp finish!
  const dropItem = FOODS[Math.floor(rng() * Math.min(5, FOODS.length))];
  state.inventory.food[dropItem.id] = (state.inventory.food[dropItem.id] || 0) + 1;
  events.push({ type: 'drop', kind: 'food', id: dropItem.id, name: dropItem.name, icon: dropItem.icon });
  pushLog(state, 'quest', `Focus Camp (${m}m) complete! +${xp} XP, +${gold}g, -${dmg} Boss HP & found ${dropItem.name}!`);
  checkQuestComplete(state, events);
  applyLevelUp(state, events);
  evaluateAchievements(state, events);
  return { ok: true, xp, gold, dmg, drop: dropItem, events };
}

