// Lofi's Summit — complete catalog of gear, items, creatures, pets, mounts,
// quests, regions, classes, skills, challenges, and achievements.

export const DIFFICULTIES = {
  trivial: { id: 'trivial', label: 'Trivial', mult: 0.1, stars: 1 },
  easy:    { id: 'easy',    label: 'Easy',    mult: 1.0, stars: 2 },
  medium:  { id: 'medium',  label: 'Medium',  mult: 1.5, stars: 3 },
  hard:    { id: 'hard',    label: 'Hard',    mult: 2.0, stars: 4 },
};

export const REGIONS = [
  {
    id: 'pine-camp',
    name: 'Pine Camp',
    bg: 'assets/bg/pine-camp.jpg',
    cost: 0,
    currency: 'gold',
    minLevel: 1,
    desc: 'Warm hearth fire beneath snow-dusted pines at twilight.',
    particle: 'snow',
    accent: '#f5a623',
    tint: 'rgba(23, 33, 48, 0.35)',
  },
  {
    id: 'frozen-lake',
    name: 'Frozen Lake',
    bg: 'assets/bg/frozen-lake.jpg',
    cost: 60,
    currency: 'gold',
    minLevel: 1,
    desc: 'Mirror ice and weathered docks bathed in peach winter dawn.',
    particle: 'frost',
    accent: '#7cc4fa',
    tint: 'rgba(30, 48, 68, 0.25)',
  },
  {
    id: 'ice-cave',
    name: 'Ice Cave',
    bg: 'assets/bg/ice-cave.jpg',
    cost: 120,
    currency: 'gold',
    minLevel: 3,
    desc: 'Luminous sapphire crystals humming under deep stone vaults.',
    particle: 'sparkle',
    accent: '#5ce1e6',
    tint: 'rgba(18, 28, 48, 0.3)',
  },
  {
    id: 'windy-ridge',
    name: 'Windy Ridge',
    bg: 'assets/bg/windy-ridge.jpg',
    cost: 5,
    currency: 'gems',
    minLevel: 5,
    desc: 'High ledge trail above a sunset sea of clouds and pennants.',
    particle: 'wind',
    accent: '#f28f5b',
    tint: 'rgba(38, 28, 36, 0.28)',
  },
  {
    id: 'aurora-summit',
    name: 'Aurora Summit',
    bg: 'assets/bg/aurora-summit.jpg',
    cost: 10,
    currency: 'gems',
    minLevel: 8,
    desc: 'Starlit peak crowned by shimmering northern lights and runes.',
    particle: 'aurora',
    accent: '#57d9b6',
    tint: 'rgba(12, 22, 42, 0.25)',
  },
];

