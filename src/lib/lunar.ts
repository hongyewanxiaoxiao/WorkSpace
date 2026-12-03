import { Solar } from 'lunar-javascript';
import { calculateNextAnniversary, WEEKDAYS } from '../../core/lib/lunar';

export { calculateNextAnniversary, formatDateYMD, getDiffDays, LUNAR_MONTHS, LUNAR_DAYS, LUNAR_MONTH_NAMES, LUNAR_DAY_NAMES, type AnniversaryCalculation } from '../../core/lib/lunar';

export function previewConversion(params: {
  calendar_type: 'solar' | 'lunar';
  month: number;
  day: number;
  birth_year?: number | null;
  is_leap_month?: number;
  repeat_yearly?: number;
  is_anniversary?: number;
  created_at?: string;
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
  const calc = calculateNextAnniversary({ ...params, repeat_yearly: params.repeat_yearly ?? 1 });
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

  return {
    solarDate: `${year}年${month}月${day}日`,
    dayOfWeek,
    lunarDate,
    greeting: getGreeting(date),
  };
}

export function getGreeting(date = new Date()) {
  const hour = date.getHours();
  let greeting = '你好';
  if (hour >= 5 && hour < 9) greeting = '早上好，新的一天充满力量！';
  else if (hour >= 9 && hour < 12) greeting = '上午好，专注当下，保持高效！';
  else if (hour >= 12 && hour < 14) greeting = '中午好，适度休息，补充精力！';
  else if (hour >= 14 && hour < 18) greeting = '下午好，继续加油，有条不紊！';
  else if (hour >= 18 && hour < 23) greeting = '晚上好，整理今天，享受从容！';
  else greeting = '夜深了，早点休息，明天更美好！';

  return greeting;
}
