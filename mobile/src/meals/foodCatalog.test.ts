import { describe, expect, it } from 'vitest';

import {
  attributesForFoodClass,
  FOOD101_LABELS,
  unrecognizedMealAttributes,
} from '../foodRecognition/classMap';
import {
  buildCorrectedFood,
  buildManualMealDraft,
  featuredFoods,
  findCatalogFood,
  listCatalogFoods,
  matchFoodsFromText,
  MAX_FOODS_PER_MEAL,
  resolveFoods,
  searchFoods,
  tokenizeFoodText,
} from './foodCatalog';

const ids = (text: string) => matchFoodsFromText(text).map((food) => food.id);

describe('manual entry food catalog', () => {
  it('contains every photo-model dish plus everyday foods, with unique ids', () => {
    const foods = listCatalogFoods();
    const allIds = foods.map((food) => food.id);
    expect(new Set(allIds).size).toBe(allIds.length);
    for (const label of FOOD101_LABELS) expect(findCatalogFood(label)?.kind).toBe('dish');
    expect(foods.filter((food) => food.kind === 'everyday').length).toBeGreaterThan(30);
    expect(featuredFoods().length).toBeGreaterThan(8);
    expect(findCatalogFood('nope')).toBeNull();
    expect(findCatalogFood(42)).toBeNull();
  });

  it('gives a picked dish exactly the attributes a photo scan of it gets', () => {
    const picked = resolveFoods([findCatalogFood('grilled_salmon')!]);
    const scanned = attributesForFoodClass('grilled_salmon')!;
    expect(picked.attrs).toEqual(scanned.attrs);
    expect(picked.name).toBe('Grilled Salmon');
    expect(picked.foods).toEqual(['grilled_salmon']);
    expect(picked.chips).toContain('Fish');
  });

  it('averages several foods on one plate', () => {
    const steak = resolveFoods([findCatalogFood('steak')!]).attrs;
    const salad = resolveFoods([findCatalogFood('greek_salad')!]).attrs;
    const both = resolveFoods([findCatalogFood('steak')!, findCatalogFood('greek_salad')!]);
    expect(both.name).toBe('Steak + Greek Salad');
    expect(both.attrs.landIntensity).toBeLessThan(steak.landIntensity);
    expect(both.attrs.landIntensity).toBeGreaterThan(salad.landIntensity);
    expect(both.attrs.recovery).toBeCloseTo((steak.recovery + salad.recovery) / 2, 6);
  });

  it('resolves no foods to the same neutral estimate as an unrecognized photo', () => {
    const none = resolveFoods([]);
    expect(none.attrs).toEqual(unrecognizedMealAttributes());
    expect(none.foods).toEqual([]);
    expect(none.name).toBe('Unrecognized meal');
  });
});

describe('free text matching', () => {
  it('resolves regional dish names and aliases to the same IDs as photo recognition', () => {
    expect(ids('麻婆豆腐 and お好み焼き')).toEqual(['mapo_tofu', 'okonomiyaki']);
    expect(ids('xiao long bao')).toEqual(['xiaolongbao']);
    expect(searchFoods('とんかつ')[0]?.id).toBe('tonkatsu');
    expect(buildCorrectedFood(['mapo_tofu'])?.attrs).toEqual(attributesForFoodClass('mapo_tofu')?.attrs);
  });

  it('normalizes case, punctuation, accents, and plurals', () => {
    expect(tokenizeFoodText('  Crème Brûlée & COOKIES!! ')).toEqual([
      'creme',
      'brulee',
      'and',
      'cooky',
    ]);
    expect(tokenizeFoodText(null)).toEqual([]);
    expect(ids('Tacos')).toEqual(['tacos']);
    expect(ids('two cookies')).toEqual(['cake']);
    expect(ids('BERRIES')).toEqual(['fruit']);
    expect(ids('tomatoes')).toEqual(['vegetables']);
  });

  it('reads several foods out of one sentence in order', () => {
    expect(ids('grilled chicken with rice and a side salad')).toEqual([
      'chicken',
      'rice',
      'greek_salad',
    ]);
    expect(ids('oatmeal, banana and a latte')).toEqual(['oatmeal', 'fruit', 'yogurt']);
  });

  it('prefers the longest phrase over the words inside it', () => {
    expect(ids('chicken curry')).toEqual(['chicken_curry']);
    expect(ids('fish and chips')).toEqual(['fish_and_chips']);
    expect(ids('fried chicken')).toEqual(['fried-chicken']);
    expect(ids('sweet potato')).toEqual(['potato']);
    expect(ids('ice cream')).toEqual(['ice_cream']);
    expect(ids('lentil soup')).toEqual(['lentils']);
  });

  it('caps a meal at four foods and ignores repeats', () => {
    const many = ids('rice rice beans tofu salmon steak pizza sushi');
    expect(many).toHaveLength(MAX_FOODS_PER_MEAL);
    expect(new Set(many).size).toBe(MAX_FOODS_PER_MEAL);
  });

  it('returns nothing for text with no known food', () => {
    expect(ids('')).toEqual([]);
    expect(ids('zzzz qwerty 12345')).toEqual([]);
    expect(ids('🥗🔥')).toEqual([]);
    expect(matchFoodsFromText(undefined)).toEqual([]);
  });
});