export const CLASSES = {
  adventurer: {
    id: 'adventurer',
    name: 'Trail Scout',
    primary: 'str',
    secondary: 'con',
    color: '#7cc4fa',
    desc: 'Every climber starts here. Unlock the 4 Alpine Classes at Level 10 (or switch early in Settings).',
    skills: [
      {
        id: 'snowball-toss',
        name: 'Snowball Toss',
        mp: 10,
        target: 'boss',
        desc: 'Hurl a packed glacier snowball at the quest boss for instant STR-scaled damage.',
        unlockLevel: 1,
      },
    ],
  },
  warrior: {
    id: 'warrior',
    name: 'Warrior',
    primary: 'str',
    secondary: 'con',
    color: '#e86a5e',
    desc: 'Fierce frontline mountaineer dealing heavy boss blows with iron defense.',
    skills: [
      { id: 'brutal-smash', name: 'Brutal Smash', mp: 10, target: 'task', desc: 'Smite a quest boss & turn a task bluer. Damage scales with STR.', unlockLevel: 11 },
      { id: 'defensive-stance', name: 'Defensive Stance', mp: 25, target: 'self', desc: 'Buff CON today, cutting missed-Daily damage & boosting defense.', unlockLevel: 12 },
      { id: 'valorous-presence', name: 'Valorous Presence', mp: 20, target: 'party', desc: 'Inspire the whole party with a STR buff for today.', unlockLevel: 13 },
      { id: 'intimidating-gaze', name: 'Intimidating Gaze', mp: 15, target: 'party', desc: 'Fortify the whole party with a CON buff for today.', unlockLevel: 14 },
    ],
  },
  mage: {
    id: 'mage',
    name: 'Mage',
    primary: 'int',
    secondary: 'per',
    color: '#6bb8ff',
    desc: 'Aurora channeler turning focus into bursts of XP, mana, and arcane damage.',
    skills: [
      { id: 'burst-of-flames', name: 'Hearth Burst', mp: 10, target: 'task', desc: 'Blast a boss with hearthfire & gain bonus XP. Scales with INT.', unlockLevel: 11 },
      { id: 'ethereal-surge', name: 'Aurora Surge', mp: 30, target: 'party', desc: 'Restore MP to your entire party based on your INT.', unlockLevel: 12 },
      { id: 'earthquake', name: 'Avalanche', mp: 35, target: 'party', desc: 'Raise the party\'s INT buff for huge XP and MP gains today.', unlockLevel: 13 },
      { id: 'chilling-frost', name: 'Chilling Frost', mp: 40, target: 'self', desc: 'Freeze every active Daily streak in place — zero streak loss at next Cron!', unlockLevel: 14 },
    ],
  },
  healer: {
    id: 'healer',
    name: 'Healer',
    primary: 'con',
    secondary: 'int',
    color: '#57c785',
    desc: 'Warm cabin caretaker protecting HP, easing fatigue, and mending the party.',
    skills: [
      { id: 'healing-light', name: 'Healing Light', mp: 15, target: 'self', desc: 'Restore Lofi\'s HP using CON and INT.', unlockLevel: 11 },
      { id: 'searing-brightness', name: 'Dawn Brightness', mp: 15, target: 'task', desc: 'Turn all tasks slightly bluer and nudge boss HP down.', unlockLevel: 12 },
      { id: 'protective-aura', name: 'Protective Aura', mp: 30, target: 'party', desc: 'Blanket the whole party in a powerful CON buff.', unlockLevel: 13 },
      { id: 'blessing', name: 'Alpine Blessing', mp: 25, target: 'party', desc: 'Heal Lofi and every party companion at once.', unlockLevel: 14 },
    ],
  },
  rogue: {
    id: 'rogue',
    name: 'Rogue',
    primary: 'per',
    secondary: 'str',
    color: '#f5a623',
    desc: 'Swift summit scout harvesting extra gold, rare loot drops, and critical strikes.',
    skills: [
      { id: 'pickpocket', name: 'Treasure Sniff', mp: 10, target: 'task', desc: 'Harvest bonus gold scaled by PER and a task\'s value.', unlockLevel: 11 },
      { id: 'backstab', name: 'Crag Ambush', mp: 15, target: 'task', desc: 'Strike a boss for heavy damage, gold, and high crit chance.', unlockLevel: 12 },
      { id: 'tools-of-trade', name: 'Trailcraft', mp: 25, target: 'party', desc: 'Boost the entire party\'s PER for bonus gold & loot drops.', unlockLevel: 13 },
      { id: 'stealth', name: 'Snow Veil', mp: 45, target: 'self', desc: 'Dodge damage from several missed Dailies at your next Cron.', unlockLevel: 14 },
    ],
  },
};

