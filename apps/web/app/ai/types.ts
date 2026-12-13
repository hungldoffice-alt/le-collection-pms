import type { OcrPerson, ScannedId } from '@lc/shared';

export type AiFeatureState = { available: boolean; reason: string | null };
export type AiStatus = { propertyId: string; provider: string | null; ocr: AiFeatureState; copilot: AiFeatureState; concierge: AiFeatureState };
export type AiSettingsInput = { enabled: boolean; ocrMode: 'OFF' | 'FALLBACK'; copilotEnabled: boolean; conciergeEnabled: boolean; dailyTokenCap: number | null };
export type AiOcrPerson = OcrPerson & { scanned: ScannedId };
export type AiOcrResult = { persons: AiOcrPerson[]; documents: number; images: number; model: string; tierFallback: boolean };
export type AiSettingsRow = Omit<AiSettingsInput, 'dailyTokenCap'> & {
  dailyTokenCap: number;
  propertyId: string;
  name: string;
  customCap: boolean;
  usedToday: number;
  week: { feature: 'OCR' | 'COPILOT' | 'CONCIERGE'; calls: number; failed: number; tokens: number }[];
};
export type AiSettingsList = { configured: boolean; problem: string | null; provider: string | null; models: { fast: string; reasoning: string } | null; defaultDailyTokenCap: number; properties: AiSettingsRow[] };
