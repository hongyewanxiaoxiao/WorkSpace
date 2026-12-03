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