export const GEAR_CATALOG = [
  // Weapons
  { id: 'sword-iron',     name: 'Icicle Blade',     slot: 'weapon', icon: 'assets/items/sword-iron.png',     cost: 30,  klass: 'warrior', stats: { str: 3 }, desc: 'Chilled iron edge carved at Pine Camp.' },
  { id: 'axe-steel',      name: 'Pinecutter',       slot: 'weapon', icon: 'assets/items/axe-steel.png',      cost: 65,  klass: 'warrior', stats: { str: 6, con: 1 }, desc: 'Hefty woodman\'s axe tuned for cairn golems.' },
  { id: 'pickaxe-steel',  name: 'Ledgebiter',       slot: 'weapon', icon: 'assets/items/pickaxe-steel.png',  cost: 45,  klass: 'rogue',   stats: { str: 3, per: 3 }, desc: 'Climber\'s pick that pries loose hidden coins.' },
  { id: 'lance-silver',   name: 'Longfrost Pike',   slot: 'weapon', icon: 'assets/items/lance-silver.png',   cost: 110, klass: 'warrior', stats: { str: 9, con: 2 }, desc: 'Silver-tipped spear piercing thick glacier armor.' },
  { id: 'bow',            name: 'Windstring',       slot: 'weapon', icon: 'assets/items/bow.png',            cost: 80,  klass: 'rogue',   stats: { per: 7, str: 2 }, desc: 'Bent alpine yew that sings in ridge gusts.' },
  { id: 'stave1',         name: 'Emberwatch Staff', slot: 'weapon', icon: 'assets/items/stave1.png',         cost: 75,  klass: 'mage',    stats: { int: 7, con: 2 }, desc: 'Warm crystal focus glowing with steady cabin light.' },
  // Head
  { id: 'armor-helmet-iron',         name: 'Trailguard Helm', slot: 'head', icon: 'assets/items/armor-helmet-iron.png',         cost: 35,  klass: 'all',     stats: { con: 3 }, desc: 'Sturdy slate helm for falling pebbles.' },
  { id: 'armor-helmet-silver-horns', name: 'Ramcrest Helm',   slot: 'head', icon: 'assets/items/armor-helmet-silver-horns.png', cost: 85,  klass: 'warrior', stats: { con: 5, str: 4 }, desc: 'Horned crest worn by ridge captains.' },
  { id: 'armor-helmet-gold',         name: 'Dawnlit Helm',    slot: 'head', icon: 'assets/items/armor-helmet-gold.png',         cost: 140, klass: 'all',     stats: { con: 6, int: 4, per: 3 }, desc: 'Burnished summit crown catching first light.' },
  // Body
  { id: 'armor-chest-iron',  name: 'Trailguard Mail', slot: 'body', icon: 'assets/items/armor-chest-iron.png',  cost: 40,  klass: 'all',     stats: { con: 4 }, desc: 'Wool-lined iron links built for brisk mornings.' },
  { id: 'armor-chest-steel', name: 'Coldforge Plate', slot: 'body', icon: 'assets/items/armor-chest-steel.png', cost: 95,  klass: 'warrior', stats: { con: 7, str: 3 }, desc: 'Tempered glacier steel with fur collar.' },
  { id: 'armor-chest-gold',  name: 'Dawnlit Plate',   slot: 'body', icon: 'assets/items/armor-chest-gold.png',  cost: 160, klass: 'all',     stats: { con: 7, str: 4, int: 4 }, desc: 'Gilded armor forged in the Aurora Cairn.' },
  // Charms (Accessories)
  { id: 'item-ring-silver-gem-blue', name: 'Stillwater Ring',  slot: 'charm', icon: 'assets/items/item-ring-silver-gem-blue.png', cost: 50,  klass: 'mage',   stats: { int: 4, per: 2 }, desc: 'Cool sapphire band echoing the frozen lake.' },
  { id: 'item-pearl-necklace',       name: 'Snowbead Strand',  slot: 'charm', icon: 'assets/items/item-pearl-necklace.png',       cost: 60,  klass: 'healer', stats: { con: 4, int: 4 }, desc: 'Frosted pearls bringing calm on long ascents.' },
  { id: 'item-compass',              name: 'Truepath Compass', slot: 'charm', icon: 'assets/items/item-compass.png',              cost: 70,  klass: 'rogue',  stats: { per: 6, int: 2 }, desc: 'Points gently toward overdue tasks and treasure.' },
  { id: 'item-feather',              name: 'Updraft Feather',  slot: 'charm', icon: 'assets/items/item-feather.png',              cost: 90,  klass: 'all',    stats: { per: 4, str: 3, int: 3 }, desc: 'Weightless plume from the summit gale.' },
];

