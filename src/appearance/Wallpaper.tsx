import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { defaultWallpaperCrop, mediaName, wallpaperPresets } from '../../core/appearance';
import landscape from '../assets/moraine-2560.webp';
import panorama from '../assets/moraine-4096.webp';
import { WallpaperOptics } from './WallpaperOptics';
import { AnimatedWallpaper } from './AnimatedWallpaper';
import { useAppearance } from './Appearance';
import { isWallpaperVideo, wallpaperFrameStyle, wallpaperUrl } from './framing';

const accentHues = { blue: 208, green: 153, teal: 186, violet: 267, rose: 342, amber: 36 };
const presetHues: Record<string, number> = { lake: 193, aurora: 166, dusk: 265, paper: 206, night: 220 };
function sample(source: CanvasImageSource) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 16;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(source, 0, 0, 16, 16);
  const { data } = ctx.getImageData(0, 0, 16, 16);
  let light = 0, darkest = 1, brightest = 0,
    x = 0,
    y = 0;
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b] = [data[i] / 255, data[i + 1] / 255, data[i + 2] / 255];
    const brightness = 0.213 * r + 0.715 * g + 0.072 * b;
    light += brightness;
    darkest = Math.min(darkest, brightness);
    brightest = Math.max(brightest, brightness);
    x += r - (g + b) / 2;
    y += 0.866 * (g - b);
  }
  return {
    hue: Math.hypot(x, y) < 1 ? 205 : ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360,
    light: light / 256, darkest, brightest,
  };
}
function useVisible() {
  const visible = () => !document.hidden && document.documentElement.dataset.hostHidden !== 'true';
  const [value, set] = useState(visible);
  useEffect(() => {
    const sync = () => set(visible());
    sync();
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('workbench-visibility', sync);
    return () => {
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('workbench-visibility', sync);
    };
  }, []);
  return value;
}
export function Wallpaper() {
  const { options: o, dark, reduced } = useAppearance();
  const visible = useVisible(),
    playing = visible && !reduced;
  const [nativeFallback, setNativeFallback] = useState('');
  const [failed, setFailed] = useState(''),
    [sampled, setSampled] = useState({ key: '', hue: 196, light: 0.55, darkest: 0, brightest: 1 });
  const [poster, setPoster] = useState<{ key: string; url: string } | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const key =
    o.wallpaper !== failed &&
    (mediaName.test(o.wallpaper) || Object.prototype.hasOwnProperty.call(wallpaperPresets, o.wallpaper))
      ? o.wallpaper
      : 'lake';
  const local = mediaName.test(key),
    isVideo = isWallpaperVideo(key),
    animated = /\.(gif|webp|avif)$/.test(key);
  const crop = (local && o.wallpaper_crop) || defaultWallpaperCrop;
  const url = local ? wallpaperUrl(key) : landscape;
  const hue = o.wallpaper_accent
    ? sampled.key === key
      ? sampled.hue
      : (presetHues[key] ?? 196)
    : (accentHues[o.accent_color] ?? 208);
  useLayoutEffect(() => {
    const root = document.documentElement.style;
    const light = sampled.key === key ? sampled.light : 0.55;
    const strength = o.smart_glass
      ? (o.wallpaper_visibility / 100) *
        (1 - o.wallpaper_blur / 40) *
        (0.04 + 0.09 * (dark ? light : 1 - light))
      : 0;
    const alpha = Math.min(0.97, 0.16 + o.glass_opacity * 0.0064 + strength);
    const extreme = sampled.key === key ? (dark ? sampled.brightest : 1 - sampled.darkest) : (dark ? light : 1 - light);
    const railFloor = o.smart_glass ? extreme * (dark ? 0.60 : 0.66) * o.wallpaper_visibility / 100 : 0;
    root.setProperty('--glass-alpha', String(alpha));
    root.setProperty('--rail-alpha', String(railFloor + (1 - railFloor) * alpha * (dark ? 0.89 : 0.64)));
    root.setProperty('--glass-blur', (o.lightweight ? Math.min(3, o.glass_blur) : o.glass_blur) + 'px');
    root.setProperty('--rim-alpha', String((dark ? 0.23 : 0.68) + (o.smart_glass ? strength : 0)));
    root.setProperty('--wall-scrim', String((dark ? 0.27 : 0.035) + (dark ? light : 1 - light) * 0.10));
    root.setProperty('--accent-h', String(hue));
    window.dispatchEvent(new Event('workbench-optics-change'));
  }, [dark, hue, key, sampled, o.smart_glass, o.wallpaper_visibility, o.wallpaper_blur, o.glass_opacity, o.lightweight, o.glass_blur]);
  useEffect(() => {
    const player = video.current;
    if (!player) return;
    if (playing)
      void player.play().catch((e) => {
        if (e.name !== 'AbortError') setFailed(key);
      });
    else player.pause();
  }, [playing, key]);
  function capture(el: HTMLImageElement | HTMLVideoElement) {
    try {
      setSampled({ key, ...sample(el) });
      if (animated) {
        const image = el as HTMLImageElement;
        if (image.naturalWidth > 0 && image.naturalHeight > 0) {
          const canvas = document.createElement('canvas');
          const ratio = Math.min(1, 1600 / image.naturalWidth, 1000 / image.naturalHeight);
          canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio));
          canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio));
          canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
          setPoster({ key, url: canvas.toDataURL('image/webp', 0.85) });
        }
      }
    } catch {
      /* Native media can still play if this runtime disallows canvas sampling. */
    }
  }
  const freeze = animated && !playing && poster?.key === key;
  return (
    <div
      className="wallpaper-stage"
      aria-hidden="true"
      data-preset={local ? 'local' : key}
      data-playing={playing}
      style={
        {
          '--wall-opacity': o.wallpaper_visibility / 100,
          '--wall-blur': o.wallpaper_blur + 'px',
          ...wallpaperFrameStyle(crop),
        } as React.CSSProperties
      }
    >
      <div className="wallpaper-art" key={key}>
        {isVideo ? (
          <video
            ref={video}
            src={url}
            crossOrigin="anonymous"
            muted
            loop
            playsInline
            preload="auto"
            onLoadedData={(e) => capture(e.currentTarget)}
            onError={() => setFailed(key)}
          />
        ) : animated && key !== nativeFallback ? (
          <AnimatedWallpaper
            url={url}
            type={'image/' + key.split('.').pop()}
            playing={playing}
            onSample={(canvas) => setSampled({ key, ...sample(canvas) })}
            onFallback={() => setNativeFallback(key)}
          />
        ) : (
          (local || key === 'lake') && (
            <img
              key={freeze ? 'still' : 'image'}
              src={freeze ? poster!.url : url}
              srcSet={key === 'lake' ? landscape+' 2560w, '+panorama+' 4096w' : undefined}
              sizes={key === 'lake' ? '100vw' : undefined}
              crossOrigin={local && !freeze ? 'anonymous' : undefined}
              onLoad={freeze ? undefined : (e) => capture(e.currentTarget)}
              alt=""
              onError={() => setFailed(key)}
            />
          )
        )}
      </div>
      <WallpaperOptics preset={key} animate={playing} lightweight={o.lightweight} crop={crop}/>
    </div>
  );
}
