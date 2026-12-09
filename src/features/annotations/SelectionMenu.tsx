import { Copy, Highlighter, MessageSquare, ShieldX, Strikethrough, Underline } from 'lucide-react';
import type { ReactNode } from 'react';
import { addMarkupFromSelection, clearBrowserSelection } from './actions';
import { getRedactSelectionHandler } from './hooks';
import { annotStrings as t } from './strings';
import { useAnnotateUi } from './uiStore';

function MenuButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      // Keep the text selection alive while the button is pressed.
      onPointerDown={(e) => e.preventDefault()}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className="inline-flex size-10 items-center justify-center rounded-md text-slate-700 hover:bg-slate-200 focus-visible:outline-2 focus-visible:outline-blue-500 dark:text-slate-200 dark:hover:bg-slate-700 md:size-9"
    >
      {children}
    </button>
  );
}

async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    document.execCommand('copy');
  }
}

/** Floating mini-menu over a text selection: Highlight / Underline / Strike / Copy / Comment / Redact. */
export function SelectionMenu() {
  const sel = useAnnotateUi((s) => s.selection);
  if (!sel) return null;
  const redact = getRedactSelectionHandler();
  const below = sel.anchor.y < 64;
  const vw = typeof window === 'undefined' ? 1024 : window.innerWidth;
  const left = Math.min(Math.max(sel.anchor.x, 110), Math.max(110, vw - 110));

  const mark = (kind: 'highlight' | 'underline' | 'strike'): void => {
    addMarkupFromSelection(kind, sel.pages);
    clearBrowserSelection();
  };

  return (
    <div
      role="toolbar"
      aria-label={t.menu.label}
      data-no-tool
      data-testid="selection-menu"
      className="fixed z-40 flex items-center gap-0.5 rounded-lg border border-slate-200 bg-white p-1 shadow-lg dark:border-slate-600 dark:bg-slate-800"
      style={{ left, top: below ? sel.bottom + 8 : sel.anchor.y - 8, transform: below ? 'translateX(-50%)' : 'translate(-50%, -100%)' }}
    >
      <MenuButton label={t.menu.highlight} onClick={() => mark('highlight')}>
        <Highlighter size={18} aria-hidden="true" />
      </MenuButton>
      <MenuButton label={t.menu.underline} onClick={() => mark('underline')}>
        <Underline size={18} aria-hidden="true" />
      </MenuButton>
      <MenuButton label={t.menu.strike} onClick={() => mark('strike')}>
        <Strikethrough size={18} aria-hidden="true" />
      </MenuButton>
      <MenuButton
        label={t.menu.copy}
        onClick={() => {
          void copyText(sel.text);
          clearBrowserSelection();
        }}
      >
        <Copy size={18} aria-hidden="true" />
      </MenuButton>
      <MenuButton
        label={t.menu.comment}
        onClick={() => {
          const ids = addMarkupFromSelection('highlight', sel.pages);
          clearBrowserSelection();
          if (ids[0]) useAnnotateUi.getState().openPopup(ids[0]);
        }}
      >
        <MessageSquare size={18} aria-hidden="true" />
      </MenuButton>
      {redact && (
        <MenuButton
          label={t.menu.redact}
          onClick={() => {
            redact(sel.pages);
            clearBrowserSelection();
          }}
        >
          <ShieldX size={18} aria-hidden="true" />
        </MenuButton>
      )}
    </div>
  );
}