export const FOODS = [
  { id: 'food-apple',            name: 'Frost Apple',    icon: 'assets/items/food-apple.png',            cost: 10, desc: 'Crisp ruby orchard apple chilled in snow.' },
  { id: 'food-bread',            name: 'Camp Loaf',      icon: 'assets/items/food-bread.png',            cost: 12, desc: 'Warm braided hearth bread with toasted crust.' },
  { id: 'food-cheese',           name: 'Hut Cheese',     icon: 'assets/items/food-cheese.png',           cost: 12, desc: 'Rich aged wedge wrapped in parchment.' },
  { id: 'food-drumstick-cooked', name: 'Campfire Roast', icon: 'assets/items/food-drumstick-cooked.png', cost: 14, desc: 'Savory hearth-roasted trail ration.' },
  { id: 'item-fish',             name: 'Icehole Fish',   icon: 'assets/items/item-fish.png',             cost: 14, desc: 'Fresh silver catch pulled from the frozen lake.' },
  { id: 'potion-lightblue',      name: 'Clearhead Tonic',icon: 'assets/items/potion-lightblue.png',      cost: 18, desc: 'Minty mountain brew beloved by crystal sprites.', mpRestore: 20 },
  { id: 'potion-purple',         name: 'Aurora Draught', icon: 'assets/items/potion-purple.png',         cost: 22, desc: 'Shimmering tonic that pets adore (or restores 30 MP).', mpRestore: 30 },
];

export const EGGS = [
  { id: 'pet-fawn',      name: 'Bramble Egg', species: 'Bramble', icon: 'assets/ui/egg-pine.png',   sprite: 'assets/creatures/pet-fawn.png',      favFood: 'food-apple',            cost: 20, desc: 'Speckled woodland egg of a tiny snow fawn.' },
  { id: 'pet-cat',       name: 'Cinder Egg',  species: 'Cinder',  icon: 'assets/ui/egg-ember.png',  sprite: 'assets/creatures/pet-cat.png',       favFood: 'item-fish',             cost: 20, desc: 'Toasty striped egg of a hearthside cat.' },
  { id: 'pet-sprite',    name: 'Moss Egg',    species: 'Moss',    icon: 'assets/ui/egg-frost.png',  sprite: 'assets/creatures/pet-sprite.png',    favFood: 'potion-lightblue',      cost: 25, desc: 'Dewy glowing egg of a pocket trail sprite.' },
  { id: 'pet-violetcap', name: 'Plum Egg',    species: 'Plum',    icon: 'assets/ui/egg-aurora.png', sprite: 'assets/creatures/pet-violetcap.png', favFood: 'potion-purple',         cost: 25, desc: 'Plump spotted egg of a duskcap mushroom buddy.' },
  { id: 'pet-redcap',    name: 'Button Egg',  species: 'Button',  icon: 'assets/ui/egg-dawn.png',   sprite: 'assets/creatures/pet-redcap.png',    favFood: 'food-cheese',           cost: 20, desc: 'Cheerful red-capped egg smelling faintly of pine.' },
  { id: 'pet-bird',      name: 'Stilts Egg',  species: 'Stilts',  icon: 'assets/ui/egg-slate.png',  sprite: 'assets/creatures/pet-bird.png',      favFood: 'food-drumstick-cooked', cost: 25, desc: 'Tall slate egg of a shy ridge strider.' },
];

export const HATCHING_POTIONS = [
  { id: 'frost',  name: 'Frost Potion',  icon: 'assets/ui/hpotion-frost.png',  cost: 18, filter: 'hue-rotate(15deg) saturate(1.1) brightness(1.08)',  label: 'Frost',  tint: '#8cd3ff' },
  { id: 'pine',   name: 'Pine Potion',   icon: 'assets/ui/hpotion-pine.png',   cost: 18, filter: 'hue-rotate(85deg) saturate(1.05) brightness(0.95)', label: 'Pine',   tint: '#6ac988' },
  { id: 'ember',  name: 'Ember Potion',  icon: 'assets/ui/hpotion-ember.png',  cost: 18, filter: 'hue-rotate(-30deg) saturate(1.3) brightness(1.05)', label: 'Ember',  tint: '#f28b50' },
  { id: 'aurora', name: 'Aurora Potion', icon: 'assets/ui/hpotion-aurora.png', cost: 30, filter: 'hue-rotate(155deg) saturate(1.25) brightness(1.05)',label: 'Aurora', tint: '#5be3c8' },
  { id: 'gold',   name: 'Dawn Gold',     icon: 'assets/ui/hpotion-gold.png',   cost: 35, filter: 'sepia(0.85) saturate(2.1) hue-rotate(5deg) brightness(1.08)', label: 'Golden', tint: '#f7c948' },
  { id: 'shadow', name: 'Shadow Potion', icon: 'assets/ui/hpotion-shadow.png', cost: 24, filter: 'grayscale(0.75) brightness(0.72) contrast(1.25)',   label: 'Shadow', tint: '#8d9cb8' },
];