describe('food search for the picker', () => {
  it('shows featured foods for an empty query', () => {
    expect(searchFoods('').map((f) => f.id)).toEqual(featuredFoods().slice(0, 8).map((f) => f.id));
  });

  it('ranks exact and prefix matches first', () => {
    expect(searchFoods('pizza')[0]!.id).toBe('pizza');
    expect(searchFoods('chick').map((f) => f.id)).toContain('chicken');
    expect(searchFoods('salm')[0]!.id).toBe('grilled_salmon');
    expect(searchFoods('lentil soup')[0]!.id).toBe('lentils');
    expect(searchFoods('burger').map((f) => f.id)).toContain('hamburger');
  });

  it('puts foods the sentence names outright ahead of partial matches', () => {
    const top = searchFoods('chicken curry with rice', 6).map((f) => f.id);
    expect(top[0]).toBe('chicken_curry');
    expect(top.slice(0, 3)).toContain('rice');
    expect(top.indexOf('chicken_curry')).toBeLessThan(top.indexOf('chicken'));
  });

  it('ignores filler words and respects the limit', () => {
    expect(searchFoods('and')).toEqual([]);
    expect(searchFoods('with the')).toEqual([]);
    expect(searchFoods('s', 3).length).toBeLessThanOrEqual(3);
    expect(searchFoods('xyzzy')).toEqual([]);
  });
});

describe('manual meal drafts', () => {
  it('uses picked foods over the typed words', () => {
    const draft = buildManualMealDraft({ text: 'work lunch', pickedFoodIds: ['falafel', 'hummus'] })!;
    expect(draft.source).toBe('manual');
    expect(draft.match).toBe('picked');
    expect(draft.name).toBe('work lunch');
    expect(draft.note).toBe('work lunch');
    expect(draft.foods).toEqual(['falafel', 'hummus']);
    expect(draft.attrs).toEqual(
      resolveFoods([findCatalogFood('falafel')!, findCatalogFood('hummus')!]).attrs,
    );
  });

  it('names a pick-only meal after its foods', () => {
    const draft = buildManualMealDraft({ pickedFoodIds: ['sushi'] })!;
    expect(draft.name).toBe('Sushi');
    expect(draft.note).toBeUndefined();
    expect(draft.attrs).toEqual(attributesForFoodClass('sushi')!.attrs);
  });

  it('matches typed words when nothing is picked', () => {
    const draft = buildManualMealDraft({ text: 'Beef burger and fries' })!;
    expect(draft.match).toBe('text');
    expect(draft.name).toBe('Beef burger and fries');
    expect(draft.foods).toEqual(['hamburger', 'french_fries']);
  });

  it('falls back to a neutral estimate for unknown text', () => {
    const draft = buildManualMealDraft({ text: "grandma's mystery special" })!;
    expect(draft.match).toBe('neutral');
    expect(draft.foods).toEqual([]);
    expect(draft.attrs).toEqual(unrecognizedMealAttributes());
    expect(draft.name).toBe("grandma's mystery special");
  });

  it('has nothing to log for empty input and ignores unknown ids', () => {
    expect(buildManualMealDraft({})).toBeNull();
    expect(buildManualMealDraft({ text: '   \n ' })).toBeNull();
    expect(buildManualMealDraft({ text: '', pickedFoodIds: ['not-a-food', 7, null] })).toBeNull();
    expect(buildCorrectedFood(['not-a-food'])).toBeNull();
    expect(buildCorrectedFood(['steak'])).toMatchObject({ match: 'picked', foods: ['steak'] });
  });

  it('cleans control characters and caps long text', () => {
    const draft = buildManualMealDraft({ text: `pizza\u0000\u0007 ${'🍕'.repeat(300)}` })!;
    expect(Array.from(draft.name).length).toBeLessThanOrEqual(80);
    expect(draft.name.startsWith('pizza')).toBe(true);
    expect(draft.foods).toEqual(['pizza']);
  });
});
