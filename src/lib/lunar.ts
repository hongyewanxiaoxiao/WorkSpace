import { Lunar, Solar, LunarYear } from 'lunar-javascript';
import { FamilyMember } from '../types';

export const LUNAR_MONTHS = [
  { value: 1, label: '正月 (一月)' },
  { value: 2, label: '二月' },
  { value: 3, label: '三月' },
  { value: 4, label: '四月' },
  { value: 5, label: '五月' },
  { value: 6, label: '六月' },
  { value: 7, label: '七月' },
  { value: 8, label: '八月' },
  { value: 9, label: '九月' },
  { value: 10, label: '十月' },
  { value: 11, label: '冬月 (十一月)' },
  { value: 12, label: '腊月 (十二月)' },
];

export const LUNAR_DAYS = [
  { value: 1, label: '初一' },
  { value: 2, label: '初二' },
  { value: 3, label: '初三' },
  { value: 4, label: '初四' },
  { value: 5, label: '初五' },
  { value: 6, label: '初六' },
  { value: 7, label: '初七' },
  { value: 8, label: '初八' },
  { value: 9, label: '初九' },
  { value: 10, label: '初十' },
  { value: 11, label: '十一' },
  { value: 12, label: '十二' },
  { value: 13, label: '十三' },
  { value: 14, label: '十四' },
  { value: 15, label: '十五' },
  { value: 16, label: '十六' },
  { value: 17, label: '十七' },
  { value: 18, label: '十八' },
  { value: 19, label: '十九' },
  { value: 20, label: '二十' },
  { value: 21, label: '廿一' },
  { value: 22, label: '廿二' },
  { value: 23, label: '廿三' },
  { value: 24, label: '廿四' },
  { value: 25, label: '廿五' },
  { value: 26, label: '廿六' },
  { value: 27, label: '廿七' },
  { value: 28, label: '廿八' },
  { value: 29, label: '廿九' },
  { value: 30, label: '三十' },
];

export const LUNAR_MONTH_NAMES = ['', '正', '二', '三', '四', '五', '六', '七', '八', '九', '十', '冬', '腊'];

export const LUNAR_DAY_NAMES = [
  '', '初一', '初二', '初三', '初四', '初五', '初六', '初七', '初八', '初九', '初十',
  '十一', '十二', '十三', '十四', '十五', '十六', '十七', '十八', '十九', '二十',
  '廿一', '廿二', '廿三', '廿四', '廿五', '廿六', '廿七', '廿八', '廿九', '三十'
];

export interface AnniversaryCalculation {
  next_date: string; // YYYY-MM-DD (Solar date for next celebration)
  next_lunar_date: string; // e.g. "农历十月十二"
  next_lunar_full: string; // e.g. "丙午(马)年 农历十月十二"
  next_weekday: string; // e.g. "星期五"
  days_remaining: number; // 0 = today, >0 = upcoming
  upcoming_age: number | null; // null if birth_year is missing or anniversary
  formatted_date: string; // primary date string, e.g. "农历 八月十五" or "公历 6月18日"
  secondary_date: string; // e.g. "对应公历 2026-09-25" or "对应农历 五月十四"
  shengxiao?: string; // 生肖 (e.g. "马", "猴")
  ganzhi?: string; // 干支 (e.g. "丙午", "戊申")
  festival?: string; // e.g. "中秋节", "元宵节", "国庆节"
  rule_note?: string; // note if fallback rule was applied
}

/**
 * Format a Date to YYYY-MM-DD
 */
export function formatDateYMD(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Difference in whole days between today and target date
 */
export function getDiffDays(today: Date, target: Date): number {
  const t1 = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const t2 = new Date(target.getFullYear(), target.getMonth(), target.getDate()).getTime();
  const diffTime = t2 - t1;
  return Math.round(diffTime / (1000 * 60 * 60 * 24));
}

const WEEKDAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];

/**
 * Calculate the next occurrence date and details for a birthday or anniversary
 */
