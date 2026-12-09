import { useEffect, useMemo, useState } from 'react';
import { useEditorStore } from '../../model/store';
import { IMAGE_TOOL_ID, STAMP_TOOL_ID, NOTE_TOOL_ID } from '../../tools/annotate/simpleTools';
import { StampView } from '../overlay/render';
import { cleanAuthor } from './comments';
import { useImageArm } from './imageArm';
import { annotateSettings, useAnnotateSettings } from './settings';
import { resolveStamp, stampObject } from './stamps';
import { useAnnotateUi } from './uiStore';
import { NOTE_SIZE } from './actions';

/** Translucent preview of the stamp / image / note that follows the mouse over a page. */
export function PlacementGhost() {
  const tool = useEditorStore((s) => s.ui.tool);
  const scale = useAnnotateUi((s) => s.ghostScale);
  const images = useAnnotateUi((s) => s.imageStamps);
  const armedImage = useImageArm((s) => s.armed);
  const settings = useAnnotateSettings();
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const relevant = tool === STAMP_TOOL_ID || tool === IMAGE_TOOL_ID || tool === NOTE_TOOL_ID;

  useEffect(() => {
    if (!relevant) return;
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
  }, [relevant]);

  const stamp = useMemo(() => {
    if (tool !== STAMP_TOOL_ID) return null;
    const s = annotateSettings();
    const spec = resolveStamp(
      { id: s.stampId, images, customText: s.customStampText, color: s.stampColor, subtitle: { date: s.stampDate, time: s.stampTime, user: s.stampUser } },
      { now: new Date(), user: cleanAuthor(s.author) },
    );
    return spec ? stampObject(spec, 'ghost', { x: 0, y: 0 }, { width: 1e6, height: 1e6 }) : null;
    // settings is a dependency through the store subscription above
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool, images, settings]);

  if (!relevant || !pos) return null;
  const common = { position: 'fixed', left: pos.x, top: pos.y, transform: 'translate(-50%, -50%)', pointerEvents: 'none', opacity: 0.6, zIndex: 30 } as const;

  if (tool === STAMP_TOOL_ID && stamp) {
    return (
      <div style={common} data-testid="stamp-ghost" aria-hidden="true">
        <svg width={stamp.w * scale} height={stamp.h * scale} viewBox={`0 0 ${stamp.w} ${stamp.h}`}>
          <g transform={`translate(${-stamp.x} ${-stamp.y})`}>
            <StampView o={stamp} interactive={false} />
          </g>
        </svg>
      </div>
    );
  }
  if (tool === IMAGE_TOOL_ID && armedImage) {
    const w = Math.min(armedImage.width * 0.75, 320) * scale;
    return (
      <div style={common} aria-hidden="true">
        <img src={armedImage.dataUrl} alt="" style={{ width: w, height: 'auto' }} />
      </div>
    );
  }
  if (tool === NOTE_TOOL_ID) {
    return (
      <div style={{ ...common, width: NOTE_SIZE * scale, height: NOTE_SIZE * scale, background: settings.noteColor, borderRadius: 4, border: '1px solid rgba(0,0,0,0.4)' }} aria-hidden="true" />
    );
  }
  return null;
}
