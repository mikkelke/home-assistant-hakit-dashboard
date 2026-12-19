import { describe, expect, it, vi } from 'vitest';
import { COFFEE_DEMO_SCENARIOS } from '../demoStore';
import { COFFEE_ENTITY_IDS } from '../entities';
import {
  parseCoffeeAdvice,
  parseCoffeeBaseline,
  parseCoffeeBeans,
  parseCoffeeBrews,
  parseCoffeeLive,
  parseCoffeeRecipes,
  parseCoffeeState,
  stageLabel,
  usualRecipe,
} from '../model';
import { bagBrews, brewBaseline, brewRecipe, waterShort } from '../view';

vi.mock('@hakit/core', () => ({ useHass: { getState: () => ({ connection: null }) } }));

const { coffeeDemo } = await import('../demo');

const ANCHOR = Date.parse('2026-10-20T05:42:26Z');

/** Contract v1, 2.1: a string, a list of strings, or a list of flat dicts of strings. */
function leavesAreStrings(value: unknown): boolean {
  if (typeof value === 'string') return true;
  if (!Array.isArray(value)) return false;
  return value.every(
    item =>
      typeof item === 'string' || (typeof item === 'object' && item !== null && Object.values(item).every(leaf => typeof leaf === 'string'))
  );
}

/** Contract v1, 2.1.7. */
const CAPS_KB: Record<string, number> = {
  'sensor.coffee_state': 2,
  'sensor.coffee_live': 6,
  'sensor.coffee_baseline': 5,
  'sensor.coffee_brews': 14,
  'sensor.coffee_recipes': 4,
  'sensor.coffee_advice': 4,
  'sensor.coffee_beans': 2,
};