export const SPECIAL_ITEMS = [
  { id: 'potion-red', name: 'Hearthwarm Tonic', icon: 'assets/items/potion-red.png', cost: 25, desc: 'Restores 15 HP immediately.' },
  { id: 'item-gem-sapphire', name: 'Glacier Gem', icon: 'assets/items/item-gem-sapphire.png', cost: 0, desc: 'Quest relic glowing with ancient frost.' },
  { id: 'item-torch', name: 'Night Torch', icon: 'assets/items/item-torch.png', cost: 30, desc: 'Grants +2 all stats until next Cron.' },
  { id: 'item-paper-map', name: "Climber's Map", icon: 'assets/items/item-paper-map.png', cost: 0, desc: 'Collected parchment map fragment.' },
];

export const QUESTS = [
  {
    id: 'quest-cairn',
    name: 'Awakening the Cairnling',
    type: 'boss',
    bossName: 'Cairnling',
    sprite: 'assets/creatures/monster-cairn.png',
    bossHp: 120,
    bossStr: 1.2,
    cost: 0,
    currency: 'gold',
    region: 'pine-camp',
    desc: 'A mossy trail-marker stone has sprouted feet and blocked the camp path!',
    rewards: { gold: 45, xp: 60, gems: 1, egg: 'pet-fawn', hpotion: 'frost' },
  },
  {
    id: 'quest-greycap',
    name: 'Mystery of the Greycap',
    type: 'collection',
    bossName: 'Greycap Lurker',
    sprite: 'assets/creatures/monster-greycap.png',
    collectItem: 'item-gem-sapphire',
    collectName: 'Glacier Gems',
    collectTarget: 8,
    cost: 40,
    currency: 'gold',
    region: 'ice-cave',
    desc: 'Gather 8 humming Glacier Gems scattered by the shy Greycap Lurker.',
    rewards: { gold: 65, xp: 85, gems: 1, egg: 'pet-redcap', hpotion: 'pine' },
  },
  {
    id: 'quest-boulder',
    name: 'Rumble of Slumberstone',
    type: 'boss',
    bossName: 'Slumberstone',
    sprite: 'assets/creatures/monster-boulder.png',
    bossHp: 220,
    bossStr: 1.6,
    cost: 55,
    currency: 'gold',
    region: 'pine-camp',
    desc: 'A grumpy rolling boulder woke up too early and refuses to step aside.',
    rewards: { gold: 75, xp: 100, gems: 2, egg: 'pet-cat', hpotion: 'ember' },
  },
  {
    id: 'quest-iceblob',
    name: 'The Humming Floe',
    type: 'boss',
    bossName: 'Humming Floe',
    sprite: 'assets/creatures/monster-iceblob.png',
    bossHp: 280,
    bossStr: 1.8,
    cost: 75,
    currency: 'gold',
    region: 'frozen-lake',
    desc: 'A singing sphere of living meltwater is freezing the dock posts solid!',
    rewards: { gold: 90, xp: 120, gems: 2, egg: 'pet-sprite', hpotion: 'frost' },
  },
  {
    id: 'quest-nightfang',
    name: 'Shadows of Duskpaw',
    type: 'boss',
    bossName: 'Duskpaw',
    sprite: 'assets/creatures/monster-nightfang.png',
    bossHp: 350,
    bossStr: 2.1,
    cost: 95,
    currency: 'gold',
    region: 'windy-ridge',
    desc: 'A swift alpine hound dashes off with Lofi\'s spare trail snacks at dusk.',
    rewards: { gold: 120, xp: 150, gems: 2, egg: 'pet-bird', hpotion: 'shadow' },
  },
  {
    id: 'quest-maps',
    name: 'Lost Maps of Old Archback',
    type: 'collection',
    bossName: 'Old Archback',
    sprite: 'assets/creatures/monster-arch.png',
    collectItem: 'item-paper-map',
    collectName: "Climber's Maps",
    collectTarget: 12,
    cost: 2,
    currency: 'gems',
    region: 'windy-ridge',
    desc: 'Recover 12 windswept map scraps tangled on Old Archback\'s legs.',
    rewards: { gold: 140, xp: 180, gems: 3, egg: 'pet-violetcap', hpotion: 'aurora' },
  },
  {
    id: 'quest-icehorn',
    name: 'Charge of the Icehorn',
    type: 'boss',
    bossName: 'Icehorn',
    sprite: 'assets/creatures/monster-icehorn.png',
    bossHp: 460,
    bossStr: 2.4,
    cost: 3,
    currency: 'gems',
    region: 'ice-cave',
    desc: 'A razor-crested beast guards the deepest sapphire chamber.',
    rewards: { gold: 165, xp: 220, gems: 3, egg: 'pet-sprite', hpotion: 'aurora' },
  },
  {
    id: 'quest-warden',
    name: 'Trial of the Glacier Warden',
    type: 'boss',
    bossName: 'Glacier Warden',
    sprite: 'assets/creatures/monster-warden.png',
    bossHp: 650,
    bossStr: 2.8,
    cost: 4,
    currency: 'gems',
    region: 'aurora-summit',
    desc: 'The ancient sentinel of the Aurora Summit tests Lofi\'s resolve.',
    rewards: { gold: 250, xp: 350, gems: 5, egg: 'pet-fawn', hpotion: 'gold' },
  },
];

