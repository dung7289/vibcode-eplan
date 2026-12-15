import { useState } from 'react';
import { useStore } from '../store';
import { IO_LABEL } from '../plcAddress';
import { plcAddressRows, STATUS_LABEL, type PlcRowStatus } from '../plcList';
import type { PlcIo } from '../types';

const STATUS_COLOR: Record<PlcRowStatus, string> = {
  used: '#1a7f37',
  spare: '#6b7280',
  unlinked: '#b45309',
  duplicate: '#c62828',
};

/** PLC address list (I/Q) of the whole project: filter, edit function texts, jump to the point. */
export function IoListPanel({ title }: { title?: React.ReactNode }) {
  const project = useStore((s) => s.project);
  const updateSymbol = useStore((s) => s.updateSymbol);
  const setActiveSheet = useStore((s) => s.setActiveSheet);
  const select = useStore((s) => s.select);
  const [io, setIo] = useState<PlcIo | ''>('');
  const [onlyFree, setOnlyFree] = useState(false);
  const [query, setQuery] = useState('');

  const all = plcAddressRows(project);
  const q = query.trim().toUpperCase();
  const rows = all.filter(
    (r) =>
      (!io || r.io === io) &&
      (!onlyFree || r.status === 'spare') &&
      (!q || [r.address, r.card, r.terminal, r.channel, r.note, ...r.wires].some((t) => t.toUpperCase().includes(q))),
  );
  const summary = (['DI', 'DQ', 'AI', 'AQ'] as PlcIo[])
    .map((k) => {
      const of = all.filter((r) => r.io === k);
      return of.length ? `${k} ${of.filter((r) => r.status !== 'spare').length}/${of.length}` : '';
    })
    .filter(Boolean)
    .join(' · ');

  const open = (sheetId: string, symbolId: string) => {
    setActiveSheet(sheetId);
    select({ kind: 'symbol', id: symbolId });
  };

  return (
    <div className="data-table-wrap">
      <div className="io-list-head">
        {title ?? <h3>Bảng địa chỉ PLC (I/Q)</h3>}
        <select value={io} onChange={(e) => setIo(e.target.value as PlcIo | '')}>
          <option value="">Tất cả loại</option>
          {(['DI', 'DQ', 'AI', 'AQ'] as PlcIo[]).map((k) => (
            <option key={k} value={k}>
              {IO_LABEL[k]}
            </option>
          ))}
        </select>
        <label className="io-list-check">
          <input type="checkbox" checked={onlyFree} onChange={(e) => setOnlyFree(e.target.checked)} /> Chỉ chân dự phòng
        </label>
        <input className="io-list-search" placeholder="Tìm địa chỉ, chức năng, số dây…" value={query} onChange={(e) => setQuery(e.target.value)} />
        {summary && <span className="io-list-sum" title="Đã dùng / tổng số chân">{summary}</span>}
      </div>
      <table className="data-table">
        <thead>
          <tr>
            <th>Địa chỉ</th>
            <th>Loại</th>
            <th>Card PLC</th>
            <th>Cầu đấu</th>
            <th>Kênh</th>
            <th>Chức năng</th>
            <th>Số dây</th>
            <th>Vị trí</th>
            <th>Trạng thái</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} onClick={() => open(r.sheetId, r.symbolId)} style={{ cursor: 'pointer' }}>
              <td>
                <b>{r.address}</b>
              </td>
              <td>{r.io}</td>
              <td title={[r.cardSpec, r.orderNr].filter(Boolean).join(' · ')}>{r.card || '—'}</td>
              <td>{r.terminal || '—'}</td>
              <td>{r.channel || '—'}</td>
              <td onClick={(e) => e.stopPropagation()}>
                <input
                  value={r.note}
                  placeholder="—"
                  onChange={(e) => updateSymbol(r.sheetId, r.symbolId, { note: e.target.value || undefined })}
                />
              </td>
              <td>{r.wires.join(', ') || '—'}</td>
              <td>{r.refs.filter(Boolean).join(', ')}</td>
              <td style={{ color: STATUS_COLOR[r.status], whiteSpace: 'nowrap' }}>{STATUS_LABEL[r.status]}</td>
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td colSpan={9} className="empty-row">
                {all.length ? 'Không có địa chỉ nào khớp bộ lọc.' : 'Chưa có card PLC hay ký hiệu DI/DO/AI/AO nào trong dự án.'}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
