export const pageIds = ['dashboard', 'tasks', 'notes', 'family', 'ai-console', 'ledger', 'profile', 'settings'] as const;
export const wallpaperPresets = {
  lake: '高山湖泊',
  aurora: '流动极光',
  dusk: '暮色山岚',
  paper: '云白',
  night: '墨蓝',
};
export type WallpaperCrop = { x: number; y: number; zoom: number };
export const defaultWallpaperCrop: WallpaperCrop = { x: 0.5, y: 0.56, zoom: 1 };
export const maxWallpaperZoom = 4;
export const appearanceDefaults = {
  wallpaper: 'lake',
  wallpaper_crop: null as WallpaperCrop | null,
  wallpaper_visibility: 82,
  wallpaper_blur: 0,
  glass_opacity: 68,
  glass_blur: 18,
  smart_glass: true,
  wallpaper_accent: false,
  lightweight: false,
};
export type Appearance = typeof appearanceDefaults;
export const mediaName = /^wall-[0-9a-f]{32}\.(png|jpe?g|webp|avif|gif|mp4|webm)$/;
export const wallpaperDraftName = /^draft-[0-9a-f]{32}\.(png|jpe?g|webp|avif|gif|mp4|webm)$/;

export function isWallpaperCrop(value: unknown): value is WallpaperCrop {
  if (!value || typeof value !== 'object') return false;
  const { x, y, zoom } = value as WallpaperCrop;
  return [x, y, zoom].every(Number.isFinite) && x >= 0 && x <= 1 && y >= 0 && y <= 1 && zoom >= 1 && zoom <= maxWallpaperZoom;
}

export function readWallpaperCrop(raw: string): WallpaperCrop | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (isWallpaperCrop(value)) return value;
  } catch { /* Stored values are validated again when restoring a backup. */ }
  return null;
}

const accentColors = new Set(['blue', 'green', 'teal', 'violet', 'rose', 'amber']);
const themes = new Set(['light', 'dark', 'system']);
const sidebarModes = new Set(['auto', 'expanded', 'compact']);
const fontSizes = new Set(['small', 'medium', 'large']);
const validPages = new Set<string>(pageIds);
const booleanSettings = new Set([
  'smart_glass',
  'wallpaper_accent',
  'lightweight',
  'finance_private',
  'startup_silent_to_tray',
  'launch_at_startup',
  'minimize_to_tray',
  'close_to_tray',
  'notify_system',
  'auto_backup',
]);
const appearanceLimits: readonly [string, number][] = [
  ['wallpaper_visibility', 100],
  ['wallpaper_blur', 32],
  ['glass_opacity', 100],
  ['glass_blur', 32],
];

export function checkAppearance(changes: Record<string, unknown>) {
  if (!changes || typeof changes !== 'object') throw new Error('设置参数无效');
  if (changes.wallpaper_crop != null && !isWallpaperCrop(changes.wallpaper_crop))
    throw new Error('壁纸裁切参数无效');
  if (changes.accent_color !== undefined && (typeof changes.accent_color !== 'string' || !accentColors.has(changes.accent_color)))
    throw new Error('请选择有效的强调色');
  for (const [key, value] of Object.entries(changes)) {
    if (booleanSettings.has(key) && typeof value !== 'boolean' && value !== 0 && value !== 1)
      throw new Error('开关选项无效');
  }
  for (const [key, max] of appearanceLimits) {
    const n = changes[key];
    if (n !== undefined && (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > max))
      throw new Error('外观参数超出范围');
  }
  if (
    changes.wallpaper !== undefined &&
    (typeof changes.wallpaper !== 'string' ||
      !(
        Object.prototype.hasOwnProperty.call(wallpaperPresets, changes.wallpaper) ||
        mediaName.test(changes.wallpaper)
      ))
  )
    throw new Error('壁纸名称无效');
  if (changes.theme !== undefined && (typeof changes.theme !== 'string' || !themes.has(changes.theme)))
    throw new Error('主题无效');
  if (changes.sidebar_mode !== undefined && (typeof changes.sidebar_mode !== 'string' || !sidebarModes.has(changes.sidebar_mode)))
    throw new Error('无效的导航栏布局');
  if (changes.font_size !== undefined && (typeof changes.font_size !== 'string' || !fontSizes.has(changes.font_size)))
    throw new Error('界面字号无效');
  if (changes.default_page !== undefined && (typeof changes.default_page !== 'string' || !validPages.has(changes.default_page)))
    throw new Error('默认页面无效');
  const days = changes.backup_retention_days;
  if (days !== undefined && (typeof days !== 'number' || !Number.isInteger(days) || days < 1 || days > 365))
    throw new Error('备份保留天数应在 1 到 365 之间');
}
