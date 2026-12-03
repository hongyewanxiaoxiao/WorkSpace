import React, { useEffect, useId, useRef, useState } from 'react';
import { Check, RotateCcw, X } from 'lucide-react';
import { defaultWallpaperCrop, maxWallpaperZoom, type WallpaperCrop } from '../../core/appearance';
import { Dialog } from '../components/common/Dialog';
import { GlassRange } from '../components/common/GlassRange';
import { coverOverflow, isWallpaperVideo, wallpaperFrameStyle, wallpaperUrl } from './framing';

const windowSize = () => ({ width: innerWidth, height: innerHeight });
const clamp = (n: number) => Math.max(0, Math.min(1, n));
const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

type Drag = { id: number; x: number; y: number; crop: WallpaperCrop; overflow: { x: number; y: number } };

function pan(start: WallpaperCrop, overflow: Drag['overflow'], dx: number, dy: number): WallpaperCrop {
  return {
    ...start,
    x: overflow.x > 0.5 ? clamp(start.x + dx / overflow.x) : start.x,
    y: overflow.y > 0.5 ? clamp(start.y + dy / overflow.y) : start.y,
  };
}

export function WallpaperCropDialog({ name, initial, blur, onApply, onCancel }: {
  name: string; initial: WallpaperCrop; blur: number; onApply: (crop: WallpaperCrop) => Promise<void>; onCancel: () => void;
}) {
  const [crop, setCrop] = useState(initial);
  const [viewport, setViewport] = useState(windowSize);
  const [source, setSource] = useState<{ width: number; height: number }>();
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const applying = useRef(false);
  const drag = useRef<Drag>();
  const art = useRef<HTMLSpanElement>(null);
  const instructions = useId();

  useEffect(() => {
    const resize = () => setViewport(windowSize());
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);

  const overflow = source && coverOverflow({ width: viewport.width + 2 * blur, height: viewport.height + 2 * blur }, source, crop.zoom);
  const panning = Boolean(overflow && (overflow.x > 0.5 || overflow.y > 0.5));
  const close = () => { if (!applying.current) onCancel(); };
  const apply = async () => {
    if (!source || applying.current) return;
    applying.current = true;
    setSaving(true);
    setError('');
    try { await onApply(crop); }
    catch (e) { setError(e instanceof Error ? e.message : '壁纸保存失败，请重试'); }
    finally { applying.current = false; setSaving(false); }
  };
  const url = wallpaperUrl(name);
  const move = (event: React.PointerEvent<HTMLButtonElement>) => {
    const start = drag.current;
    if (start?.id === event.pointerId) setCrop(pan(start.crop, start.overflow, start.x - event.clientX, start.y - event.clientY));
  };

  return (
    <Dialog title="裁切壁纸" onClose={close} className="wallpaper-crop-dialog">
      <div className="section-heading">
        <h3>裁切壁纸</h3>
        <button className="icon-button" type="button" aria-label="关闭壁纸裁切" disabled={saving} onClick={close}><X size={18} /></button>
      </div>
      <button className="wallpaper-crop-preview" type="button" data-initial-focus data-panning={panning}
        aria-label="壁纸取景预览" aria-describedby={instructions} disabled={saving}
        style={{ ...wallpaperFrameStyle(crop), '--crop-ratio': viewport.width / Math.max(1, viewport.height),
          '--crop-inset-x': `${-100 * blur / Math.max(1, viewport.width)}%`,
          '--crop-inset-y': `${-100 * blur / Math.max(1, viewport.height)}%` } as React.CSSProperties}
        onPointerDown={event => {
          if (!source || !panning || !event.isPrimary || event.button !== 0) return;
          drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, crop,
            overflow: coverOverflow(art.current!.getBoundingClientRect(), source, crop.zoom) };
          event.currentTarget.setPointerCapture(event.pointerId);
          event.currentTarget.dataset.dragging = '';
        }}
        onPointerMove={move}
        onPointerUp={move}
        onLostPointerCapture={event => { drag.current = undefined; delete event.currentTarget.dataset.dragging; }}
        onKeyDown={event => {
          const direction = arrows[event.key];
          if (!source || !direction) return;
          event.preventDefault();
          const step = event.shiftKey ? 36 : 9;
          const bounds = art.current!.getBoundingClientRect();
          setCrop(current => pan(current, coverOverflow(bounds, source, current.zoom), direction[0] * step, direction[1] * step));
        }}>
        <span className="wallpaper-crop-art" ref={art} aria-hidden="true">
          {isWallpaperVideo(name) ? (
            <video src={url} muted playsInline preload="auto"
              onLoadedData={e => setSource({ width: e.currentTarget.videoWidth, height: e.currentTarget.videoHeight })}
              onError={() => setFailed(true)} />
          ) : (
            <img src={url} alt="" draggable={false}
              onLoad={e => setSource({ width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight })}
              onError={() => setFailed(true)} />
          )}
        </span>
        {!source && <span className="wallpaper-crop-status" role="status">{failed ? '无法读取这张壁纸，请重新选择文件。' : '正在加载预览…'}</span>}
      </button>
      <p id={instructions} className="wallpaper-crop-help">预览按当前窗口比例显示。拖动图片或用方向键取景，放大后可移动更多范围。</p>
      <div className="wallpaper-crop-controls">
        <GlassRange label="缩放" value={Math.round(crop.zoom * 100)} min={100} max={maxWallpaperZoom * 100}
          unit="%" disabled={!source || saving} onChange={value => setCrop(current => ({ ...current, zoom: value / 100 }))} />
        <GlassRange label="水平位置" value={Math.round(crop.x * 100)} max={100} unit="%" disabled={!overflow || overflow.x <= 0.5 || saving}
          onChange={value => setCrop(current => ({ ...current, x: value / 100 }))} />
        <GlassRange label="垂直位置" value={Math.round(crop.y * 100)} max={100} unit="%" disabled={!overflow || overflow.y <= 0.5 || saving}
          onChange={value => setCrop(current => ({ ...current, y: value / 100 }))} />
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="modal-actions wallpaper-crop-actions">
        <button className="button" type="button" disabled={!source || saving} onClick={() => setCrop(defaultWallpaperCrop)}><RotateCcw size={15} />恢复默认取景</button>
        <button className="button" type="button" disabled={saving} onClick={close}>取消</button>
        <button className="button primary" type="button" disabled={!source || failed || saving} onClick={() => void apply()}><Check size={16} />{saving ? '正在应用…' : '应用裁切'}</button>
      </div>
    </Dialog>
  );
}
