import { useState } from 'react';
import { Icon } from '@iconify/react';
import { ratioOf, setCupAdjust, useCupAdjust } from '../../coffee/adjust';
import { ADVISOR_REPLY_MAX, BEAN_NAME_MAX, cleanBeanName, nameableBeans, openRecipe, sendCoffeeCommand } from '../../coffee/command';
import { BEANS_TOP_UP_G } from '../../coffee/entities';
import {
  adviceFieldWord,
  formatMinSec,
  type BrewRecord,
  type CoffeeAdvice,
  type CoffeeBag,
  type CoffeeBaseline,
  type CoffeeBeans,
  type Recipe,
} from '../../coffee/model';
import { useCoffeeRecent } from '../../coffee/useCoffee';
import { formatDayMonth, recipeLine } from '../../coffee/view';
import { formatHomeClock } from '../../energy/homeTime';
import { series } from './chart';
import { Glyph } from './Glyph';
import { Chip, CoffeeSheet, PersonFace } from './parts';
import { Spark } from './Spark';
import { TasteDot } from './taste';

function Stepper({
  label,
  value,
  unit,
  step,
  min,
  max,
  format = String,
  onChange,
}: {
  label: string;
  value: number;
  unit?: string;
  step: number;
  min: number;
  max: number;
  format?: (value: number) => string;
  onChange: (value: number) => void;
}) {
  const set = (next: number) => onChange(Math.min(max, Math.max(min, Math.round(next / step) * step)));
  return (
    <div className='coffee-stepper'>
      <span className='coffee-stepper-label'>{label}</span>
      <button type='button' onClick={() => set(value - step)} disabled={value <= min} aria-label={`${label} down`}>
        <Icon icon='mdi:minus' />
      </button>
      <b>
        {format(value)}
        {unit && <small>{unit}</small>}
      </b>
      <button type='button' onClick={() => set(value + step)} disabled={value >= max} aria-label={`${label} up`}>
        <Icon icon='mdi:plus' />
      </button>
    </div>
  );
}

/** Dose, ratio, grind and temperature for the next cup only; the recipe stays as it is. Apply holds them, and the brew
 * button starts that cup with them. */
export function AdjustSheet({ recipe, onClose }: { recipe: Recipe | null; onClose: () => void }) {
  const base = {
    dose: recipe?.doseG ?? 15,
    ratio: ratioOf(recipe) ?? 16,
    grind: recipe?.grind ?? 46,
    temp: Math.round(recipe?.pours[0]?.tempC ?? 93),
  };
  const held = useCupAdjust(recipe);
  const [dose, setDose] = useState(held?.dose ?? base.dose);
  const [ratio, setRatio] = useState(held?.ratio ?? base.ratio);
  const [grind, setGrind] = useState(held?.grind_size ?? base.grind);
  const [temp, setTemp] = useState(held?.temperature ?? base.temp);
  const apply = () => {
    setCupAdjust(recipe, {
      ...(dose !== base.dose ? { dose } : {}),
      ...(ratio !== base.ratio ? { ratio } : {}),
      ...(grind !== base.grind ? { grind_size: grind } : {}),
      ...(temp !== base.temp ? { temperature: temp } : {}),
    });
    onClose();
  };
  const reset = () => {
    setCupAdjust(recipe, null);
    onClose();
  };
  return (
    <CoffeeSheet
      icon='mdi:tune-variant'
      title='Adjust cup'
      subtitle={recipe?.name ?? undefined}
      historyKey='coffee-tweak'
      onClose={onClose}
    >
      <div className='coffee-sheet-stack'>
        <Stepper label='Dose' value={dose} unit='g' step={0.5} min={5} max={25} onChange={setDose} />
        <Stepper label='Ratio' value={ratio} step={0.5} min={10} max={20} format={value => `1:${value}`} onChange={setRatio} />
        <Stepper label='Grind' value={grind} step={1} min={1} max={80} onChange={setGrind} />
        <Stepper label='Temp' value={temp} unit='°' step={1} min={80} max={96} onChange={setTemp} />
        <p className='coffee-sheet-note'>
          {Math.round(dose * ratio)} ml water. Lower grind is finer. Only the next cup; save it to the recipe while it brews.
        </p>
        <div className='coffee-row'>
          {held && (
            <button type='button' className='coffee-btn is-ghost' onClick={reset}>
              Reset
            </button>
          )}
          <button type='button' className='coffee-btn is-green is-grow' onClick={apply}>
            <Icon icon='mdi:check' aria-hidden='true' />
            Apply
          </button>
        </div>
      </div>
    </CoffeeSheet>
  );
}

