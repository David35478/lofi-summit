import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_HP,
  xpForNextLevel,
  taskValueTier,
  computeStats,
  createInitialState,
  createRng,
  scoreTask,
  toggleChecklistItem,
  buyReward,
  buyHealthPotion,
  buyGear,
  buyArmoire,
  hatchPet,
  feedPet,
  allocateStat,
  chooseClass,
  castSkill,
  startQuest,
  runCron,
  advanceDateKey,
  isDailyDueOn,
  joinChallenge,
  claimChallengePrize,
  buyRegion,
  ensureRetentionState,
  setLeader,
  claimCheckin,
  claimBounty,
  triggerLimitBreak,
  completeFocusSession,
} from '../src/rules.js';
import { CHALLENGES } from '../src/data.js';

test('initial state starts Lofi cleanly with starter gear, quest, eggs, and tasks', () => {
  const s = createInitialState('2026-12-29');
  assert.equal(s.hero.name, 'Lofi');
  assert.equal(s.hero.hp, MAX_HP);
  assert.equal(s.hero.level, 1);
  assert.equal(s.hero.klass, 'adventurer');
  assert.ok(s.tasks.length >= 12);
  assert.equal(s.quest.activeId, 'quest-cairn');
  assert.equal(s.inventory.eggs['pet-fawn'], 1);
});

test('task value color spectrum maps red/yellow/blue faithfully', () => {
  assert.equal(taskValueTier(-12).id, 'deep-red');
  assert.equal(taskValueTier(-5).id, 'red');
  assert.equal(taskValueTier(0).id, 'yellow');
  assert.equal(taskValueTier(3).id, 'green');
  assert.equal(taskValueTier(12).id, 'blue');
});

test('completing a red/hard task pays more than a blue/trivial task', () => {
  const s = createInitialState('2026-12-29');
  const rng = () => 0.99; // prevent crits and drops for deterministic check
  const redHard = { id: 'x1', kind: 'todo', title: 'Red Hard', difficulty: 'hard', value: -8, completed: false, tags: [] };
  const blueTriv = { id: 'x2', kind: 'todo', title: 'Blue Triv', difficulty: 'trivial', value: 8, completed: false, tags: [] };
  s.tasks.push(redHard, blueTriv);

  const r1 = scoreTask(s, 'x1', 'up', rng);
  const r2 = scoreTask(s, 'x2', 'up', rng);
  assert.ok(r1.payout.xp > r2.payout.xp);
  assert.ok(r1.payout.gold > r2.payout.gold);
  assert.ok(r1.payout.bossDamage > r2.payout.bossDamage);
});

test('negative habit damages Lofi unless resting in Inn', () => {
  const s = createInitialState('2026-12-29');
  const hp0 = s.hero.hp;
  scoreTask(s, 'h4', 'down', () => 0.5);
  assert.ok(s.hero.hp < hp0);

  const hp1 = s.hero.hp;
  s.hero.inn = true;
  scoreTask(s, 'h4', 'down', () => 0.5);
  assert.equal(s.hero.hp, hp1);
});

test('checklist items grant MP & XP and count toward partial Cron mana regen', () => {
  const s = createInitialState('2026-12-29');
  s.hero.mp = 10;
  const r = toggleChecklistItem(s, 'd1', 'dc1');
  assert.equal(r.ok, true);
  assert.equal(s.hero.mp, 11);
  assert.equal(s.hero.xp, 2);

  // Run cron with partial checklist ticked on d1
  const summary = runCron(s, '2026-12-30', () => 0.5);
  assert.ok(summary.manaRegen > 0);
  assert.equal(s.tasks.find((t) => t.id === 'd1').checklist[0].done, false);
});

test('level up restores HP & MP and grants a stat point', () => {
  const s = createInitialState('2026-12-29');
  s.hero.hp = 20;
  s.hero.xp = xpForNextLevel(1) - 1;
  const res = scoreTask(s, 'd2', 'up', () => 0.99);
  assert.equal(res.ok, true);
  assert.equal(s.hero.level, 2);
  assert.equal(s.hero.hp, MAX_HP);
  assert.equal(s.hero.statPoints, 1);
  assert.equal(allocateStat(s, 'str').ok, true);
  assert.equal(s.hero.stats.str, 1);
});

test('hatching and feeding a pet evolves it into a mount at 50 growth', () => {
  const s = createInitialState('2026-12-29');
  s.inventory.food['food-apple'] = 6; // favorite food of pet-fawn (+10 each)
  const h = hatchPet(s, 'pet-fawn', 'frost');
  assert.equal(h.ok, true);
  const key = 'pet-fawn:frost';
  assert.equal(s.stable.pets[key], 5);

  let raised = false;
  for (let i = 0; i < 5; i++) {
    const f = feedPet(s, key, 'food-apple');
    assert.equal(f.ok, true);
    if (f.raised) raised = true;
  }
  assert.equal(raised, true);
  assert.equal(s.stable.mounts[key], true);
  assert.equal(s.hero.equippedMount, key);
});

test('perfect day Cron grants +2 all stats buff and zero HP loss', () => {
  const s = createInitialState('2026-12-29');
  s.tasks.filter((t) => t.kind === 'daily').forEach((d) => { d.completed = true; });
  const summary = runCron(s, '2026-12-30', () => 0.5);
  assert.equal(summary.perfectDay, true);
  assert.equal(summary.totalHpLost, 0);
  assert.deepEqual(s.hero.buffs, { str: 2, int: 2, con: 2, per: 2 });
  assert.equal(s.statsLog.perfectDays, 1);
});

