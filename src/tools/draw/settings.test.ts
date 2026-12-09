import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS,
  MAX_RECENT_COLORS,
  SETTINGS_KEY,
  dashPattern,
  dashStyleOf,
  loadSettings,
  pushRecentColor,
  sanitizeSettings,
  saveSettings,
  useDrawSettings,
} from './settings';

class MemStorage {
  data = new Map<string, string>();
  getItem(k: string): string | null {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    this.data.set(k, v);
  }
}

const throwing = {
  getItem(): string | null {
    throw new Error('blocked');
  },
  setItem(): void {
    throw new Error('quota');
  },
};

describe('settings persistence', () => {
  it('round-trips through storage', () => {
    const mem = new MemStorage();
    const s = sanitizeSettings({
      ...DEFAULT_SETTINGS,
      pen: { color: '#123456', width: 7, opacity: 0.5 },
      shape: { ...DEFAULT_SETTINGS.shape, fill: '#abcdef', dash: 'dashed', arrowhead: 'both' },
      eraser: { mode: 'stroke', size: 30 },
      palmRejection: false,
    });
    expect(saveSettings(s, mem)).toBe(true);
    expect(mem.data.has(SETTINGS_KEY)).toBe(true);
    expect(loadSettings(mem)).toEqual(s);
  });

  it('falls back to defaults on empty, corrupt or throwing storage', () => {
    expect(loadSettings(new MemStorage())).toEqual(DEFAULT_SETTINGS);
    const bad = new MemStorage();
    bad.setItem(SETTINGS_KEY, '{not json');
    expect(loadSettings(bad)).toEqual(DEFAULT_SETTINGS);
    expect(loadSettings(throwing)).toEqual(DEFAULT_SETTINGS);
    expect(loadSettings(null)).toEqual(DEFAULT_SETTINGS);
  });

  it('save reports failure instead of throwing', () => {
    expect(saveSettings(DEFAULT_SETTINGS, throwing)).toBe(false);
    expect(saveSettings(DEFAULT_SETTINGS, null)).toBe(false);
  });

  it('sanitizes bad values field by field', () => {
    const s = sanitizeSettings({
      pen: { color: 'red', width: 9999, opacity: -3 },
      shape: { stroke: '#00ff00', fill: 5, dash: 'zigzag', strokeWidth: 'x', arrowhead: 'both' },
      eraser: { mode: 'nope', size: 1 },
      mergeMs: 1,
      recentColors: ['#ff0000', 'nope', '#FF0000', '#00ff00'],
    });
    expect(s.pen.color).toBe(DEFAULT_SETTINGS.pen.color);
    expect(s.pen.width).toBe(60);
    expect(s.pen.opacity).toBe(0.05);
    expect(s.shape.stroke).toBe('#00ff00');
    expect(s.shape.fill).toBe(DEFAULT_SETTINGS.shape.fill ?? '#ffffff');
    expect(s.shape.dash).toBe('solid');
    expect(s.shape.strokeWidth).toBe(DEFAULT_SETTINGS.shape.strokeWidth);
    expect(s.shape.arrowhead).toBe('both');
    expect(s.eraser).toEqual({ mode: 'object', size: 4 });
    expect(s.mergeMs).toBe(200);
    expect(s.recentColors).toEqual(['#ff0000', '#00ff00']);
  });

  it('keeps an explicit null fill (no fill)', () => {
    expect(sanitizeSettings({ shape: { fill: null } }).shape.fill).toBeNull();
  });

  it('defaults: pen merges strokes in 1.5 s, highlighter is yellow at 40%', () => {
    expect(DEFAULT_SETTINGS.mergeStrokes).toBe(true);
    expect(DEFAULT_SETTINGS.mergeMs).toBe(1500);
    expect(DEFAULT_SETTINGS.highlighter.opacity).toBe(0.4);
    expect(DEFAULT_SETTINGS.highlighter.color).toBe('#ffe600');
  });
});

describe('settings store', () => {
  beforeEach(() => {
    localStorage.clear();
    useDrawSettings.getState().reset();
  });

  it('persists changes to localStorage', () => {
    useDrawSettings.getState().setShape({ stroke: '#112233', fill: null });
    useDrawSettings.getState().setGlobal({ sticky: true });
    const stored = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') as { shape: { stroke: string }; sticky: boolean };
    expect(stored.shape.stroke).toBe('#112233');
    expect(stored.sticky).toBe(true);
    // functions are not persisted
    expect(localStorage.getItem(SETTINGS_KEY)).not.toContain('setPen');
  });

  it('tracks recent colors, newest first, de-duplicated and capped', () => {
    const st = useDrawSettings.getState();
    st.addRecentColor('#111111');
    st.addRecentColor('#222222');
    st.addRecentColor('#111111');
    expect(useDrawSettings.getState().recentColors).toEqual(['#111111', '#222222']);
    let list: string[] = [];
    for (let i = 0; i < 12; i++) list = pushRecentColor(list, `#0000${(i + 16).toString(16)}`);
    expect(list).toHaveLength(MAX_RECENT_COLORS);
    expect(pushRecentColor(['#111111'], 'bad')).toEqual(['#111111']);
  });
});

describe('dash helpers', () => {
  it('maps style to a width-relative pattern and back', () => {
    expect(dashPattern('solid', 2)).toBeNull();
    expect(dashPattern('dashed', 2)).toEqual([8, 6]);
    expect(dashPattern('dotted', 2)).toEqual([2, 4]);
    for (const w of [0.5, 1, 3, 10]) {
      expect(dashStyleOf(dashPattern('dashed', w), w)).toBe('dashed');
      expect(dashStyleOf(dashPattern('dotted', w), w)).toBe('dotted');
    }
    expect(dashStyleOf(null, 2)).toBe('solid');
    expect(dashStyleOf([0, 0], 2)).toBe('solid');
  });
});
