import { useEffect, useRef, useState } from 'react';
import type { WallpaperCrop } from '../../core/appearance';
import { useMedia } from './Appearance';

const panels = '.app-header,.dashboard-hero,.dashboard-ledger';
const vertex = `#version 300 es
uniform vec2 stage;
uniform vec4 box;
out vec2 point;
void main(){
  vec2 corner=vec2((gl_VertexID==1||gl_VertexID==3)?1.:0.,gl_VertexID>=2?1.:0.);
  point=box.xy+box.zw*corner;
  gl_Position=vec4(point/stage*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
}`;
const fragment = `#version 300 es
precision highp float;
in vec2 point;
out vec4 pixel;
uniform sampler2D image;
uniform vec4 box,art;
uniform vec2 imageSize;
uniform vec3 crop;
uniform float radius,rim,clockTime,frost;
uniform int scene,edge;
vec3 ground(vec2 p){
  if(scene==0){
    vec2 fit=imageSize*max(art.z/imageSize.x,art.w/imageSize.y)*crop.z;
    vec2 uv=(p-art.xy-(art.zw-fit)*crop.xy)/fit;
    return texture(image,clamp(uv,vec2(0.),vec2(1.))).rgb;
  }
  if(scene==3)return vec3(.94,.96,.97);
  if(scene==4)return vec3(.065,.12,.19);
  vec2 q=(p-art.xy)/art.zw;
  q+=.075*vec2(sin(clockTime),cos(clockTime*.74));
  vec3 a=scene==1?vec3(.06,.18,.26):vec3(.17,.17,.32);
  vec3 b=scene==1?vec3(.29,.76,.67):vec3(.81,.55,.52);
  vec3 c=scene==1?vec3(.46,.46,.72):vec3(.51,.35,.55);
  a=mix(a,b,.94*exp(-4.*dot(q-vec2(.2,.48),q-vec2(.2,.48))));
  return mix(a,c,.92*exp(-3.*dot(q-vec2(.86,.65),q-vec2(.86,.65))));
}
void main(){
  if(edge==0){pixel=vec4(ground(point),1.);return;}
  vec2 delta=point-(box.xy+box.zw*.5);
  vec2 q=abs(delta)-box.zw*.5+radius;
  vec2 positive=max(q,0.);
  float len=length(positive);
  float d=radius-min(max(q.x,q.y),0.)-len;
  if(d<0.||d>rim)discard;
  vec2 normal=sign(delta)*(len>.001?positive/len:(q.x>=q.y?vec2(1.,0.):vec2(0.,1.)));
  float t=clamp(d/rim,0.,1.);
  vec2 at=point-normal*rim*(2.2+1.5*t)*pow(1.-t,2.);
  vec3 refracted=(ground(at)+ground(at+normal*frost)+ground(at-normal*frost))/3.;
  float incidence=dot(normal,normalize(vec2(-.58,-.82)));
  float spec=exp(-pow((d-1.15)/1.05,2.))*max(incidence,.0)*.87;
  float shade=exp(-pow((d-2.3)/1.9,2.))*max(-incidence,.0)*.47;
  vec3 optical=mix(refracted*(1.-shade),vec3(.93,.98,1.),spec);
  pixel=vec4(optical,smoothstep(0.,.7,d)*(1.-smoothstep(rim-1.,rim,d)));
}`;
type Source = HTMLImageElement | HTMLVideoElement | HTMLCanvasElement;

