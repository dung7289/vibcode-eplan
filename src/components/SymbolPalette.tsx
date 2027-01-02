import { useState } from 'react';
import { CONNECTION_CATEGORY, POTENTIAL_CATEGORY, SYMBOL_LIBRARY } from '../data/symbolLibrary';
import type { SymbolDef } from '../types';
import { SymbolThumb } from './SymbolThumb';
import { PartPalette } from './PartPalette';
import { MacroPalette } from './MacroPalette';
import { usePlacing } from '../placing';
import { isThroughTerminal } from '../terminalInsert';

const OFFERED = SYMBOL_LIBRARY.filter((s) => !s.hidden);
const CATEGORIES = Array.from(new Set(OFFERED.map((s) => s.category)));
/** Used on every page: shown above the properties (QuickSymbols), not in the scrolling palette. */
const PINNED = [CONNECTION_CATEGORY, POTENTIAL_CATEGORY].filter((c) => CATEGORIES.includes(c));
const OTHERS = CATEGORIES.filter((c) => !PINNED.includes(c));

type View = 'icon' | 'text';
const VIEW_KEY = 'vedien.symbolPaletteView';

function startDrag(e: React.DragEvent, s: SymbolDef) {
  e.dataTransfer.setData('symbol-type', s.type);
  e.dataTransfer.effectAllowed = 'copy';
}

/** What a click on the tile is for. */
const tipOf = (s: SymbolDef) =>
  `${s.label} · ${isThroughTerminal(s.type) ? 'bấm rồi kéo cắt ngang các dây: mỗi dây một cầu đấu' : 'bấm để đặt nhiều lần'}`;

/** One palette group: small tiles (connection points), pictures or names. Click picks it for placing. */
function PaletteGroup({ cat, items, view }: { cat: string; items: SymbolDef[]; view: View }) {
  const placing = usePlacing((s) => s.type);
  if (items.length === 0) return null;
  // One click picks the symbol for "click to place" on the page (again: put it down); drag still works.
  const pick = (s: SymbolDef) => ({
    draggable: true,
    onDragStart: (e: React.DragEvent) => startDrag(e, s),
    onClick: () => usePlacing.getState().toggle(s.type),
    'aria-pressed': placing === s.type,
  });
  const cls = (base: string, s: SymbolDef) => (placing === s.type ? `${base} placing` : base);
  // Connection points (├ ┬ ┼ ┐ …) are small tiles so all of them fit on one or two rows.
  const tiles = items.every((s) => s.icon);
  return (
    <div className="palette-group">
      <div className="palette-group-title">{cat}</div>
      {tiles ? (
        <div className="palette-tiles">
          {items.map((s) => (
            <div key={s.type} className={cls('palette-tile', s)} title={tipOf(s)} {...pick(s)}>
              {s.icon}
            </div>
          ))}
        </div>
      ) : view === 'icon' ? (
        <div className="palette-icons">
          {items.map((s) => (
            <div key={s.type} className={cls('palette-icon', s)} title={tipOf(s)} {...pick(s)}>
              <SymbolThumb def={s} />
              <span>{s.label}</span>
            </div>
          ))}
        </div>
      ) : (
        items.map((s) => (
          <div key={s.type} className={cls('palette-item', s)} title={tipOf(s)} {...pick(s)}>
            {s.label}
          </div>
        ))
      )}
    </div>
  );
}

/**
 * Connection points and start / interruption points, used on every page: kept at the top
 * of the properties column so they are always in reach without scrolling the palette.
 */
export function QuickSymbols() {
  return (
    <div className="quick-symbols">
      {PINNED.map((cat) => (
        <PaletteGroup key={cat} cat={cat} items={OFFERED.filter((s) => s.category === cat)} view="icon" />
      ))}
    </div>
  );
}

export function SymbolPalette() {
  const [view, setViewState] = useState<View>(() => (localStorage.getItem(VIEW_KEY) === 'text' ? 'text' : 'icon'));
  const [filter, setFilter] = useState('');
  const setView = (v: View) => {
    setViewState(v);
    localStorage.setItem(VIEW_KEY, v);
  };
  const q = filter.trim().toLowerCase();
  const itemsOf = (cat: string) =>
    OFFERED.filter((s) => s.category === cat && (!q || s.label.toLowerCase().includes(q) || cat.toLowerCase().includes(q)));

  return (
    <div className="palette">
      <div className="palette-head">
        <h3>Ký hiệu</h3>
        <div className="palette-view-toggle" role="group" aria-label="Kiểu hiển thị">
          <button className={view === 'icon' ? 'active' : ''} onClick={() => setView('icon')} title="Xem theo hình">
            Hình
          </button>
          <button className={view === 'text' ? 'active' : ''} onClick={() => setView('text')} title="Xem theo tên">
            Chữ
          </button>
        </div>
      </div>
      <input
        className="palette-search"
        placeholder="Tìm ký hiệu…"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      />
      <MacroPalette filter={filter} />
      <PartPalette target="wiring" />
      {OTHERS.map((cat) => (
        <PaletteGroup key={cat} cat={cat} items={itemsOf(cat)} view={view} />
      ))}
      <p className="palette-hint">
        Kéo thả ký hiệu vào bản vẽ, hoặc bấm 1 lần vào ký hiệu rồi bấm lên bản vẽ để đặt (bấm tiếp để đặt thêm, Esc
        hoặc chuột phải để thôi). Click vào 2 chấm nối (pin) để vẽ dây. Đặt điểm chia T (├ ┬…) lên đường dây để rẽ nhánh,
        dùng góc (┐ ┘…) ở đầu nhánh: dây tự nối khi các chân thẳng hàng.
      </p>
    </div>
  );
}
