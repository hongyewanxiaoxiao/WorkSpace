import { useLayoutEffect, useRef } from 'react';
import { EdgeFilterDefinitions } from './FloatingRim';
import { useAppearance, useMedia } from './Appearance';

const ns = 'http://www.w3.org/2000/svg';
const targets = '.app-header,.dashboard-hero,.dashboard-ledger,.glass-indicator:not(.app-sidebar *)';
const shapes = new Map<string, HTMLCanvasElement>();

// The rim normals point in opposite directions on opposite sides. The flat centre has zero displacement.
function patch(radius: number, rim: number, ratio: number) {
  const key = [radius, rim, ratio].join('/');
  const previous = shapes.get(key);
  if (previous) return previous;
  const edge = Math.max(2, Math.ceil((radius + rim + 1) * ratio));
  const size = edge * 2 + 1;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const pixels = ctx.createImageData(size, size);
  const r = radius * ratio,
    band = rim * ratio;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const dx = x - edge,
        dy = y - edge;
      const qx = Math.abs(dx) - (edge - r),
        qy = Math.abs(dy) - (edge - r);
      const vx = Math.max(qx, 0),
        vy = Math.max(qy, 0),
        len = Math.hypot(vx, vy);
      const distance = r - Math.min(Math.max(qx, qy), 0) - len;
      const t = Math.min(1, Math.max(0, distance / band));
      const bend = distance < 0 ? 0 : (1 - t) * (1 - t) * (0.52 + 1.6 * t);
      const nx = len ? vx / len : Number(qx >= qy),
        ny = len ? vy / len : Number(qy > qx);
      const i = (y * size + x) * 4;
      pixels.data[i] = 128 - 126 * Math.sign(dx) * nx * bend;
      pixels.data[i + 1] = 128 - 126 * Math.sign(dy) * ny * bend;
      pixels.data[i + 2] = 128;
      pixels.data[i + 3] = 255;
    }
  ctx.putImageData(pixels, 0, 0);
  if (shapes.size >= 48) shapes.clear();
  shapes.set(key, canvas);
  return canvas;
}
function displacement(width: number, height: number, radius: number, rim: number, dpr: number) {
  const tile = patch(radius, rim, dpr);
  const edge = (tile.width - 1) / 2;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(2, Math.round(width * dpr));
  canvas.height = Math.max(2, Math.round(height * dpr));
  const ctx = canvas.getContext('2d')!;
  const src = [0, edge, edge + 1, tile.width];
  const sides = (n: number) => {
    const e = Math.min(edge, Math.floor(n / 2));
    return [0, e, n - e, n];
  };
  const xs = sides(canvas.width),
    ys = sides(canvas.height);
  for (let y = 0; y < 3; y++)
    for (let x = 0; x < 3; x++) {
      const w = xs[x + 1] - xs[x],
        h = ys[y + 1] - ys[y];
      if (w && h)
        ctx.drawImage(tile, src[x], src[y], src[x + 1] - src[x], src[y + 1] - src[y], xs[x], ys[y], w, h);
    }
  return canvas.toDataURL('image/png');
}
function attachFallback(registry: SVGDefsElement) {
  const shell = registry.closest('.app-shell')!;
  let uid = 0,
    frame = 0;
  const active = new Map<HTMLElement, { filter: SVGFilterElement; key: string }>();
  const dirty = new Set<HTMLElement>();
  function render() {
    frame = 0;
    const ratio = window.devicePixelRatio;
    const updates: Array<{
      el: HTMLElement;
      saved: { filter: SVGFilterElement; key: string };
      width: number;
      height: number;
      radius: number;
      rim: number;
      key: string;
    }> = [];
    for (const el of dirty) {
      const saved = active.get(el);
      if (!saved || !el.isConnected) continue;
      const width = el.offsetWidth,
        height = el.offsetHeight;
      if (!width || !height) continue;
      const radius = Math.min(
        width / 2,
        height / 2,
        parseFloat(getComputedStyle(el).borderTopLeftRadius) || 14
      );
      const rim = Math.min(12, Math.max(5, Math.round(radius * 0.47)));
      const key = [width, height, radius, rim, ratio].join('/');
      if (key === saved.key) continue;
      updates.push({ el, saved, width, height, radius, rim, key });
    }
    dirty.clear();
    for (const { el, saved, width, height, radius, rim, key } of updates) {
      saved.key = key;
      const img = saved.filter.firstElementChild!;
      img.setAttribute('width', String(width));
      img.setAttribute('height', String(height));
      img.setAttribute('href', displacement(width, height, radius, rim, ratio));
      saved.filter.lastElementChild!.setAttribute('scale', String(rim * 3.1));
      el.style.setProperty('--lens-filter', 'url("#' + saved.filter.id + '")');
    }
  }
  const mark = (el: HTMLElement) => {
    dirty.add(el);
    if (!frame) frame = requestAnimationFrame(render);
  };
  const resize = new ResizeObserver((entries) => entries.forEach((e) => mark(e.target as HTMLElement)));
  function add(el: HTMLElement) {
    if (active.has(el) || el.closest('.dialog-leaving')) return;
    const filter = document.createElementNS(ns, 'filter');
    filter.id = 'workbench-lens-' + ++uid;
    for (const [k, v] of Object.entries({
      x: '0%',
      y: '0%',
      width: '100%',
      height: '100%',
      'color-interpolation-filters': 'sRGB',
    }))
      filter.setAttribute(k, v);
    const img = document.createElementNS(ns, 'feImage');
    img.setAttribute('result', 'normal');
    img.setAttribute('preserveAspectRatio', 'none');
    const bend = document.createElementNS(ns, 'feDisplacementMap');
    for (const [k, v] of Object.entries({
      in: 'SourceGraphic',
      in2: 'normal',
      xChannelSelector: 'R',
      yChannelSelector: 'G',
    }))
      bend.setAttribute(k, v);
    filter.append(img, bend);
    registry.append(filter);
    active.set(el, { filter, key: '' });
    resize.observe(el);
    mark(el);
  }
  function scan(node: Element) {
    if (node.matches(targets)) add(node as HTMLElement);
    node.querySelectorAll<HTMLElement>(targets).forEach(add);
  }
  function discard(el: HTMLElement) {
    resize.unobserve(el);
    active.get(el)?.filter.remove();
    active.delete(el);
    dirty.delete(el);
    el.style.removeProperty('--lens-filter');
  }
  scan(shell);
  const observer = new MutationObserver((records) => {
    let removed = false;
    for (const r of records) {
      if (r.target instanceof SVGElement) continue;
      r.addedNodes.forEach((n) => {
        if (n instanceof HTMLElement) scan(n);
      });
      if (r.removedNodes.length) removed = true;
    }
    if (removed) for (const el of active.keys()) if (!el.isConnected) discard(el);
  });
  observer.observe(shell, { childList: true, subtree: true });
  const refresh = () => active.forEach((_, el) => mark(el));
  window.addEventListener('resize', refresh);
  return () => {
    observer.disconnect();
    resize.disconnect();
    window.removeEventListener('resize', refresh);
    if (frame) cancelAnimationFrame(frame);
    active.forEach((_, el) => discard(el));
  };
}

export function Lenses() {
  const { options } = useAppearance();
  const forcedColors = useMedia('(forced-colors: active)');
  const defs = useRef<SVGDefsElement>(null);
  useLayoutEffect(() => {
    const registry = defs.current;
    if (options.lightweight || forcedColors || !registry) return;
    let detach: (() => void) | undefined;
    const sync = () => {
      if (document.documentElement.dataset.wallOptics !== 'on') {
        detach ??= attachFallback(registry);
      } else {
        detach?.();
        detach = undefined;
      }
    };
    const frame = requestAnimationFrame(sync);
    const mode = new MutationObserver(sync);
    mode.observe(document.documentElement, { attributes: true, attributeFilter: ['data-wall-optics'] });
    return () => { cancelAnimationFrame(frame); mode.disconnect(); detach?.(); };
  }, [options.lightweight, forcedColors]);
  return (
    <svg className="optics-definitions" width="0" height="0" aria-hidden="true" focusable="false">
      <defs>
        <EdgeFilterDefinitions />
      </defs>
      <defs ref={defs} />
    </svg>
  );
}