const POUR_TONES = ['sky', 'purple', 'green', 'copper', 'amber'];

export function RecipeRow({
  recipe,
  index,
  selected = false,
  onOpen,
}: {
  recipe: Recipe;
  index: number;
  selected?: boolean;
  onOpen: () => void;
}) {
  return (
    <button type='button' className={`coffee-rrow ${selected ? 'is-selected' : ''}`} aria-pressed={selected} onClick={onOpen}>
      <span className={`coffee-rrow-num is-${POUR_TONES[index % POUR_TONES.length]}`}>{recipe.pours.length || '·'}</span>
      <span className='coffee-rrow-tx'>
        <b>{recipe.name}</b>
        <small>{recipeLine(recipe)}</small>
      </span>
      {selected && <Icon icon='mdi:check' className='coffee-rrow-chev' aria-hidden='true' />}
    </button>
  );
}

/** Every recipe in the library. Picking a coffee makes it the recipe the big button brews; picking a tea puts it before the
 * hold. */
export function RecipesSheet({
  recipes,
  usualId,
  onTea,
  onClose,
}: {
  recipes: Recipe[];
  usualId: string | null;
  onTea: (recipeId: string) => void;
  onClose: () => void;
}) {
  const pick = (recipe: Recipe) => {
    if (recipe.id !== usualId) void openRecipe(recipe, onTea).catch(() => {});
    onClose();
  };
  return (
    <CoffeeSheet icon='mdi:book-open-variant' title='Recipes' historyKey='coffee-recipes' onClose={onClose}>
      {recipes.length === 0 ? (
        <p className='coffee-sheet-note'>No recipes in Home Assistant's xBloom library.</p>
      ) : (
        <div className='coffee-sheet-list'>
          {recipes.map((recipe, index) => (
            <RecipeRow key={recipe.id} recipe={recipe} index={index} selected={recipe.id === usualId} onOpen={() => pick(recipe)} />
          ))}
        </div>
      )}
    </CoffeeSheet>
  );
}

const TOP_UPS = [100, BEANS_TOP_UP_G, 500, 1000];

