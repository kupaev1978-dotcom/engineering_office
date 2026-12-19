import { database } from './database';

export const settingsRepository = {
  async get<T>(key: string, fallback: T): Promise<T> {
    const entry = await database.metadata.get(key);
    return entry ? entry.value as T : fallback;
  },
  async set<T>(key: string, value: T): Promise<void> {
    await database.metadata.put({ key, value, updatedAt: new Date().toISOString() });
  },
};