export function calculateNextAnniversary(
  item: Pick<FamilyMember, 'calendar_type' | 'month' | 'day' | 'birth_year' | 'is_leap_month' | 'repeat_yearly' | 'is_anniversary'>,
  currentDate: Date = new Date()
): AnniversaryCalculation {
  const currentYear = currentDate.getFullYear();
  const todayZero = new Date(currentDate.getFullYear(), currentDate.getMonth(), currentDate.getDate());

  let targetSolarDate: Date | null = null;
  let ruleNote: string | undefined = undefined;

  // Function to calculate solar date in a given year
  const getSolarForYear = (year: number): { date: Date; note?: string } => {
    if (item.calendar_type === 'solar') {
      let m = item.month;
      let d = item.day;
      let note: string | undefined = undefined;

      // Check Feb 29 in non-leap year
      if (m === 2 && d === 29) {
        const isLeap = (year % 4 === 0 && year % 100 !== 0) || (year % 400 === 0);
        if (!isLeap) {
          d = 28;
          note = '公历平年按 2月28日 提醒';
        }
      }

      return { date: new Date(year, m - 1, d), note };
    } else {
      // Lunar calendar
      const ly = LunarYear.fromYear(year);
      const leapMonth = ly.getLeapMonth();
      let m = item.month;
      let note: string | undefined = undefined;

      if (item.is_leap_month) {
        if (leapMonth === item.month) {
          m = -item.month;
        } else {
          m = item.month;
          note = `该年无农历闰${item.month}月，顺延按农历${item.month}月提醒`;
        }
      }

      try {
        const lunar = Lunar.fromYmd(year, m, item.day);
        const solar = lunar.getSolar();
        return {
          date: new Date(solar.getYear(), solar.getMonth() - 1, solar.getDay()),
          note,
        };
      } catch (err) {
        // Fallback for short lunar month (e.g. 30th day when month only has 29 days)
        if (item.day === 30) {
          try {
            const lunar = Lunar.fromYmd(year, m, 29);
            const solar = lunar.getSolar();
            return {
              date: new Date(solar.getYear(), solar.getMonth() - 1, solar.getDay()),
              note: `该年农历${Math.abs(m)}月仅29天，顺延按该月最后一日(廿九)提醒`,
            };
          } catch {
            // fallback further
          }
        }
        const lunar = Lunar.fromYmd(year, item.month, 1);
        const solar = lunar.getSolar();
        return {
          date: new Date(solar.getYear(), solar.getMonth() - 1, 1),
          note: '农历日期自动校准',
        };
      }
    }
  };

  if (!item.repeat_yearly) {
    // Non-repeating single event
    const year = item.birth_year || currentYear;
    const res = getSolarForYear(year);
    targetSolarDate = res.date;
    ruleNote = res.note;
  } else {
    // Repeating yearly: check this year first
    const thisYearRes = getSolarForYear(currentYear);
    const diff = getDiffDays(todayZero, thisYearRes.date);

    if (diff >= 0) {
      targetSolarDate = thisYearRes.date;
      ruleNote = thisYearRes.note;
    } else {
      const nextYearRes = getSolarForYear(currentYear + 1);
      targetSolarDate = nextYearRes.date;
      ruleNote = nextYearRes.note;
    }
  }

  const daysRemaining = getDiffDays(todayZero, targetSolarDate);

  // Age calculation
  let upcomingAge: number | null = null;
  if (!item.is_anniversary && item.birth_year && item.birth_year > 1900) {
    upcomingAge = targetSolarDate.getFullYear() - item.birth_year;
    if (upcomingAge < 0) upcomingAge = 0;
  }

  // Lunar information for the target celebration date
  const targetSolar = Solar.fromDate(targetSolarDate);
  const targetLunar = targetSolar.getLunar();
  const nextWeekday = WEEKDAYS[targetSolarDate.getDay()];

  const nextLunarMonthName = targetLunar.getMonthInChinese();
  const nextLunarDayName = targetLunar.getDayInChinese();
  const nextLunarGanZhi = targetLunar.getYearInGanZhi();
  const nextLunarShengXiao = targetLunar.getYearShengXiao();

  const nextLunarDate = `农历${nextLunarMonthName}月${nextLunarDayName}`;
  const nextLunarFull = `农历 ${nextLunarGanZhi}(${nextLunarShengXiao})年 ${nextLunarMonthName}月${nextLunarDayName}`;

  // Chinese ShengXiao & GanZhi for the person's birth year if available
  let shengxiao: string | undefined = undefined;
  let ganzhi: string | undefined = undefined;
  if (item.birth_year && item.birth_year > 1900) {
    try {
      if (item.calendar_type === 'lunar') {
        const safeDay = Math.min(Math.max(item.day, 1), 29);
        const birthLunar = Lunar.fromYmd(item.birth_year, item.month, safeDay);
        shengxiao = birthLunar.getYearShengXiao();
        ganzhi = birthLunar.getYearInGanZhi();
      } else {
        const safeDay = Math.min(Math.max(item.day, 1), 28);
        const birthSolar = Solar.fromYmd(item.birth_year, item.month, safeDay);
        const birthLunar = birthSolar.getLunar();
        shengxiao = birthLunar.getYearShengXiao();
        ganzhi = birthLunar.getYearInGanZhi();
      }
    } catch {
      // ignore calculation errors on edge values
    }
  }

  // Festivals (Lunar & Solar)
  const lFest = targetLunar.getFestivals() || [];
  const sFest = targetSolar.getFestivals() || [];
  const allFestivals = Array.from(new Set([...lFest, ...sFest]));
  const festival = allFestivals.length > 0 ? allFestivals.join(' · ') : undefined;

  // Formatted date string (Primary) and secondary date string
  let formattedDate = '';
  let secondaryDate = '';

  if (item.calendar_type === 'solar') {
    formattedDate = `公历 ${item.month}月${item.day}日`;
    secondaryDate = `对应${nextLunarDate}`;
  } else {
    const monthName = LUNAR_MONTH_NAMES[item.month] || `${item.month}月`;
    const dayName = LUNAR_DAY_NAMES[item.day] || `${item.day}日`;
    formattedDate = `农历 ${item.is_leap_month ? '闰' : ''}${monthName}月${dayName}`;
    secondaryDate = `对应公历 ${formatDateYMD(targetSolarDate)} (${nextWeekday})`;
  }

  return {
    next_date: formatDateYMD(targetSolarDate),
    next_lunar_date: nextLunarDate,
    next_lunar_full: nextLunarFull,
    next_weekday: nextWeekday,
    days_remaining: daysRemaining,
    upcoming_age: upcomingAge,
    formatted_date: formattedDate,
    secondary_date: secondaryDate,
    shengxiao,
    ganzhi,
    festival,
    rule_note: ruleNote,
  };
}