export const PARTY_COMPANIONS = [
  { id: 'pip',  name: 'Pip',  klass: 'Rogue',  sprite: 'assets/pip-idle.png',  animated: true, frames: 6, icon: 'assets/pip-idle.png',  role: 'Fox Scout — bonus boss chips & gold vibes', baseDmg: 4.5, enabled: true },
  { id: 'kael', name: 'Kael', klass: 'Mage',   sprite: 'assets/kael-idle.png', animated: true, frames: 6, icon: 'assets/kael-idle.png', role: 'Owl Mage — casts gentle MP & XP sparks',   baseDmg: 5.5, enabled: true },
  { id: 'mina', name: 'Mina', klass: 'Healer', sprite: 'assets/mina-idle.png', animated: true, frames: 6, icon: 'assets/mina-idle.png', role: 'Bunny Healer — mends HP & cheers party',  baseDmg: 3.5, enabled: true },
];

export const HERO_ROSTER = [
  { id: 'lofi', name: 'Lofi', title: 'Alpine Yeti',   sheet: 'assets/lofi-idle.png', desc: 'Stands calmly, then randomly water bends, dances, or writes "sui" in the air!' },
  { id: 'pip',  name: 'Pip',  title: 'Fox Ranger',    sheet: 'assets/pip-idle.png',       desc: 'Nimble ginger fox scout in a teal scarf — stands alert swaying his fluffy tail!' },
  { id: 'kael', name: 'Kael', title: 'Snowy Owl Mage',sheet: 'assets/kael-idle.png',      desc: 'Cozy feathered mage perched calmly blinking with subtle frost-rune sparkles.' },
  { id: 'mina', name: 'Mina', title: 'Bunny Healer',  sheet: 'assets/mina-idle.png',      desc: 'Warm hooded caretaker standing peacefully watching over the party.' },
];

export const CHECKIN_REWARDS = [
  { day: 1, label: '+25 Gold',             icon: 'assets/ui/coin-gold.png',    reward: { gold: 25 } },
  { day: 2, label: '2× Frost Apple',       icon: 'assets/items/food-apple.png',reward: { food: { 'food-apple': 2 } } },
  { day: 3, label: 'Frost Potion + 30g',   icon: 'assets/ui/hpotion-frost.png',reward: { gold: 30, hpotion: { frost: 1 } } },
  { day: 4, label: '+2 Aurora Gems',       icon: 'assets/ui/gem-aurora.png',   reward: { gems: 2 } },
  { day: 5, label: 'Cinder Egg + Fish',    icon: 'assets/ui/egg-ember.png',    reward: { egg: { 'pet-cat': 1 }, food: { 'item-fish': 1 } } },
  { day: 6, label: '+60 Gold & +40 XP',    icon: 'assets/ui/star-xp.png',      reward: { gold: 60, xp: 40 } },
  { day: 7, label: 'Summit Chest (+3 Gems)',icon: 'assets/ui/chest-crate.png', reward: { gems: 3, gold: 80, egg: { 'pet-violetcap': 1 }, hpotion: { aurora: 1 } } },
];

