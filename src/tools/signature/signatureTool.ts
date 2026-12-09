import { useEditorStore } from '../../model/store';
import { placeArmedAt } from '../../features/signatures/placeArmed';
import { defaultFor } from '../../features/signatures/storage';
import { useSignatureUi } from '../../features/signatures/store';
import type { Tool, ToolPointerEvent } from '../types';

export const SIGN_TOOL_ID = 'sign';

/**
 * Sign tool: what is placed comes from the signature panel (`useSignatureUi().armed`). Touch
 * places on tap (so the page can still be scrolled); mouse/pen place on click. The ghost preview
 * is drawn by `SignatureGhost`, which only needs the page scale reported from hover.
 */
export function createSignatureTool(): Tool {
  let down: { x: number; y: number } | null = null;

  const ensureArmed = (): void => {
    const ui = useSignatureUi.getState();
    void ui.load().then(() => {
      const s = useSignatureUi.getState();
      if (!s.armed) {
        const def = defaultFor(s.signatures, 'signature');
        if (def) s.arm({ type: 'signature', sig: def });
        else if (s.signatures.length === 0) s.open({ kind: 'create', sigKind: 'signature', arm: true });
      }
    });
  };

  const place = (e: ToolPointerEvent): void => {
    placeArmedAt(e.page, e.point);
  };

  return {
    id: SIGN_TOOL_ID,
    cursor: 'copy',
    onActivate: ensureArmed,
    onDeactivate: () => {
      down = null;
    },
    onHover: (e) => useSignatureUi.getState().setGhostScale(e.scale),
    onPointerDown: (e) => {
      useSignatureUi.getState().setGhostScale(e.scale);
      if (e.pointerType === 'touch') return false; // handled by onTap; leaves scrolling alone
      down = { x: e.clientX, y: e.clientY };
      return true;
    },
    onPointerUp: (e) => {
      const d = down;
      down = null;
      if (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 8) place(e);
    },
    onPointerCancel: () => {
      down = null;
    },
    onTap: place,
    onKeyDown: (e) => {
      if (e.key === 'Escape') {
        useSignatureUi.getState().arm(null);
        useEditorStore.getState().setTool('select');
      }
    },
  };
}
