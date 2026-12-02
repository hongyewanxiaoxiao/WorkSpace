import { Lunar, Solar, LunarYear } from 'lunar-javascript';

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

export function getDiffDays(today: Date, target: Date): number {
  const t1 = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const t2 = new Date(target.getFullYear(), target.getMonth(), target.getDate()).getTime();
  const diffTime = t2 - t1;
  return Math.round(diffTime / (1000 * 60 * 60 * 24));
}

const WEEKDAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];

export function calculateNextAnniversary(
  item: {
    calendar_type: 'solar' | 'lunar';
    month: number;
    day: number;
    birth_year?: number | null;
    is_leap_month?: number;
    repeat_yearly?: number;
    is_anniversary?: number;
  },
  currentDate: Date = new Date()
): AnniversaryCalculation {
  const currentYear = currentDate.getFullYear();
  const todayZero = new Date(currentDate.getFullYear(), currentDate.getMonth(), currentDate.getDate());

  let targetSolarDate: Date | null = null;
  let ruleNote: string | undefined = undefined;

  const getSolarForYear = (year: number): { date: Date; note?: string } => {
    if (item.calendar_type === 'solar') {
      let m = item.month;
      let d = item.day;
      let note: string | undefined = undefined;

      if (m === 2 && d === 29) {
        const isLeap = (year % 4 === 0 && year % 100 !== 0) || (year % 400 === 0);
        if (!isLeap) {
          d = 28;
          note = '公历平年按 2月28日 提醒';
        }
      }

      return { date: new Date(year, m - 1, d), note };
    } else {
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
        if (item.day === 30) {
          try {
            const lunar = Lunar.fromYmd(year, m, 29);
            const solar = lunar.getSolar();
            return {
              date: new Date(solar.getYear(), solar.getMonth() - 1, solar.getDay()),
              note: `该年农历${Math.abs(m)}月仅29天，顺延按该月最后一日(廿九)提醒`,
            };
          } catch {
            // fallback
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
    const year = item.birth_year || currentYear;
    const res = getSolarForYear(year);
    targetSolarDate = res.date;
    ruleNote = res.note;
  } else {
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

  let upcomingAge: number | null = null;
  if (!item.is_anniversary && item.birth_year && item.birth_year > 1900) {
    upcomingAge = targetSolarDate.getFullYear() - item.birth_year;
    if (upcomingAge < 0) upcomingAge = 0;
  }

  const targetSolar = Solar.fromDate(targetSolarDate);
  const targetLunar = targetSolar.getLunar();
  const nextWeekday = WEEKDAYS[targetSolarDate.getDay()];

  const nextLunarMonthName = targetLunar.getMonthInChinese();
  const nextLunarDayName = targetLunar.getDayInChinese();
  const nextLunarGanZhi = targetLunar.getYearInGanZhi();
  const nextLunarShengXiao = targetLunar.getYearShengXiao();

  const nextLunarDate = `农历${nextLunarMonthName}月${nextLunarDayName}`;
  const nextLunarFull = `农历 ${nextLunarGanZhi}(${nextLunarShengXiao})年 ${nextLunarMonthName}月${nextLunarDayName}`;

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
      // ignore
    }
  }

  const lFest = targetLunar.getFestivals() || [];
  const sFest = targetSolar.getFestivals() || [];
  const allFestivals = Array.from(new Set([...lFest, ...sFest]));
  const festival = allFestivals.length > 0 ? allFestivals.join(' · ') : undefined;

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
