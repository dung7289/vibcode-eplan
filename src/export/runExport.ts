import { create } from 'zustand';
import { useStore } from '../store';
import { findPart } from '../partLibrary';
import { downloadText, exportCadDocumentToDxf, exportSchematicPageToDxf, panelSheetToCadDocument, safeFileName } from '../utils/dxfEngine';

/** What the last export has to say: an error, or pages that could not be drawn. */
export const useExportNote = create<{ note: string | null; running: string | null }>(() => ({ note: null, running: null }));

/** Runs one export at a time; a failure is shown on the screen, never lost. */
export async function runExport(what: string, job: () => Promise<string | void>) {
  if (useExportNote.getState().running) return;
  useExportNote.setState({ running: what, note: null });
  try {
    useExportNote.setState({ note: (await job()) || null });
  } catch (err) {
    console.error(err);
    const text = err instanceof Error ? err.message : String(err);
    const stale = /dynamically imported module|Importing a module script|Failed to fetch/i.test(text);
    useExportNote.setState({
      note: `Không xuất được ${what}: ${stale ? 'không tải được phần xuất file. Kiểm tra app còn đang chạy rồi tải lại trang (F5), dự án đã được tự lưu' : text}.`,
    });
  } finally {
    useExportNote.setState({ running: null });
  }
}

/** Current page of the main mode (diagram page or panel layout) as a DXF file. */
export function exportCurrentDxf() {
  void runExport('DXF', async () => {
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
  });
}
