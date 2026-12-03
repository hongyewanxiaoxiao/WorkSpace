import type { ComponentPropsWithoutRef } from 'react';

export function Checkmark() {
  return (
    <svg className="checkmark" aria-hidden="true" width="15" height="15" viewBox="0 0 16 16" fill="none">
      <path d="M2.75 8.15 6.3 11.55 13.25 4.65" pathLength="1" stroke="currentColor"
        strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Checkbox(props: Omit<ComponentPropsWithoutRef<'input'>, 'type'>) {
  return (
    <span className="check-control">
      <input {...props} type="checkbox" />
      <Checkmark />
    </span>
  );
}
