import { Download } from 'lucide-react';
import { useIsDirty } from '../../storage/dirty';
import { IconButton } from '../../ui/IconButton';
import { SaveDialog } from './SaveDialog';
import { useSaveUi } from './saveStore';
import { saveStrings } from './strings';

/** Toolbar save button; also hosts the dialog (opened by the button or by useSaveShortcut). */
export function SaveButton() {
  const open = useSaveUi((s) => s.open);
  const dirty = useIsDirty();
  return (
    <>
      <span className="relative inline-flex">
        <IconButton label={saveStrings.buttonHint} onClick={() => useSaveUi.getState().openDialog()}>
          <Download size={20} aria-hidden="true" />
        </IconButton>
        {dirty && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-1.5 top-1.5 size-2 rounded-full bg-blue-500"
          />
        )}
      </span>
      {open && <SaveDialog />}
    </>
  );
}
