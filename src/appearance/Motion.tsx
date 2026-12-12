import { useEffect } from 'react';
import { useAppearance } from './Appearance';
import { advance, type Spring } from './spring';

const interactive =
  'button,a[href],select,summary,[role="button"],[role="tab"],input[type="radio"],.cursor-pointer';
function trackPresses() {
  const active = new Map<HTMLElement, Spring>();
  const light = document.createElement('div'),
    spot = document.createElement('i');
  light.className = 'pointer-sheen';
  light.hidden = true;
  light.setAttribute('aria-hidden', 'true');
  light.append(spot);
  document.body.append(light);
  let frame = 0,
    lightFrame = 0,
    lit: HTMLElement | null = null,
    pressed: HTMLElement | null = null,
    rect: DOMRect | undefined,
    pendingMove: PointerEvent | undefined;
  const control = (target: EventTarget | null) => {
    if (!(target instanceof Element)) return null;
    if (target.matches('input:not([type="radio"],[type="button"],[type="submit"],[type="reset"]),textarea')) return null;
    const el = target.closest<HTMLElement>(interactive);
    return el && !el.closest('[inert],:disabled,[aria-disabled="true"]') ? el : null;
  };
  const paintPress = (el:HTMLElement, value:number) => {
    if(value === 1) { el.style.removeProperty('--press-depth');delete el.dataset.pressMotion; }
    else { el.dataset.pressMotion='';el.style.setProperty('--press-depth',String(value)); }
  };
  const tick = (t: number) => {
    frame = 0;
    let moving = false;
    for (const [el, s] of active) {
      advance(s, t);
      if (!el.isConnected || (Math.abs(s.x - s.target) < 0.0001 && Math.abs(s.v) < 0.003)) {
        paintPress(el,s.target);
        if (s.target === 1 || !el.isConnected) active.delete(el);
      } else {
        paintPress(el,s.x);
        moving = true;
      }
    }
    if (moving) frame = requestAnimationFrame(tick);
  };
  const aim = (el: HTMLElement, target: number) => {
    const t = performance.now(),
      s = active.get(el) ?? { x: 1, v: 0, target: 1, at: t };
    advance(s, t);
    s.target = target;
    active.set(el, s);
    if (!frame) frame = requestAnimationFrame(tick);
  };
  const release = () => {
    if (pressed) aim(pressed, 1);
    pressed = null;
  };
  const press = (el: HTMLElement | null) => {
    if (!el) return;
    if (pressed !== el) release();
    pressed = el;
    aim(el, 0.969);
  };
  const clearLight = () => {
    pendingMove = undefined;
    if (!lit) return;
    lit = null;
    light.hidden = true;
  };
  const paintLight = () => {
    lightFrame = 0;
    const e = pendingMove;
    pendingMove = undefined;
    if (!e) return;
    const el = control(e.target);
    if (!el?.isConnected) return clearLight();
    if (el !== lit || !rect) {
      lit = el;
      rect = el.getBoundingClientRect();
      light.style.borderRadius = getComputedStyle(el).borderRadius;
      light.style.width = rect.width + 'px';
      light.style.height = rect.height + 'px';
      light.style.transform = `translate3d(${rect.x}px,${rect.y}px,0)`;
      light.hidden = false;
    }
    spot.style.transform = `translate3d(${e.clientX - rect.x - 60}px,${e.clientY - rect.y - 40}px,0)`;
  };
  const move = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    pendingMove = e;
    if (!lightFrame) lightFrame = requestAnimationFrame(paintLight);
  };
  const down = (e: PointerEvent) => {
    if (e.button === 0) press(control(e.target));
  };
  const out = (e: PointerEvent) => {
    if (pressed && (!(e.relatedTarget instanceof Node) || !pressed.contains(e.relatedTarget))) release();
    if (!(e.relatedTarget instanceof Node) || !lit?.contains(e.relatedTarget)) clearLight();
  };
  const keydown = (e: KeyboardEvent) => {
    if (!e.repeat && !e.isComposing && (e.key === ' ' || e.key === 'Enter')) press(control(e.target));
  };
  const keyup = (e: KeyboardEvent) => {
    if (e.key === ' ' || e.key === 'Enter') release();
  };
  const onBlur = () => {
    release();
    clearLight();
  };
  const abort = new AbortController(),
    opts = { capture: true, signal: abort.signal };
  document.addEventListener('pointerdown', down, opts);
  document.addEventListener('pointermove', move, { ...opts, passive: true });
  document.addEventListener('pointerup', release, opts);
  document.addEventListener('pointercancel', release, opts);
  document.addEventListener('pointerout', out, opts);
  document.addEventListener('keydown', keydown, opts);
  document.addEventListener('keyup', keyup, opts);
  // Moving focus between controls must not cancel the press that moved it.
  window.addEventListener('blur', onBlur, { signal: abort.signal });
  window.addEventListener('resize', clearLight, opts);
  document.addEventListener('scroll', clearLight, { ...opts, passive: true });
  return () => {
    abort.abort();
    cancelAnimationFrame(frame);
    cancelAnimationFrame(lightFrame);
    light.remove();
    for (const el of active.keys()) paintPress(el,1);
  };
}
function trackTabs(reduced: boolean) {
  const groups = new Map<HTMLElement, {
      pill: HTMLElement; vertical: boolean; blockSize?: number; item?: HTMLElement; box?: number[]; animation?: Animation;
    }>(),
    selector = '[data-tabs],.tab-bar';
  const dirty = new Set<HTMLElement>();
  let frame = 0;
  const draw = () => {
    frame = 0;
    const updates: Array<{
      state: { pill: HTMLElement; vertical: boolean; blockSize?: number; item?: HTMLElement; box?: number[]; animation?: Animation };
      item: HTMLElement | null;
      box?: number[];
      old?: number[];
      current?: DOMMatrix;
    }> = [];
    // Batch all layout reads before mutating styles to prevent forced synchronous layouts.
    for (const el of dirty) {
      const state = groups.get(el);
      if (!state) continue;
      const item = el.querySelector<HTMLElement>(':scope > [aria-current="page"],:scope > [aria-pressed="true"]');
      if (!item) {
        updates.push({ state, item: null });
        continue;
      }
      const { pill, vertical } = state;
      const box = [vertical ? 0 : item.offsetLeft, item.offsetTop, vertical ? 1 : item.offsetWidth, item.offsetHeight];
      const old = state.box;
      const switching = state.item !== item;
      state.item = item;
      if (old && old.every((n, i) => n === box[i])) continue;
      const current = old && switching && !reduced ? new DOMMatrix(getComputedStyle(pill).transform) : undefined;
      updates.push({ state, item, box, old, current });
    }
    dirty.clear();
    for (const { state, item, box, old, current } of updates) {
      if (!item || !box) {
        state.pill.hidden = true;
        state.animation?.cancel();
        state.item = state.box = undefined;
        continue;
      }
      const { pill, vertical } = state;
      pill.hidden = false;
      if (!vertical) pill.style.width = box[2] + 'px';
      pill.style.height = box[3] + 'px';
      const end = `translate(${box[0]}px,${box[1]}px)`;
      state.animation?.cancel();
      pill.style.transform = end;
      if (old && current && box[2] && box[3])
        state.animation = pill.animate(
          [
            {
              transform: `translate(${current.e}px,${current.f}px) scale(${(old[2] * current.a) / box[2]},${(old[3] * current.d) / box[3]})`,
            },
            { transform: end },
          ],
          { duration: 230, easing: 'cubic-bezier(.23,1,.32,1)' }
        );
      state.box = box;
    }
  };
  const mark = (el: HTMLElement) => {
    dirty.add(el);
    if (!frame) frame = requestAnimationFrame(draw);
  };
  const resize = new ResizeObserver(entries => {
    for (const { target, contentRect } of entries) {
      const el = target as HTMLElement;
      const state = groups.get(el);
      if (state?.vertical) {
        // CSS already matches the width throughout a sidebar resize.
        if (state.blockSize === contentRect.height) continue;
        state.blockSize = contentRect.height;
      }
      mark(el);
    }
  });
  const register = (el: HTMLElement) => {
    if (groups.has(el) || el.closest('.dialog-leaving')) return;
    const pill = document.createElement('i');
    pill.className = 'glass-indicator';
    pill.setAttribute('aria-hidden', 'true');
    el.prepend(pill);
    groups.set(el, { pill, vertical: el.dataset.tabs === 'vertical' });
    resize.observe(el);
    mark(el);
  };
  const visit = (el: Element) => {
    if (el.matches(selector)) register(el as HTMLElement);
    el.querySelectorAll<HTMLElement>(selector).forEach(register);
  };
  visit(document.body);
  const observer = new MutationObserver((records) => {
    for (const r of records) {
      if (r.target instanceof Element) {
        const group = r.target.closest<HTMLElement>(selector);
        if (group && groups.has(group)) mark(group);
      }
      for (const node of r.addedNodes) if (node instanceof Element) visit(node);
    }
    for (const [el, s] of groups)
      if (!el.isConnected) {
        s.animation?.cancel();
        resize.unobserve(el);
        dirty.delete(el);
        groups.delete(el);
      }
  });
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['aria-pressed', 'aria-current'],
  });
  return () => {
    observer.disconnect();
    resize.disconnect();
    cancelAnimationFrame(frame);
    for (const s of groups.values()) {
      s.animation?.cancel();
      s.pill.remove();
    }
  };
}
export function Motion() {
  const { reduced } = useAppearance();
  useEffect(() => {
    const tabs = trackTabs(reduced),
      presses = reduced ? undefined : trackPresses();
    return () => {
      tabs();
      presses?.();
    };
  }, [reduced]);
  return null;
}
