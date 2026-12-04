import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { appearanceDefaults, defaultWallpaperCrop, mediaName, wallpaperPresets } from '../../core/appearance';
import { GlassRange } from '../components/common/GlassRange';
import { useWorkbench } from '../contexts/WorkbenchContext';
import type { AppSettings } from '../types';
import { WallpaperCropDialog } from './WallpaperCropDialog';

const defaults = {
  ...appearanceDefaults,
  font_size: 'medium' as AppSettings['font_size'],
  theme: 'system' as AppSettings['theme'],
  accent_color: 'blue' as AppSettings['accent_color'],
  sidebar_mode: 'auto' as AppSettings['sidebar_mode'],
};
type Options = typeof defaults;
export function useMedia(query: string) {
  const [match, set] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const m = matchMedia(query),
      change = () => set(m.matches);
    change();
    m.addEventListener('change', change);
    return () => m.removeEventListener('change', change);
  }, [query]);
  return match;
}
type AppearanceState = {
  options: Options;
  dark: boolean;
  reduced: boolean;
  flush: () => Promise<boolean>;
  change: (patch: Partial<Options>, origin?: { x:number; y:number }) => void;
  importLocal: () => Promise<void>;
  editWallpaperCrop: () => void;
  importing: boolean;
};
const Context = createContext<AppearanceState | null>(null);
export function useAppearance() {
  return useContext(Context)!;
}

export function AppearanceProvider({ children }: { children: React.ReactNode }) {
  const { settings, refreshSettings, registerDraftSaver, showToast } = useWorkbench();
  const [overlay, setOverlay] = useState<Partial<Options>>({});
  const [importing, setImporting] = useState(false);
  const [cropTarget, setCropTarget] = useState<{ name: string; draft: boolean } | null>(null);
  const pending = useRef<Partial<Options>>({}),
    timer = useRef<ReturnType<typeof setTimeout>>();
  const saving = useRef<Promise<boolean>>();
  const flush = useCallback(async (): Promise<boolean> => {
    clearTimeout(timer.current);
    if (saving.current) return saving.current;
    if (!Object.keys(pending.current).length) return true;
    const drain = async () => {
      while (Object.keys(pending.current).length) {
        const patch = pending.current;
        pending.current = {};
        try {
          await window.electronAPI.settings.update(patch);
          if (!await refreshSettings()) {
            pending.current = { ...patch, ...pending.current };
            return false;
          }
        } catch (error) {
          pending.current = { ...patch, ...pending.current };
          showToast(error instanceof Error ? error.message : '外观保存失败', 'error', () => void flush());
          return false;
        }
      }
      setOverlay({});
      return true;
    };
    saving.current = drain().finally(() => {
      saving.current = undefined;
    });
    return saving.current;
  }, [refreshSettings, showToast]);
  useEffect(() => registerDraftSaver(flush), [flush, registerDraftSaver]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const origin = useRef<{x:number;y:number}>();
  const change = useCallback((patch: Partial<Options>, point?: {x:number;y:number}) => {
    if (patch.theme) origin.current = point;
    Object.assign(pending.current, patch);
    setOverlay((prev) => ({ ...prev, ...patch }));
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), 180);
  }, [flush]);
  useEffect(() => {
    // A whole-window View Transition retargets pointer clicks on its snapshots to <html>.
    // Keep the three live theme choices interruptible at their original coordinates.
    const chooseDuringTransition = (event: MouseEvent) => {
      if (!themeRun.current || event.target !== document.documentElement || !event.detail) return;
      const buttons = document.querySelectorAll<HTMLButtonElement>('.appearance-popover[role=dialog] [data-theme-option]');
      for (const button of buttons) {
        const box = button.getBoundingClientRect();
        if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) continue;
        button.focus({preventScroll:true});
        change({theme:button.dataset.themeOption as Options['theme']},{x:event.clientX,y:event.clientY});
        break;
      }
    };
    window.addEventListener('click',chooseDuringTransition,true);
    return () => window.removeEventListener('click',chooseDuringTransition,true);
  }, [change]);
  const importingRef = useRef(false);
  const importLocal = useCallback(async () => {
    if (importingRef.current) return;
    importingRef.current = true;
    setImporting(true);
    try {
      if (await flush()) {
        const name = await window.electronAPI.settings.importWallpaper(true);
        if (name) setCropTarget({ name, draft: true });
      }
    } catch (error) {
      showToast(error instanceof Error ? error.message : '导入壁纸失败', 'error');
    } finally {
      importingRef.current = false;
      setImporting(false);
    }
  }, [flush, showToast]);
  const options = useMemo(() => ({ ...defaults, ...settings, ...overlay }), [settings, overlay]);
  const editWallpaperCrop = useCallback(() => setCropTarget({ name: options.wallpaper, draft: false }), [options.wallpaper]);
  const systemDark = useMedia('(prefers-color-scheme: dark)'),
    systemReduced = useMedia('(prefers-reduced-motion: reduce)');
  const dark = options.theme === 'dark' || (options.theme === 'system' && systemDark);
  const reduced = systemReduced || options.lightweight;
  const initialized = useRef(false);
  const themeRun = useRef<ViewTransition | null>(null);
  const epoch = useRef(0);
  useLayoutEffect(() => {
    if (!settings) return;
    const root = document.documentElement;
    root.dataset.reduced = String(reduced);
    root.dataset.lightweight = String(options.lightweight);
    const next = dark ? 'dark' : 'light';
    const point = origin.current;
    origin.current = undefined;
    const run = ++epoch.current;
    themeRun.current?.skipTransition();
    themeRun.current = null;
    const apply = () => {
      if (run !== epoch.current) return;
      root.dataset.theme = next;
      root.style.colorScheme = next;
    };
    if (!initialized.current || reduced || root.dataset.theme === next || !document.startViewTransition) {
      apply(); delete root.dataset.themeMotion; initialized.current = true; return;
    }
    root.dataset.themeMotion = point ? 'radial' : 'fade';
    if (point) {
      root.style.setProperty('--theme-x', point.x+'px');
      root.style.setProperty('--theme-y', point.y+'px');
      root.style.setProperty('--theme-radius', Math.ceil(Math.hypot(Math.max(point.x,innerWidth-point.x),Math.max(point.y,innerHeight-point.y)))+'px');
    }
    const transition = document.startViewTransition(apply);
    themeRun.current = transition;
    void transition.ready.catch(() => {});
    void transition.finished.finally(() => {
      if (run===epoch.current) { delete root.dataset.themeMotion; themeRun.current=null; }
    });
  }, [dark, reduced, options.lightweight, !!settings]);
  const contextValue = useMemo<AppearanceState>(() => ({
    options, dark, reduced, flush, change, importLocal, editWallpaperCrop, importing,
  }), [options, dark, reduced, flush, change, importLocal, editWallpaperCrop, importing]);
  return (
    <Context.Provider value={contextValue}>
      {children}
      {cropTarget && <WallpaperCropDialog key={cropTarget.name} name={cropTarget.name} blur={options.wallpaper_blur}
        initial={(!cropTarget.draft && options.wallpaper_crop) || defaultWallpaperCrop}
        onApply={async crop => {
          if (!await flush()) throw new Error('请重试保存外观设置，再应用裁切。');
          if (cropTarget.draft) await window.electronAPI.settings.finishWallpaperDraft(cropTarget.name, crop);
          else await window.electronAPI.settings.update({ wallpaper: cropTarget.name, wallpaper_crop: crop });
          await refreshSettings();
          setCropTarget(null);
        }}
        onCancel={() => {
          setCropTarget(null);
          if (cropTarget.draft) void window.electronAPI.settings.finishWallpaperDraft(cropTarget.name, null).catch(error => {
            showToast(error instanceof Error ? error.message : '无法清理壁纸预览文件', 'error');
          });
        }} />}
    </Context.Provider>
  );
}

