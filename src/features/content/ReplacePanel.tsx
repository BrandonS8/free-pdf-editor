import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import { useEditorStore } from '../../model/store';
import { IconButton } from '../../ui/IconButton';
import { useViewerStore } from '../viewer/viewerStore';
import { noHits, useContentStore } from './contentStore';
import { sampleBackground, sampleInk } from './sample';
import { contentStrings as t } from './strings';
import { applyPlan, compileQuery, findMatches, planReplace } from './textEdits';
import type { LineEntry } from './textEdits';
import { useLineEntries } from './useLineEntries';

const field =
  'h-9 min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-500 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100';
const chip = (on: boolean): string =>
  `h-8 rounded-md border px-2 text-xs font-medium ${on ? 'border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-200' : 'border-slate-300 dark:border-slate-600'}`;
const btn =
  'min-h-9 rounded-md border border-slate-300 px-3 text-sm font-medium hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:hover:bg-slate-700';

/** Find and replace across all pages: replacements become text edits (Replace all = one undo step). */
export function ReplacePanel() {
  const open = useContentStore((s) => s.replaceOpen);
  if (!open) return null;
  return <ReplacePanelBody />;
}

function ReplacePanelBody() {
  const setOpen = useContentStore((s) => s.setReplaceOpen);
  const setHits = useContentStore((s) => s.setHits);
  const objects = useEditorStore((s) => s.doc.objects);
  const [find, setFind] = useState('');
  const [rep, setRep] = useState('');
  const [matchCase, setMatchCase] = useState(false);
  const [word, setWord] = useState(false);
  const [regex, setRegex] = useState(false);
  const [cur, setCur] = useState(0);
  const [msg, setMsg] = useState('');
  const { entries, loading } = useLineEntries(true);

  const compiled = useMemo(() => compileQuery({ text: find, regex, caseSensitive: matchCase, wholeWord: word }), [find, regex, matchCase, word]);
  const matches = useMemo(() => (compiled.query ? findMatches(entries, objects, compiled.query) : []), [compiled, entries, objects]);
  const index = matches.length ? Math.min(cur, matches.length - 1) : 0;

  useEffect(() => {
    if (matches.length === 0) {
      setHits(noHits);
      return;
    }
    const byPage: Record<string, (typeof matches)[number]['box'][]> = {};
    let current: { pageId: string; index: number } | null = null;
    matches.forEach((m, i) => {
      const list = (byPage[m.pageId] ??= []);
      if (i === index) current = { pageId: m.pageId, index: list.length };
      list.push(m.box);
    });
    setHits({ byPage, current });
  }, [matches, index, setHits]);
  useEffect(() => () => setHits(noHits), [setHits]);

  const goTo = (i: number): void => {
    if (matches.length === 0) return;
    const n = (i + matches.length) % matches.length;
    setCur(n);
    const m = matches[n]!;
    document.querySelector(`[data-page-id="${m.pageId}"][data-page-index]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };

  const run = (subset: typeof matches, label: string): void => {
    if (!compiled.query || subset.length === 0) return;
    const vr = useViewerStore.getState().viewRotation;
    const styleFor = (e: LineEntry) => {
      const bg = sampleBackground(e.page, e.line, vr);
      if (!bg) return undefined;
      const ink = sampleInk(e.page, e.line, bg, vr);
      return { background: bg, style: ink ? { color: ink } : undefined };
    };
    const plan = planReplace(entries, useEditorStore.getState().doc.objects, subset, compiled.query, { replacement: rep, styleFor });
    if (applyPlan(plan, label)) setMsg(t.replace.replaced(plan.count));
    if (subset.length === 1 && rep.toLowerCase().includes(find.toLowerCase())) setCur(index + 1);
  };

  const status = !find
    ? ''
    : compiled.error
      ? t.replace.badRegex
      : matches.length
        ? t.replace.count(index + 1, matches.length)
        : loading
          ? t.replace.searching
          : t.replace.none;

  return (
    <div
      role="region"
      aria-label={t.replace.title}
      data-testid="replace-panel"
      className="absolute inset-x-2 top-2 z-30 flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-3 shadow-xl md:left-1/2 md:right-auto md:w-[36rem] md:-translate-x-1/2 dark:border-slate-700 dark:bg-slate-800"
    >
      <div className="flex items-center justify-between">
        <div className="text-sm font-semibold">{t.replace.title}</div>
        <IconButton label={t.replace.close} onClick={() => setOpen(false)} className="size-8">
          <X size={16} aria-hidden="true" />
        </IconButton>
      </div>
      <div className="flex items-center gap-1">
        <input
          autoFocus
          aria-label={t.replace.find}
          placeholder={t.replace.find}
          className={field}
          value={find}
          onChange={(e) => {
            setFind(e.target.value);
            setCur(0);
            setMsg('');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') goTo(e.shiftKey ? index - 1 : index + 1);
            else if (e.key === 'Escape') setOpen(false);
          }}
        />
        <span role="status" aria-live="polite" className="min-w-16 text-center text-xs text-slate-600 dark:text-slate-300">
          {status}
        </span>
        <IconButton label={t.replace.prev} disabled={matches.length === 0} onClick={() => goTo(index - 1)}>
          <ChevronUp size={18} aria-hidden="true" />
        </IconButton>
        <IconButton label={t.replace.next} disabled={matches.length === 0} onClick={() => goTo(index + 1)}>
          <ChevronDown size={18} aria-hidden="true" />
        </IconButton>
      </div>
      <input aria-label={t.replace.replaceWith} placeholder={t.replace.replaceWith} className={field} value={rep} onChange={(e) => setRep(e.target.value)} />
      <div className="flex flex-wrap items-center gap-1">
        <button type="button" aria-pressed={matchCase} className={chip(matchCase)} onClick={() => setMatchCase(!matchCase)}>
          {t.replace.caseSensitive}
        </button>
        <button type="button" aria-pressed={word} className={chip(word)} onClick={() => setWord(!word)}>
          {t.replace.wholeWord}
        </button>
        <button type="button" aria-pressed={regex} className={chip(regex)} onClick={() => setRegex(!regex)}>
          {t.replace.regex}
        </button>
        <span className="flex-1" />
        <button type="button" className={btn} disabled={matches.length === 0} onClick={() => run([matches[index]!], 'Replace')}>
          {t.replace.replace}
        </button>
        <button type="button" className={btn} disabled={matches.length === 0} onClick={() => run(matches, 'Replace all')}>
          {t.replace.replaceAll}
        </button>
      </div>
      <p className="text-xs text-slate-500 dark:text-slate-400">{msg || t.replace.note}</p>
    </div>
  );
}
