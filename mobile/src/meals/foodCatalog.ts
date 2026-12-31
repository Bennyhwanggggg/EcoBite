import { dietToAttributes, normalizeDiet, sanitizeMealLabel } from '../attributes/diet';
import type { AttributeVector, DietShares } from '../attributes/types';
import {
  foodClassDisplayName,
  foodClassProfileId,
  foodProfile,
  listMappedFoodLabels,
  regionalDish,
  UNRECOGNIZED_MEAL_CHIPS,
  unrecognizedMealAttributes,
  type FoodProfileId,
} from '../foodRecognition/classMap';
import type { MealDraft } from './types';

/**
 * Foods a player can log by hand. Everything runs on the device: no network,
 * no API key. Every food resolves to one of the photo scan's food profiles, so
 * a typed meal and a scanned meal of the same dish move the world the same way.
 *
 * - Dishes: the labels shared by the on-device meal encoders.
 * - Everyday foods: common foods and ingredients the model has no class for.
 */
export type CatalogFood = {
  id: string;
  name: string;
  profile: FoodProfileId;
  kind: 'dish' | 'everyday';
};

type CatalogEntry = CatalogFood & {
  /** Normalized phrases that select this food in free text. */
  terms: string[][];
};

/** Most foods counted for one meal. */
export const MAX_FOODS_PER_MEAL = 4;

const DISH_ALIASES: Record<string, string[]> = {
  xiaolongbao: ['xiao long bao', 'soup dumplings'],
  char_siu: ['char siu pork', '叉燒'],
  mapo_tofu: ['ma po tofu', 'mapo doufu'],
  hong_shao_rou: ['red braised pork belly', '紅燒肉'],
  tonkatsu: ['pork katsu', 'トンカツ'],
  okonomiyaki: ['お好み焼'],
  hamburger: ['burger', 'beef burger'],
  french_fries: ['fries', 'hot chips'],
  hot_dog: ['hotdog'],
  ice_cream: ['gelato'],
  donuts: ['doughnut'],
  cup_cakes: ['cupcake'],
  spaghetti_bolognese: ['bolognese', 'spag bol'],
  spaghetti_carbonara: ['carbonara'],
  macaroni_and_cheese: ['mac and cheese', 'mac n cheese'],
  grilled_cheese_sandwich: ['grilled cheese', 'cheese toastie'],
  grilled_salmon: ['salmon'],
  chicken_curry: ['butter chicken', 'chicken tikka masala'],
  fried_rice: ['egg fried rice'],
  caesar_salad: ['caesar'],
  greek_salad: ['garden salad', 'side salad'],
  pulled_pork_sandwich: ['pulled pork'],
  baby_back_ribs: ['ribs', 'pork ribs'],
  filet_mignon: ['fillet steak'],
  fish_and_chips: ['fish n chips'],
  frozen_yogurt: ['froyo'],
  eggs_benedict: ['eggs benny'],
  omelette: ['omelet'],
  pancakes: ['crepe', 'hotcake'],
  dumplings: ['wonton', 'potsticker'],
  spring_rolls: ['rice paper roll'],
  lasagna: ['lasagne'],
  hummus: ['houmous'],
  sashimi: ['raw fish'],
  tacos: ['beef taco'],
  club_sandwich: ['chicken club'],
};

