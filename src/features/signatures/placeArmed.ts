import { useEditorStore } from '../../model/store';
import type { PageRef, Point } from '../../model/types';
import { measureHelvetica } from '../overlay/render/paint';
import { formatToday } from './autoSign';
import { DATE_FONT_SIZE, boxAtPoint, dateObject, naturalSize, signatureObject } from './place';
import { useSignatureUi } from './store';

/** Place whatever the Sign tool has armed at `point` on `page` (one undo step), then select it. */
export function placeArmedAt(page: PageRef, point: Point): boolean {
  const ui = useSignatureUi.getState();
  const armed = ui.armed;
  if (!armed) return false;
  const store = useEditorStore.getState();
  if (armed.type === 'signature') {
    const box = boxAtPoint(naturalSize(armed.sig), point, page);
    const obj = signatureObject(armed.sig, page.id, box);
    store.addObjects([obj], armed.sig.kind === 'initials' ? 'Add initials' : 'Add signature');
    store.select([obj.id]);
  } else {
    const text = formatToday(ui.dateStyle);
    const w = Math.ceil(measureHelvetica(text, false) * DATE_FONT_SIZE) + 4;
    const obj = dateObject(text, page.id, { x: Math.max(0, point.x - w / 2), baselineY: point.y + DATE_FONT_SIZE * 0.35 }, {
      measure: (s) => measureHelvetica(s, false),
    });
    store.addObjects([obj], 'Add date');
    store.select([obj.id]);
  }
  store.setTool('select');
  return true;
}
