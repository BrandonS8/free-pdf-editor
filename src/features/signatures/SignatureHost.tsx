import { useCallback } from 'react';
import { useEditorStore } from '../../model/store';
import { AutoSignDialog, InitialEveryPageDialog } from './AutoSignDialog';
import { SignatureDialog } from './SignatureDialog';
import { SignatureGhost } from './SignatureGhost';
import { SignaturePanel } from './SignaturePanel';
import { useSignatureUi } from './store';

/**
 * Mount once inside the editor (anywhere under the app root): the Sign tool's popover, the
 * placement ghost, and the create / auto-sign / initial-every-page dialogs.
 */
export function SignatureHost() {
  const overlay = useSignatureUi((s) => s.overlay);
  const close = useCallback(() => useSignatureUi.getState().open(null), []);
  return (
    <>
      <SignaturePanel />
      <SignatureGhost />
      {overlay?.kind === 'create' && (
        <SignatureDialog
          kind={overlay.sigKind}
          onCancel={close}
          onDone={(sig) => {
            const ui = useSignatureUi.getState();
            if (overlay.arm) {
              ui.arm({ type: 'signature', sig });
              useEditorStore.getState().setTool('sign');
            }
            ui.open(null);
          }}
        />
      )}
      {overlay?.kind === 'auto' && <AutoSignDialog onClose={close} />}
      {overlay?.kind === 'every' && <InitialEveryPageDialog onClose={close} />}
    </>
  );
}
