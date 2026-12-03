import type { ReactNode } from 'react';

export function Disclosure({ open, children }: { open: boolean; children: ReactNode }) {
  return (
    <div className="inline-disclosure" {...{ inert: open ? undefined : '' }}>
      <div>{children}</div>
    </div>
  );
}
