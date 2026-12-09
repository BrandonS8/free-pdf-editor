import { del, get, set } from 'idb-keyval';

/**
 * Small typed key-value helpers over IndexedDB for features such as signatures, stamps, profile
 * and fonts. Every key is namespaced and versioned: `fpe:<name>:v<version>`. Bump `version`
 * when the stored shape changes; old data under the previous version is then simply ignored.
 */
export interface KvKey<T> {
  readonly name: string;
  readonly version: number;
  /** Used when nothing is stored (or storage is unavailable). */
  readonly fallback: T;
}

export const kvKey = <T>(name: string, fallback: T, version = 1): KvKey<T> => ({ name, version, fallback });

export const kvStorageKey = (k: Pick<KvKey<unknown>, 'name' | 'version'>): string =>
  `fpe:${k.name}:v${k.version}`;

export function isQuotaError(err: unknown): boolean {
  const e = err as { name?: string; code?: number } | null;
  return e?.name === 'QuotaExceededError' || e?.code === 22 || e?.name === 'NS_ERROR_DOM_QUOTA_REACHED';
}

/** Read a value; never throws (storage can be blocked in private windows). */
export async function kvGet<T>(k: KvKey<T>): Promise<T> {
  try {
    const v = await get<T>(kvStorageKey(k));
    return v === undefined ? k.fallback : v;
  } catch {
    return k.fallback;
  }
}

/** Write a value. Returns false if it could not be stored (quota, blocked storage). */
export async function kvSet<T>(k: KvKey<T>, value: T): Promise<boolean> {
  try {
    await set(kvStorageKey(k), value);
    return true;
  } catch {
    return false;
  }
}

export async function kvUpdate<T>(k: KvKey<T>, fn: (current: T) => T): Promise<boolean> {
  return kvSet(k, fn(await kvGet(k)));
}

export async function kvDelete(k: KvKey<unknown>): Promise<void> {
  try {
    await del(kvStorageKey(k));
  } catch {
    // ignore
  }
}

/** Keys for the planned features. */
export const kvKeys = {
  signatures: kvKey<unknown[]>('signatures', []),
  stamps: kvKey<unknown[]>('stamps', []),
  profile: kvKey<Record<string, string>>('profile', {}),
  fonts: kvKey<unknown[]>('fonts', []),
};
