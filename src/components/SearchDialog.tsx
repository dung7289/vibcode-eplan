import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../store';
import { useFocus } from '../focus';
import { defOf } from '../data/symbolLibrary';
import { DEVICE_BY_TYPE, deviceBox } from '../data/deviceLibrary';
import { frameColumnAt } from '../paper';
import { findPart } from '../partLibrary';
import { isStaged } from '../layoutSync';
import type { Project, SymbolInstance } from '../types';
import { oneLine } from '../text';

/** One thing found: a diagram symbol, a wire, or a device of a panel layout. */
interface Hit {
  key: string;
  kind: 'symbol' | 'wire' | 'device';
  /** Page id (schematic sheet or panel). */
  page: string;
  id: string;
  title: string;
  what: string;
  detail: string;
  place: string;
  /** Centre to scroll to (diagram px, panel mm). */
  x: number;
  y: number;
  /** How well it matches: 0 = the tag / number itself, 1 = starts with, 2 = anywhere. */
  rank: number;
}

const MAX_HITS = 300;

/** Lower case without Vietnamese accents, so "dong co" finds "Động cơ". */
export function fold(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

/** Centre of a symbol on its page (it turns about its origin). */
export function symbolCentre(sym: SymbolInstance) {
  const def = defOf(sym);
  const w = def?.width ?? 0;
  const h = def?.height ?? 0;
  const a = ((sym.rotation ?? 0) * Math.PI) / 180;
  return { x: sym.x + (w / 2) * Math.cos(a) - (h / 2) * Math.sin(a), y: sym.y + (w / 2) * Math.sin(a) + (h / 2) * Math.cos(a) };
}

function rankOf(q: string, main: string, rest: string[]): number {
  const m = fold(main);
  if (m === q || m === `-${q}`) return 0;
  if (m.startsWith(q) || m.startsWith(`-${q}`)) return 1;
  if (m.includes(q) || rest.some((r) => fold(r).includes(q))) return 2;
  return -1;
}

function searchProject(project: Project, query: string): Hit[] {
  const q = fold(query.trim());
  if (!q) return [];
  const hits: Hit[] = [];
  project.schematicSheets.forEach((sheet, si) => {
    const byId = new Map(sheet.symbols.map((s) => [s.id, s]));
    for (const sym of sheet.symbols) {
      const def = defOf(sym);
      if (!def || def.connection) continue;
      const part = findPart(project, sym.part);
      const rest = [oneLine(sym.spec), sym.funcText ?? '', sym.note ?? '', sym.address ?? '', def.label, part?.orderNr ?? '', part?.description ?? ''];
      const rank = rankOf(q, sym.tag, rest);
      if (rank < 0) continue;
      const c = symbolCentre(sym);
      hits.push({
        key: `s:${sym.id}`,
        kind: 'symbol',
        page: sheet.id,
        id: sym.id,
        title: sym.tag || '(chưa đặt tên)',
        what: def.label,
        detail: [oneLine(sym.spec), sym.address, sym.funcText, sym.note, part?.orderNr].filter(Boolean).join(' · '),
        place: `/${si + 1}.${frameColumnAt(c.x, sheet.paper)} · ${sheet.name}`,
        ...c,
        rank,
      });
    }
    for (const w of sheet.wires) {
      const rank = rankOf(q, w.number, [w.cableType]);
      if (rank < 0) continue;
      const a = byId.get(w.from.symbolId);
      const b = byId.get(w.to.symbolId);
      if (!a || !b) continue;
      const ca = symbolCentre(a);
      const cb = symbolCentre(b);
      const x = (ca.x + cb.x) / 2;
      hits.push({
        key: `w:${w.id}`,
        kind: 'wire',
        page: sheet.id,
        id: w.id,
        title: w.number || '(dây chưa đánh số)',
        what: 'Dây',
        detail: [`${a.tag || '?'} → ${b.tag || '?'}`, w.cableType].filter(Boolean).join(' · '),
        place: `/${si + 1}.${frameColumnAt(x, sheet.paper)} · ${sheet.name}`,
        x,
        y: (ca.y + cb.y) / 2,
        rank,
      });
    }
  });
  for (const panel of project.panelSheets) {
    for (const d of panel.devices) {
      const def = DEVICE_BY_TYPE[d.type];
      if (!def) continue;
      const part = findPart(project, d.part);
      const rank = rankOf(q, d.tag, [d.name ?? '', d.spec, def.label, part?.orderNr ?? '', part?.description ?? '']);
      if (rank < 0) continue;
      const b = deviceBox(d, def);
      hits.push({
        key: `d:${panel.id}:${d.id}`,
        kind: 'device',
        page: panel.id,
        id: d.id,
        title: d.tag || def.label,
        what: def.label,
        detail: [d.name, d.spec, part?.orderNr].filter(Boolean).join(' · '),
        place: `${panel.door ? 'Mặt cửa' : 'Layout'} ${panel.name}${isStaged(d, def, panel) ? ' (khu chờ)' : ''}`,
        x: (b.x1 + b.x2) / 2,
        y: (b.y1 + b.y2) / 2,
        rank,
      });
    }
  }
  const order = { symbol: 0, wire: 1, device: 2 };
  return hits
    .sort((a, b) => a.rank - b.rank || order[a.kind] - order[b.kind] || a.title.localeCompare(b.title, 'vi', { numeric: true }))
    .slice(0, MAX_HITS);
}

const KIND_ICON = { symbol: '⚡', wire: '〰', device: '▭' };
type Filter = 'all' | 'symbol' | 'wire' | 'device';

/** Ctrl+F: find a device, wire number, PLC address, order number… in the whole project and go there. */
export function SearchDialog({ onClose }: { onClose: () => void }) {
  const project = useStore((s) => s.project);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [index, setIndex] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const all = useMemo(() => searchProject(project, query), [project, query]);
  const hits = filter === 'all' ? all : all.filter((h) => h.kind === filter);
  const count = (k: Filter) => (k === 'all' ? all.length : all.filter((h) => h.kind === k).length);

  useEffect(() => {
    listRef.current?.querySelector('.search-hit.active')?.scrollIntoView({ block: 'nearest' });
  }, [index]);

  const go = (h: Hit, close: boolean) => {
    const s = useStore.getState();
    if (h.kind === 'device') {
      s.setActiveTab('panel');
      s.setActivePanel(h.page);
      s.select({ kind: 'device', id: h.id });
    } else {
      s.setActiveTab('wiring');
      s.setActiveSheet(h.page);
      s.select(h.kind === 'wire' ? { kind: 'wire', id: h.id } : { kind: 'symbol', id: h.id });
    }
    useFocus.getState().focus({ page: h.page, x: h.x, y: h.y });
    if (close) onClose();
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal search-dialog">
        <input
          autoFocus
          className="search-input"
          placeholder="Tìm mã thiết bị (-K1), số dây, địa chỉ PLC (I0.0), mã đặt hàng, ghi chú… (không cần dấu)"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setIndex(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose();
            else if (e.key === 'ArrowDown') {
              e.preventDefault();
              setIndex((i) => Math.min(hits.length - 1, i + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setIndex((i) => Math.max(0, i - 1));
            } else if (e.key === 'Enter' && hits[index]) go(hits[index], !e.shiftKey);
          }}
        />
        <div className="search-filters">
          {(
            [
              ['all', 'Tất cả'],
              ['symbol', 'Sơ đồ'],
              ['wire', 'Dây'],
              ['device', 'Layout tủ'],
            ] as [Filter, string][]
          ).map(([k, label]) => (
            <button
              key={k}
              className={filter === k ? 'active' : ''}
              onClick={() => {
                setFilter(k);
                setIndex(0);
              }}
            >
              {label} {query.trim() ? `(${count(k)})` : ''}
            </button>
          ))}
          <span className="muted small">↑↓ chọn · Enter đi tới · Shift+Enter đi tới và giữ cửa sổ · Esc đóng</span>
        </div>
        <div className="search-list" ref={listRef}>
          {query.trim() && hits.length === 0 && <p className="muted small">Không tìm thấy “{query}”.</p>}
          {hits.map((h, i) => (
            <div
              key={h.key}
              className={`search-hit${i === index ? ' active' : ''}`}
              onMouseEnter={() => setIndex(i)}
              onClick={(e) => go(h, !e.shiftKey)}
            >
              <span className="search-icon">{KIND_ICON[h.kind]}</span>
              <b className="search-title">{h.title}</b>
              <span className="search-what">{h.what}</span>
              <span className="search-detail">{h.detail}</span>
              <span className="search-place">{h.place}</span>
            </div>
          ))}
          {all.length >= MAX_HITS && <p className="muted small">Chỉ hiện {MAX_HITS} kết quả đầu: gõ cụ thể hơn để thu hẹp.</p>}
        </div>
      </div>
    </div>
  );
}
