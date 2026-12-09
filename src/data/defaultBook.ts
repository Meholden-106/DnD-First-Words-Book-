import { BookPage, BookProject, IllustrationAsset, StudioState } from '../types/book';

type SeedItem = string | { name: string; notes?: string };

interface PageSeed {
  pageNumber: number;
  title: string;
  theme: string;
  description: string;
  items: SeedItem[];
}

export const ANIMALS_FANTASY_CREATURES: { name: string; notes: string }[] = [
  { name: 'Dire Wolf', notes: 'A huge, intimidating wolf with oversized fangs.' },
  { name: 'Griffin', notes: 'A majestic creature with the body of a lion and head and wings of an eagle.' },
  { name: 'Dragon', notes: 'A classic winged dragon with scales, horns and a long tail.' },
  { name: 'Pegasus', notes: 'A beautiful horse with enormous feathered wings.' },
  { name: 'Unicorn', notes: 'A magical white horse with a spiralling horn.' },
  { name: 'Hippogriff', notes: 'Half horse, half eagle.' },
  { name: 'Displacer Beast', notes: 'A sleek magical panther-like creature with tentacles.' },
  { name: 'Wyvern', notes: 'A fierce dragon-like beast with two legs, wings and a barbed tail.' },
];

const BOOK_SEEDS: PageSeed[] = [
  {
    pageNumber: 1,
    title: 'Welcome, Adventurer!',
    theme: 'Introduction & Story Hook',
    description: 'Opening spread introducing the little adventurer, dragon friend, and tabletop essentials.',
    items: [
      'Little adventurer',
      'Friendly dragon companion',
      'Treasure chest',
      'D20 dice',
      'Magical map',
    ],
  },
  {
    pageNumber: 2,
    title: 'Clothes & Armour',
    theme: 'Gear & Apparel',
    description: 'Wearable fantasy apparel and protective gear sized for young explorers.',
    items: ['Helmet', 'Boots', 'Cloak', 'Shield', 'Gloves', 'Armour', 'Belt', 'Gauntlets'],
  },
  {
    pageNumber: 3,
    title: 'Body Parts',
    theme: 'Anatomy & Fantasy Features',
    description: 'Everyday and fantastical body features found across friendly creatures and folk.',
    items: ['Eyes', 'Ears', 'Hands', 'Feet', 'Head', 'Tail', 'Wings', 'Horns'],
  },
  {
    pageNumber: 4,
    title: 'Animals',
    theme: 'Creatures & Beasts',
    description: 'Woodland, cavern, and mythical animals met on a fantasy journey.',
    items: [
      'Horse',
      'Cat',
      'Wolf',
      'Raven',
      'Owl',
      'Rat',
      'Spider',
      'Deer',
      ...ANIMALS_FANTASY_CREATURES,
    ],
  },
  {
    pageNumber: 5,
    title: 'Classes',
    theme: 'Hero Archetypes',
    description: 'Classic adventuring roles depicted as approachable storybook heroes.',
    items: ['Fighter', 'Wizard', 'Rogue', 'Bard', 'Druid', 'Cleric', 'Ranger', 'Paladin'],
  },
  {
    pageNumber: 6,
    title: 'Fantasy Folk',
    theme: 'Peoples & Lineages',
    description: 'Warm, expressive portraits celebrating diverse fantasy lineages.',
    items: ['Elf', 'Dwarf', 'Halfling', 'Orc', 'Tiefling', 'Dragonborn', 'Gnome', 'Human'],
  },
  {
    pageNumber: 7,
    title: 'Familiars & Companions',
    theme: 'Magical Friends',
    description: 'Tiny loyal companions that accompany spellcasters and travellers.',
    items: ['Owl', 'Cat', 'Raven', 'Hawk', 'Sprite', 'Imp', 'Pseudodragon', 'Frog'],
  },
  {
    pageNumber: 8,
    title: 'Food & Drink',
    theme: 'Tavern & Rations',
    description: 'Cosy tavern treats and wholesome provisions for long road trips.',
    items: ['Bread', 'Cheese', 'Apple', 'Meat', 'Honey', 'Stew', 'Mushroom', 'Water'],
  },
  {
    pageNumber: 9,
    title: 'Potions & Ingredients',
    theme: 'Alchemy & Apothecary',
    description: 'Glowing glass bottles, botanical herbs, and sparkling alchemical components.',
    items: [
      'Healing potion',
      'Potion bottle',
      'Magic herb',
      'Crystal',
      'Vial',
      'Magic dust',
      'Antidote',
      'Potion ingredients',
    ],
  },
  {
    pageNumber: 10,
    title: 'Equipment',
    theme: 'Travelling Supplies',
    description: 'Practical dungeoneering pack essentials for camping and exploring.',
    items: ['Backpack', 'Rope', 'Torch', 'Lantern', 'Map', 'Compass', 'Bedroll', 'Waterskin'],
  },
  {
    pageNumber: 11,
    title: 'Weapons & Tools',
    theme: 'Armoury & Craft',
    description: 'Storybook-friendly props and classic hero gear.',
    items: ['Sword', 'Axe', 'Bow', 'Dagger', 'Staff', 'Hammer', 'Crossbow', 'Arrows'],
  },
  {
    pageNumber: 12,
    title: 'Buildings & Places',
    theme: 'Settlements & Landmarks',
    description: 'Iconic fantasy architecture from village cottages to fortified keeps.',
    items: ['Castle', 'Tower', 'Blacksmith', 'Stable', 'Tavern', 'Shop', 'Bridge', 'Well'],
  },
  {
    pageNumber: 13,
    title: 'Playtime & Games',
    theme: 'Tabletop Craft',
    description: 'A playful nod to tabletop gaming nights, dice, and treasure boards.',
    items: [
      'D20',
      'Dice',
      'Miniatures',
      'Playing cards',
      'Treasure chest',
      'Game board',
      'Playmat',
      'Gold coins',
    ],
  },
  {
    pageNumber: 14,
    title: 'In the Dungeon',
    theme: 'Underground Ruins',
    description: 'Mysterious stone corridors, curious locks, and friendly dungeon slimes.',
    items: ['Dungeon door', 'Trap', 'Chains', 'Spiderweb', 'Treasure', 'Torch', 'Key', 'Slime'],
  },
  {
    pageNumber: 15,
    title: 'Monsters & Enemies',
    theme: 'Classic Creatures',
    description: 'Memorable tabletop monsters illustrated with charm rather than fright.',
    items: ['Goblin', 'Troll', 'Ogre', 'Beholder', 'Mimic', 'Dragon', 'Owlbear', 'Skeleton'],
  },
  {
    pageNumber: 16,
    title: 'Spooky Folklore',
    theme: 'Moonlit Legends',
    description: 'Whimsical autumn folklore figures, cottages, and bubbling cauldrons.',
    items: ['Ghost', 'Witch', 'Vampire', 'Werewolf', 'Hag', 'Banshee', 'Haunted house', 'Cauldron'],
  },
  {
    pageNumber: 17,
    title: 'In the Enchanted Woods',
    theme: 'Feywild & Forest',
    description: 'Sunlit clearings filled with woodland spirits, blooms, and ancient trees.',
    items: ['Fairy', 'Unicorn', 'Dryad', 'Mushroom', 'Tree', 'Sprite', 'Owl', 'Flower'],
  },
  {
    pageNumber: 18,
    title: 'In the Swamp',
    theme: 'Marsh & Wetlands',
    description: 'Misty reed beds, glowing wisps, and wetland wildlife.',
    items: [
      'Frog',
      'Crocodile',
      'Lily pad',
      'Bog',
      "Will-o'-wisp",
      'Snake',
      'Dragonfly',
      'Swamp monster',
    ],
  },
  {
    pageNumber: 19,
    title: 'In the City',
    theme: 'Bustling Town Square',
    description: 'Cobblestone streets, market stalls, bakeries, and city guards.',
    items: ['Market', 'Fountain', 'Carriage', 'Guard', 'Bridge', 'Bakery', 'Blacksmith', 'Tavern'],
  },
  {
    pageNumber: 20,
    title: 'Types of Magic',
    theme: 'Arcane Schools',
    description: 'Visualising elemental and spellcraft concepts for young readers.',
    items: [
      'Fire',
      'Ice',
      'Lightning',
      'Healing',
      'Illusion',
      'Necromancy',
      'Nature magic',
      'Divination',
    ],
  },
  {
    pageNumber: 21,
    title: 'Magical Things',
    theme: 'Arcane Artefacts',
    description: 'Enchanted heirlooms, spellbooks, glowing rings, and curious relics.',
    items: [
      'Wand',
      'Spellbook',
      'Scroll',
      'Ring',
      'Crystal ball',
      'Magic staff',
      'Amulet',
      'Magic key',
    ],
  },
  {
    pageNumber: 22,
    title: 'Weather & Nature',
    theme: 'Skies & Seasons',
    description: 'Natural skies and weather phenomena seen on outdoor quests.',
    items: ['Rain', 'Snow', 'Sun', 'Wind', 'Thunder', 'Rainbow', 'Cloud', 'Storm'],
  },
  {
    pageNumber: 23,
    title: 'Action Words',
    theme: 'Verbs & Movement',
    description: 'Dynamic poses showing everyday and adventurous actions.',
    items: ['Run', 'Jump', 'Fly', 'Hide', 'Climb', 'Cast', 'Swim', 'Sneak'],
  },
  {
    pageNumber: 24,
    title: 'Opposites & Position',
    theme: 'Early Concepts',
    description: 'Paired contrasting illustrations teaching spatial and size concepts.',
    items: [
      'Big / Small',
      'Up / Down',
      'Light / Dark',
      'Inside / Outside',
      'Open / Closed',
      'Near / Far',
    ],
  },
  {
    pageNumber: 25,
    title: 'Little Words',
    theme: 'First Expressions',
    description: 'Expressive character vignettes illustrating helpful everyday words.',
    items: ['Yes', 'No', 'More', 'Stop', 'Help', 'Go', 'Please', 'Mine'],
  },
  {
    pageNumber: 26,
    title: 'Colours',
    theme: 'Palette & Pigments',
    description: 'Richly tinted fantasy objects representing eight core colours.',
    items: ['Red', 'Blue', 'Green', 'Gold', 'Purple', 'Silver', 'Orange', 'Black'],
  },
  {
    pageNumber: 27,
    title: 'Shapes',
    theme: 'Geometry & Runes',
    description: 'Gems, shields, moons, and emblems teaching foundational shapes.',
    items: ['Circle', 'Square', 'Triangle', 'Star', 'Diamond', 'Oval', 'Heart', 'Crescent'],
  },
  {
    pageNumber: 28,
    title: 'Numbers',
    theme: 'Counting 1 to 10',
    description: 'Countable groups of fantasy treasures and friendly creatures from one to ten.',
    items: ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'],
  },
];

