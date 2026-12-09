import { useEffect, useState } from 'react';
import { useEditorStore } from '../../model/store';
import { SIGN_TOOL_ID } from '../../tools/signature/signatureTool';
import { formatToday } from './autoSign';
import { DATE_FONT_SIZE, naturalSize } from './place';
import { SignatureThumb } from './SignatureThumb';
import { useSignatureUi } from './store';

/** Translucent preview of the armed signature that follows the mouse/pen over a page. */
export function SignatureGhost() {
  const tool = useEditorStore((s) => s.ui.tool);
  const armed = useSignatureUi((s) => s.armed);
  const scale = useSignatureUi((s) => s.ghostScale);
  const dateStyle = useSignatureUi((s) => s.dateStyle);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (tool !== SIGN_TOOL_ID) return;
    const move = (e: PointerEvent): void => {
      if (e.pointerType === 'touch') {
        setPos(null);
        return;
      }
      const el = e.target instanceof Element ? e.target.closest('[data-page-index]') : null;
      setPos(el ? { x: e.clientX, y: e.clientY } : null);
    };
    const leave = (): void => setPos(null);
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerleave', leave);
    return () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerleave', leave);
    };
  }, [tool]);

  if (tool !== SIGN_TOOL_ID || !armed || !pos) return null;
  const common = { position: 'fixed', left: pos.x, top: pos.y, transform: 'translate(-50%, -50%)', pointerEvents: 'none', opacity: 0.6, zIndex: 30 } as const;
  if (armed.type === 'signature') {
    const size = naturalSize(armed.sig);
    return (
      <div style={common} data-testid="signature-ghost" aria-hidden="true">
        <SignatureThumb sig={armed.sig} height={size.h * scale} />
      </div>
    );
  }
  return (
    <div
      style={{ ...common, fontFamily: 'Helvetica, Arial, sans-serif', fontSize: DATE_FONT_SIZE * scale, whiteSpace: 'nowrap' }}
      data-testid="signature-ghost"
      aria-hidden="true"
    >
      {formatToday(dateStyle)}
    </div>
  );
}