const EVERYDAY_FOODS: readonly {
  id: string;
  name: string;
  profile: FoodProfileId;
  terms?: string[];
}[] = [
  // Plants
  { id: 'salad', name: 'Salad', profile: 'plant', terms: ['green salad', 'salad bowl'] },
  { id: 'vegetables', name: 'Vegetables', profile: 'plant', terms: ['veggies', 'veg', 'greens', 'roast vegetables', 'steamed vegetables', 'broccoli', 'spinach', 'kale', 'cabbage', 'carrot', 'tomato', 'mushroom', 'zucchini', 'eggplant', 'cauliflower', 'corn', 'pea'] },
  { id: 'vegetable-soup', name: 'Vegetable Soup', profile: 'plant', terms: ['veggie soup', 'minestrone', 'tomato soup', 'pumpkin soup'] },
  { id: 'fruit', name: 'Fruit', profile: 'plant', terms: ['fruit salad', 'fruit bowl', 'apple', 'banana', 'orange', 'berry', 'grape', 'mango', 'melon', 'pear', 'peach'] },
  { id: 'smoothie', name: 'Fruit Smoothie', profile: 'plant', terms: ['green smoothie', 'juice'] },
  { id: 'avocado', name: 'Avocado', profile: 'plant' },
  { id: 'potato', name: 'Potato', profile: 'plant', terms: ['baked potato', 'mashed potato', 'sweet potato', 'roast potato'] },
  { id: 'veggie-stir-fry', name: 'Vegetable Stir Fry', profile: 'plantGrain', terms: ['veggie stir fry', 'veg stir fry', 'vegetable curry', 'veggie curry', 'vegetable fried rice'] },
  { id: 'veggie-sandwich', name: 'Veggie Sandwich', profile: 'plantGrain', terms: ['veggie wrap', 'salad sandwich', 'salad wrap', 'avocado toast', 'avo toast', 'veggie pizza'] },
  { id: 'oatmeal', name: 'Oatmeal', profile: 'plantGrain', terms: ['porridge', 'oat', 'overnight oats', 'granola', 'muesli'] },
  { id: 'quinoa-bowl', name: 'Grain Bowl', profile: 'plantGrain', terms: ['quinoa', 'buddha bowl', 'burrito bowl', 'couscous', 'tabbouleh'] },
  // Plant protein
  { id: 'tofu', name: 'Tofu', profile: 'legume', terms: ['tempeh', 'tofu stir fry', 'tofu scramble'] },
  { id: 'lentils', name: 'Lentils', profile: 'legume', terms: ['lentil', 'lentil soup', 'dal', 'dahl', 'daal'] },
  { id: 'beans', name: 'Beans', profile: 'legume', terms: ['bean', 'black beans', 'baked beans', 'kidney beans', 'bean chili', 'bean burrito', 'chickpea', 'chickpea curry'] },
  { id: 'veggie-burger', name: 'Veggie Burger', profile: 'legume', terms: ['plant burger', 'bean burger', 'vegan burger'] },
  { id: 'nuts', name: 'Nuts & Seeds', profile: 'legume', terms: ['nut', 'almond', 'peanut', 'cashew', 'walnut', 'peanut butter', 'trail mix', 'seed'] },
  // Grains
  { id: 'rice', name: 'Rice', profile: 'grain', terms: ['steamed rice', 'brown rice', 'white rice'] },
  { id: 'bread', name: 'Bread', profile: 'grain', terms: ['toast', 'bagel', 'bread roll', 'baguette', 'pita', 'tortilla', 'cracker'] },
  { id: 'pasta', name: 'Pasta', profile: 'grain', terms: ['spaghetti', 'penne', 'noodle', 'noodles', 'pasta with tomato sauce'] },
  { id: 'cereal', name: 'Breakfast Cereal', profile: 'creamyGrain', terms: ['cereal', 'cereal with milk', 'cornflakes'] },
  // Red meat
  { id: 'beef', name: 'Beef', profile: 'redMeat', terms: ['roast beef', 'brisket', 'beef stew', 'mince', 'meatball', 'meatloaf', 'veal'] },
  { id: 'pork', name: 'Pork', profile: 'redMeat', terms: ['bacon', 'ham', 'sausage', 'salami', 'pepperoni', 'chorizo', 'prosciutto', 'roast pork'] },
  { id: 'lamb', name: 'Lamb', profile: 'redMeat', terms: ['lamb chop', 'roast lamb', 'mutton', 'goat', 'kebab', 'gyro', 'doner'] },
  { id: 'cheeseburger', name: 'Cheeseburger', profile: 'meatDairy', terms: ['meatball sub', 'meat pizza', 'meat lovers pizza'] },
  { id: 'meat-pie', name: 'Meat Pie', profile: 'mixedMeat', terms: ['sausage roll', 'pasty', "shepherd's pie", 'cottage pie', 'beef burrito', 'burrito', 'chili con carne', 'chili'] },
  // Poultry
  { id: 'chicken', name: 'Chicken & Poultry', profile: 'poultry', terms: ['chicken breast', 'grilled chicken', 'roast chicken', 'chicken thigh', 'turkey', 'duck', 'roast turkey'] },
  { id: 'fried-chicken', name: 'Fried Chicken', profile: 'poultryRich', terms: ['chicken nugget', 'chicken tender', 'chicken burger', 'chicken sandwich', 'chicken wrap', 'chicken schnitzel', 'chicken parmigiana', 'chicken parma'] },
  // Seafood
  { id: 'fish', name: 'Fish', profile: 'fish', terms: ['grilled fish', 'tuna', 'cod', 'trout', 'sardine', 'barramundi', 'seafood'] },
  { id: 'shellfish', name: 'Shellfish', profile: 'fish', terms: ['shrimp', 'prawn', 'crab', 'lobster', 'squid', 'calamari', 'clam'] },
  { id: 'tuna-sandwich', name: 'Tuna Sandwich', profile: 'fishGrain', terms: ['fish taco', 'poke bowl', 'poke', 'fish burger', 'seafood pasta', 'tuna pasta'] },
  // Dairy and eggs
  { id: 'cheese', name: 'Cheese', profile: 'dairy', terms: ['cheddar', 'mozzarella', 'feta', 'cheese sandwich'] },
  { id: 'cheesy-snack', name: 'Cheesy Snack', profile: 'cheeseSnack', terms: ['quesadilla', 'cheese pizza', 'cheese fries', 'loaded fries', 'garlic cheese bread'] },
  { id: 'yogurt', name: 'Milk & Yogurt', profile: 'dairy', terms: ['yoghurt', 'greek yogurt', 'milk', 'latte', 'cappuccino', 'flat white', 'butter', 'cream'] },
  { id: 'eggs', name: 'Eggs', profile: 'egg', terms: ['egg', 'scrambled eggs', 'fried egg', 'boiled egg', 'poached egg', 'egg sandwich', 'frittata', 'quiche'] },
  // Sweets and packaged food
  { id: 'cake', name: 'Cake or Pastry', profile: 'dessert', terms: ['cake', 'cookie', 'biscuit', 'brownie', 'muffin', 'pastry', 'croissant', 'pie'] },
  { id: 'sweets', name: 'Sweets & Chocolate', profile: 'dessert', terms: ['candy', 'lolly', 'chocolate', 'chocolate bar', 'dessert'] },
  { id: 'milkshake', name: 'Milkshake', profile: 'dessertDairy', terms: ['custard', 'pudding', 'thickshake'] },
  { id: 'packaged-snack', name: 'Packaged Snack', profile: 'processed', terms: ['chips', 'crisp', 'popcorn', 'pretzel', 'snack bar', 'protein bar', 'instant noodles', 'fast food', 'takeaway'] },
  { id: 'soft-drink', name: 'Soft Drink', profile: 'processed', terms: ['soda', 'cola', 'energy drink', 'lemonade'] },
  // Mixed plates
  { id: 'sandwich', name: 'Sandwich', profile: 'mixedMeat', terms: ['wrap', 'sub', 'panini', 'toastie'] },
  { id: 'curry', name: 'Curry', profile: 'mixedMeat', terms: ['beef curry', 'lamb curry'] },
  { id: 'stir-fry', name: 'Stir Fry', profile: 'mixedMeat', terms: ['beef stir fry', 'chicken stir fry', 'pork stir fry'] },
  { id: 'soup', name: 'Soup or Stew', profile: 'mixedMeat', terms: ['soup', 'stew', 'casserole', 'noodle soup', 'chicken soup'] },
];

