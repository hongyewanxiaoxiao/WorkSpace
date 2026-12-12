import type { AIProvider } from '../types';

export function availableQuota(item: AIProvider) {
  return Math.max(0, Math.min(item.limit_5h - item.used_5h, item.limit_weekly - item.used_weekly));
}

export function quotaSummary(used: number, limit: number) {
  const remaining = Math.max(0, limit - used);
  const usedPercent = limit > 0 ? Math.max(0, Math.min(100, Math.round((100 * used) / limit))) : 0;
  return { remaining, usedPercent, remainingPercent: limit > 0 ? 100 - usedPercent : 0 };
}
