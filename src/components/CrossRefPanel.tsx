import { useMemo } from 'react';
import { useStore } from '../store';
import { SYMBOL_BY_TYPE } from '../data/symbolLibrary';
import {
  buildCrossRefs,
  capacityOf,
  contactKind,
  isCoil,
  KIND_LABEL,
  nextContactLabels,
  ownerName,
  ownerTypes,
  type ContactKind,
  type Place,
} from '../crossRef';
import type { SymbolInstance } from '../types';

const KIND_SHORT: Record<ContactKind, string> = { main: 'Chính', no: 'NO', nc: 'NC' };

function goTo(to: Place) {
  const st = useStore.getState();
  if (st.activeSheetId !== to.sheetId) st.setActiveSheet(to.sheetId);
  st.select({ kind: 'symbol', id: to.symbolId });
}

/** pinLabels for a 2-pin contact, leaving out numbers equal to the library default. */
function labelsFor(sym: SymbolInstance, pair: [string, string]): string[] | undefined {
  const def = SYMBOL_BY_TYPE[sym.type];
  const labels = def.pins.map((p, i) => (pair[i] && pair[i] !== p.label ? pair[i] : ''));
  return labels.some(Boolean) ? labels : undefined;
}

/** Cross-reference part of the properties panel for a coil or a contact. */
export function CrossRefPanel({ sheetId, symbol }: { sheetId: string; symbol: SymbolInstance }) {
  const sheets = useStore((s) => s.project.schematicSheets);
  const updateSymbol = useStore((s) => s.updateSymbol);
  const xrefs = useMemo(() => buildCrossRefs(sheets), [sheets]);

  if (isCoil(symbol.type)) {
    const info = xrefs.coils.get(symbol.id);
    const cap = capacityOf(symbol);
    const setCap = (kind: 'no' | 'nc', value: string) => {
      const n = Math.max(0, Math.min(9, Math.round(Number(value) || 0)));
      updateSymbol(sheetId, symbol.id, { auxContacts: { ...symbol.auxContacts, no: cap.no, nc: cap.nc, [kind]: n } });
    };
    return (
      <div className="xref">
        <h4>Tiếp điểm của {symbol.tag || 'thiết bị'}</h4>
        <div className="xref-cap">
          <label>
            NO có sẵn
            <input type="number" min={0} max={9} value={cap.no} onChange={(e) => setCap('no', e.target.value)} />
          </label>
          <label>
            NC có sẵn
            <input type="number" min={0} max={9} value={cap.nc} onChange={(e) => setCap('nc', e.target.value)} />
          </label>
        </div>
        {info && (
          <div className="xref-used">
            {(['main', 'no', 'nc'] as const)
              .filter((k) => info.capacity[k] > 0 || info.used[k] > 0)
              .map((k) => (
                <span key={k} className={info.used[k] > info.capacity[k] ? 'bad' : info.used[k] === info.capacity[k] ? 'full' : ''}>
                  {KIND_SHORT[k]}: {info.used[k]}/{info.capacity[k]}
                </span>
              ))}
          </div>
        )}
        <table className="xref-table">
          <tbody>
            {info?.rows.map((r, i) => (
              <tr key={i} className={r.problem ? 'bad' : r.at ? '' : 'free'}>
                <td>{KIND_SHORT[r.kind]}</td>
                <td>
                  {r.top}-{r.bottom}
                </td>
                <td>
                  {r.at ? (
                    <button className="link" title="Đi tới tiếp điểm này" onClick={() => goTo(r.at!)}>
                      {r.at.ref}
                    </button>
                  ) : (
                    'còn trống'
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {info?.problems.map((p) => (
          <div key={p} className="xref-problem">
            ⚠ {p}
          </div>
        ))}
        <p className="palette-hint">
          Bảng tiếp điểm nằm ở cuối trang, thẳng cột với cuộn hút; bấm "/trang.cột" để tới tiếp điểm. Cảnh báo đỏ không in ra PDF.
        </p>
      </div>
    );
  }

  const kind = contactKind(symbol.type);
  if (!kind) return null;
  const info = xrefs.contacts.get(symbol.id);
  const owners = ownerTypes(symbol.type);
  const seen = new Set<string>();
  const choices = xrefs.coilList.filter((c) => {
    const k = c.tag.trim().toUpperCase();
    if (!owners.includes(c.type) || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const current = choices.find((c) => c.tag.trim().toUpperCase() === symbol.tag.trim().toUpperCase());
  const free = kind === 'main' ? null : nextContactLabels(sheets, symbol.tag, kind, symbol.id);
  const owner = ownerName(symbol.type);

  return (
    <div className="xref">
      <h4>Thuộc {owner}</h4>
      <select
        value={current ? current.at.symbolId : ''}
        onChange={(e) => {
          const coil = choices.find((c) => c.at.symbolId === e.target.value);
          if (!coil) return;
          const pair = nextContactLabels(sheets, coil.tag, kind, symbol.id);
          updateSymbol(sheetId, symbol.id, { tag: coil.tag, ...(pair ? { pinLabels: labelsFor(symbol, pair) } : {}) });
        }}
      >
        <option value="" disabled>
          {choices.length ? `— chọn ${owner} —` : `— chưa vẽ ${owner} nào —`}
        </option>
        {choices.map((c) => (
          <option key={c.at.symbolId} value={c.at.symbolId}>
            {c.tag} ({c.at.ref})
          </option>
        ))}
      </select>
      {info?.coil && (
        <div className="xref-used">
          {owner === 'cuộn hút' ? 'Cuộn hút' : 'Phần động lực'} ở{' '}
          <button className="link" onClick={() => goTo(info.coil!)}>
            {info.coil.ref}
          </button>{' '}
          · tiếp điểm {KIND_LABEL[kind]}
        </div>
      )}
      {info?.problem && <div className="xref-problem">⚠ {info.problem}</div>}
      {info?.problem?.startsWith('Trùng') && free && (
        <button onClick={() => updateSymbol(sheetId, symbol.id, { pinLabels: labelsFor(symbol, free) })}>
          Đổi sang {free[0]}-{free[1]} (còn trống)
        </button>
      )}
    </div>
  );
}