/**
 * Real-time conversion preview for form modal
 */
export function previewConversion(params: {
  calendar_type: 'solar' | 'lunar';
  month: number;
  day: number;
  birth_year?: number | null;
  is_leap_month?: number;
  repeat_yearly?: number;
}): {
  solar_desc: string; // e.g. "公历 2026年11月20日 星期五"
  lunar_desc: string; // e.g. "农历 丙午(马)年 十月十二"
  diff_days: number;
  upcoming_age: number | null;
  shengxiao?: string;
  ganzhi?: string;
  festival?: string;
  rule_note?: string;
} {
  const calc = calculateNextAnniversary({
    calendar_type: params.calendar_type,
    month: params.month,
    day: params.day,
    birth_year: params.birth_year,
    is_leap_month: params.is_leap_month || 0,
    repeat_yearly: params.repeat_yearly !== undefined ? params.repeat_yearly : 1,
    is_anniversary: 0,
  });

  const nextSolar = Solar.fromDate(new Date(calc.next_date + 'T00:00:00'));

  return {
    solar_desc: `公历 ${nextSolar.getYear()}年${nextSolar.getMonth()}月${nextSolar.getDay()}日 (${calc.next_weekday})`,
    lunar_desc: calc.next_lunar_full,
    diff_days: calc.days_remaining,
    upcoming_age: calc.upcoming_age,
    shengxiao: calc.shengxiao,
    ganzhi: calc.ganzhi,
    festival: calc.festival,
    rule_note: calc.rule_note,
  };
}

/**
 * Format today's date banner in Chinese
 * e.g. "2026年11月1日 星期日 农历九月廿三"
 */
export function getTodayBannerInfo(date: Date = new Date()): {
  solarDate: string;
  dayOfWeek: string;
  lunarDate: string;
  greeting: string;
} {
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const dayOfWeek = WEEKDAYS[date.getDay()];

  const solar = Solar.fromDate(date);
  const lunar = solar.getLunar();
  const lunarMonthName = lunar.getMonthInChinese();
  const lunarDayName = lunar.getDayInChinese();
  const lunarYearGanZhi = lunar.getYearInGanZhi();
  const lunarShengXiao = lunar.getYearShengXiao();

  const lunarDate = `农历${lunarMonthName}月${lunarDayName} (${lunarYearGanZhi}${lunarShengXiao}年)`;

  const hour = date.getHours();
  let greeting = '你好';
  if (hour >= 5 && hour < 9) greeting = '早上好，新的一天充满力量！';
  else if (hour >= 9 && hour < 12) greeting = '上午好，专注当下，保持高效！';
  else if (hour >= 12 && hour < 14) greeting = '中午好，适度休息，补充精力！';
  else if (hour >= 14 && hour < 18) greeting = '下午好，继续加油，有条不紊！';
  else if (hour >= 18 && hour < 23) greeting = '晚上好，整理今天，享受从容！';
  else greeting = '夜深了，早点休息，明天更美好！';

  return {
    solarDate: `${year}年${month}月${day}日`,
    dayOfWeek,
    lunarDate,
    greeting,
  };
}
