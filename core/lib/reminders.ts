import { DatabaseManager } from '../db/database';
import { calculateNextAnniversary } from './lunar';

export function collectNewReminders(db: DatabaseManager, now = new Date()): string[] {
  const [settings] = db.query("SELECT notify_system, notify_lead_days FROM app_settings WHERE id = 'settings';");
  if (!settings?.notify_system) return [];

  const members = db.query('SELECT * FROM family_members ORDER BY name;');
  const messages: string[] = [];
  const receipts: [string, any[]][] = [];
  for (const member of members) {
    const { days_remaining: remaining, next_date: date } = calculateNextAnniversary(member, now);
    if (remaining < 0) continue;

    // If the app was asleep, catch up with the most recent eligible reminder.
    const days: number[] = JSON.parse(member.remind_days ?? settings.notify_lead_days ?? '[]');
    const lead = Math.min(...days.filter(day => Number.isInteger(day) && day >= remaining));
    if (!Number.isFinite(lead)) continue;

    const key = [member.id, date, lead];
    if (db.query('SELECT 1 FROM anniversary_reminders WHERE member_id = ? AND occurrence_date = ? AND lead_days = ?;', key).length) continue;

    receipts.push(['INSERT INTO anniversary_reminders (member_id, occurrence_date, lead_days) VALUES (?, ?, ?);', key]);
    const event = member.is_anniversary ? member.name : `${member.name}的生日`;
    messages.push(remaining === 0 ? `今天 · ${event}` : `${remaining} 天后 · ${event}`);
  }
  db.runBatch(receipts);
  return messages;
}
