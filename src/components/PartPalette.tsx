import { useMemo, useState } from 'react';
import { useStore } from '../store';
import type { LibraryPart } from '../types';
import { useGlobalParts } from '../partLibrary';
import { PartLibraryDialog } from './PartLibraryDialog';

/**
 * "Thiết bị hãng" section of the palettes: the parts of the project library, then those of
 * the global one, dragged onto the drawing ('part-key').
 */
export function PartPalette({ target }: { target: 'wiring' | 'panel' }) {
  const projectParts = useStore((s) => s.project.partLibrary);
  const globalParts = useGlobalParts((s) => s.parts);
  const [open, setOpen] = useState(true);
  const [query, setQuery] = useState('');
  const [showLib, setShowLib] = useState(false);

  const parts = useMemo(() => {
    const own = projectParts ?? [];
    const keys = new Set(own.map((p) => p.key));
    return [
      ...own.map((p) => ({ part: p, global: false })),
      ...globalParts.filter((p) => !keys.has(p.key)).map((p) => ({ part: p, global: true })),
    ];
  }, [projectParts, globalParts]);
  const q = query.trim().toLowerCase();
  const shown = parts.filter(({ part: p }) => !q || [p.manufacturer, p.orderNr, p.description].some((t) => t.toLowerCase().includes(q)));

  const title = (p: LibraryPart, global: boolean) =>
    [
      `${p.manufacturer} ${p.orderNr}`,
      p.description,
      p.widthMm ? `Kích thước ${p.widthMm}×${p.heightMm ?? '?'} mm` : '',
      `${p.connections.length} chân`,
      global ? 'Thư viện chung (tự chép vào dự án khi dùng)' : 'Thư viện dự án',
    ]
      .filter(Boolean)
      .join('\n');

  return (
    <div className="palette-group part-palette">
      <div className="palette-group-title dt-head" onClick={() => setOpen(!open)}>
        <span>{open ? '▾' : '▸'} Thiết bị hãng</span>
        <button
          className="small"
          onClick={(e) => {
            e.stopPropagation();
            setShowLib(true);
          }}
        >
          Thư viện…
        </button>
      </div>
      {showLib && <PartLibraryDialog onClose={() => setShowLib(false)} />}
      {open && (
        <>
          {parts.length > 6 && (
            <input className="palette-search" placeholder="Tìm mã, hãng…" value={query} onChange={(e) => setQuery(e.target.value)} />
          )}
          {parts.length === 0 && <p className="palette-hint">Chưa có linh kiện hãng. Bấm "Thư viện…" để nhập file .edz.</p>}
          {shown.map(({ part: p, global }) => (
            <div
              key={p.key}
              className="palette-item part-item"
              title={title(p, global)}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData('part-key', p.key);
                e.dataTransfer.effectAllowed = 'copy';
              }}
            >
              <span className="part-order">
                {p.orderNr}
                {global && <span className="part-global" title="Thư viện chung"> ◇</span>}
              </span>
              <span className="part-desc">{p.description}</span>
              {target === 'panel' && p.widthMm && (
                <span className="palette-dim">
                  {p.widthMm}×{p.heightMm}mm
                </span>
              )}
            </div>
          ))}
        </>
      )}
    </div>
  );
}
