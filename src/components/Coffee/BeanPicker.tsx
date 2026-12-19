import type { CSSProperties } from 'react';
import { Icon } from '@iconify/react';
import type { CoffeeBag } from '../../coffee/model';
import { bagName } from '../../coffee/view';
import type { BrewStart } from './useBrewStart';

const accent = (color: string) => ({ '--bean': color }) as CSSProperties;

/** What is left of a bag, in the units the household counts in: cups, else grams. */
function leftOf(bag: CoffeeBag): string | null {
  if (bag.brewsLeft != null) return `≈${bag.brewsLeft} cup${bag.brewsLeft === 1 ? '' : 's'} left`;
  return bag.remainingG != null ? `≈${Math.round(bag.remainingG)} g left` : null;
}

/** The accent of the usual's card where no bags are to be told apart, and of Tea: neither is a bean colour. */
const USUAL_COLOR = '#d4956a';
const TEA_COLOR = '#bef264';

/** Which beans or tea the next cup is made from, asked before the hold. Two or more open bags give a card each, none picked
 * to begin with; fewer give one card for the usual, on until Tea is picked. With teas in the library a Tea card follows, and
 * once it is on the teas line up under the cards to pick from. Otherwise the recipe the pick brews is named there, in its
 * colour. */
export function BeanPicker({ brew, size, className = '' }: { brew: BrewStart; size: 'md' | 'xl'; className?: string }) {
  const { pick, tea, teas } = brew;
  const card = (key: string, on: boolean, color: string, name: string, small: string | null, onClick: () => void, low = false) => (
    <button
      key={key}
      type='button'
      role='radio'
      aria-checked={on}
      className={`coffee-bean ${on ? 'is-on' : ''} ${low ? 'is-low' : ''}`}
      style={accent(color)}
      disabled={brew.pending}
      onClick={onClick}
    >
      <span className='coffee-bean-tx'>
        <b>{name}</b>
        {small && <small>{small}</small>}
      </span>
      {on && <Icon icon='mdi:check-circle' className='coffee-bean-check' aria-hidden='true' />}
    </button>
  );
  const cards =
    brew.bags.length > 0
      ? brew.bags.map(item =>
          card(
            item.bag.beanId,
            pick?.bag.beanId === item.bag.beanId,
            item.color,
            item.bag.beanName,
            leftOf(item.bag),
            () => brew.setPick(item.bag.beanId),
            item.bag.low
          )
        )
      : [card('usual', tea == null, USUAL_COLOR, brew.usual?.name ?? 'Coffee', 'The usual', () => brew.setPick(null))];
  const teaCard =
    teas.length > 0
      ? card('tea', tea != null, TEA_COLOR, 'Tea', tea?.recipe?.name ?? `${teas.length} tea${teas.length === 1 ? '' : 's'}`, () =>
          brew.pickTea(tea?.recipe?.id ?? null)
        )
      : null;
  return (
    <div className={`coffee-picker is-${size} ${className}`}>
      <div className='coffee-picker-cards' role='radiogroup' aria-label='Beans or tea'>
        {cards}
        {teaCard}
      </div>
      {tea && teas.length > 1 ? (
        <div className='coffee-teas' role='radiogroup' aria-label='Tea' style={accent(TEA_COLOR)}>
          {teas.map(recipe => {
            const on = tea.recipe?.id === recipe.id;
            return (
              <button
                key={recipe.id}
                type='button'
                role='radio'
                aria-checked={on}
                className={`coffee-tea ${on ? 'is-on' : ''}`}
                disabled={brew.pending}
                onClick={() => brew.pickTea(recipe.id)}
              >
                <Icon icon={on ? 'mdi:check' : 'mdi:leaf'} aria-hidden='true' />
                {recipe.name}
              </button>
            );
          })}
        </div>
      ) : (
        <div className='coffee-picker-recipe' style={pick ? accent(pick.color) : undefined} aria-live='polite'>
          {pick ? bagName(pick) : ''}
        </div>
      )}
    </div>
  );
}