/** Shown before the player types anything. */
const FEATURED_FOOD_IDS = [
  'salad',
  'oatmeal',
  'lentils',
  'rice',
  'chicken',
  'fish',
  'eggs',
  'sandwich',
  'beef',
  'pizza',
  'cake',
  'packaged-snack',
];

/** Fold plurals so "cookies", "cookie", "berries", and "berry" compare equal to their own forms. */
function singularize(token: string): string {
  if (token.length <= 3) return token;
  if (token.endsWith('ies')) {
    return token.length === 4 ? token.slice(0, -1) : `${token.slice(0, -3)}y`;
  }
  if (token.endsWith('ie')) return `${token.slice(0, -2)}y`;
  if (token.endsWith('oes')) return token.slice(0, -2);
  if (/(ss|us|is)$/.test(token)) return token;
  if (/(ches|shes|xes|zes|sses)$/.test(token)) return token.slice(0, -2);
  if (token.endsWith('s')) return token.slice(0, -1);
  return token;
}

/** Lowercase, strip accents and punctuation, split into singular words. */
export function tokenizeFoodText(raw: unknown): string[] {
  if (typeof raw !== 'string') return [];
  return raw
    .slice(0, 400)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\u3040-\u30ff\u3400-\u9fff]+/g, ' ')
    .split(' ')
    .filter((token) => token.length > 0)
    .map(singularize);
}

const FILLER_WORDS = new Set([
  'a',
  'an',
  'and',
  'the',
  'with',
  'of',
  'on',
  'in',
  'some',
  'side',
  'my',
  'for',
  'plus',
  'had',
  'ate',
]);

