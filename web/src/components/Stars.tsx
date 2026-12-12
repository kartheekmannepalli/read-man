import { StarIcon } from './Icons';

const WORDS = ['', 'Disliked it', 'Not for me', 'It was OK', 'Liked it', 'Loved it'];

/** Five tappable stars. Tapping the current rating clears it. */
export function Stars({ value, onChange, size = 22, label = true }: { value: number | null; onChange: (v: number | null) => void; size?: number; label?: boolean }) {
  return (
    <div className="stars" role="radiogroup" aria-label="My rating">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          role="radio"
          aria-checked={value === n}
          className={`star${(value ?? 0) >= n ? ' is-on' : ''}`}
          onClick={() => onChange(value === n ? null : n)}
          aria-label={`${n} star${n > 1 ? 's' : ''}: ${WORDS[n]}`}
          title={WORDS[n]}
        >
          <StarIcon size={size} filled={(value ?? 0) >= n} />
        </button>
      ))}
      {label && <span className="stars-word">{value ? WORDS[value] : ''}</span>}
    </div>
  );
}
