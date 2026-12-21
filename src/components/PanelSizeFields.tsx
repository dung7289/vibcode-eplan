import { useState } from 'react';
import { useStore } from '../store';
import { addSection, deviceSectionOf, panelSections } from '../panelSections';
import type { PanelSheet } from '../types';

/** Size of a cabinet; a multi-section cabinet (tủ ghép) lists its sections, each with its width. */
export function PanelSizeFields({ panel }: { panel: PanelSheet }) {
  const resizePanel = useStore((s) => s.resizePanel);
  const setPanelSections = useStore((s) => s.setPanelSections);
  const sheets = useStore((s) => s.project.panelSheets);
  const sections = panelSections(panel);
  // the panel and its door are one cabinet: a section holding parts on either is not empty
  const plateId = panel.door ? panel.ofPanel : panel.id;
  const cabinet = sheets.filter((p) => p.id === plateId || (p.door && p.ofPanel === plateId));
  const used = (id: string) => cabinet.reduce((n, p) => n + p.devices.filter((d) => deviceSectionOf(p, d)?.id === id).length, 0);

  const setHeight = (v: number) => {
    for (const p of cabinet.length ? cabinet : [panel]) resizePanel(p.id, p.widthMm, v);
  };
  const change = (id: string, patch: { name?: string; widthMm?: number }) =>
    setPanelSections(
      panel.id,
      sections.map(({ x: _x, ...s }) => (s.id === id ? { ...s, ...patch } : s)),
    );
  const remove = (id: string) => {
    const sec = sections.find((s) => s.id === id)!;
    const n = used(id);
    if (n) {
      window.alert(`Khoang ${sec.name} còn ${n} thiết bị. Chuyển hoặc xóa thiết bị trước khi bỏ khoang.`);
      return;
    }
    setPanelSections(
      panel.id,
      sections.filter((s) => s.id !== id).map(({ x: _x, ...s }) => s),
    );
  };

  return (
    <>
      {sections.length === 0 ? (
        <div className="field">
          <label>Rộng (mm)</label>
          <input
            type="number"
            value={panel.widthMm}
            onChange={(e) => resizePanel(panel.id, Number(e.target.value) || panel.widthMm, panel.heightMm)}
          />
        </div>
      ) : (
        <div className="field">
          <label>Các khoang (tủ ghép) · tổng rộng {panel.widthMm} mm</label>
          {sections.map((sec) => (
            <div key={sec.id} className="section-row">
              <input
                className="section-name"
                value={sec.name}
                title="Tên khoang (vị trí), vd. +A1"
                onChange={(e) => change(sec.id, { name: e.target.value })}
              />
              <WidthInput key={`${sec.id}:${sec.widthMm}`} value={sec.widthMm} onCommit={(v) => change(sec.id, { widthMm: v })} />
              <span className="section-unit">mm</span>
              <button className="small" title={`Bỏ khoang ${sec.name}`} onClick={() => remove(sec.id)}>
                ✕
              </button>
            </div>
          ))}
        </div>
      )}
      <div className="field">
        <label>Cao (mm)</label>
        <input type="number" value={panel.heightMm} onChange={(e) => setHeight(Number(e.target.value) || panel.heightMm)} />
      </div>
      <div className="field-row">
        <button
          title="Ghép thêm một khoang tủ bên phải (tủ ghép nhiều khoang, mỗi khoang có cửa riêng)"
          onClick={() => setPanelSections(panel.id, addSection(panel, sections.length ? sections[sections.length - 1].widthMm : 600))}
        >
          + Thêm khoang
        </button>
      </div>
    </>
  );
}

/**
 * Section width, applied on Enter or leaving the field: devices of the sections on its right
 * move with it, so half-typed values ("8" on the way to "800") must not be applied.
 */
function WidthInput({ value, onCommit }: { value: number; onCommit: (v: number) => void }) {
  const [text, setText] = useState(String(value));
  const commit = () => {
    const v = Math.round(Number(text));
    if (v >= 50 && v !== value) onCommit(v);
    else setText(String(value));
  };
  return (
    <input
      type="number"
      min={50}
      value={text}
      title="Chiều rộng khoang (mm), Enter để áp dụng"
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
}
