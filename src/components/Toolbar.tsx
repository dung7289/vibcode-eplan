import { useEffect, useState } from 'react';
import { onUndoKey, redo, undo, useHistory } from '../history';
import { useStore } from '../store';
import { exportBackup, lastBackup, saveNow, useSaveStatus } from '../persistence/projectSync';
import { NumberingDialog } from './NumberingDialog';
import { ProjectManager } from './ProjectManager';
import { PowerCableDialog } from './PowerCableDialog';
import { TitleBlockDialog } from './TitleBlockDialog';
import { NewProjectDialog } from './NewProjectDialog';
import { PartLibraryDialog } from './PartLibraryDialog';
import { SearchDialog } from './SearchDialog';
import { HelpDialog } from './HelpDialog';
import { findPart } from '../partLibrary';
import { useCadUi } from '../cadUi';
import { MCP_PORT, useMcpBridge } from '../bridge/mcpBridge';
import { downloadText, exportCadDocumentToDxf, exportSchematicPageToDxf, panelSheetToCadDocument, safeFileName } from '../utils/dxfEngine';

/** Turns the live bridge to Claude (MCP server mcp/server.mjs) on/off, with its state. */
function ClaudeBridgeButton() {
  const enabled = useMcpBridge((b) => b.enabled);
  const status = useMcpBridge((b) => b.status);
  const count = useMcpBridge((b) => b.count);
  const setEnabled = useMcpBridge((b) => b.setEnabled);
  const text = !enabled ? 'Tắt' : status === 'connected' ? `Đã kết nối (${count} lệnh)` : 'Đang chờ MCP server…';
  return (
    <button
      className={`mcp-btn mcp-${enabled ? status : 'off'}`}
      title={`Kết nối Claude (MCP): cho Claude vẽ trực tiếp vào dự án đang mở qua ws://127.0.0.1:${MCP_PORT}. Trạng thái: ${text}. Bấm để ${enabled ? 'tắt' : 'bật'}.`}
      onClick={() => setEnabled(!enabled)}
    >
      <span className="mcp-dot" /> Claude
    </button>
  );
}

/** Current page of the main mode (diagram page or panel layout) as a DXF file. */
function exportCurrentDxf() {
  const s = useStore.getState();
  const p = s.project;
  if (s.activeTab === 'wiring') {
    const sheet = p.schematicSheets.find((x) => x.id === s.activeSheetId) ?? p.schematicSheets[0];
    if (sheet) downloadText(exportSchematicPageToDxf(sheet), `${safeFileName(`${p.name}-${sheet.name}`)}.dxf`);
  } else {
    const panel = p.panelSheets.find((x) => x.id === s.activePanelId) ?? p.panelSheets[0];
    if (panel) {
      // Devices with a manufacturer part: its real front (maker's DXF or EPLAN macro).
      const doc = panelSheetToCadDocument(panel, (d) => findPart(p, d.part)?.graphic);
      downloadText(exportCadDocumentToDxf(doc), `${safeFileName(`${p.name}-${panel.name}`)}.dxf`);
    }
  }
}

const BACKUP_DAYS = 7;

/**
 * Without a project folder the project lives only in the browser: remind to download a .json
 * copy now and then (never, or more than a week ago).
 */
function BackupReminder() {
  const project = useStore((s) => s.project);
  const folderState = useSaveStatus((s) => s.folderState);
  const persisted = useSaveStatus((s) => s.persisted);
  useSaveStatus((s) => s.backupTick);
  const savedAt = useSaveStatus((s) => s.savedAt);
  if (folderState === 'granted' || !savedAt) return null;
  const last = lastBackup(project.id);
  if (last && Date.parse(savedAt) - Date.parse(last) < BACKUP_DAYS * 86400000) return null;
  const why = [
    'Dự án chỉ đang lưu trong trình duyệt (chưa có thư mục lưu).',
    persisted === false ? 'Trình duyệt chưa cam kết giữ dữ liệu: có thể tự xóa khi ổ đĩa đầy hoặc khi xóa dữ liệu duyệt web.' : '',
    last ? `Lần sao lưu .json gần nhất: ${new Date(last).toLocaleDateString('vi-VN')}.` : 'Dự án này chưa được sao lưu ra file .json lần nào.',
    'Bấm để tải một bản .json ngay, hoặc chọn thư mục lưu trong "Dự án".',
  ]
    .filter(Boolean)
    .join('\n');
  return (
    <button className="backup-reminder" title={why} onClick={() => exportBackup(project)}>
      ⚠ Nên sao lưu
    </button>
  );
}