export const BOUNTY_POOL = [
  { id: 'b-habit',  kind: 'habit',   target: 3, title: 'Trail Momentum',     desc: 'Log 3 positive Habits (+)',          reward: { gold: 20, xp: 25 }, icon: 'assets/ui/streak-flame.png' },
  { id: 'b-daily',  kind: 'daily',   target: 2, title: 'Daily Ascent',       desc: 'Complete 2 Dailies',                 reward: { gold: 30, xp: 35 }, icon: 'assets/ui/star-xp.png' },
  { id: 'b-todo',   kind: 'todo',    target: 1, title: 'Pack Check',         desc: 'Cross off 1 To-Do',                  reward: { gold: 20, xp: 25 }, icon: 'assets/ui/scroll-quest.png' },
  { id: 'b-skill',  kind: 'skill',   target: 1, title: 'Alpine Technique',   desc: 'Cast a Skill or Strike the Boss',    reward: { gold: 25, xp: 20 }, icon: 'assets/ui/mana.png' },
  { id: 'b-focus',  kind: 'focus',   target: 1, title: 'Campfire Focus',     desc: 'Complete 1 Focus Camp timer sprint', reward: { gold: 35, xp: 45, gems: 1 }, icon: 'assets/items/item-torch.png' },
  { id: 'b-pet',    kind: 'feed',    target: 1, title: 'Snack Time',         desc: 'Feed or Hatch a Pet in the Stable',  reward: { gold: 25, xp: 20 }, icon: 'assets/items/food-apple.png' },
];

export const ALTITUDE_MILESTONES = [
  { meters: 1200, name: 'Pine Camp',     region: 'pine-camp',     reward: { gold: 0 } },
  { meters: 1800, name: 'Timberline',    region: 'pine-camp',     reward: { gold: 40, xp: 30 } },
  { meters: 2400, name: 'Frozen Lake',   region: 'frozen-lake',   reward: { gems: 1, gold: 50 } },
  { meters: 3100, name: 'Ice Cave',      region: 'ice-cave',      reward: { gems: 1, egg: 'pet-sprite' } },
  { meters: 3800, name: 'Windy Ridge',   region: 'windy-ridge',   reward: { gems: 2, gold: 90 } },
  { meters: 4600, name: 'Aurora Summit', region: 'aurora-summit', reward: { gems: 4, gold: 150, hpotion: 'gold' } },
];

