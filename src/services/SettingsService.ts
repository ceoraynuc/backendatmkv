import SettingModel from '@src/models/Setting.model';

let cache: { at: number; values: Map<string, unknown> } | null = null;
const TTL_MS = 30_000;

/** Read one platform setting (cached for 30s), falling back to `fallback`. */
export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  if (!cache || Date.now() - cache.at > TTL_MS) {
    const rows = await SettingModel.find().lean();
    cache = { at: Date.now(), values: new Map(rows.map((r) => [r.key, r.value])) };
  }
  const value = cache.values.get(key);
  return (value === undefined ? fallback : value) as T;
}

export function clearSettingsCache(): void {
  cache = null;
}
