import React, { useEffect, useRef } from 'react';

interface Decoder {
  completed: Promise<void>;
  tracks: { ready: Promise<void>; selectedTrack: { frameCount: number } | null };
  decode(options: { frameIndex: number }): Promise<{ image: VideoFrame }>;
  close(): void;
}
const ImageCodec = (
  globalThis as typeof globalThis & {
    ImageDecoder?: {
      new (options: { data: ReadableStream<Uint8Array>; type: string; preferAnimation: boolean }): Decoder;
      isTypeSupported(type: string): Promise<boolean>;
    };
  }
).ImageDecoder;

// Keep the decoded frame on the canvas while hidden. GIF, animated WebP and AVIF can then
// resume at their actual frame and remaining delay, including after a trip to the tray.
export function AnimatedWallpaper({
  url,
  type,
  playing,
  onSample,
  onFallback,
}: {
  url: string;
  type: string;
  playing: boolean;
  onSample: (source: HTMLCanvasElement) => void;
  onFallback: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null),
    enabled = useRef(playing),
    toggle = useRef<() => void>();
  const callbacks = useRef({ onSample, onFallback });
  callbacks.current = { onSample, onFallback };
  useEffect(() => {
    enabled.current = playing;
    toggle.current?.();
  }, [playing]);
  useEffect(() => {
    const el = canvas.current!,
      ctx = el.getContext('2d')!,
      abort = new AbortController();
    let decoder: Decoder | undefined,
      raf = 0,
      timer = 0,
      index = 0,
      count = 0,
      remaining = 0,
      due = 0,
      busy = false;
    const pause = () => {
      if (due) remaining = Math.max(0, due - performance.now());
      due = 0;
      clearTimeout(timer);
      cancelAnimationFrame(raf);
    };
    function schedule() {
      pause();
      el.dataset.playing = String(enabled.current && count > 1);
      if (!enabled.current || count <= 1 || busy || abort.signal.aborted) return;
      due = performance.now() + remaining;
      timer = window.setTimeout(() => {
        raf = requestAnimationFrame(() => {
          due = 0;
          void draw((index + 1) % count);
        });
      }, remaining);
    }
    async function draw(frame: number) {
      if (!decoder || abort.signal.aborted) return;
      busy = true;
      try {
        const { image } = await decoder.decode({ frameIndex: frame });
        try {
          if (abort.signal.aborted) return;
          if (!enabled.current && el.dataset.frame !== undefined && frame !== index) return;
          if (el.width !== image.displayWidth || el.height !== image.displayHeight) {
            el.width = image.displayWidth;
            el.height = image.displayHeight;
          }
          ctx.clearRect(0, 0, el.width, el.height);
          ctx.drawImage(image, 0, 0);
        canvas.current?.dispatchEvent(new Event('wallpaper-frame',{bubbles:true}));
          const first = el.dataset.frame === undefined;
          index = frame;
          el.dataset.frame = String(frame);
          remaining = Math.max(10, (image.duration || 100000) / 1000);
          if (first) callbacks.current.onSample(el);
        } finally {
          image.close();
        }
      } catch {
        if (!abort.signal.aborted) callbacks.current.onFallback();
      } finally {
        busy = false;
        if (!abort.signal.aborted) schedule();
      }
    }
    async function start() {
      if (!ImageCodec || !(await ImageCodec.isTypeSupported(type))) throw Error('No image decoder');
      const response = await fetch(url, { signal: abort.signal });
      if (!response.ok || !response.body) throw Error('Image unavailable');
      if (abort.signal.aborted) return;
      decoder = new ImageCodec({ data: response.body, type, preferAnimation: true });
      await Promise.all([decoder.tracks.ready, decoder.completed]);
      if (abort.signal.aborted) return;
      count = decoder.tracks.selectedTrack?.frameCount ?? 0;
      if (count < 1) throw Error('No frames');
      toggle.current = schedule;
      await draw(0);
    }
    void start().catch(() => {
      if (!abort.signal.aborted) callbacks.current.onFallback();
    });
    return () => {
      abort.abort();
      pause();
      toggle.current = undefined;
      decoder?.close();
    };
  }, [url, type]);
  return <canvas ref={canvas} data-media-src={url} />;
}
