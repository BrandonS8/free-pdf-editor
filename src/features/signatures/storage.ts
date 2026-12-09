import { nanoid } from 'nanoid';
import { kvGet, kvKey, kvSet } from '../../storage/kv';
import type { SavedSignature, SignatureKind } from './types';

/** IndexedDB key `fpe:signatures:v1`. Local only: signatures never leave the device. */
export const signaturesKey = kvKey<SavedSignature[]>('signatures', [], 1);

export async function listSignatures(): Promise<SavedSignature[]> {
  const v = await kvGet(signaturesKey);
  return Array.isArray(v) ? v : [];
}

/** Make sure exactly one signature per kind is the default (the first one when none is set). */
export function normalizeDefaults(list: SavedSignature[]): SavedSignature[] {
  let changed = false;
  const out = list.slice();
  for (const kind of ['signature', 'initials'] as SignatureKind[]) {
    const ofKind = out.map((s, i) => [s, i] as const).filter(([s]) => s.kind === kind);
    if (ofKind.length === 0) continue;
    const defaults = ofKind.filter(([s]) => s.isDefault);
    const keep = defaults.length > 0 ? defaults[defaults.length - 1]![1] : ofKind[0]![1];
    for (const [s, i] of ofKind) {
      const want = i === keep;
      if (!!s.isDefault !== want) {
        out[i] = { ...s, isDefault: want };
        changed = true;
      }
    }
  }
  return changed ? out : list;
}

export type NewSignature = Omit<SavedSignature, 'id' | 'createdAt' | 'isDefault'> & { makeDefault?: boolean };

/** Pure: list after adding `sig` (it becomes default when asked or when it is the first of its kind). */
export function withAdded(list: SavedSignature[], sig: SavedSignature, makeDefault: boolean): SavedSignature[] {
  const first = !list.some((s) => s.kind === sig.kind);
  const next = makeDefault || first ? list.map((s) => (s.kind === sig.kind ? { ...s, isDefault: false } : s)) : list.slice();
  next.push({ ...sig, isDefault: makeDefault || first });
  return normalizeDefaults(next);
}

export const withRemoved = (list: SavedSignature[], id: string): SavedSignature[] =>
  normalizeDefaults(list.filter((s) => s.id !== id));

export function withDefault(list: SavedSignature[], id: string): SavedSignature[] {
  const target = list.find((s) => s.id === id);
  if (!target) return list;
  return list.map((s) => (s.kind === target.kind ? { ...s, isDefault: s.id === id } : s));
}

export const defaultFor = (list: readonly SavedSignature[], kind: SignatureKind): SavedSignature | undefined =>
  list.find((s) => s.kind === kind && s.isDefault) ?? list.find((s) => s.kind === kind);

export async function addSignature(input: NewSignature, now = Date.now(), id = nanoid()): Promise<SavedSignature[]> {
  const { makeDefault = false, ...rest } = input;
  const list = await listSignatures();
  const next = withAdded(list, { ...rest, id, createdAt: now }, makeDefault);
  await kvSet(signaturesKey, next);
  return next;
}

export async function deleteSignature(id: string): Promise<SavedSignature[]> {
  const next = withRemoved(await listSignatures(), id);
  await kvSet(signaturesKey, next);
  return next;
}

export async function setDefaultSignature(id: string): Promise<SavedSignature[]> {
  const next = withDefault(await listSignatures(), id);
  await kvSet(signaturesKey, next);
  return next;
}
