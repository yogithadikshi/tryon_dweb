import React from 'react';

/** Numbers above everyone's head; tapping one puts the jewellery on that person. */
export function SubjectMarkers({ people, onSelect }) {
  if (people.length < 2) return null;
  return people.map(
    (p) =>
      p.x !== null && (
        <button
          key={p.id}
          type="button"
          aria-hidden="true"
          tabIndex={-1}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => onSelect(p.id)}
          style={{ left: `${p.x}%`, top: `${p.y}%` }}
          className={`absolute z-[25] -translate-x-1/2 -translate-y-1/2 w-8 h-8 rounded-full text-xs font-bold shadow border ${
            p.isPrimary
              ? 'bg-gold-300 text-[#091933] border-white'
              : 'bg-[#091933]/80 text-white border-white/50 hover:bg-[#091933]'
          }`}
        >
          {p.number}
        </button>
      )
  );
}

/**
 * Lets the user choose who wears the jewellery when several people are in view.
 * `people`: [{ id, number, isPrimary, x, y }], position above the head in percent of the stage
 * (null when outside the shown part of the photo).
 */
export default function SubjectPicker({ people, manual, paused, onSelect, onAuto }) {
  if (people.length < 2 && !paused) return null;
  return (
    <div
      role="group"
      aria-label="Who wears the jewellery?"
      className="studio-glass pointer-events-auto flex flex-wrap items-center justify-center gap-2 rounded-[22px] px-4 py-2 max-w-[620px]"
    >
      <span className="text-xs font-medium text-white">
        {paused
          ? people.length
            ? 'The wearer is not in view. Wait for them, or choose someone else:'
            : 'The wearer is not in view'
          : 'Jewellery on:'}
      </span>
      {people.map((p) => (
        <button
          key={p.id}
          type="button"
          aria-pressed={p.isPrimary}
          onClick={() => onSelect(p.id)}
          className={`rounded-full px-3 py-1 text-xs font-semibold border ${
            p.isPrimary
              ? 'bg-gold-300 text-[#091933] border-gold-300'
              : 'text-white border-white/30 hover:bg-white/10'
          }`}
        >
          Person {p.number}
        </button>
      ))}
      {manual && (
        <button
          type="button"
          onClick={onAuto}
          className="rounded-full px-3 py-1 text-xs font-medium text-white/80 underline"
        >
          Choose automatically
        </button>
      )}
    </div>
  );
}
