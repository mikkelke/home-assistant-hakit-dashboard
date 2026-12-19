/** A row of choices of which one is picked, like the chart ranges. */
export function Segment<K extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { key: K; label: string }[];
  value: K;
  onChange: (key: K) => void;
  label: string;
}) {
  return (
    <div className='body-segment' role='tablist' aria-label={label}>
      {options.map(o => (
        <button
          key={o.key}
          type='button'
          role='tab'
          aria-selected={value === o.key}
          className={value === o.key ? 'is-active' : undefined}
          onClick={() => onChange(o.key)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