/** An open bag with its estimate, and Empty for when it ran out before the estimate said so. */
function BagRow({ bag, onEmpty }: { bag: CoffeeBag; onEmpty: () => void }) {
  const detail = [
    bag.remainingG != null ? `≈${Math.round(bag.remainingG)} g` : null,
    bag.addedAtMs != null ? `added ${formatDayMonth(bag.addedAtMs)}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <div className='coffee-bag'>
      <span className='coffee-face coffee-face--md is-bean'>
        <Glyph name='bean' />
      </span>
      <span className='coffee-bag-tx'>
        <b>{bag.beanName}</b>
        {detail && <small>{detail}</small>}
      </span>
      <button type='button' className='coffee-btn is-ghost' aria-label={`Empty ${bag.beanName}`} onClick={onEmpty}>
        Empty
      </button>
    </div>
  );
}

/** Beans went into a bag: how much, and which. The household nearly always opens a bag of new beans, so naming them is
 * the default. Beans already in an open bag top it up; the other open bags stay as they are. */
export function BeansSheet({ beans, onClose }: { beans: CoffeeBeans | null; onClose: () => void }) {
  const [grams, setGrams] = useState(BEANS_TOP_UP_G);
  const [beanId, setBeanId] = useState<string | null>('new');
  const [newName, setNewName] = useState('');
  const bags = beans?.bags ?? [];
  const known = beans?.knownBeans ?? [];
  const pickable = [
    ...known,
    ...bags.filter(bag => !known.some(bean => bean.id === bag.beanId)).map(bag => ({ id: bag.beanId, name: bag.beanName })),
  ];
  const naming = beanId === 'new';
  const cleaned = cleanBeanName(newName);
  const nameable = nameableBeans(cleaned);
  const name = naming ? cleaned : (pickable.find(bean => bean.id === beanId)?.name ?? beans?.beanName ?? null);
  const add = () => {
    void sendCoffeeCommand(
      'beans_add',
      naming && nameable ? { grams, new_name: cleaned } : beanId && beanId !== 'new' ? { grams, bean_id: beanId } : { grams }
    ).catch(() => {});
    onClose();
  };
  const empty = (bag: CoffeeBag) => {
    void sendCoffeeCommand('beans_empty', { bean_id: bag.beanId }).catch(() => {});
    onClose();
  };
  const amount = grams >= 1000 ? `${grams / 1000} kg` : `${grams} g`;
  return (
    <CoffeeSheet icon='mdi:plus' title='Added beans' historyKey='coffee-beans' onClose={onClose}>
      <div className='coffee-sheet-stack'>
        {bags.length > 0 && (
          <>
            <span className='coffee-lab'>Open {bags.length === 1 ? 'bag' : 'bags'}</span>
            <div className='coffee-sheet-list'>
              {bags.map(bag => (
                <BagRow key={bag.beanId} bag={bag} onEmpty={() => empty(bag)} />
              ))}
            </div>
          </>
        )}
        <div className='coffee-seg' role='radiogroup' aria-label='How much'>
          {TOP_UPS.map(value => (
            <button
              key={value}
              type='button'
              role='radio'
              aria-checked={grams === value}
              className={grams === value ? 'is-on' : ''}
              onClick={() => setGrams(value)}
            >
              {value >= 1000 ? `${value / 1000} kg` : `${value} g`}
            </button>
          ))}
        </div>
        <div className='coffee-sheet-list' role='radiogroup' aria-label='Which beans'>
          <button type='button' role='radio' aria-checked={naming} className='coffee-pick-row' onClick={() => setBeanId('new')}>
            <span className='coffee-face coffee-face--md is-bean'>
              <Icon icon='mdi:plus' aria-hidden='true' />
            </span>
            {naming ? (
              <input
                className='coffee-input'
                autoFocus
                value={newName}
                maxLength={BEAN_NAME_MAX}
                placeholder='Name of the new beans'
                onChange={event => setNewName(event.target.value)}
                onClick={event => event.stopPropagation()}
              />
            ) : (
              <span>New beans…</span>
            )}
          </button>
          {pickable.map(bean => (
            <button
              key={bean.id}
              type='button'
              role='radio'
              aria-checked={beanId === bean.id}
              className='coffee-pick-row'
              onClick={() => setBeanId(bean.id)}
            >
              <span className='coffee-face coffee-face--md is-bean'>
                <Glyph name='bean' />
              </span>
              <span>{bean.name}</span>
              {beanId === bean.id && <Icon icon='mdi:check' className='coffee-pick-check' aria-hidden='true' />}
            </button>
          ))}
        </div>
        {naming && newName.trim() !== '' && !nameable && <p className='coffee-sheet-note'>Needs a letter or digit, A to Z or 0 to 9.</p>}
        <button type='button' className='coffee-btn is-copper' onClick={add} disabled={naming && !nameable}>
          <Icon icon='mdi:plus' aria-hidden='true' />
          Added {amount}
          {name && (bags.length > 1 || name !== beans?.beanName) ? ` · ${name}` : ''}
        </button>
      </div>
    </CoffeeSheet>
  );
}

const CONFIDENCE: Record<string, string> = {
  low: 'Low confidence, so it suggests one trial, not a new usual.',
  medium: 'Medium confidence. Still one trial first; you decide after.',
  high: 'High confidence. Still one trial first; you decide after.',
};

/** Why the advisor suggests what it does: the brews it used, how sure it is, and room to answer in words. */
export function WhySheet({
  advice,
  brews,
  beanName,
  onClose,
}: {
  advice: CoffeeAdvice;
  brews: BrewRecord[];
  beanName: string | null;
  onClose: () => void;
}) {
  const { data: recent } = useCoffeeRecent(true, brews[0]?.id ?? null);
  const [reply, setReply] = useState('');
  const [sent, setSent] = useState(false);
  const field = adviceFieldWord(advice.field);
  const evidence = advice.brewIds.map(id => brews.find(brew => brew.id === id)).filter((brew): brew is BrewRecord => brew != null);
  const unknownBrewers = evidence.some(brew => brew.who == null);
  const id = advice.adviceId;
  const act = (op: 'trial_accept' | 'advice_dismiss') => {
    if (id) void sendCoffeeCommand(op, { advice_id: id }).catch(() => {});
    onClose();
  };
  const send = () => {
    const text = reply.trim().slice(0, ADVISOR_REPLY_MAX);
    if (!text || !id) return;
    void sendCoffeeCommand('advisor_reply', { advice_id: id, text }).catch(() => {});
    setReply('');
    setSent(true);
  };
  return (
    <CoffeeSheet
      icon='mdi:creation'
      tone='advisor'
      title={advice.to ? `Why ${field} ${advice.to}?` : 'Why'}
      subtitle={beanName ?? undefined}
      historyKey='coffee-why'
      onClose={onClose}
    >
      <div className='coffee-sheet-stack'>
        {advice.why && <p className='coffee-why-text'>{advice.why}</p>}
        {evidence.length > 0 && (
          <>
            <span className='coffee-lab'>Based on</span>
            <div className='coffee-hlist'>
              {evidence.map(brew => {
                const curve = recent?.curves[brew.id];
                return (
                  <div key={brew.id} className='coffee-hrow'>
                    <span className='coffee-hrow-w'>
                      {brew.atMs != null ? formatDayMonth(brew.atMs) : '—'}
                      <small>{brew.atMs != null ? formatHomeClock(brew.atMs) : ''}</small>
                    </span>
                    <Spark cup={curve ? series(curve.cup, curve.stepS) : null} width={56} height={22} />
                    <span className='coffee-hrow-nm'>
                      {brew.grind != null ? `Grind ${brew.grind}` : (brew.recipeName ?? 'The usual')}
                      <small>{brew.drawdownS != null ? `drawdown ${formatMinSec(brew.drawdownS)}` : ''}</small>
                    </span>
                    <TasteDot taste={brew.rating} />
                    <PersonFace person={brew.who} size='xs' />
                  </div>
                );
              })}
            </div>
          </>
        )}
        <p className='coffee-sheet-note'>
          {evidence.length} rating{evidence.length === 1 ? '' : 's'}
          {unknownBrewers ? ', partly from unknown brewers' : ''}. {CONFIDENCE[advice.confidence ?? 'low']}
        </p>
        {advice.thread.length > 0 && (
          <div className='coffee-thread'>
            {advice.thread.map((message, index) => (
              <p key={`${message.atMs}-${index}`} className={`coffee-msg is-${message.role}`}>
                {message.text}
              </p>
            ))}
          </div>
        )}
        {advice.status === 'suggested' && advice.to && (
          <div className='coffee-row'>
            <button type='button' className='coffee-btn is-purple is-grow' onClick={() => act('trial_accept')}>
              <Icon icon='mdi:check' aria-hidden='true' />
              Try {field} {advice.to} once
            </button>
            <button type='button' className='coffee-btn is-ghost' onClick={() => act('advice_dismiss')}>
              Not now
            </button>
          </div>
        )}
        <form
          className='coffee-reply'
          onSubmit={event => {
            event.preventDefault();
            send();
          }}
        >
          <Icon icon='mdi:chat-outline' aria-hidden='true' />
          <input
            className='coffee-input'
            value={reply}
            maxLength={ADVISOR_REPLY_MAX}
            placeholder={sent ? 'Sent. The advisor thinks again' : 'Tell the advisor something…'}
            onChange={event => setReply(event.target.value)}
            aria-label='Tell the advisor something'
          />
          {reply.trim() && (
            <button type='submit' className='coffee-reply-send' aria-label='Send'>
              <Icon icon='mdi:send' />
            </button>
          )}
        </form>
      </div>
    </CoffeeSheet>
  );
}

/** The baseline's spread in words: "3:23 ±8 s". */
export function SpreadChips({ baseline }: { baseline: CoffeeBaseline | null }) {
  if (!baseline || baseline.status !== 'ready') return null;
  return (
    <div className='coffee-row is-tight'>
      {baseline.totalSMedian != null && (
        <Chip icon='mdi:clock-outline' className='is-grow'>
          {formatMinSec(baseline.totalSMedian)} <span className='coffee-mute'>±{Math.round(baseline.totalSPm ?? 0)} s</span>
        </Chip>
      )}
      {baseline.cupGMedian != null && (
        <Chip icon='mdi:cup-outline' className='is-grow'>
          {Math.round(baseline.cupGMedian)} g <span className='coffee-mute'>±{Math.round(baseline.cupGPm ?? 0)}</span>
        </Chip>
      )}
      {baseline.drawdownSMedian != null && (
        <Chip className='is-grow'>
          dd {formatMinSec(baseline.drawdownSMedian)} <span className='coffee-mute'>±{Math.round(baseline.drawdownSPm ?? 0)} s</span>
        </Chip>
      )}
    </div>
  );
}
