import { useState } from 'react';
import { adjusted, cupAdjustSent, cupAdjustUnsent, useCupAdjust } from '../../coffee/adjust';
import { sendCoffeeCommand, type CoffeeCommands } from '../../coffee/command';
import type { CoffeeAdvice, CoffeeBeans, CoffeeRecipes, CoffeeState, Recipe } from '../../coffee/model';
import { bagBrews, brewBasis, teaRecipes, type BagBrew, type TeaPick } from '../../coffee/view';
import { useWaterGuard } from './useWaterGuard';

/** The brew pending since a hold, until the coffee app answers or 50 s pass. */
const START_WAIT_MS = 50_000;

/** What the next cup is made from, chosen before the hold: a bag, or a tea. */
export interface BeanChoice {
  /** A bag with a recipe of its name each, once two or more have one; none otherwise. */
  bags: BagBrew[];
  /** The library's teas; with any, Tea is offered next to the beans. */
  teas: Recipe[];
  pick: BagBrew | null;
  /** Tea is on instead of beans, with the tea picked under it. */
  tea: TeaPick | null;
  /** A bag, or with `null` the usual coffee again. */
  setPick: (beanId: string | null) => void;
  /** Tea on, with this tea picked, or none picked yet. A library of one tea picks it. */
  pickTea: (recipeId: string | null) => void;
}

/** Nothing to choose: one bag, or none with a recipe, and no tea. */
export const NO_BEAN_CHOICE: BeanChoice = { bags: [], teas: [], pick: null, tea: null, setPick: () => {}, pickTea: () => {} };

type Picked = { kind: 'bag'; id: string } | { kind: 'tea'; id: string | null };

/** The beans or tea picked for the next cup on a screen. Nothing is picked to begin with, and the pick is forgotten as soon
 * as `active` is false: when the screen is closed or left for a brew under way. */
export function useBeanChoice(
  beans: Pick<CoffeeBeans, 'bags'> | null,
  recipes: Pick<CoffeeRecipes, 'recipes' | 'usualId'> | null,
  active: boolean
): BeanChoice {
  const bags = bagBrews(beans, recipes);
  const teas = teaRecipes(recipes);
  const [picked, setPicked] = useState<Picked | null>(null);
  if (!active && picked != null) setPicked(null);
  const now = active ? picked : null;
  const pick = now?.kind === 'bag' ? (bags.find(item => item.bag.beanId === now.id) ?? null) : null;
  const tea: TeaPick | null =
    now?.kind === 'tea' && teas.length > 0
      ? { recipe: teas.find(recipe => recipe.id === now.id) ?? (teas.length === 1 ? teas[0] : null) }
      : null;
  return {
    bags,
    teas,
    pick,
    tea,
    setPick: beanId => setPicked(beanId == null ? null : { kind: 'bag', id: beanId }),
    pickTea: recipeId => setPicked({ kind: 'tea', id: recipeId }),
  };
}

/** What starts the next cup: the selected recipe as the held adjustment makes it, the queued trial, the water check and
 * the start itself. Each screen that offers a start calls it once, so the card and the stage start a cup alike. With a
 * bean `choice` the cup is the picked bag's recipe, and nothing starts before one is picked. A picked tea starts as its own
 * recipe, with no beans. The usual's held adjustment and queued trial belong to the usual's own beans only. */
export function useBrewStart(
  state: CoffeeState,
  usual: Recipe | null,
  advice: CoffeeAdvice | null,
  nowMs: number,
  choice: BeanChoice = NO_BEAN_CHOICE
) {
  const { bags, teas, pick, tea } = choice;
  const { recipe, onUsual, asking, tea: isTeaCup } = brewBasis(usual, bags, pick, tea);
  const held = useCupAdjust(usual);
  const adjust = onUsual ? held : null;
  const cup = recipe && adjust ? adjusted(recipe, adjust) : recipe;
  const water = useWaterGuard(state, cup);
  const trial = onUsual && advice?.status === 'trial_queued' ? advice : null;
  const [base, setBase] = useState(false);
  const [sent, setSent] = useState<{ atMs: number; phase: string } | null>(null);
  const pending = state.phase === 'starting' || (sent != null && sent.phase === state.phase && nowMs - sent.atMs < START_WAIT_MS);
  const ask = asking ? (tea ? 'Pick a tea first' : 'Pick beans first') : null;
  const label = ask
    ? ask
    : adjust
      ? 'Hold 1 s · adjusted'
      : trial
        ? base
          ? `Hold 1 s · grind ${trial.from ?? usual?.grind ?? ''}`
          : 'Hold 1 s · trial'
        : 'Hold 1 s to brew';
  const begin = () => {
    const data: CoffeeCommands['start'] =
      isTeaCup && recipe
        ? { variant: 'other', recipe_id: recipe.id }
        : adjust
          ? { variant: 'tweak', ...adjust }
          : { variant: trial && base ? 'base' : 'usual' };
    setSent({ atMs: Date.now(), phase: state.phase });
    if (adjust) cupAdjustSent(state.brewId);
    void sendCoffeeCommand('start', pick ? { ...data, bean_id: pick.bag.beanId } : data).catch(() => {
      setSent(null);
      if (adjust) cupAdjustUnsent();
    });
  };
  return {
    state,
    usual,
    recipe,
    cup,
    adjust,
    trial,
    base,
    setBase,
    water,
    pending,
    label,
    begin,
    bags,
    teas,
    pick,
    tea,
    isTea: isTeaCup,
    ask,
    needsPick: asking,
    onUsual,
    setPick: choice.setPick,
    pickTea: choice.pickTea,
  };
}

export type BrewStart = ReturnType<typeof useBrewStart>;