function buildCatalog(): CatalogEntry[] {
  const entries: CatalogEntry[] = [];
  const addTerms = (phrases: string[]): string[][] => {
    const seen = new Set<string>();
    const out: string[][] = [];
    for (const phrase of phrases) {
      const tokens = tokenizeFoodText(phrase);
      const key = tokens.join(' ');
      if (tokens.length === 0 || seen.has(key)) continue;
      seen.add(key);
      out.push(tokens);
    }
    return out;
  };

  for (const label of listMappedFoodLabels()) {
    const profile = foodClassProfileId(label);
    if (!profile) continue;
    const name = foodClassDisplayName(label);
    entries.push({
      id: label,
      name,
      profile,
      kind: 'dish',
      terms: addTerms([name, regionalDish(label)?.[1] ?? '', ...(DISH_ALIASES[label] ?? [])]),
    });
  }
  for (const food of EVERYDAY_FOODS) {
    entries.push({
      id: food.id,
      name: food.name,
      profile: food.profile,
      kind: 'everyday',
      terms: addTerms([food.name, food.id.replace(/-/g, ' '), ...(food.terms ?? [])]),
    });
  }
  return entries;
}

const CATALOG: CatalogEntry[] = buildCatalog();
const CATALOG_BY_ID = new Map(CATALOG.map((entry) => [entry.id, entry]));

function toFood(entry: CatalogEntry): CatalogFood {
  return { id: entry.id, name: entry.name, profile: entry.profile, kind: entry.kind };
}

export function listCatalogFoods(): CatalogFood[] {
  return CATALOG.map(toFood);
}

export function findCatalogFood(id: unknown): CatalogFood | null {
  if (typeof id !== 'string') return null;
  const entry = CATALOG_BY_ID.get(id);
  return entry ? toFood(entry) : null;
}

export function catalogFoodNames(ids: readonly string[]): string[] {
  return ids
    .map((id) => CATALOG_BY_ID.get(id)?.name)
    .filter((name): name is string => typeof name === 'string');
}

export function featuredFoods(): CatalogFood[] {
  return FEATURED_FOOD_IDS.map((id) => findCatalogFood(id)).filter(
    (food): food is CatalogFood => food !== null,
  );
}

function containsPhrase(tokens: readonly string[], phrase: readonly string[]): boolean {
  if (phrase.length === 0 || phrase.length > tokens.length) return false;
  for (let start = 0; start + phrase.length <= tokens.length; start += 1) {
    if (phrase.every((word, offset) => tokens[start + offset] === word)) return true;
  }
  return false;
}

/**
 * Search the food list for the picker. Ranks whole-name and word-prefix
 * matches first. An empty query returns the featured everyday foods.
 */
export function searchFoods(query: unknown, limit = 8): CatalogFood[] {
  const allTokens = tokenizeFoodText(query);
  const cap = Math.max(1, Math.min(40, Math.floor(limit) || 8));
  if (allTokens.length === 0) return featuredFoods().slice(0, cap);
  const joined = allTokens.join(' ');
  // Filler words would otherwise drag in unrelated foods ("and" → "Fish And Chips").
  const tokens = allTokens.filter((token) => !FILLER_WORDS.has(token));
  if (tokens.length === 0) return [];

  const scored: { entry: CatalogEntry; score: number }[] = [];
  for (const entry of CATALOG) {
    let best = 0;
    for (const term of entry.terms) {
      const phrase = term.join(' ');
      let score = 0;
      if (phrase === joined) score = 100;
      else if (phrase.startsWith(joined)) score = 80;
      // The query names this food outright ("chicken curry with rice" → Chicken Curry, Rice).
      else if (containsPhrase(allTokens, term)) score = 70 + Math.min(4, term.length);
      else if (tokens.every((token) => term.some((word) => word.startsWith(token)))) score = 60;
      else if (phrase.includes(joined)) score = 40;
      else if (tokens.some((token) => token.length >= 3 && term.some((word) => word.startsWith(token)))) {
        score = 20;
      }
      // A match on the food's own name outranks a match on an alias.
      if (score > 0 && term === entry.terms[0]) score += 5;
      best = Math.max(best, score);
    }
    if (best > 0) scored.push({ entry, score: best });
  }
  return scored
    .sort((a, b) => b.score - a.score || a.entry.name.localeCompare(b.entry.name))
    .slice(0, cap)
    .map(({ entry }) => toFood(entry));
}

/**
 * Read foods out of free text, e.g. "grilled chicken with rice and a side salad".
 * Longer phrases win over the words inside them ("chicken curry" beats
 * "chicken" + "curry"). Returns at most MAX_FOODS_PER_MEAL foods in the order
 * they appear; an empty list means nothing was recognized.
 */
