import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

type Toast = { id: string; message: string; type: 'success' | 'error' | 'info'; leaving?: boolean; retry?: () => void };
export type ShowToast = (message: string, type?: Toast['type'], retry?: () => void) => void;
const Dispatch = createContext<ShowToast | null>(null);

export function useShowToast() {
  const show = useContext(Dispatch);
  if (!show) throw new Error('A toast provider is required');
  return show;
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const show = useCallback<ShowToast>((message, type = 'success', retry) => {
    const toast = { id: crypto.randomUUID(), message, type, retry };
    setToasts(old => {
      const leaving = old.filter(t => t.leaving);
      const active = old.filter(t => !t.leaving && (t.message !== message || t.type !== type)).slice(-1);
      return [...leaving, ...active, toast];
    });
  }, []);
  const dismiss = useCallback((id: string) =>
    setToasts(old => old.map(t => t.id === id && !t.leaving ? { ...t, leaving: true } : t)), []);
  const discard = useCallback((id: string) => setToasts(old => old.filter(t => t.id !== id)), []);
  return <Dispatch.Provider value={show}>{children}<ToastContainer toasts={toasts} dismiss={dismiss} discard={discard}/></Dispatch.Provider>;
}

type ToastActions = { dismiss: (id: string) => void; discard: (id: string) => void };
function ToastItem({ toast, dismiss, discard }: { toast: Toast } & ToastActions) {
  useEffect(() => {
    const timer = window.setTimeout(() => (toast.leaving ? discard : dismiss)(toast.id),
      toast.leaving ? (document.documentElement.dataset.reduced === 'true' ? 0 : 160) : toast.type === 'error' ? 6500 : 3200);
    return () => clearTimeout(timer);
  }, [toast, dismiss, discard]);
  return (
    <div
      data-toast={toast.id} data-leaving={!!toast.leaving}
      {...{ inert: toast.leaving ? '' : undefined }}
      role={toast.type === 'error' ? 'alert' : 'status'}
      className={`pointer-events-auto flex items-center gap-3 px-4 py-3 rounded-lg shadow-lg border text-sm font-medium ${
        toast.type === 'success'
          ? 'bg-pane text-ink border-success-line'
          : toast.type === 'error'
          ? 'bg-pane text-ink border-danger-line'
          : 'bg-pane text-ink border-action-line'
      }`}
    >
      {toast.type === 'success' && <CheckCircle2 className="w-5 h-5 text-success-ink shrink-0" />}
      {toast.type === 'error' && <AlertCircle className="w-5 h-5 text-danger-ink shrink-0" />}
      {toast.type === 'info' && <Info className="w-5 h-5 text-action-ink shrink-0" />}
      <span className="min-w-0">{toast.message}</span>
      {toast.retry && <button type="button" className="text-action" onClick={() => { dismiss(toast.id); toast.retry?.(); }}>重试</button>}
      <button
        type="button"
        aria-label="关闭提示"
        onClick={() => dismiss(toast.id)}
        className="text-secondary hover:text-ink transition-colors ml-2"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}

function ToastContainer({ toasts, dismiss, discard }: { toasts: Toast[] } & ToastActions) {
  const stack=useRef<HTMLDivElement>(null), previous=useRef(new Map<string,number>());
  useLayoutEffect(()=>{
    // The stack grows upward from a fixed bottom edge.
    const height = stack.current?.offsetHeight ?? 0;
    const next=new Map<string,number>();
    const moves: Array<{ el: HTMLElement; delta: number }> = [];
    stack.current?.querySelectorAll<HTMLElement>('[data-toast]').forEach(el=>{
      const key=el.dataset.toast!,pos=el.offsetTop-height,old=previous.current.get(key);
      if(old!==undefined && old!==pos) moves.push({ el, delta: old - pos });
      next.set(key,pos);
    });
    if(document.documentElement.dataset.reduced!=='true')
      for(const { el, delta } of moves) el.animate([{translate:`0 ${delta}px`},{translate:'0 0'}],
        {duration:180,easing:'cubic-bezier(.23,1,.32,1)',composite:'add'});
    previous.current=next;
  },[toasts]);
  if (toasts.length === 0) return null;

  return createPortal(
    <div ref={stack} className="toast-stack fixed bottom-5 right-5 z-[60] flex w-fit max-w-[340px] flex-col items-end gap-2 pointer-events-none">
      {toasts.map(toast => <ToastItem key={toast.id} toast={toast} dismiss={dismiss} discard={discard} />)}
    </div>,
    document.querySelector('.app-shell') ?? document.body
  );
}