const accents: Record<Options['accent_color'], string> = {
  blue: '冰川蓝',
  green: '松针绿',
  teal: '潮汐青',
  violet: '鸢尾紫',
  rose: '蔷薇',
  amber: '琥珀',
};
const sliders = [
  ['wallpaper_visibility', '壁纸可见度', 100, '%'],
  ['wallpaper_blur', '壁纸模糊', 32, 'px'],
  ['glass_opacity', '玻璃底色浓度', 100, '%'],
  ['glass_blur', '玻璃磨砂', 32, 'px'],
] as const;
export function AppearanceControls() {
  const { options, change, importLocal, editWallpaperCrop, importing } = useAppearance();
  return (
    <div className="appearance-controls">
      <fieldset>
        <legend>明暗主题</legend>
        <div className="tab-bar">
          {(['light', 'dark', 'system'] as const).map((t, i) => (
            <button
              key={t}
              data-theme-option={t}
              type="button"
              aria-pressed={options.theme === t}
              onClick={e => change({theme:t},e.detail ? {x:e.clientX,y:e.clientY} : undefined)}
            >
              {['浅色', '深色', '跟随系统'][i]}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset><legend>壁纸</legend><div className="wallpaper-choices">
        {Object.entries(wallpaperPresets).map(([id,name]) => <button type="button" key={id} aria-pressed={options.wallpaper===id}
          className="wall-choice" onClick={()=>change({wallpaper:id})}><i data-wall={id}/><span>{name}</span></button>)}
        {mediaName.test(options.wallpaper) && <span className="local-wall">当前使用本地壁纸</span>}
      </div></fieldset>
      <fieldset><legend>强调色</legend><div className="accent-choices">
        {Object.entries(accents).map(([id,name])=><button type="button" key={id} title={name} aria-label={name} aria-pressed={options.accent_color===id}
          data-color={id} onClick={()=>change({accent_color:id as Options['accent_color'],wallpaper_accent:false})}/>)}
      </div></fieldset>
      <fieldset><legend>界面字号</legend><div className="tab-bar">
        {(['small','medium','large'] as const).map((v,i)=><button type="button" key={v} aria-pressed={options.font_size===v}
          onClick={()=>change({font_size:v})}>{['紧凑','标准','清晰'][i]}</button>)}
      </div></fieldset>
      <div className="setting-actions">
        <button className="button small" type="button" disabled={importing} onClick={() => void importLocal()}>
          {importing ? '正在导入…' : '导入图片或视频'}
        </button>
        {mediaName.test(options.wallpaper) && <button className="button small" type="button" disabled={importing}
          onClick={editWallpaperCrop}>重新裁切</button>}
      </div>
      {sliders.map(([key, label, max, unit]) => (
        <GlassRange key={key} label={label} value={options[key]} max={max} unit={unit} onChange={value => change({ [key]: value })} />
      ))}
      {(
        [
          ['smart_glass', '随背景调节可读性'],
          ['wallpaper_accent', '跟随壁纸取色'],
          ['lightweight', '轻量透明与减弱动态'],
        ] as const
      ).map(([key, label]) => (
        <label className="setting-row" key={key}>
          <span>{label}</span>
          <input
            type="checkbox" role="switch"
            checked={options[key]}
            onChange={(e) => change({ [key]: e.target.checked })}
          />
        </label>
      ))}
      <button type="button" className="text-action" onClick={() => change({ ...appearanceDefaults })}>
        还原默认壁纸与玻璃
      </button>
    </div>
  );
}
