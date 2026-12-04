import React, { createContext, useContext, useLayoutEffect, useRef } from 'react';
import { FloatingRim } from '../../appearance/FloatingRim';
import { createPortal } from 'react-dom';

interface DialogProps {
  title: string;
  children: React.ReactNode;
  onClose: () => void;
  className?: string;
}

const PortalContainer = createContext<React.RefObject<HTMLDivElement> | null>(null);
export function usePickerPortal() {
  return useContext(PortalContainer) ?? document.querySelector<HTMLElement>('.app-shell');
}

export function Dialog({ title, children, onClose, className = '' }: DialogProps) {
  const panel = useRef<HTMLElement>(null);
  const overlay = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const layer = overlay.current!, shell = layer.parentElement!, previous = document.activeElement;
    const mountSeq = String((Number(shell.dataset.modalSeq) || 0) + 1);
    shell.dataset.modalSeq = mountSeq;
    for (const stale of shell.querySelectorAll<HTMLElement>(':scope > .dialog-leaving')) stale.remove();
    function syncBackground() {
      const current = shell.querySelectorAll<HTMLElement>(':scope > [data-modal-open]');
      const top = current[current.length - 1];
      for (const target of shell.querySelectorAll<HTMLElement>(':scope > :is(.app-content,.app-sidebar,.skip-content,[data-modal-open])')) {
        target.inert = Boolean(top && target !== top);
      }
    }
    layer.dataset.modalOpen = '';
    syncBackground();
    const target = panel.current?.querySelector<HTMLElement>('[data-initial-focus]') ?? panel.current;
    target?.focus({ preventScroll: true });
    return () => {
      delete layer.dataset.modalOpen;
      syncBackground();
      if (previous instanceof HTMLElement && previous.isConnected && !previous.closest('[inert]')) previous.focus({ preventScroll: true });
      if (!layer.isConnected || document.documentElement.dataset.reduced === 'true') return;
      queueMicrotask(() => {
        if (layer.isConnected || !shell.isConnected || shell.dataset.modalSeq !== mountSeq) return;
        layer.inert = true;
        layer.setAttribute('aria-hidden','true');
        layer.classList.add('dialog-leaving');
        layer.querySelectorAll('[id],[role]').forEach(el => { el.removeAttribute('id'); el.removeAttribute('role'); });
        shell.append(layer);
        setTimeout(() => layer.remove(), 160);
      });
    };
  },[]);

  const keyDown = (event: React.KeyboardEvent) => {
    if (event.nativeEvent.isComposing || event.defaultPrevented || (event.target instanceof Element && event.target.closest('.picker-popup'))) return;
    if (event.key === 'Escape') {
      event.stopPropagation();
      onClose();
    } else if (event.key === 'Tab') {
      const elements = Array.from(panel.current?.querySelectorAll<HTMLElement>(
        'button,input,textarea,select,a[href],summary,[tabindex]:not([tabindex="-1"])'
      ) ?? []).filter(element =>
        element.tabIndex >= 0 && !element.matches(':disabled') && !element.closest('[inert]') && element.getClientRects().length > 0
      );
      const first = elements[0];
      const last = elements[elements.length - 1];
      const focused = document.activeElement;
      if (!first) {
        event.preventDefault();
        panel.current?.focus();
      } else if (event.shiftKey && (focused === first || focused === panel.current)) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && focused === last) {
        event.preventDefault();
        first?.focus();
      }
    }
  };

  return createPortal(
    <div ref={overlay} className="modal-overlay" onMouseDown={event => { if (event.target === event.currentTarget && event.button === 0) onClose(); }}>
      <section ref={panel} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}
        className={`modal-panel ${className}`} onKeyDown={keyDown}>
        <PortalContainer.Provider value={overlay}>
        {className?.includes('appearance-popover') ? <><FloatingRim/><div className="appearance-scroll">{children}</div></> : children}
        </PortalContainer.Provider>
      </section>
    </div>,
    document.querySelector('.app-shell') ?? document.body
  );
}
