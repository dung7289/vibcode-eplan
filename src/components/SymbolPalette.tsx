import { useState } from 'react';
import { SYMBOL_LIBRARY } from '../data/symbolLibrary';
import type { SymbolDef } from '../types';
import { SymbolThumb } from './SymbolThumb';
import { PartPalette } from './PartPalette';
import { MacroPalette } from './MacroPalette';

const OFFERED = SYMBOL_LIBRARY.filter((s) => !s.hidden);
const CATEGORIES = Array.from(new Set(OFFERED.map((s) => s.category)));

type View = 'icon' | 'text';
const VIEW_KEY = 'vedien.symbolPaletteView';

function startDrag(e: React.DragEvent, s: SymbolDef) {
  e.dataTransfer.setData('symbol-type', s.type);
  e.dataTransfer.effectAllowed = 'copy';
}

export function SymbolPalette() {
  const [view, setViewState] = useState<View>(() => (localStorage.getItem(VIEW_KEY) === 'text' ? 'text' : 'icon'));
  const [filter, setFilter] = useState('');
  const setView = (v: View) => {
    setViewState(v);
    localStorage.setItem(VIEW_KEY, v);
  };
  const q = filter.trim().toLowerCase();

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
      {CATEGORIES.map((cat) => {
        const items = OFFERED.filter(
          (s) => s.category === cat && (!q || s.label.toLowerCase().includes(q) || cat.toLowerCase().includes(q)),
        );
        if (items.length === 0) return null;
        // Connection points (├ ┬ ┼ ┐ …) are small tiles so all of them fit on one or two rows.
        const tiles = items.every((s) => s.icon);
        return (
          <div key={cat} className="palette-group">
            <div className="palette-group-title">{cat}</div>
            {tiles ? (
              <div className="palette-tiles">
                {items.map((s) => (
                  <div key={s.type} className="palette-tile" title={s.label} draggable onDragStart={(e) => startDrag(e, s)}>
                    {s.icon}
                  </div>
                ))}
              </div>
            ) : view === 'icon' ? (
              <div className="palette-icons">
                {items.map((s) => (
                  <div key={s.type} className="palette-icon" title={s.label} draggable onDragStart={(e) => startDrag(e, s)}>
                    <SymbolThumb def={s} />
                    <span>{s.label}</span>
                  </div>
                ))}
              </div>
            ) : (
              items.map((s) => (
                <div key={s.type} className="palette-item" draggable onDragStart={(e) => startDrag(e, s)}>
                  {s.label}
                </div>
              ))
            )}
          </div>
        );
      })}
      <p className="palette-hint">
        Kéo thả ký hiệu vào bản vẽ. Click vào 2 chấm nối (pin) để vẽ dây. Đặt điểm chia T (├ ┬…) lên đường dây để rẽ nhánh,
        dùng góc (┐ ┘…) ở đầu nhánh: dây tự nối khi các chân thẳng hàng.
      </p>
    </div>
  );
}
