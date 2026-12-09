import { registerBundledFonts } from '../../core/fonts/bundled';
import { fontResolver, loadUserFonts } from '../../core/fonts/service';
import { configureScreenMetrics } from '../../core/text/measure';
import { useEditorStore } from '../../model/store';
import { isText } from '../../model/types';
import { formMoveSnap } from '../forms/ui/moveSnap';
import { useProfileStore } from '../forms/ui/profileStore';
import { setMoveSnapHook } from '../../tools/select/snapHook';
import { isEditableTarget } from '../../tools/host';
import { startEditing } from './ops';

let started = false;

/** One-time wiring: fonts, screen metrics, profile, double-click-to-edit, form move-snap. */
export function initTextRuntime(): void {
  if (started || typeof window === 'undefined') return;
  started = true;
  registerBundledFonts();
  configureScreenMetrics(fontResolver);
  void loadUserFonts();
  void useProfileStore.getState().load();
  setMoveSnapHook(formMoveSnap);

  // Double-click / double-tap a text object in the select tool to edit it. Detected from
  // pointerups because the tool host captures the pointer (click targets are unreliable).
  let last: { t: number; x: number; y: number } | null = null;
  window.addEventListener(
    'pointerup',
    (e) => {
      const st = useEditorStore.getState();
      if (st.ui.tool !== 'select' || (e.pointerType === 'mouse' && e.button !== 0)) return;
      const now = e.timeStamp;
      const dbl = last && now - last.t < 400 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 8;
      last = dbl ? null : { t: now, x: e.clientX, y: e.clientY };
      if (!dbl) return;
      const el = document.elementsFromPoint(e.clientX, e.clientY).find((x) => x instanceof HTMLElement && x.dataset['objectType'] === 'text');
      const id = el instanceof HTMLElement ? el.dataset['objectId'] : undefined;
      if (id) startEditing(id);
    },
    true,
  );
  // Enter on a selected text object starts editing.
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.defaultPrevented || isEditableTarget(e.target)) return;
    const { ui, doc } = useEditorStore.getState();
    if (ui.tool !== 'select' || ui.selection.length !== 1) return;
    const o = doc.objects[ui.selection[0]!];
    if (o && isText(o)) {
      e.preventDefault();
      startEditing(o.id);
    }
  });
}
