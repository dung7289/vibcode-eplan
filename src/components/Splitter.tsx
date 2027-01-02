import { usePaneCollapse, usePaneSizes, type PaneKey } from '../layoutSizes';

/**
 * Thin handle between two panes: drag to resize the pane named by `pane`, double-click
 * to put it back to its default size. `sign` is +1 when the pane is before the handle
 * (left / above) and grows as the handle moves right / down, −1 when it is after it.
 * The small arrow button folds the pane away, and brings it back.
 */
export function Splitter({ pane, dir, sign }: { pane: PaneKey; dir: 'x' | 'y'; sign: 1 | -1 }) {
  const setSize = usePaneSizes((s) => s.setSize);
  const reset = usePaneSizes((s) => s.reset);
  const folded = usePaneCollapse((s) => !!s.collapsed[pane]);
  const setCollapsed = usePaneCollapse((s) => s.setCollapsed);
  // the arrow points where the pane's edge will go
  const away = (sign === 1) !== folded;
  const arrow = dir === 'x' ? (away ? '‹' : '›') : folded ? '▴' : '▾';

  return (
    <div
      className={`splitter splitter-${dir}${folded ? ' folded' : ''} ${sign === 1 ? 'pane-before' : 'pane-after'}`}
      role="separator"
      aria-orientation={dir === 'x' ? 'vertical' : 'horizontal'}
      data-tip={folded ? undefined : 'Kéo để đổi kích thước'}
      data-tip-desc={folded ? undefined : 'Bấm đúp để về kích thước mặc định'}
      onDoubleClick={() => reset(pane)}
      onPointerDown={(e) => {
        if (e.button !== 0 || folded) return;
        e.preventDefault();
        const el = e.currentTarget;
        el.setPointerCapture(e.pointerId);
        const start = dir === 'x' ? e.clientX : e.clientY;
        const startSize = usePaneSizes.getState().sizes[pane];
        el.classList.add('dragging');
        document.body.classList.add(dir === 'x' ? 'resizing-x' : 'resizing-y');
        const move = (ev: PointerEvent) => {
          const d = (dir === 'x' ? ev.clientX : ev.clientY) - start;
          setSize(pane, startSize + sign * d);
        };
        const up = () => {
          el.classList.remove('dragging');
          document.body.classList.remove('resizing-x', 'resizing-y');
          el.removeEventListener('pointermove', move);
          el.removeEventListener('pointerup', up);
          el.removeEventListener('pointercancel', up);
        };
        el.addEventListener('pointermove', move);
        el.addEventListener('pointerup', up);
        el.addEventListener('pointercancel', up);
      }}
    >
      {pane !== 'tree' && (
        <button
          className="fold-btn"
          data-tip={folded ? 'Hiện lại' : 'Thu gọn để vùng vẽ rộng hơn'}
          aria-label={folded ? 'Hiện lại' : 'Thu gọn'}
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onClick={() => setCollapsed(pane, !folded)}
        >
          {arrow}
        </button>
      )}
    </div>
  );
}
