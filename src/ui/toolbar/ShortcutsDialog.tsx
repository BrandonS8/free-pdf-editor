import { useSyncExternalStore } from 'react';
import { Modal } from '../../features/pages/Modal';
import { listTools, subscribeTools } from '../../tools/registry';
import { MODES, toolsForMode } from './modes';

const GLOBAL: [string, string][] = [
  ['Ctrl/Cmd + S', 'Save'],
  ['Ctrl/Cmd + Shift + S', 'Save as'],
  ['Ctrl/Cmd + Z', 'Undo'],
  ['Ctrl/Cmd + Shift + Z or Ctrl + Y', 'Redo'],
  ['Ctrl/Cmd + F', 'Find in document'],
  ['Ctrl/Cmd + H', 'Find and replace'],
  ['Ctrl/Cmd + C / X / V', 'Copy, cut, paste objects'],
  ['Ctrl/Cmd + D', 'Duplicate selection'],
  ['Ctrl/Cmd + A', 'Select all on page'],
  ['Delete / Backspace', 'Delete selection'],
  ['Arrow keys', 'Nudge selection (Shift for larger steps)'],
  ['Esc', 'Cancel the current gesture or close a dialog'],
];

const kbd =
  'rounded border border-slate-300 bg-slate-100 px-1.5 py-0.5 font-mono text-xs dark:border-slate-600 dark:bg-slate-700';

/** Lists every registered tool shortcut plus the global ones. */
export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const tools = useSyncExternalStore(subscribeTools, listTools, listTools);
  return (
    <Modal title="Keyboard shortcuts" onClose={onClose} size="md" testId="shortcuts-dialog">
      <div className="space-y-4 text-sm">
        <section aria-label="Tool shortcuts">
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Tools</h3>
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
            {MODES.flatMap((m) =>
              toolsForMode(tools, m.id)
                .filter((t) => t.group === m.id && t.shortcut)
                .map((t) => (
                  <div key={t.id} className="contents">
                    <dt>
                      {t.label} <span className="text-slate-500 dark:text-slate-400">({m.label})</span>
                    </dt>
                    <dd>
                      <kbd className={kbd}>{t.shortcut!.toUpperCase()}</kbd>
                    </dd>
                  </div>
                )),
            )}
          </dl>
        </section>
        <section aria-label="General shortcuts">
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">General</h3>
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
            {GLOBAL.map(([keys, what]) => (
              <div key={keys} className="contents">
                <dt>{what}</dt>
                <dd>
                  <kbd className={kbd}>{keys}</kbd>
                </dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </Modal>
  );
}
