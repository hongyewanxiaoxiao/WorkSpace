import type { CSSProperties } from 'react';
import type { WallpaperCrop } from '../../core/appearance';

export const wallpaperUrl = (name: string) =>
  (window.chrome?.webview ? 'https://userdata.workbench.invalid/' : 'workbench-media://local/') + name;

export const isWallpaperVideo = (name: string) => /\.(mp4|webm)$/.test(name);

export function wallpaperFrameStyle(crop: WallpaperCrop) {
  return { '--wall-x': `${crop.x * 100}%`, '--wall-y': `${crop.y * 100}%`, '--wall-zoom': crop.zoom === 1 ? 'none' : crop.zoom } as CSSProperties;
}

export function coverOverflow(frame: { width: number; height: number }, source: { width: number; height: number }, zoom: number) {
  const scale = zoom * Math.max(frame.width / source.width, frame.height / source.height);
  return { x: Math.max(0, source.width * scale - frame.width), y: Math.max(0, source.height * scale - frame.height) };
}
