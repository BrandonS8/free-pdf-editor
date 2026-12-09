import { useEffect } from 'react';
import { useEditorStore } from '../../model/store';
import type { EditorObject, SignatureObject } from '../../model/types';
import { registerPropertyEditor } from '../overlay/propertyRegistry';
import type { PropertyEditorProps } from '../overlay/propertyRegistry';
import { signatureObject } from './place';
import { sigStrings as t } from './strings';
import { useSignatureUi } from './store';
import { SignatureThumb } from './SignatureThumb';
import { SIGNATURE_COLORS } from './types';
import type { SavedSignature } from './types';

/**
 * Patch that swaps a placed signature's artwork for `sig`, keeping its centre and width (height
 * follows the new aspect ratio, capped so it never grows past its old height x 2).
 */
export function replacementPatch(o: SignatureObject, sig: SavedSignature): Partial<SignatureObject> {
  const aspect = sig.width > 0 ? sig.height / sig.width : o.h / Math.max(1, o.w);
  const w = o.w;
  const h = w * aspect;
  const cx = o.x + o.w / 2;
  const cy = o.y + o.h / 2;
  const next = signatureObject(sig, o.pageId, { x: cx - w / 2, y: cy - h / 2, w, h }, { id: o.id, now: o.createdAt });
  return {
    kind: next.kind,
    x: next.x,
    y: next.y,
    w: next.w,
    h: next.h,
    color: next.color,
    ink: next.ink,
    svgPath: next.svgPath,
    viewBox: next.viewBox,
    dataUrl: next.dataUrl,
  };
}

function SignatureProps({ objects }: PropertyEditorProps) {
  const sigs = objects.filter((o): o is SignatureObject => o.type === 'signature');
  const saved = useSignatureUi((s) => s.signatures);
  useEffect(() => {
    void useSignatureUi.getState().load();
  }, []);
  if (sigs.length === 0) return null;
  const vector = sigs.every((o) => !!o.ink?.length || !!o.svgPath);
  const color = sigs[0]!.color;
  const single = sigs.length === 1 ? sigs[0]! : null;
  const others = single ? saved.filter((s) => s.kind === single.kind) : [];

  const setColor = (c: string): void => {
    const patches: Record<string, Partial<EditorObject>> = {};
    for (const o of sigs) patches[o.id] = { color: c } as Partial<EditorObject>;
    useEditorStore.getState().updateObjects(patches, 'Change signature colour');
  };

  return (
    <div className="mb-2 flex flex-col gap-2 text-sm">
      {vector && (
        <div className="flex items-center gap-2">
          <span className="w-16 shrink-0 text-slate-600 dark:text-slate-300">{t.propColor}</span>
          <div role="radiogroup" aria-label={t.propColor} className="flex gap-2">
            {SIGNATURE_COLORS.map((c) => (
              <button
                key={c.value}
                type="button"
                role="radio"
                aria-checked={color === c.value}
                aria-label={c.name}
                title={c.name}
                onClick={() => setColor(c.value)}
                className={`size-7 rounded-full border-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 ${color === c.value ? 'border-blue-500 ring-2 ring-blue-300' : 'border-slate-300'}`}
                style={{ background: c.value }}
              />
            ))}
          </div>
        </div>
      )}
      {single && (
        <div className="flex flex-col gap-1">
          <span className="text-slate-600 dark:text-slate-300">{t.propReplace}</span>
          {others.length === 0 && <span className="text-xs text-slate-500">{t.propNoOthers}</span>}
          <div className="flex flex-wrap gap-1">
            {others.map((s) => (
              <button
                key={s.id}
                type="button"
                aria-label={`${t.propReplace} ${s.label ?? s.kind}`}
                onClick={() => useEditorStore.getState().updateObject(single.id, replacementPatch(single, s) as Partial<EditorObject>, 'Replace signature')}
                className="flex h-10 w-24 items-center justify-center overflow-hidden rounded border border-slate-200 bg-white hover:border-blue-400 focus-visible:outline-2 focus-visible:outline-blue-500 dark:border-slate-600"
              >
                <SignatureThumb sig={s} height={Math.min(30, 90 * (s.height / Math.max(1, s.width)))} className="max-w-full" />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** Register the signature section of the properties panel (idempotent). */
export function registerSignaturePropertyEditor(): () => void {
  return registerPropertyEditor('signature', 'signature', SignatureProps);
}
