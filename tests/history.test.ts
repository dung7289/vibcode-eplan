import { beforeEach, describe, expect, it, vi } from 'vitest';
import { redo, undo, useHistory } from '../src/history';
import { useStore } from '../src/store';

const sheet = () => useStore.getState().project.schematicSheets[0];
const specs = () => sheet().symbols.map((s) => s.spec);

describe('undo of a diagram change that also changes the layout', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useStore.getState().resetProject();
    useHistory.setState({ past: [], future: [] });
  });

  it('one undo brings the old terminal numbers back, redo the new ones', () => {
    useStore.getState().addSymbol(sheet().id, 'terminal', 400, 200);
    useStore.getState().addSymbol(sheet().id, 'terminal', 420, 200);
    vi.advanceTimersByTime(2000);
    const before = useStore.getState().project;
    const old = specs();
    const [a, b] = sheet().symbols.map((s) => s.id);

    useStore.getState().setTerminalNumbers(sheet().id, { [a]: '31', [b]: '32' });
    // The layout followed the change, or this test would not cover the nested case.
    expect(useStore.getState().project.panelSheets).not.toBe(before.panelSheets);
    vi.advanceTimersByTime(2000);

    undo();
    expect(specs()).toEqual(old);
    expect(useStore.getState().project).toBe(before);
    redo();
    expect(specs()).toEqual(['31', '32']);
  });

  it('the first change on an empty sheet can be undone', () => {
    vi.advanceTimersByTime(2000);
    useStore.getState().addSymbol(sheet().id, 'terminal', 400, 200);
    undo();
    expect(sheet().symbols).toHaveLength(0);
  });
});
