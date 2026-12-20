import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from '../store';
import type { PanelSheet } from '../types';
import { applyTemplate, defaultTemplate, isFrameDevice, planTemplate, type RailTemplate } from '../railTemplate';

/** Number field that accepts a decimal comma. */
function Num({ label, value, onChange, min, max, step = 1, unit }: { label: string; value: number; onChange: (n: number) => void; min: number; max: number; step?: number; unit?: string }) {
  return (
    <label className="rt-field">
      <span>{label}</span>
      <input
        type="number"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => {
          const n = Number(e.target.value.replace(',', '.'));
          if (Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n)));
        }}
      />
      {unit && <span className="muted">{unit}</span>}
    </label>
  );
}

/**
 * "Rail & duct frame": lays the usual ducts round the plate and between the rows, with a DIN rail
 * in every row, sized from the panel. A preview shows it before it is applied.
 */
export function RailTemplateDialog({ panel, onClose, onDone }: { panel: PanelSheet; onClose: () => void; onDone: (note: string) => void }) {
  const [t, setT] = useState<RailTemplate>(() => defaultTemplate(panel));
  const existing = panel.devices.filter(isFrameDevice).length;
  const [replace, setReplace] = useState(true);
  const plan = useMemo(() => planTemplate(panel, t), [panel, t]);
  const set = (patch: Partial<RailTemplate>) => setT((x) => ({ ...x, ...patch }));

  // preview, fitted into 260 px
  const k = 260 / Math.max(panel.widthMm, panel.heightMm);
  const pw = panel.widthMm * k;
  const ph = panel.heightMm * k;

  const apply = () => {
    const devices = applyTemplate(panel, t, replace && existing > 0);
    useStore.setState((s) => ({
      project: { ...s.project, panelSheets: s.project.panelSheets.map((p) => (p.id === panel.id ? { ...p, devices } : p)) },
    }));
    onDone(`Đã tạo ${t.rows} thanh DIN dài ${String(plan.railLength).replace('.', ',')} mm và ${plan.ducts} máng. Bấm "⚡ Tự xếp lên DIN" để đưa thiết bị lên ray.`);
    onClose();
  };

  // on <body>: the canvas' own overlays must not cover it
  return createPortal(
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal rt-dialog">
        <h2>Khung ray DIN &amp; máng điện mẫu</h2>
        <p className="muted small">
          Tủ {panel.name}: {panel.widthMm} × {panel.heightMm} mm. Máng chạy quanh tấm lắp và giữa các hàng, mỗi hàng một thanh DIN ở giữa.
        </p>
        <div className="rt-body">
          <div className="rt-fields">
            <Num label="Số hàng ray DIN" value={t.rows} min={1} max={12} onChange={(rows) => set({ rows })} />
            <Num label="Bề rộng máng" value={t.ductW} min={20} max={120} step={5} unit="mm" onChange={(ductW) => set({ ductW })} />
            <Num label="Cách mép tủ" value={t.margin} min={0} max={200} step={5} unit="mm" onChange={(margin) => set({ margin })} />
            <Num label="Hở đầu thanh DIN" value={t.railGap} min={0} max={100} step={5} unit="mm" onChange={(railGap) => set({ railGap })} />
            <label className="rt-check">
              <input type="checkbox" checked={t.sideDucts} onChange={(e) => set({ sideDucts: e.target.checked })} />
              Máng dọc hai bên
            </label>
            {existing > 0 && (
              <label className="rt-check">
                <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
                Xóa {existing} ray/máng đang có
              </label>
            )}
            <div className="rt-summary">
              <div>
                Khoảng trống mỗi hàng: <b>{String(plan.bay).replace('.', ',')} mm</b>
              </div>
              <div>
                Thanh DIN: <b>{t.rows} × {String(plan.railLength).replace('.', ',')} mm</b>
              </div>
              <div>
                Máng: <b>{plan.ducts}</b>
              </div>
            </div>
            {plan.warnings.map((w) => (
              <p key={w} className="rt-warn">
                ⚠ {w}
              </p>
            ))}
          </div>
          <svg className="rt-preview" width={pw + 2} height={ph + 2} viewBox={`-1 -1 ${pw + 2} ${ph + 2}`}>
            <rect x={0} y={0} width={pw} height={ph} fill="#f8fafc" stroke="#334155" />
            {plan.devices.map((d, i) => (
              <rect
                key={i}
                x={d.xMm * k}
                y={d.yMm * k}
                width={(d.widthMm ?? 0) * k}
                height={(d.heightMm ?? 0) * k}
                fill={d.type === 'din_rail' ? '#94a3b8' : '#d4d8de'}
                stroke={d.type === 'din_rail' ? '#475569' : '#64748b'}
                strokeWidth={0.6}
              />
            ))}
          </svg>
        </div>
        <div className="modal-actions">
          <button onClick={onClose}>Hủy</button>
          <button className="primary" onClick={apply}>
            Tạo khung
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
