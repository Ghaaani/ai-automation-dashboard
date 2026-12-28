import { useId, useRef, useState } from 'react';
import type { Graph, GraphNode } from '@/api/types';
import { ancestors } from '@/workflow/graph';
import { labelOf, outputsOf } from '@/workflow/steps';
import { Icon } from '@/ui/icons';

/** A text box in which answers of earlier steps can be put with a press, without knowing the {{…}} form. */
export function PlaceField({ label, hint, value, onChange, graph, node, rows, placeholder, hideLabel }: {
  label: string; hint?: string; value: string; onChange: (value: string) => void; graph: Graph; node: GraphNode; rows?: number; placeholder?: string; hideLabel?: boolean;
}) {
  const id = useId();
  const box = useRef<HTMLTextAreaElement & HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const before = ancestors(graph, node.id);
  const choices = graph.nodes.filter((n) => before.has(n.id) && outputsOf(n).length);

  const insert = (place: string) => {
    const at = box.current?.selectionStart ?? value.length;
    const end = box.current?.selectionEnd ?? at;
    const text = `{{${place}}}`;
    onChange(value.slice(0, at) + text + value.slice(end));
    setOpen(false);
    requestAnimationFrame(() => {
      box.current?.focus();
      box.current?.setSelectionRange(at + text.length, at + text.length);
    });
  };

  const props = { id, ref: box, value, placeholder, onChange: (e: { target: { value: string } }) => onChange(e.target.value), 'aria-describedby': hint ? `${id}-hint` : undefined, spellCheck: false };

  return (
    <div className="relative">
      <div className="flex items-end justify-between gap-2">
        <label htmlFor={id} className={hideLabel ? 'sr-only' : 'label'}>{label}</label>
        {choices.length > 0 && !hideLabel && <Insert open={open} toggle={() => setOpen(!open)} />}
      </div>
      <div className={hideLabel ? 'flex gap-1' : undefined}>
        {rows ? <textarea {...props} rows={rows} className="field" /> : <input {...props} className="field" />}
        {choices.length > 0 && hideLabel && <Insert open={open} toggle={() => setOpen(!open)} small />}
      </div>
      {hint && <p id={`${id}-hint`} className="hint mt-1">{hint}</p>}
      {open && (
        <div className="rise mt-1 max-h-64 overflow-y-auto rounded-plate border-2 border-track bg-sheet p-2" role="group" aria-label="Answers of earlier steps">
          {choices.map((n) => (
            <div key={n.id} className="mb-2 last:mb-0">
              <p className="text-sm font-semibold">{labelOf(n)}</p>
              <div className="flex flex-wrap gap-1.5">
                {outputsOf(n).map((field) => <button key={field} type="button" className="mono rounded-[2px] bg-sheet-2 px-1.5 py-1 hover:bg-press hover:text-press-ink" onClick={() => insert(`${n.id}.${field}`)}>{field}</button>)}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Insert({ open, toggle, small }: { open: boolean; toggle: () => void; small?: boolean }) {
  return (
    <button type="button" className={small ? 'btn btn-icon' : 'btn btn-small btn-plain mb-0.5 !min-h-7 !px-1.5 text-sm'} aria-expanded={open} aria-label="Insert an answer of an earlier step" title="Insert an answer of an earlier step" onClick={toggle}>
      <Icon name="plus" size={14} />{!small && 'Insert answer'}
    </button>
  );
}