describe('coffee demo', () => {
  for (const scenario of COFFEE_DEMO_SCENARIOS) {
    it(`${scenario}: all seven entities, encoded as the coffee app publishes them`, () => {
      const { entities } = coffeeDemo(scenario, ANCHOR, ANCHOR + 2000);
      expect(Object.keys(entities).sort()).toEqual([...COFFEE_ENTITY_IDS].sort());
      for (const [id, entity] of Object.entries(entities)) {
        expect(entity?.attributes.v, id).toBe('1');
        for (const [key, value] of Object.entries(entity?.attributes ?? {})) expect(leavesAreStrings(value), `${id}.${key}`).toBe(true);
        expect(JSON.stringify(entity?.attributes).length, id).toBeLessThan(CAPS_KB[id] * 1024);
      }
      expect(parseCoffeeState(entities['sensor.coffee_state'])).not.toBeNull();
      expect(parseCoffeeState(entities['sensor.coffee_state'])?.tankMl).toBe(946);
      expect(parseCoffeeLive(entities['sensor.coffee_live'])).not.toBeNull();
      expect(parseCoffeeBaseline(entities['sensor.coffee_baseline'])).not.toBeNull();
      expect(parseCoffeeBeans(entities['sensor.coffee_beans'])?.remainingG).toBeGreaterThan(0);
      expect(parseCoffeeBrews(entities['sensor.coffee_brews'])?.brews).toHaveLength(22);
      expect(parseCoffeeRecipes(entities['sensor.coffee_recipes'])?.recipes).toHaveLength(scenario.endsWith('tea') ? 8 : 4);
      expect(parseCoffeeAdvice(entities['sensor.coffee_advice'])).not.toBeNull();
    });
  }

  it('live plays the brew second by second, Pour 3/4 at 1:28, and ends ready', () => {
    const start = coffeeDemo('live', ANCHOR, ANCHOR);
    const state = parseCoffeeState(start.entities['sensor.coffee_state'])!;
    const live = parseCoffeeLive(start.entities['sensor.coffee_live'])!;
    expect(state.phase).toBe('brewing');
    expect(stageLabel(state.pour, state.poursTotal)).toBe('Pour 3/4');
    expect(live.cup).toHaveLength(89);
    expect(parseCoffeeLive(coffeeDemo('live', ANCHOR, ANCHOR + 10_000).entities['sensor.coffee_live'])!.cup).toHaveLength(99);
    const later = parseCoffeeState(coffeeDemo('live', ANCHOR, ANCHOR + 130_000).entities['sensor.coffee_state'])!;
    expect(later.phase).toBe('ready');
    expect(later.cupG).toBeGreaterThan(200);
  });

  it('carries a plausible tank in every scenario, a low one in water_low and none known in water_unknown', () => {
    for (const scenario of COFFEE_DEMO_SCENARIOS) {
      const tank = parseCoffeeState(coffeeDemo(scenario, ANCHOR, ANCHOR + 2000).entities['sensor.coffee_state'])!;
      if (scenario === 'water_unknown') {
        expect(tank.tankLeftMl, scenario).toBeNull();
        expect(tank.tankFilledAtMs, scenario).toBeNull();
      } else {
        expect(tank.tankLeftMl, scenario).toBeGreaterThanOrEqual(0);
        expect(tank.tankLeftMl, scenario).toBeLessThanOrEqual(946);
        expect(tank.tankFilledAtMs, scenario).toBeLessThan(ANCHOR);
      }
    }
    const low = parseCoffeeState(coffeeDemo('water_low', ANCHOR, ANCHOR).entities['sensor.coffee_state'])!;
    expect(low.phase).toBe('idle');
    expect(low.tankLeftMl).toBe(150);
    expect(
      waterShort(low, usualRecipe(parseCoffeeRecipes(coffeeDemo('water_low', ANCHOR, ANCHOR).entities['sensor.coffee_recipes'])))
    ).toEqual({
      leftMl: 150,
      needMl: 315,
    });
    const quiet = parseCoffeeState(coffeeDemo('idle', ANCHOR, ANCHOR).entities['sensor.coffee_state'])!;
    expect(waterShort(quiet, { totalMl: 255 })).toBeNull();
  });

  it('lost link leaves the seconds after the last fresh one empty', () => {
    const live = parseCoffeeLive(coffeeDemo('lost_link', ANCHOR, ANCHOR).entities['sensor.coffee_live'])!;
    expect(live.status).toBe('stale');
    expect(live.cup[60]).not.toBeNull();
    expect(live.cup.slice(61)).toEqual(new Array(live.cup.length - 61).fill(null));
  });

  it('the usual band is ready with seven brews; building has none', () => {
    const ready = parseCoffeeBaseline(coffeeDemo('idle', ANCHOR, ANCHOR).entities['sensor.coffee_baseline'])!;
    expect(ready.n).toBe(7);
    expect(ready.cupLo.length).toBeGreaterThan(90);
    expect(ready.planStepS).toBe(1);
    expect(parseCoffeeBaseline(coffeeDemo('building', ANCHOR, ANCHOR).entities['sensor.coffee_baseline'])!.status).toBe('building');
  });

  it('says who made the brews, as many as the ledger holds with nobody named last, and who filled the tank', () => {
    const brews = parseCoffeeBrews(coffeeDemo('idle', ANCHOR, ANCHOR).entities['sensor.coffee_brews'])!;
    const countOf = (who: string) => brews.whoBrews.find(item => item.who === who)?.count ?? 0;
    expect(brews.whoBrews.reduce((sum, item) => sum + item.count, 0)).toBe(brews.brews.length);
    expect(brews.whoBrews[brews.whoBrews.length - 1].who).toBe('none');
    for (const who of ['mikkel', 'kristine', 'claudia'] as const)
      expect(countOf(who), who).toBe(brews.brews.filter(brew => brew.who === who).length);
    expect(brews.whoFills.length).toBeGreaterThan(0);
  });

  it('tea and two_bags_tea add the four teas of the live library, for the tea cup, to the coffees', () => {
    for (const scenario of ['tea', 'two_bags_tea'] as const) {
      const all = parseCoffeeRecipes(coffeeDemo(scenario, ANCHOR, ANCHOR).entities['sensor.coffee_recipes'])!.recipes;
      expect(all.filter(recipe => recipe.cup === 'Tea').map(recipe => recipe.name)).toEqual([
        'Black tea',
        'Green tea',
        'Herbal tea',
        'Oolong tea',
      ]);
    }
    expect(parseCoffeeBeans(coffeeDemo('two_bags_tea', ANCHOR, ANCHOR).entities['sensor.coffee_beans'])!.bags).toHaveLength(2);
  });

  it('carries recent curves for the history', () => {
    const { recent } = coffeeDemo('idle', ANCHOR, ANCHOR);
    expect(Object.keys(recent!.curves).length).toBe(21);
    expect(recent!.bands.bl1.n).toBe(7);
  });

  it('two_bags and the scenarios of the usual open the usual Daybreak next to Signature Brew, each with a recipe of its name', () => {
    for (const scenario of ['two_bags', 'two_bags_ready', 'two_bags_stopped', 'two_bags_trial_brewed'] as const) {
      const { entities } = coffeeDemo(scenario, ANCHOR, ANCHOR + 2000);
      const beans = parseCoffeeBeans(entities['sensor.coffee_beans'])!;
      const recipes = parseCoffeeRecipes(entities['sensor.coffee_recipes'])!;
      expect(
        beans.bags.map(bag => [bag.beanName, bag.recipeId]),
        scenario
      ).toEqual([
        ['Signature Brew', '4567890'],
        ['Daybreak', '1234567'],
      ]);
      expect(
        bagBrews(beans, recipes).map(item => [item.bag.beanName, item.recipe?.name, item.usual]),
        scenario
      ).toEqual([
        ['Daybreak', 'Daybreak', true],
        ['Signature Brew', 'Signature Brew', false],
      ]);
      expect(parseCoffeeBrews(entities['sensor.coffee_brews'])!.brews[0].beanName, scenario).toBe('Daybreak');
      expect(parseCoffeeState(entities['sensor.coffee_state'])!.beanName, scenario).toBe('Daybreak');
    }
    expect(parseCoffeeState(coffeeDemo('two_bags', ANCHOR, ANCHOR).entities['sensor.coffee_state'])!.phase).toBe('idle');
    expect(parseCoffeeState(coffeeDemo('two_bags_ready', ANCHOR, ANCHOR).entities['sensor.coffee_state'])!.phase).toBe('ready');
    expect(parseCoffeeState(coffeeDemo('two_bags_stopped', ANCHOR, ANCHOR).entities['sensor.coffee_state'])!.phase).toBe('stopped');
    expect(parseCoffeeState(coffeeDemo('two_bags_trial_brewed', ANCHOR, ANCHOR).entities['sensor.coffee_state'])!.phase).toBe('idle');
  });

  it('two_bags_brewing and two_bags_signature_ready brew the Signature recipe, which the usual baseline is not of', () => {
    for (const scenario of ['two_bags_brewing', 'two_bags_signature_ready'] as const) {
      const { entities } = coffeeDemo(scenario, ANCHOR, ANCHOR + 2000);
      const state = parseCoffeeState(entities['sensor.coffee_state'])!;
      const baseline = parseCoffeeBaseline(entities['sensor.coffee_baseline'])!;
      expect([state.beanName, state.beanId, state.recipeId], scenario).toEqual(['Signature Brew', 'b4', '4567890']);
      expect(state.inBand, scenario).toBeNull();
      expect(brewBaseline(state, baseline), scenario).toEqual({ baseline: null, foreign: true });
      expect(brewRecipe(state, parseCoffeeRecipes(entities['sensor.coffee_recipes'])!, true)?.name, scenario).toBe('Signature Brew');
      expect(parseCoffeeLive(entities['sensor.coffee_live'])!.planPours, scenario).toHaveLength(5);
    }
    const brewing = parseCoffeeState(coffeeDemo('two_bags_brewing', ANCHOR, ANCHOR).entities['sensor.coffee_state'])!;
    expect([brewing.phase, brewing.pour, brewing.poursTotal]).toEqual(['brewing', 3, 5]);
    const ready = coffeeDemo('two_bags_signature_ready', ANCHOR, ANCHOR).entities;
    expect(parseCoffeeState(ready['sensor.coffee_state'])!.phase).toBe('ready');
    expect(parseCoffeeBrews(ready['sensor.coffee_brews'])!.brews[0]).toMatchObject({
      beanName: 'Signature Brew',
      recipeName: 'Signature Brew',
    });
  });

  it('every other scenario brews the usual beans and recipe the baseline is of', () => {
    for (const scenario of COFFEE_DEMO_SCENARIOS.filter(name => name !== 'two_bags_brewing' && name !== 'two_bags_signature_ready')) {
      const { entities } = coffeeDemo(scenario, ANCHOR, ANCHOR + 2000);
      const state = parseCoffeeState(entities['sensor.coffee_state'])!;
      const baseline = parseCoffeeBaseline(entities['sensor.coffee_baseline'])!;
      expect(brewBaseline(state, baseline).foreign, scenario).toBe(false);
    }
  });

  it('every other scenario has the one bag its top-level fields describe', () => {
    for (const scenario of COFFEE_DEMO_SCENARIOS.filter(name => !name.startsWith('two_bags'))) {
      const beans = parseCoffeeBeans(coffeeDemo(scenario, ANCHOR, ANCHOR).entities['sensor.coffee_beans'])!;
      expect(
        beans.bags.map(bag => bag.beanName),
        scenario
      ).toEqual([beans.beanName]);
    }
  });
});
