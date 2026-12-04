import { DatabaseManager } from '../db/database';
import { formatDateYMD, nextOccurrence } from './lunar';

const delivering = new WeakSet<DatabaseManager>();

export async function deliverNewReminders(db: DatabaseManager,
  notify: (messages: string[]) => boolean | Promise<boolean>, now = new Date()): Promise<void> {
  if (delivering.has(db)) return;
  delivering.add(db);
  try {
    const [settings] = db.query("SELECT minimize_to_tray, notify_system, notify_lead_days FROM app_settings WHERE id='settings'");
    if (!settings?.minimize_to_tray || !settings.notify_system) return;

    const defaults: number[] = settings.notify_lead_days ? JSON.parse(settings.notify_lead_days) : [7, 3, 1, 0];
    const candidates = [];
    for (const member of db.query('SELECT id,name,calendar_type,month,day,birth_year,is_leap_month,repeat_yearly,is_anniversary,created_at,updated_at,remind_days FROM family_members ORDER BY name')) {
      const days: number[] = !member.remind_days ? defaults : JSON.parse(member.remind_days);
      if (!days.length) continue;
      const event = nextOccurrence(member, now);
      if (event.remaining < 0) continue;
      // Catch up after sleep using the nearest reminder that has already fallen due.
      const lead = Math.min(...days.filter(day => Number.isInteger(day) && day >= event.remaining));
      if (!Number.isFinite(lead)) continue;
      candidates.push({ id: member.id as string, date: formatDateYMD(event.date), lead, updated: member.updated_at,
        message: (event.remaining ? `${event.remaining} 天后` : '今天') + ' · ' + member.name +
          (member.is_anniversary ? '' : '的生日') });
    }
    if (!candidates.length) return;

    const until = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 366);
    const sent = new Set(db.query('SELECT member_id,occurrence_date,lead_days FROM anniversary_reminders WHERE occurrence_date BETWEEN ? AND ?',
      [formatDateYMD(now),formatDateYMD(until)]).map(r => JSON.stringify([r.member_id,r.occurrence_date,r.lead_days])));
    const pending = candidates.filter(r => !sent.has(JSON.stringify([r.id,r.date,r.lead])));
    if (pending.length && await notify(pending.map(r => r.message))) {
      db.runBatch(pending.map(r => [
        'INSERT OR IGNORE INTO anniversary_reminders(member_id,occurrence_date,lead_days) SELECT id,?,? FROM family_members WHERE id=? AND updated_at=?',
        [r.date, r.lead, r.id, r.updated],
      ]));
    }
  } finally {
    delivering.delete(db);
  }
}
