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

export function getNextWeeklyReset(dayOfWeek: number, now: Date): string {
  const resetDay = Number.isInteger(dayOfWeek) && dayOfWeek >= 1 && dayOfWeek <= 7 ? dayOfWeek : 1;
  const currentDay = now.getDay() || 7;
  const days = ((resetDay - currentDay + 6) % 7) + 1;
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + days).toISOString();
}
