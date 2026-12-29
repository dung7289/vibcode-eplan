import { useMemo, useState } from 'react';
import { useStore } from '../store';
import type { LibraryPart } from '../types';
import { builtinParts, useGlobalParts } from '../partLibrary';
import { S7_MODULES, s7Module } from '../data/s71200Parts';
import { PartLibraryDialog } from './PartLibraryDialog';

/** Groups of the ready-made S7-1200 parts, in the order of the catalogue ("CPU", "DI", … "G2 · CPU"). */
const S7_GROUP_NAMES = [...new Set(S7_MODULES.map((m) => m.group))];

type Origin = 'project' | 'global' | 'builtin';
const ORIGIN: Record<Origin, string> = {
  project: 'Thư viện dự án',
  global: 'Thư viện chung (tự chép vào dự án khi dùng)',
  builtin: 'Có sẵn trong app (tự chép vào dự án khi dùng)',
};

/**
 * "Thiết bị hãng" section of the palettes: the parts of the project library, then those of
 * the global one, then the ready-made S7-1200 modules by group, dragged onto the drawing
 * ('part-key').
 */
export function PartPalette({ target }: { target: 'wiring' | 'panel' }) {
  const projectParts = useStore((s) => s.project.partLibrary);
  const globalParts = useGlobalParts((s) => s.parts);
  const [open, setOpen] = useState(true);
  const [query, setQuery] = useState('');
  const [showLib, setShowLib] = useState(false);
  const [openGroups, setOpenGroups] = useState<ReadonlySet<string>>(new Set());

  const parts = useMemo(() => {
    const own = projectParts ?? [];
    const keys = new Set(own.map((p) => p.key));
    return [
      ...own.map((p) => ({ part: p, origin: 'project' as Origin })),
      ...globalParts.filter((p) => !keys.has(p.key)).map((p) => ({ part: p, origin: 'global' as Origin })),
    ];
  }, [projectParts, globalParts]);
  const q = query.trim().toLowerCase();
  // Every word somewhere in the part: "1223 relay", "1214c dc/dc". Order numbers also without dashes.
  const words = q.split(/\s+/);
  const matches = (p: LibraryPart, group = '') => {
    const text = [p.manufacturer, p.orderNr, p.orderNr.replace(/-/g, ''), p.description, p.series, group].join(' ').toLowerCase();
    return words.every((w) => text.includes(w));
  };
  const shown = parts.filter(({ part }) => matches(part));
  const builtin = S7_GROUP_NAMES.map((name) => ({
    name,
    parts: builtinParts().filter((p) => s7Module(p.key)?.group === name && matches(p, name)),
  })).filter((g) => g.parts.length);

  function toggleGroup(name: string) {
    const next = new Set(openGroups);
    if (!next.delete(name)) next.add(name);
    setOpenGroups(next);
  }

  const title = (p: LibraryPart, origin: Origin) =>
    [
      `${p.manufacturer} ${p.orderNr}`,
      p.description,
      p.widthMm ? `Kích thước ${p.widthMm}×${p.heightMm ?? '?'} mm` : '',
      `${p.connections.length} chân`,
      ORIGIN[origin],
    ]
      .filter(Boolean)
      .join('\n');

  const item = (p: LibraryPart, origin: Origin) => (
    <div
      key={p.key}
      className="palette-item part-item"
      title={title(p, origin)}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData('part-key', p.key);
        e.dataTransfer.effectAllowed = 'copy';
      }}
    >
      <span className="part-order">
        {p.orderNr}
        {origin === 'global' && <span className="part-global" title="Thư viện chung"> ◇</span>}
      </span>
      <span className="part-desc">{p.description}</span>
      {target === 'panel' && p.widthMm && (
        <span className="palette-dim">
          {p.widthMm}×{p.heightMm}mm
        </span>
      )}
    </div>
  );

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
          <input className="palette-search" placeholder="Tìm mã, hãng, loại… (vd: 1223 relay)" value={query} onChange={(e) => setQuery(e.target.value)} />
          {parts.length === 0 && !q && <p className="palette-hint">Bấm "Thư viện…" để nhập thêm linh kiện từ file .edz của hãng.</p>}
          {shown.map(({ part, origin }) => item(part, origin))}
          {builtin.length > 0 && <div className="builtin-title">Có sẵn: Siemens S7-1200</div>}
          {builtin.map((g) => {
            const isOpen = !!q || openGroups.has(g.name);
            return (
              <div key={g.name}>
                <div className="builtin-group" onClick={() => toggleGroup(g.name)}>
                  <span>
                    {isOpen ? '▾' : '▸'} {g.name}
                  </span>
                  <span className="palette-dim">{g.parts.length}</span>
                </div>
                {isOpen && g.parts.map((p) => item(p, 'builtin'))}
              </div>
            );
          })}
          {q && !shown.length && !builtin.length && <p className="palette-hint">Không có thiết bị khớp.</p>}
        </>
      )}
    </div>
  );
}