export function createInitialStudioState(): StudioState {
  const now = new Date().toISOString();

  const project: BookProject = {
    id: 'fantasy-first-words',
    title: 'Fantasy First Words',
    subtitle: '28-Page Illustrated Children’s Book',
    status: 'in_production',
    createdAt: now,
    updatedAt: now,
  };

  const pages: BookPage[] = [];
  const assets: IllustrationAsset[] = [];

  BOOK_SEEDS.forEach((seed) => {
    const pageId = `page-${String(seed.pageNumber).padStart(2, '0')}`;
    pages.push({
      id: pageId,
      pageNumber: seed.pageNumber,
      title: seed.title,
      theme: seed.theme,
      description: seed.description,
      notes: '',
      updatedAt: now,
    });

    seed.items.forEach((item, index) => {
      const itemName = typeof item === 'string' ? item : item.name;
      const itemNotes = typeof item === 'string' ? '' : (item.notes ?? '');
      assets.push({
        id: `${pageId}-asset-${index + 1}-${Math.random().toString(36).slice(2, 7)}`,
        pageId,
        name: itemName,
        status: 'not_started',
        completed: false,
        notes: itemNotes,
        prompt: '',
        order: index,
        image: null,
        options: [],
        selectedOptionId: null,
        versions: [],
        updatedAt: now,
      });
    });
  });

  return {
    project,
    pages,
    assets,
    unassigned: [],
  };
}