test('missed dailies deal damage and boss counterattacks during Cron, resetting streaks', () => {
  const s = createInitialState('2026-12-29');
  const d1 = s.tasks.find((t) => t.id === 'd1');
  d1.streak = 6;
  const hpBefore = s.hero.hp;
  const summary = runCron(s, '2026-12-30', () => 0.5);
  assert.equal(summary.perfectDay, false);
  assert.ok(summary.totalHpLost > 0);
  assert.ok(summary.bossCounterDmg > 0);
  assert.ok(s.hero.hp < hpBefore);
  assert.equal(d1.streak, 0);
});

test('class unlock and skills work accurately (including Chilling Frost streak shield)', () => {
  const s = createInitialState('2026-12-29');
  assert.equal(chooseClass(s, 'mage').ok, false); // locked below Lv 10
  s.hero.level = 10;
  assert.equal(chooseClass(s, 'mage').ok, true);
  const st = computeStats(s);
  s.hero.mp = st.maxMp;
  const cast = castSkill(s, 'chilling-frost');
  assert.equal(cast.ok, true);
  assert.equal(s.hero.frostStreaks, true);

  const d1 = s.tasks.find((t) => t.id === 'd1');
  d1.streak = 9;
  runCron(s, '2026-12-30', () => 0.5);
  assert.equal(d1.streak, 9); // preserved by Chilling Frost!
});

test('quest completion awards rewards, unlocks achievement, and lets next quest start', () => {
  const s = createInitialState('2026-12-29');
  s.quest.bossHp = 2;
  const res = scoreTask(s, 'd1', 'up', createRng(42));
  assert.equal(res.ok, true);
  assert.equal(s.quest.activeId, null);
  assert.ok(s.quest.completedIds.includes('quest-cairn'));
  assert.ok(s.achievements['boss-slayer']);

  s.hero.gold = 200;
  assert.equal(startQuest(s, 'quest-greycap').ok, true);
  assert.equal(s.quest.activeId, 'quest-greycap');
});

test('shop actions: buy reward, health potion, gear, armoire, region, and challenge', () => {
  const s = createInitialState('2026-12-29');
  s.hero.gold = 300;
  s.hero.hp = 20;
  assert.equal(buyReward(s, 'r1').ok, true);
  assert.equal(buyHealthPotion(s).ok, true);
  assert.equal(s.hero.hp, 35);
  assert.equal(buyGear(s, 'armor-helmet-iron').ok, true);
  assert.equal(s.hero.equipped.head, 'armor-helmet-iron');
  assert.equal(buyArmoire(s, () => 0.2).ok, true);
  assert.equal(buyRegion(s, 'frozen-lake').ok, true);
  assert.equal(s.hero.region, 'frozen-lake');

  const ch = CHALLENGES[0];
  const before = s.tasks.length;
  assert.equal(joinChallenge(s, ch).ok, true);
  assert.equal(s.tasks.length, before + ch.tasks.length);
  assert.equal(claimChallengePrize(s, ch).ok, true);
});

test('daily scheduling respects weekly days and advanceDateKey steps cleanly', () => {
  const task = { repeat: 'weekly', days: [1, 3, 5] }; // Mon, Wed, Fri
  assert.equal(isDailyDueOn(task, new Date('2026-12-28T12:00:00')), true);  // Mon
  assert.equal(isDailyDueOn(task, new Date('2026-12-29T12:00:00')), false); // Tue
  assert.equal(advanceDateKey('2026-12-31', 1), '2027-01-01');
});

test('combo momentum, altitude climb, and Aurora Limit Break work properly', () => {
  const s = createInitialState('2026-12-29');
  ensureRetentionState(s);
  const alt0 = s.altitude.meters;
  scoreTask(s, 'h1', 'up', () => 0.99);
  scoreTask(s, 'h2', 'up', () => 0.99);
  assert.equal(s.momentum.combo, 2);
  assert.ok(s.altitude.meters > alt0);

  s.momentum.gauge = 100;
  const bossBefore = s.quest.bossHp;
  const lb = triggerLimitBreak(s);
  assert.equal(lb.ok, true);
  assert.equal(s.momentum.gauge, 0);
  assert.ok(s.quest.bossHp < bossBefore);
});

test('daily check-in, rotating bounties, leader switch, and focus camp session', () => {
  const s = createInitialState('2026-12-29');
  ensureRetentionState(s);
  assert.equal(claimCheckin(s, '2026-12-29').ok, true);
  assert.equal(claimCheckin(s, '2026-12-29').ok, false); // prevents double claim
  assert.equal(s.checkin.day, 1);

  assert.equal(setLeader(s, 'pip').ok, true);
  assert.equal(s.hero.leader, 'pip');

  const d1 = s.tasks.find((t) => t.id === 'd1');
  const d2 = s.tasks.find((t) => t.id === 'd2');
  scoreTask(s, d1.id, 'up', () => 0.99);
  scoreTask(s, d2.id, 'up', () => 0.99);
  assert.equal(claimBounty(s, 'b-daily').ok, true);

  const f = completeFocusSession(s, 15, () => 0.2);
  assert.equal(f.ok, true);
  assert.equal(s.focus.sessions, 1);
  assert.ok(f.xp > 0 && f.gold > 0 && f.dmg > 0);
});
