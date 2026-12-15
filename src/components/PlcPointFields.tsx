import { useState } from 'react';
import { useStore } from '../store';
import type { PlcIo, SchematicSheet, SymbolInstance } from '../types';
import { boxOf } from '../blackBox';
import { boxStarts, IO_LABEL, linkedCardPoint, nextStarts, parseAddress, plcAddress } from '../plcAddress';

const IOS: PlcIo[] = ['DI', 'DQ', 'AI', 'AQ'];

/** "7 · DI a.0 · I0.0" — one point of a card in the point list. */
function pointLine(p: SymbolInstance): string {
  const nr = /^.+:([^:]+)$/.exec(p.spec)?.[1] ?? p.spec;
  return [p.plug ? `${p.plug}:${nr}` : nr, p.funcText, p.address].filter(Boolean).join(' · ');
}

/**
 * Properties of a device connection point, as EPLAN's "PLC connection point" tab: number,
 * description, plug, address, channel, function text; plus a list of the card's points to
 * step to another one.
 */
export function DevicePointFields({ sheet, symbol }: { sheet: SchematicSheet; symbol: SymbolInstance }) {
  const updateSymbol = useStore((s) => s.updateSymbol);
  const select = useStore((s) => s.select);
  const set = (patch: Partial<SymbolInstance>) => updateSymbol(sheet.id, symbol.id, patch);
  const box = boxOf(sheet.symbols, symbol);
  const points = box ? sheet.symbols.filter((s) => s.box === box.id && s.type.startsWith('devpoint')) : [];
  // Address of this point from the card's start of its kind (or the next free one).
  const computed = () => {
    if (!symbol.io || symbol.channel === undefined) return undefined;
    const start = boxStarts(points.filter((p) => p.id !== symbol.id))[symbol.io] ?? nextStarts(useStore.getState().project, box?.id)[symbol.io];
    return plcAddress(symbol.io, symbol.channel, start);
  };
  const bad = symbol.address && symbol.io && parseAddress(symbol.address)?.io !== symbol.io;

  return (
    <>
      {points.length > 1 && (
        <div className="field">
          <label>Chân của {box?.tag} ({points.length} chân) — chọn để sửa</label>
          <select value={symbol.id} onChange={(e) => select({ kind: 'symbol', id: e.target.value })}>
            {points.map((p) => (
              <option key={p.id} value={p.id}>
                {pointLine(p)}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="field-row">
        <div className="field">
          <label>Số điểm nối</label>
          <input value={symbol.spec} placeholder="vd: 7, L+" onChange={(e) => set({ spec: e.target.value })} />
        </div>
        <div className="field">
          <label>Phích cắm</label>
          <input value={symbol.plug ?? ''} placeholder="vd: X10" onChange={(e) => set({ plug: e.target.value.trim() || undefined })} />
        </div>
      </div>
      <div className="field">
        <label>Mô tả điểm nối (ghi dọc chân)</label>
        <input
          value={symbol.funcText ?? ''}
          placeholder="vd: DI a.0, L+, 24V DC"
          onChange={(e) => set({ funcText: e.target.value || undefined })}
        />
      </div>
      <div className="field">
        <label>Chức năng (chữ chức năng)</label>
        <input value={symbol.note ?? ''} placeholder="vd: TỪ XA, CHẠY BƠM 1" onChange={(e) => set({ note: e.target.value || undefined })} />
      </div>
      <div className="field-row">
        <div className="field">
          <label>Loại điểm PLC</label>
          <select
            value={symbol.io ?? ''}
            onChange={(e) => {
              const io = (e.target.value || undefined) as PlcIo | undefined;
              set({ io, channel: io ? (symbol.channel ?? 0) : undefined, address: io ? symbol.address : undefined });
            }}
          >
            <option value="">— không —</option>
            {IOS.map((io) => (
              <option key={io} value={io}>
                {IO_LABEL[io]}
              </option>
            ))}
          </select>
        </div>
        {symbol.io && (
          <div className="field">
            <label>Kênh</label>
            <input
              type="number"
              min={0}
              value={symbol.channel ?? ''}
              onChange={(e) => set({ channel: e.target.value === '' ? undefined : Math.max(0, Math.round(Number(e.target.value))) })}
            />
          </div>
        )}
      </div>
      {symbol.io && (
        <div className="field">
          <label>Địa chỉ</label>
          <div className="field-row">
            <input
              value={symbol.address ?? ''}
              placeholder={symbol.io === 'DI' ? 'I0.0' : symbol.io === 'DQ' ? 'Q0.0' : symbol.io === 'AI' ? 'IW64' : 'QW64'}
              onChange={(e) => set({ address: e.target.value.trim() || undefined })}
            />
            <button title="Tính từ địa chỉ bắt đầu của card và số kênh" onClick={() => set({ address: computed() })}>
              Tự tính
            </button>
          </div>
          {bad && <p className="palette-hint">Địa chỉ không khớp loại {symbol.io}.</p>}
        </div>
      )}
    </>
  );
}

/** PLC card (black box of a part): start address of each kind, numbering its points again. */
export function BoxAddressFields({ sheet, box }: { sheet: SchematicSheet; box: SymbolInstance }) {
  const readdressBox = useStore((s) => s.readdressBox);
  const points = sheet.symbols.filter((s) => s.box === box.id && s.io && s.channel !== undefined);
  const kinds = IOS.filter((io) => points.some((p) => p.io === io));
  const current = boxStarts(points);
  const [text, setText] = useState<Partial<Record<PlcIo, string>>>({});
  if (!kinds.length) return null;

  const shown = (io: PlcIo) => {
    if (text[io] !== undefined) return text[io]!;
    const s = current[io];
    if (s === undefined) return '';
    return plcAddress(io, 0, s);
  };
  const apply = () => {
    const starts: Partial<Record<PlcIo, number>> = {};
    for (const io of kinds) {
      const t = shown(io);
      const a = parseAddress(t);
      // "8" alone = byte 8; "I8.0" / "IW96" = as written.
      const n = a && a.io === io ? a.byte : /^\d+$/.test(t.trim()) ? Number(t) : undefined;
      if (n !== undefined) starts[io] = n;
    }
    readdressBox(sheet.id, box.id, starts);
    setText({});
  };
  const fresh = () => {
    const next = nextStarts(useStore.getState().project, box.id);
    readdressBox(sheet.id, box.id, next);
    setText({});
  };

  return (
    <div className="field">
      <label>Địa chỉ PLC (bắt đầu của card)</label>
      {kinds.map((io) => (
        <div className="field-row" key={io}>
          <span style={{ minWidth: 34 }}>{io}</span>
          <input
            value={shown(io)}
            onChange={(e) => setText({ ...text, [io]: e.target.value })}
            onKeyDown={(e) => e.key === 'Enter' && apply()}
          />
        </div>
      ))}
      <div className="field-row">
        <button onClick={apply}>Đánh lại địa chỉ</button>
        <button title="Lấy địa chỉ trống tiếp theo trong dự án" onClick={fresh}>
          Địa chỉ trống kế tiếp
        </button>
      </div>
      <p className="palette-hint">
        Mỗi chân = địa chỉ bắt đầu + kênh (DI a.0 → I{current.DI ?? 0}.0, DI b.0 → byte kế tiếp). Sửa riêng một chân: chọn chân
        đó.
      </p>
    </div>
  );
}

/**
 * PLC point symbol (DI, DO, AI, AO drawn on its own): pick a card of the project and one of
 * its points of that kind, as EPLAN's PLC connection point. It then takes the card's tag and
 * the point's address, and shows its terminal number, description and function text.
 */
export function PlcLinkFields({ sheet, symbol, io }: { sheet: SchematicSheet; symbol: SymbolInstance; io: PlcIo }) {
  const project = useStore((s) => s.project);
  const updateSymbol = useStore((s) => s.updateSymbol);
  const set = (patch: Partial<SymbolInstance>) => updateSymbol(sheet.id, symbol.id, patch);
  const link = linkedCardPoint(project, symbol);

  // Cards of the project with points of this kind, and those points.
  const cards = project.schematicSheets.flatMap((sh) =>
    sh.symbols
      .filter((b) => b.part || sh.symbols.some((p) => p.box === b.id && p.io))
      .map((b) => ({ box: b, points: sh.symbols.filter((p) => p.box === b.id && p.io === io && p.address) }))
      .filter((c) => c.points.length),
  );
  const card = cards.find((c) => c.box.tag === symbol.tag);
  // Points already drawn by another PLC point symbol.
  const used = new Set(
    project.schematicSheets.flatMap((sh) =>
      sh.symbols.filter((s) => s.id !== symbol.id && s.tag === symbol.tag && s.type === symbol.type).map((s) => s.spec.replace(/[%\s]/g, '').toUpperCase()),
    ),
  );
  const linkPoint = (p: SymbolInstance) => set({ tag: p.tag, spec: p.address!, plug: p.plug, pinLabels: [p.spec] });

  return (
    <>
      <div className="field">
        <label>Card PLC trong dự án</label>
        <select
          value={card?.box.id ?? ''}
          onChange={(e) => {
            const c = cards.find((x) => x.box.id === e.target.value);
            if (!c) return;
            const free = c.points.find((p) => !used.has((p.address ?? '').toUpperCase())) ?? c.points[0];
            linkPoint(free);
          }}
        >
          <option value="">{cards.length ? '— chọn card —' : `— chưa có card nào có chân ${io} —`}</option>
          {cards.map((c) => (
            <option key={c.box.id} value={c.box.id}>
              {c.box.tag} · {c.box.spec}
            </option>
          ))}
        </select>
      </div>
      {card && (
        <div className="field">
          <label>Chân {io} của {card.box.tag}</label>
          <select
            value={link?.point.id ?? ''}
            onChange={(e) => {
              const p = card.points.find((x) => x.id === e.target.value);
              if (p) linkPoint(p);
            }}
          >
            {!link && <option value="">— chọn chân —</option>}
            {card.points.map((p) => (
              <option key={p.id} value={p.id}>
                {pointLine(p)}
                {used.has((p.address ?? '').toUpperCase()) ? ' (đã dùng)' : ''}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="field">
        <label>Địa chỉ</label>
        <input value={symbol.spec} onChange={(e) => set({ spec: e.target.value })} />
        {symbol.spec && !link && card && <p className="palette-hint">Card {card.box.tag} không có chân {io} địa chỉ này.</p>}
      </div>
      <div className="field">
        <label>Chức năng (chữ chức năng)</label>
        <input
          value={(link ? link.point.note : symbol.note) ?? ''}
          placeholder="vd: ÁP LỰC THẤP"
          onChange={(e) => {
            const note = e.target.value || undefined;
            // Linked: written on the card point, so the card and this symbol show the same text.
            if (link) updateSymbol(link.sheetId, link.point.id, { note });
            else set({ note });
          }}
        />
      </div>
      {link && (
        <p className="palette-hint">
          Cầu đấu {link.point.plug ? `${link.point.plug}:` : ''}
          {link.point.spec} · kênh {link.point.funcText} · {link.point.address}
        </p>
      )}
    </>
  );
}
