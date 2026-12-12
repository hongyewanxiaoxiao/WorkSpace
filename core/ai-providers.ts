export const aiProviderNames = {
  openai: 'OpenAI',
  deepseek: 'DeepSeek (深度求索)',
  gemini: 'Gemini',
  claude: 'Claude (Anthropic)',
} as const;

export function displayAIProviderName(type: string, name: string) {
  if (type === 'openai' && name === 'OpenAI / ChatGPT Plus') return aiProviderNames.openai;
  if (type === 'gemini' && name === 'Google Gemini (Advanced)') return aiProviderNames.gemini;
  return name;
}

export function checkQuotaInput(values: Record<string, any>) {
  for (const key of ['limit_5h','limit_weekly','used_5h','used_weekly']) {
    const n = values[key];
    if (n !== undefined && (!Number.isSafeInteger(n) || n < 0)) throw new Error('额度和使用量须为非负整数');
  }
  const hours = values.window_5h_hours, day = values.reset_weekly_day;
  if (hours !== undefined && (!Number.isFinite(hours) || hours <= 0 || hours > 8760)) throw new Error('倒计时时长无效');
  if (day !== undefined && (!Number.isInteger(day) || day < 1 || day > 7)) throw new Error('每周重置日无效');
}

export function getNextWeeklyReset(dayOfWeek: number, now: Date): string {
  const resetDay = Number.isInteger(dayOfWeek) && dayOfWeek >= 1 && dayOfWeek <= 7 ? dayOfWeek : 1;
  const currentDay = now.getDay() || 7;
  const days = ((resetDay - currentDay + 6) % 7) + 1;
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + days).toISOString();
}
