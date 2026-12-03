import type { CSSProperties } from 'react';

export function GlassRange({ label, value, min = 0, max, unit, disabled, onChange }: {
  label: string; value: number; min?: number; max: number; unit: string; disabled?: boolean; onChange: (value: number) => void;
}) {
  return (
    <label className="glass-slider">
      <span>{label}</span>
      <span className="slider-control" style={{ '--range-fraction': (value - min) / (max - min) } as CSSProperties}>
        <input type="range" aria-label={label} aria-valuetext={value + (unit === 'px' ? ' 像素' : '%')}
          min={min} max={max} value={value} disabled={disabled}
          onPointerDown={event => { delete event.currentTarget.dataset.dragging; }}
          onPointerMove={event => {
            if (event.buttons === 1 && !event.currentTarget.hasAttribute('data-dragging')) event.currentTarget.dataset.dragging = '';
          }}
          onChange={event => onChange(event.target.valueAsNumber)} />
        <span className="slider-rail" aria-hidden="true"><span className="slider-fill" />
          <span className="slider-travel"><span className="slider-thumb" /></span>
        </span>
      </span>
      <output>{value}{unit}</output>
    </label>
  );
}