export function matchFoodsFromText(raw: unknown): CatalogFood[] {
  const tokens = tokenizeFoodText(raw);
  if (tokens.length === 0) return [];

  type Hit = { entry: CatalogEntry; start: number; length: number };
  const hits: Hit[] = [];
  for (const entry of CATALOG) {
    for (const term of entry.terms) {
      if (term.length > tokens.length) continue;
      for (let start = 0; start + term.length <= tokens.length; start += 1) {
        if (term.every((word, offset) => tokens[start + offset] === word)) {
          hits.push({ entry, start, length: term.length });
        }
      }
    }
  }

  // Longest phrase first; a dish beats an everyday food of the same length.
  hits.sort(
    (a, b) =>
      b.length - a.length ||
      (a.entry.kind === b.entry.kind ? 0 : a.entry.kind === 'dish' ? -1 : 1) ||
      a.start - b.start,
  );
  const taken = new Array<boolean>(tokens.length).fill(false);
  const kept: Hit[] = [];
  for (const hit of hits) {
    let free = true;
    for (let i = hit.start; i < hit.start + hit.length; i += 1) {
      if (taken[i]) {
        free = false;
        break;
      }
    }
    if (!free) continue;
    for (let i = hit.start; i < hit.start + hit.length; i += 1) taken[i] = true;
    kept.push(hit);
  }

  const out: CatalogFood[] = [];
  for (const hit of kept.sort((a, b) => a.start - b.start)) {
    if (out.some((food) => food.id === hit.entry.id)) continue;
    out.push(toFood(hit.entry));
    if (out.length >= MAX_FOODS_PER_MEAL) break;
  }
  return out;
}

export type ResolvedFoods = {
  name: string;
  foods: string[];
  chips: string[];
  attrs: AttributeVector;
};

/**
 * Attributes for one or more foods. Several foods on one plate are averaged
 * with equal weight. No foods resolves to the same neutral estimate an
 * unrecognized photo gets.
 */
export function resolveFoods(foods: readonly CatalogFood[]): ResolvedFoods {
  const unique = foods
    .filter((food, index, all) => all.findIndex((f) => f.id === food.id) === index)
    .slice(0, MAX_FOODS_PER_MEAL);
  if (unique.length === 0) {
    return {
      name: UNRECOGNIZED_MEAL_CHIPS[0],
      foods: [],
      chips: ['Neutral estimate'],
      attrs: unrecognizedMealAttributes(),
    };
  }

  const blended: DietShares = { plants: 0, meat: 0, dairy: 0, seafood: 0, processed: 0 };
  const chips: string[] = [];
  for (const food of unique) {
    const profile = foodProfile(food.profile);
    (Object.keys(blended) as (keyof DietShares)[]).forEach((key) => {
      blended[key] += profile.shares[key] / unique.length;
    });
    for (const chip of profile.chips) {
      if (!chips.includes(chip)) chips.push(chip);
    }
  }

  return {
    name: unique.map((food) => food.name).join(' + '),
    foods: unique.map((food) => food.id),
    chips: chips.slice(0, 4),
    attrs: dietToAttributes(normalizeDiet(blended)),
  };
}

/**
 * Turn a manual entry into a meal draft.
 * - Foods the player picked always win.
 * - Otherwise the typed words are matched against the food list.
 * - If nothing matches, the meal is logged as a neutral estimate that the
 *   player can correct later by choosing a food.
 * Returns null when there is nothing to log.
 */
export function buildManualMealDraft(input: {
  text?: unknown;
  pickedFoodIds?: readonly unknown[] | null;
}): MealDraft | null {
  const text = sanitizeMealLabel(input.text, 80);
  const picked = (input.pickedFoodIds ?? [])
    .map((id) => findCatalogFood(id))
    .filter((food): food is CatalogFood => food !== null);

  if (picked.length > 0) {
    const resolved = resolveFoods(picked);
    return {
      source: 'manual',
      match: 'picked',
      ...resolved,
      name: text || resolved.name,
      ...(text ? { note: text } : {}),
    };
  }

  if (!text) return null;
  const matched = matchFoodsFromText(text);
  const resolved = resolveFoods(matched);
  return {
    source: 'manual',
    match: matched.length > 0 ? 'text' : 'neutral',
    ...resolved,
    name: text,
    note: text,
  };
}

/** A correction: the player says what a logged or scanned meal really was. */
export function buildCorrectedFood(
  pickedFoodIds: readonly unknown[],
): Pick<MealDraft, 'name' | 'foods' | 'chips' | 'attrs' | 'match'> | null {
  const picked = pickedFoodIds
    .map((id) => findCatalogFood(id))
    .filter((food): food is CatalogFood => food !== null);
  if (picked.length === 0) return null;
  return { ...resolveFoods(picked), match: 'picked' };
}