function optics(canvas: HTMLCanvasElement, preset: string, animate: boolean, crop: WallpaperCrop) {
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: false,
  });
  if (!gl) return;
  const program = gl.createProgram()!;
  const shaders = [vertex, fragment].map((source, i) => {
    const shader = gl.createShader(i ? gl.FRAGMENT_SHADER : gl.VERTEX_SHADER)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    return shader;
  });
  gl.linkProgram(program);
  shaders.forEach((s) => gl.deleteShader(s));
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return;
  }
  gl.useProgram(program);
  const names = [
    'stage',
    'box',
    'art',
    'imageSize',
    'crop',
    'radius',
    'rim',
    'clockTime',
    'frost',
    'scene',
    'edge',
  ] as const;
  const u = Object.fromEntries(names.map((n) => [n, gl.getUniformLocation(program, n)])) as Record<
    (typeof names)[number],
    WebGLUniformLocation
  >;
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA,
    1,
    1,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    new Uint8Array([0, 0, 0, 255])
  );
  const root = document.documentElement,
    shell = canvas.closest<HTMLElement>('.app-shell')!;
  const stage = canvas.parentElement!,
    art = stage.querySelector<HTMLElement>('.wallpaper-art')!;
  const scene = ['', 'aurora', 'dusk', 'paper', 'night'].indexOf(preset);
  let frame = 0,
    videoFrame = 0,
    textureDirty = true,
    disposed = false,
    source: Source | null = null;
  const main = shell.querySelector('main')!;
  let geometry: HTMLElement[] = [], layoutDirty = true, phase = 0, lastTick = 0;
  let pageEntrance: Animation | undefined;
  function measure() {
    const area = stage.getBoundingClientRect(), full = art.getBoundingClientRect(), view = main.getBoundingClientRect();
    const panels = geometry.flatMap(target => {
      const box = target.getBoundingClientRect(), inside = main.contains(target);
      const top = Math.max(box.top, inside ? view.top : area.top);
      const bottom = Math.min(box.bottom, inside ? view.bottom : area.bottom);
      if (!box.width || bottom <= top) return [];
      const radius = Math.min(parseFloat(getComputedStyle(target).borderTopLeftRadius) || 12, box.width / 2, box.height / 2);
      return [{ box, top, bottom, radius }];
    });
    return { area, full, panels };
  }
  let layout: ReturnType<typeof measure> | undefined;
  function moved() { layoutDirty = true; queue(); }
  function queue() {
    if (!disposed && !frame) frame = requestAnimationFrame(draw);
  }
  function mediaFrame() {
    textureDirty = true;
    queue();
  }
  function listenVideo() {
    if (source instanceof HTMLVideoElement && animate && !source.paused && !videoFrame)
      videoFrame = source.requestVideoFrameCallback(() => {
        videoFrame = 0;
        mediaFrame();
        listenVideo();
      });
  }
  function refreshSource() {
    const next = art.querySelector<Source>('img,video,canvas');
    if (next !== source) {
      if (source instanceof HTMLVideoElement && videoFrame) source.cancelVideoFrameCallback(videoFrame);
      source = next;
      videoFrame = 0;
      textureDirty = true;
    }
    listenVideo();
    queue();
  }
  function draw(t: number) {
    frame = 0;
    if (gl!.isContextLost()) return;
    const entering = pageEntrance?.playState === 'running';
    if (layoutDirty || !layout || entering) { layout = measure(); layoutDirty = false; }
    const { area, full, panels } = layout, ratio = devicePixelRatio;
    const w = Math.round(area.width * ratio),
      h = Math.round(area.height * ratio);
    if (!w || !h) return;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl!.useProgram(program);
    gl!.viewport(0, 0, w, h);
    gl!.disable(gl!.SCISSOR_TEST);
    gl!.clearColor(0, 0, 0, 0);
    gl!.clear(gl!.COLOR_BUFFER_BIT);
    let sw = 1,
      sh = 1;
    if (scene <= 0) {
      if (!source) return;
      if (source instanceof HTMLImageElement) {
        sw = source.naturalWidth;
        sh = source.naturalHeight;
      } else if (source instanceof HTMLVideoElement) {
        sw = source.videoWidth;
        sh = source.videoHeight;
      } else {
        sw = source.width;
        sh = source.height;
      }
      if (!sw || !sh) return;
      if (textureDirty) {
        try {
          gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.RGBA, gl!.RGBA, gl!.UNSIGNED_BYTE, source);
        } catch {
          delete root.dataset.wallOptics;
          return;
        }
        textureDirty = false;
      }
    }
    gl!.uniform2f(u.stage, area.width, area.height);
    gl!.uniform2f(u.imageSize, sw, sh);
    gl!.uniform3f(u.crop, crop.x, crop.y, crop.zoom);
    gl!.uniform4f(u.art, full.x - area.x, full.y - area.y, full.width, full.height);
    gl!.uniform1i(u.scene, Math.max(0, scene));
    if (animate && (scene === 1 || scene === 2)) {
      if (lastTick) phase += Math.min(100, Math.max(0, t - lastTick)) / 7500;
      lastTick = t;
    }
    gl!.uniform1f(u.clockTime, phase);
    gl!.uniform1f(u.frost, parseFloat(root.style.getPropertyValue('--glass-blur')) * 0.22 || 0);
    if (scene > 0) {
      gl!.uniform1i(u.edge, 0);
      gl!.uniform4f(u.box, 0, 0, area.width, area.height);
      gl!.drawArrays(gl!.TRIANGLE_STRIP, 0, 4);
    }
    gl!.uniform1i(u.edge, 1);
    gl!.enable(gl!.SCISSOR_TEST);
    for (const { box, top, bottom, radius } of panels) {
      gl!.scissor(
        Math.floor((box.x - area.x) * ratio),
        Math.floor((area.bottom - bottom) * ratio),
        Math.ceil(box.width * ratio) + 1,
        Math.ceil((bottom - top) * ratio) + 1
      );
      gl!.uniform4f(u.box, box.x - area.x, box.y - area.y, box.width, box.height);
      gl!.uniform1f(u.radius, radius);
      gl!.uniform1f(u.rim, Math.max(5, Math.min(14, radius * 0.62)));
      gl!.drawArrays(gl!.TRIANGLE_STRIP, 0, 4);
    }
    gl!.disable(gl!.SCISSOR_TEST);
    if (root.dataset.wallOptics !== 'on') root.dataset.wallOptics = 'on';
    if (entering || (animate && (scene === 1 || scene === 2))) queue();
  }
  const resize = new ResizeObserver(moved);
  resize.observe(stage);
  resize.observe(main);
  function followEntrance() {
    if (!geometry.some(el => main.contains(el))) return;
    const animation = main.querySelector(':scope > .page-transition')?.getAnimations()
      .find(a => a instanceof CSSAnimation && a.animationName === 'page-in');
    if (!animation || animation === pageEntrance) return;
    pageEntrance = animation;
    void animation.finished.then(moved, moved);
    moved();
  }
  const pageStarted = (event: AnimationEvent) => { if (event.animationName === 'page-in') followEntrance(); };
  const discover = () => {
    for (const el of geometry) resize.unobserve(el);
    geometry = Array.from(shell.querySelectorAll<HTMLElement>(panels));
    for (const el of geometry) resize.observe(el);
    followEntrance();
    moved();
  };
  const observer = new MutationObserver(records => {
    if (records.some(r => [...r.addedNodes, ...r.removedNodes].some(n => n instanceof Element &&
      (n.matches(panels) || n.querySelector(panels))))) discover();
  });
  observer.observe(main, { childList: true, subtree: true });
  const mediaObserver = new MutationObserver(refreshSource);
  mediaObserver.observe(art, { childList: true });
  discover();
  refreshSource();
  main.addEventListener('scroll', moved, { passive: true });
  main.addEventListener('animationstart', pageStarted);
  window.addEventListener('resize', moved);
  window.addEventListener('workbench-optics-change', moved);
  art.addEventListener('load', mediaFrame, true);
  art.addEventListener('loadeddata', mediaFrame, true);
  art.addEventListener('playing', listenVideo, true);
  art.addEventListener('wallpaper-frame', mediaFrame);
  const lost = (e: Event) => {
    e.preventDefault();
    delete root.dataset.wallOptics;
  };
  canvas.addEventListener('webglcontextlost', lost);
  function setPlaying(next: boolean) {
    if (animate === next) return;
    animate = next;
    lastTick = 0;
    if (!animate && source instanceof HTMLVideoElement && videoFrame) {
      source.cancelVideoFrameCallback(videoFrame);
      videoFrame = 0;
    }
    listenVideo();
    queue();
  }
  function dispose() {
    disposed = true;
    cancelAnimationFrame(frame);
    if (source instanceof HTMLVideoElement && videoFrame) source.cancelVideoFrameCallback(videoFrame);
    observer.disconnect();
    resize.disconnect();
    mediaObserver.disconnect();
    main.removeEventListener('scroll', moved);
    main.removeEventListener('animationstart', pageStarted);
    window.removeEventListener('resize', moved);
    window.removeEventListener('workbench-optics-change', moved);
    art.removeEventListener('load', mediaFrame, true);
    art.removeEventListener('loadeddata', mediaFrame, true);
    art.removeEventListener('playing', listenVideo, true);
    art.removeEventListener('wallpaper-frame', mediaFrame);
    canvas.removeEventListener('webglcontextlost', lost);
    gl!.deleteTexture(texture);
    gl!.deleteProgram(program);
    delete root.dataset.wallOptics;
  }
  return { setPlaying, setCrop(next: WallpaperCrop) { crop = next; queue(); }, dispose };
}

export function WallpaperOptics({
  preset,
  animate,
  lightweight,
  crop,
}: {
  preset: string;
  animate: boolean;
  lightweight: boolean;
  crop: WallpaperCrop;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const surface = useRef<ReturnType<typeof optics>>();
  const playing = useRef(animate);
  playing.current = animate;
  const framing = useRef(crop);
  framing.current = crop;
  const forcedColors = useMedia('(forced-colors: active)');
  const [generation, restart] = useState(0);
  useEffect(() => {
    const el = canvas.current!;
    const restored = () => restart((n) => n + 1);
    el.addEventListener('webglcontextrestored', restored);
    return () => el.removeEventListener('webglcontextrestored', restored);
  }, []);
  useEffect(() => {
    if (lightweight || forcedColors || !canvas.current) return;
    surface.current = optics(canvas.current, preset, playing.current, framing.current);
    return () => { surface.current?.dispose(); surface.current = undefined; };
  }, [preset, lightweight, forcedColors, generation]);
  useEffect(() => { surface.current?.setPlaying(animate); }, [animate]);
  useEffect(() => { surface.current?.setCrop(crop); }, [crop]);
  return <canvas className="wallpaper-optics" ref={canvas} aria-hidden="true" />;
}
