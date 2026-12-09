import { useState } from 'react';
import { insertBlankPage } from './actions';
import { Modal, fieldCls, primaryBtn, secondaryBtn } from './Modal';
import { PAGE_SIZES } from './pageOps';
import type { PageSizeKey } from './pageOps';
import { usePagesUi } from './pagesUi';

/** Small dialog: size of the blank page to insert at `insertAt` (opened from the page menu). */
export function InsertBlankDialog() {
  const close = usePagesUi((s) => s.close);
  const at = usePagesUi((s) => s.insertAt);
  const [size, setSize] = useState<PageSizeKey | 'neighbour'>('neighbour');
  const submit = () => {
    const id = insertBlankPage(at, size);
    usePagesUi.getState().setSelection([id]);
    close();
  };
  return (
    <Modal
      title="Insert blank page"
      size="sm"
      onClose={close}
      footer={
        <>
          <button type="button" className={secondaryBtn} onClick={close}>
            Cancel
          </button>
          <button type="button" className={primaryBtn} onClick={submit}>
            Insert
          </button>
        </>
      }
    >
      <form
        className="flex flex-col gap-3 p-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <p className="text-sm text-slate-600 dark:text-slate-300">The page will be inserted as page {at + 1}.</p>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Page size
          <select className={fieldCls} value={size} onChange={(e) => setSize(e.target.value as PageSizeKey | 'neighbour')}>
            <option value="neighbour">Same as the neighbouring page</option>
            {(Object.keys(PAGE_SIZES) as PageSizeKey[]).map((k) => (
              <option key={k} value={k}>
                {PAGE_SIZES[k].label}
              </option>
            ))}
          </select>
        </label>
      </form>
    </Modal>
  );
}
