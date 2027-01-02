import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useStore } from '../store';
import { useCadUi } from '../cadUi';
import type { PdfParts } from '../export/pdfExport';
import { runExport, useExportNote } from '../export/runExport';

/** Message of the last export, until closed. */
export function ExportNote() {
  const note = useExportNote((s) => s.note);
  if (!note) return null;
  return (
    <div className="export-note" role="alert">
      <span>⚠ {note}</span>
      <button onClick={() => useExportNote.setState({ note: null })}>Đóng</button>
    </div>
  );
}

/** Button with a list under it; closes with Esc or a click elsewhere. */
export function MenuButton({ label, title, className, children }: { label: ReactNode; title: string; className?: string; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('keydown', esc);
    };
  }, [open]);
  return (
    <span className="menu-button" ref={box}>
      <button className={className} title={title} aria-expanded={open} onClick={() => setOpen(!open)}>
        {label}
      </button>
      {open && <div className="menu-list">{children(() => setOpen(false))}</div>}
    </span>
  );
}

const PARTS_KEY = 'eplan-lite.pdf-parts';
const PART_LABEL: Record<keyof PdfParts, string> = {
  bom: 'Bảng vật tư',
  plc: 'Địa chỉ PLC (I/Q)',
  wires: 'Danh sách dây',
};

function loadParts(): PdfParts {
  const all: PdfParts = { bom: true, wires: true, plc: true };
  try {
    const raw = JSON.parse(localStorage.getItem(PARTS_KEY) ?? '{}') as Partial<PdfParts>;
    for (const k of Object.keys(all) as (keyof PdfParts)[]) if (raw[k] === false) all[k] = false;
  } catch {
    /* not readable: everything */
  }
  return all;
}

/** PDF of the drawing set (with the lists chosen in ▾) or of the CAD sheet, and the Excel workbook. */
export function ExportButtons() {
  const cad = useCadUi((s) => s.mode) === 'cad';
  const running = useExportNote((s) => s.running);
  const [parts, setParts] = useState(loadParts);

  function toggle(k: keyof PdfParts) {
    const next = { ...parts, [k]: !parts[k] };
    setParts(next);
    try {
      localStorage.setItem(PARTS_KEY, JSON.stringify(next));
    } catch {
      /* private mode: the choice just is not kept */
    }
  }

  // jsPDF, SheetJS and the report pages load only when a file is made.
  // Each mode exports its own file: the main drawing set, or the CAD sheet alone.
  const pdf = () =>
    runExport('PDF', async () => {
      if (cad) {
        const { exportCadToPdf } = await import('../export/cadPdf');
        return exportCadToPdf();
      }
      const { exportProjectToPdf } = await import('../export/pdfExport');
      const { missing } = await exportProjectToPdf(parts);
      if (missing.length) return `File PDF đã xuất nhưng thiếu hình của ${missing.length} trang: ${missing.join(', ')}. Các trang này chỉ có dòng báo thiếu; hãy xuất lại.`;
    });
  const excel = () =>
    runExport('Excel', async () => {
      const { exportProjectToExcel } = await import('../export/excelExport');
      exportProjectToExcel(useStore.getState().project);
    });

  return (
    <>
      <span className="split-button">
        <button
          disabled={!!running}
          title={cad ? 'Xuất riêng bản vẽ CAD 2D / layout tủ ra một file PDF (khổ A3, vector, có tỉ lệ)' : 'Xuất bộ bản vẽ chính (bìa, mục lục, sơ đồ, bố trí tủ, cutout, đấu nối, cáp, đầu cos và các bảng chọn ở ▾) ra một file PDF'}
          onClick={() => void pdf()}
        >
          {running === 'PDF' ? 'Đang xuất...' : cad ? 'Xuất PDF (CAD)' : 'Xuất PDF'}
        </button>
        {!cad && (
          <MenuButton label="▾" title="Chọn các bảng in kèm trong PDF" className="split-more">
            {() => (
              <>
                <div className="menu-title">In kèm trong PDF</div>
                {(Object.keys(PART_LABEL) as (keyof PdfParts)[]).map((k) => (
                  <label key={k} className="menu-check">
                    <input type="checkbox" checked={parts[k]} onChange={() => toggle(k)} /> {PART_LABEL[k]}
                  </label>
                ))}
              </>
            )}
          </MenuButton>
        )}
      </span>
      <button disabled={!!running} onClick={() => void excel()}>
        {running === 'Excel' ? 'Đang xuất...' : 'Xuất Excel'}
      </button>
    </>
  );
}