export const CHALLENGES = [
  {
    id: 'chal-morning',
    name: '7-Day Morning Summit',
    tag: 'Wellness',
    gemPrize: 2,
    desc: 'Build a calm, energizing alpine morning routine before noon.',
    tasks: [
      { kind: 'daily', title: 'Drink a full glass of water on waking', difficulty: 'easy', tags: ['Health', 'Wellness'], notes: 'Start crisp like glacial meltwater.' },
      { kind: 'daily', title: '5 minutes of light stretching', difficulty: 'easy', tags: ['Health', 'Wellness'], notes: 'Loosen shoulders and back.' },
      { kind: 'habit', title: 'Step outside for fresh daylight', difficulty: 'easy', up: true, down: false, tags: ['Wellness'] },
    ],
  },
  {
    id: 'chal-focus',
    name: 'Deep Focus Sprint',
    tag: 'Work',
    gemPrize: 3,
    desc: 'Conquer distractions and climb your most important project peaks.',
    tasks: [
      { kind: 'daily', title: 'Complete one 25-min focus block', difficulty: 'medium', tags: ['Work', 'Focus'], checklist: ['Pick one clear task', 'Mute phone', 'Finish timer'] },
      { kind: 'habit', title: 'Single-tasking vs doomscrolling', difficulty: 'medium', up: true, down: true, tags: ['Work', 'Focus'] },
      { kind: 'todo',  title: 'Clear inbox to top 5 items', difficulty: 'medium', tags: ['Work'] },
    ],
  },
  {
    id: 'chal-cozy',
    name: 'Cozy Self-Care Camp',
    tag: 'Mindfulness',
    gemPrize: 2,
    desc: 'Tend the campfire: rest, read, and treat yourself kindly.',
    tasks: [
      { kind: 'daily', title: 'Read 15 pages before sleep', difficulty: 'easy', tags: ['Mindfulness'] },
      { kind: 'habit', title: 'Take 3 slow belly breaths', difficulty: 'trivial', up: true, down: false, tags: ['Mindfulness', 'Health'] },
      { kind: 'daily', title: 'Write 1 line of gratitude', difficulty: 'easy', tags: ['Mindfulness'] },
    ],
  },
  {
    id: 'chal-tidy',
    name: 'Basecamp Tidy-Up',
    tag: 'Chores',
    gemPrize: 2,
    desc: 'Keep your real-life cabin spotless so your mind stays clear.',
    tasks: [
      { kind: 'daily', title: '10-minute evening desk reset', difficulty: 'easy', tags: ['Chores'] },
      { kind: 'todo',  title: 'Wash dishes & wipe kitchen counter', difficulty: 'easy', tags: ['Chores'] },
      { kind: 'habit', title: 'Put an item back where it belongs', difficulty: 'trivial', up: true, down: false, tags: ['Chores'] },
    ],
  },
];

export const ACHIEVEMENTS = [
  { id: 'first-task',    name: 'First Footstep',   gems: 1, desc: 'Complete your first task with Lofi.' },
  { id: 'streak-7',      name: 'Week on the Trail',gems: 2, desc: 'Reach a 7-day streak on any Daily.' },
  { id: 'perfect-day',   name: 'Perfect Campfire', gems: 1, desc: 'Finish every due Daily before running Cron.' },
  { id: 'first-hatch',   name: 'Egg Hatcher',      gems: 1, desc: 'Hatch your very first Pet companion.' },
  { id: 'pet-collector', name: 'Trail Shepherd',   gems: 3, desc: 'Hatch or collect 5 different Pets.' },
  { id: 'first-mount',   name: 'Mount Tamer',      gems: 2, desc: 'Feed a Pet to 50 growth to raise a Mount.' },
  { id: 'boss-slayer',   name: 'Cairn Breaker',    gems: 2, desc: 'Complete your first Quest.' },
  { id: 'gearsmith',     name: 'Summit Outfitter', gems: 2, desc: 'Own 4 pieces of equipment.' },
  { id: 'level-10',      name: 'Class Ascendant',  gems: 3, desc: 'Reach Level 10 and unlock Alpine Classes.' },
  { id: 'tasks-25',      name: 'Steady Climber',   gems: 2, desc: 'Complete 25 total tasks.' },
];

export function getGearById(id) {
  return GEAR_CATALOG.find((g) => g.id === id) || null;
}
export function getFoodById(id) {
  return FOODS.find((f) => f.id === id) || null;
}
export function getEggById(id) {
  return EGGS.find((e) => e.id === id) || null;
}
export function getPotionById(id) {
  return HATCHING_POTIONS.find((p) => p.id === id) || null;
}
export function getQuestById(id) {
  return QUESTS.find((q) => q.id === id) || null;
}
export function getRegionById(id) {
  return REGIONS.find((r) => r.id === id) || REGIONS[0];
}
export function petKey(speciesId, potionId) {
  return `${speciesId}:${potionId}`;
}
export function getPetMeta(key) {
  const [speciesId, potionId] = key.split(':');
  const egg = getEggById(speciesId) || EGGS[0];
  const pot = getPotionById(potionId) || HATCHING_POTIONS[0];
  return {
    key,
    speciesId,
    potionId,
    name: `${pot.label} ${egg.species}`,
    sprite: egg.sprite,
    filter: pot.filter,
    favFood: egg.favFood,
    tint: pot.tint,
  };
}