function SaveIndicator() {
  const { saving, savedAt, savedToFolder, error, folderState, fileName, notice } = useSaveStatus();
  if (error) return <span className="toolbar-error" title={error}>⚠ {error}</span>;
  if (saving) return <span className="save-status">Đang lưu…</span>;
  if (notice) return <span className="save-status" title={fileName ?? ''}>↻ {notice}</span>;
  if (!savedAt) return <span className="save-status">Tự động lưu đang bật</span>;
  const time = new Date(savedAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  return (
    <span className="save-status" title={savedToFolder && fileName ? `Trình duyệt + thư mục: ${fileName}` : 'Trong trình duyệt'}>
      ✓ Đã lưu {time}
      {savedToFolder ? ' · 📁 thư mục' : ' · trình duyệt'}
      {folderState === 'prompt' && <span className="save-warn"> (bấm Lưu để cho phép ghi thư mục)</span>}
    </span>
  );
}

export function Toolbar() {
  const project = useStore((s) => s.project);
  const [busy, setBusy] = useState(false);
  const [showNumbering, setShowNumbering] = useState(false);
  const [showProjects, setShowProjects] = useState(false);
  const [showCable, setShowCable] = useState(false);
  const [showTitle, setShowTitle] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showParts, setShowParts] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [showHelp, setShowHelp] = useState(false);

  // Ctrl+S: save now (to the browser and the project folder).
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void saveNow(true);
      }
      if (e.key === 'F1') {
        e.preventDefault();
        if (!document.querySelector('.modal-backdrop')) setShowHelp(true);
      }
      // Ctrl+F: find in the whole project (not in the CAD workspace, nor over another dialog)
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f' && useCadUi.getState().mode === 'main' && !document.querySelector('.modal-backdrop')) {
        e.preventDefault();
        setShowSearch(true);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keydown', onUndoKey);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keydown', onUndoKey);
    };
  }, []);
  const canUndo = useHistory((h) => h.past.length > 0);
  const canRedo = useHistory((h) => h.future.length > 0);
  const mode = useCadUi((s) => s.mode);
  const setMode = useCadUi((s) => s.setMode);

  return (
    <div className="toolbar">
      <div className="mode-switch" title="Chế độ làm việc">
        <button className={mode === 'main' ? 'active' : ''} onClick={() => setMode('main')}>
          Chế độ chính
        </button>
        <button className={mode === 'cad' ? 'active' : ''} onClick={() => setMode('cad')}>
          CAD 2D &amp; Layout tủ
        </button>
      </div>
      <button title="Danh sách dự án: mở, tạo mới, nhân bản, xóa; chọn thư mục lưu" onClick={() => setShowProjects(true)}>
        📂 Dự án
      </button>
      <input
        className="project-name"
        title="Tên dự án (cũng là tên file trong thư mục lưu)"
        value={project.name}
        onChange={(e) => useStore.setState({ project: { ...project, name: e.target.value } })}
      />
      <button title="Hoàn tác (Ctrl+Z)" disabled={!canUndo} onClick={undo}>
        ↶ Hoàn tác
      </button>
      <button title="Làm lại (Ctrl+Y hoặc Ctrl+Shift+Z)" disabled={!canRedo} onClick={redo}>
        ↷ Làm lại
      </button>
      <button title="Dự án hiện tại đã được tự lưu; tạo dự án trống mới" onClick={() => setShowNew(true)}>
        Mới
      </button>
      <button title="Lưu ngay (Ctrl+S)" onClick={() => void saveNow(true)}>
        Lưu
      </button>
      <button title="Tải về một bản .json (để gửi cho người khác hoặc sao lưu riêng)" onClick={() => exportBackup(project)}>
        Xuất JSON
      </button>
      {mode === 'main' && (
        <button title="Tìm thiết bị, số dây, địa chỉ PLC, mã đặt hàng… trong cả dự án (Ctrl+F)" onClick={() => setShowSearch(true)}>
          🔍 Tìm
        </button>
      )}
      {showSearch && <SearchDialog onClose={() => setShowSearch(false)} />}
      <SaveIndicator />
      <BackupReminder />
      {showProjects && <ProjectManager onClose={() => setShowProjects(false)} />}
      <span className="toolbar-sep" />
      <button title="Quy tắc đặt tên thiết bị và số dây (theo trang, cột…)" onClick={() => setShowNumbering(true)}>
        Quy tắc đánh số
      </button>
      {showNumbering && <NumberingDialog onClose={() => setShowNumbering(false)} />}
      <button title="Tự tính cáp động lực cho động cơ theo át, khởi, biến tần (bảng chọn thiết bị Schneider / Moeller) và bảng đầu cos" onClick={() => setShowCable(true)}>
        Tính cáp, đầu cos
      </button>
      {showCable && <PowerCableDialog onClose={() => setShowCable(false)} />}
      <button title="Chọn, sửa mẫu khung tên và điền thông tin công ty, người thiết kế…" onClick={() => setShowTitle(true)}>
        Khung tên
      </button>
      {showTitle && <TitleBlockDialog onClose={() => setShowTitle(false)} />}
      {showNew && <NewProjectDialog onClose={() => setShowNew(false)} />}
      <button title="Thư viện linh kiện hãng: nhập file EPLAN .edz / .xml (Siemens, Schneider…), lưu theo dự án hoặc dùng chung" onClick={() => setShowParts(true)}>
        Thư viện hãng
      </button>
      {showParts && <PartLibraryDialog onClose={() => setShowParts(false)} />}
      <span className="toolbar-sep" />
      <button
        disabled={busy}
        title={mode === 'cad' ? 'Xuất riêng bản vẽ CAD 2D / layout tủ ra một file PDF (khổ A3, vector, có tỉ lệ)' : 'Xuất bộ bản vẽ chính (bìa, mục lục, sơ đồ, bố trí tủ, cutout, đấu nối, cáp) ra một file PDF'}
        onClick={async () => {
          setBusy(true);
          try {
            // jsPDF and the report pages load only when a PDF is made.
            // Each mode exports its own file: the main drawing set, or the CAD sheet alone.
            if (mode === 'cad') {
              const { exportCadToPdf } = await import('../export/cadPdf');
              await exportCadToPdf();
            } else {
              const { exportProjectToPdf } = await import('../export/pdfExport');
              await exportProjectToPdf();
            }
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? 'Đang xuất...' : mode === 'cad' ? 'Xuất PDF (CAD)' : 'Xuất PDF'}
      </button>
      <button
        onClick={async () => {
          // SheetJS loads only when a workbook is made.
          const { exportProjectToExcel } = await import('../export/excelExport');
          exportProjectToExcel(useStore.getState().project);
        }}
      >
        Xuất Excel
      </button>
      <ClaudeBridgeButton />
      <button className="help-btn" title="Phím tắt và hướng dẫn nhanh (F1)" onClick={() => setShowHelp(true)}>
        ❓ Trợ giúp
      </button>
      {showHelp && <HelpDialog onClose={() => setShowHelp(false)} />}
      {mode === 'main' && (
        <button title="Xuất trang đang mở (sơ đồ hoặc layout tủ) thành file AutoCAD .dxf" onClick={exportCurrentDxf}>
          Xuất DXF
        </button>
      )}
    </div>
  );
}
