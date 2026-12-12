import { LunarYear, Solar } from 'lunar-javascript';

export const LUNAR_MONTH_NAMES = ['', '正', '二', '三', '四', '五', '六', '七', '八', '九', '十', '冬', '腊'];

export const LUNAR_DAY_NAMES = [
  '', '初一', '初二', '初三', '初四', '初五', '初六', '初七', '初八', '初九', '初十',
  '十一', '十二', '十三', '十四', '十五', '十六', '十七', '十八', '十九', '二十',
  '廿一', '廿二', '廿三', '廿四', '廿五', '廿六', '廿七', '廿八', '廿九', '三十'
];

const monthAliases: Record<string, string> = { 正: ' (一月)', 冬: ' (十一月)', 腊: ' (十二月)' };
export const LUNAR_MONTHS = LUNAR_MONTH_NAMES.slice(1).map((name, i) => ({
  value: i + 1, label: name + '月' + (monthAliases[name] ?? ''),
}));
export const LUNAR_DAYS = LUNAR_DAY_NAMES.slice(1).map((label, i) => ({ value: i + 1, label }));

export interface AnniversaryCalculation {
  next_date: string;
  next_lunar_date: string;
  next_lunar_full: string;
  next_weekday: string;
  days_remaining: number;
  upcoming_age: number | null;
  formatted_date: string;
  secondary_date: string;
  shengxiao?: string;
  ganzhi?: string;
  festival?: string;
  rule_note?: string;
}

export function formatDateYMD(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isDateYMD(day: unknown): day is string {
  if (typeof day !== 'string' || day.length !== 10 || day.startsWith('0000')) return false;
  const date = new Date(day + 'T12:00:00Z');
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === day;
}

export function getDiffDays(today: Date, target: Date): number {
  const t1 = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const t2 = Date.UTC(target.getFullYear(), target.getMonth(), target.getDate());
  return (t2 - t1) / 86_400_000;
}


export const WEEKDAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];

interface AnniversaryDate {
  calendar_type: 'solar' | 'lunar';
  month: number;
  day: number;
  birth_year?: number | null;
  is_leap_month?: number;
  repeat_yearly?: number;
  is_anniversary?: number;
  created_at?: string;
}

const lunarYears = new Map<number, ReturnType<typeof LunarYear.fromYear>>();
function lunarYear(year: number) {
  let info = lunarYears.get(year);
  if (info) {
    lunarYears.delete(year);
    lunarYears.set(year, info);
    return info;
  }
  info = LunarYear.fromYear(year);
  if (lunarYears.size >= 32) lunarYears.delete(lunarYears.keys().next().value!);
  lunarYears.set(year, info);
  return info;
}

function calendarYear(calendar: AnniversaryDate['calendar_type'], date: Date) {
  const year = date.getFullYear();
  if (calendar === 'solar') return year;
  const newYear = Solar.fromJulianDay(lunarYear(year).getMonth(1).getFirstJulianDay());
  return date.getMonth() + 1 < newYear.getMonth() ||
    (date.getMonth() + 1 === newYear.getMonth() && date.getDate() < newYear.getDay()) ? year - 1 : year;
}

function dateInYear(item: AnniversaryDate, year: number): { date: Date; note?: string } {
  if (item.calendar_type === 'solar') {
    const lastDay = new Date(year, item.month, 0).getDate();
    const day = Math.min(item.day, lastDay);
    return {
      date: new Date(year, item.month - 1, day),
      note: day === item.day ? undefined : item.month === 2 && item.day === 29 ?
        '公历平年按 2月28日 提醒' : `按该月最后一日（${item.month}月${day}日）提醒`,
    };
  }
  const info = lunarYear(year), leap = item.is_leap_month && info.getMonth(-item.month);
  const month = leap || info.getMonth(item.month);
  const day = Math.min(item.day, month.getDayCount());
  const solar = Solar.fromJulianDay(month.getFirstJulianDay() + day - 1);
  const notes = [];
  if (item.is_leap_month && !leap) notes.push(`该年无闰${item.month}月，按农历${item.month}月提醒`);
  if (day !== item.day) notes.push(`该年农历${item.month}月仅29天，按廿九提醒`);
  return { date: new Date(solar.getYear(), solar.getMonth() - 1, solar.getDay()), note: notes.join('，') || undefined };
}

function parseCreatedDate(value: string): Date | null {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(value + 'T00:00:00') : new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

export function nextOccurrence(item: AnniversaryDate, today: Date) {
  const currentYear = calendarYear(item.calendar_type, today);
  const repeats = item.repeat_yearly !== 0;
  const created = item.created_at ? parseCreatedDate(item.created_at) : null;
  const year = repeats ? Math.max(currentYear, item.birth_year ?? currentYear) :
    item.birth_year ?? (created ? calendarYear(item.calendar_type, created) : currentYear);
  let event = dateInYear(item, year), eventYear = year;
  if (repeats && getDiffDays(today, event.date) < 0) event = dateInYear(item, ++eventYear);
  return { ...event, year: eventYear, remaining: getDiffDays(today, event.date) };
}

export function calculateNextAnniversary(item: AnniversaryDate, currentDate = new Date()): AnniversaryCalculation {
  const event = nextOccurrence(item, currentDate);
  const targetSolar = Solar.fromDate(event.date), targetLunar = targetSolar.getLunar();
  const nextLunarDate = `农历${targetLunar.getMonthInChinese()}月${targetLunar.getDayInChinese()}`;
  const nextWeekday = WEEKDAYS[event.date.getDay()];
  const nextDate = formatDateYMD(event.date);
  const birthLunar = item.birth_year ? Solar.fromDate(dateInYear(item, item.birth_year).date).getLunar() : null;
  const festivals = [...new Set([...targetLunar.getFestivals(), ...targetSolar.getFestivals()])];
  return {
    next_date: nextDate,
    next_lunar_date: nextLunarDate,
    next_lunar_full: `农历 ${targetLunar.getYearInGanZhi()}(${targetLunar.getYearShengXiao()})年 ${nextLunarDate.slice(2)}`,
    next_weekday: nextWeekday,
    days_remaining: event.remaining,
    upcoming_age: !item.is_anniversary && item.birth_year ? Math.max(0, event.year - item.birth_year) : null,
    formatted_date: item.calendar_type === 'solar' ? `公历 ${item.month}月${item.day}日` :
      `农历 ${item.is_leap_month ? '闰' : ''}${LUNAR_MONTH_NAMES[item.month]}月${LUNAR_DAY_NAMES[item.day]}`,
    secondary_date: item.calendar_type === 'solar' ? '对应' + nextLunarDate : `对应公历 ${nextDate} (${nextWeekday})`,
    shengxiao: birthLunar?.getYearShengXiao(),
    ganzhi: birthLunar?.getYearInGanZhi(),
    festival: festivals.length ? festivals.join(' · ') : undefined,
    rule_note: event.note,
  };
}
