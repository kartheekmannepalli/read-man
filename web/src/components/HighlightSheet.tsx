import { useEffect, useRef, useState } from 'react';
import type { Highlight } from '@shared';

export type SheetState = { mode: 'new'; text: string } | { mode: 'edit'; highlight: Highlight };

/** Bottom sheet for adding a note to a new highlight, or editing/removing an existing one. */
export function HighlightSheet({
  state,
  onSave,
  onRemove,
  onClose,
}: {
  state: SheetState;
  onSave: (note: string) => void;
  onRemove?: () => void;
  onClose: () => void;
}) {
  const quote = state.mode === 'new' ? state.text : state.highlight.text;
  const [note, setNote] = useState(state.mode === 'edit' ? (state.highlight.note ?? '') : '');
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (state.mode === 'new') ref.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', esc);
    return () => removeEventListener('keydown', esc);
  }, [state.mode, onClose]);

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={state.mode === 'new' ? 'Add a note' : 'Highlight'} onClick={(e) => e.stopPropagation()}>
        <blockquote className="sheet-quote">{quote}</blockquote>
        <label htmlFor="hl-note" className="field-label">
          Note
        </label>
        <textarea id="hl-note" ref={ref} rows={3} value={note} placeholder="Why this stood out (optional)" onChange={(e) => setNote(e.target.value)} />
        <div className="sheet-actions">
          {onRemove && (
            <button className="btn-text muted-btn" onClick={onRemove}>
              Remove highlight
            </button>
          )}
          <span style={{ flex: 1 }} />
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={() => onSave(note)}>
            {state.mode === 'new' ? 'Save highlight' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  );
}
