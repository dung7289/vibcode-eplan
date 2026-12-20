import { useStore } from './store';
import { useHistory } from './history';
import { BUILTIN_MACROS } from './macros';
import { applyTemplate, defaultTemplate } from './railTemplate';

// Starting structures for "Tạo dự án mới": named pages, a sample circuit and a panel
// already fitted with DIN rails and ducts, so a new drawing set does not start from nothing.

export interface ProjectTemplate {
  id: string;
  name: string;
  note: string;
  pages: string[];
  /** Built-in macro put on page `page` (index into pages). */
  circuits?: { page: number; macro: string }[];
  /** Panel size; DIN rails and ducts are laid out on it. */
  panel?: { widthMm: number; heightMm: number };
}

export const PROJECT_TEMPLATES: ProjectTemplate[] = [
  { id: 'empty', name: 'Trống (1 trang, 1 tủ)', note: '', pages: ['Trang 1'] },
  {
    id: 'pump',
    name: 'Tủ bơm / động cơ cơ bản',
    note: 'Trang Cấp nguồn, Động lực, Điều khiển, PLC; mạch khởi động trực tiếp mẫu; tủ 800×600 có sẵn thanh DIN và máng.',
    pages: ['Cấp nguồn', 'Động lực', 'Điều khiển', 'PLC'],
    circuits: [{ page: 1, macro: 'builtin-dol' }],
    panel: { widthMm: 800, heightMm: 600 },
  },
  {
    id: 'pages',
    name: 'Chỉ chia trang (không có mạch)',
    note: 'Trang Cấp nguồn, Động lực, Điều khiển, PLC, Đầu vào/ra; tủ trống.',
    pages: ['Cấp nguồn', 'Động lực', 'Điều khiển', 'PLC', 'Đầu vào/ra'],
  },
];

/** Shape the project just made by "Tạo dự án mới" after template `id`. */
export function applyProjectTemplate(id: string) {
  const tpl = PROJECT_TEMPLATES.find((t) => t.id === id);
  if (!tpl || tpl.id === 'empty') return;
  const store = useStore.getState();
  for (let i = store.project.schematicSheets.length; i < tpl.pages.length; i++) useStore.getState().addSchematicSheet();
  const sheets = useStore.getState().project.schematicSheets;
  tpl.pages.forEach((name, i) => useStore.getState().renameSheet('schematic', sheets[i].id, name));
  for (const c of tpl.circuits ?? []) {
    const macro = BUILTIN_MACROS.find((m) => m.id === c.macro);
    if (macro && sheets[c.page]) useStore.getState().insertMacro(sheets[c.page].id, macro);
  }
  if (tpl.panel) {
    const panel = useStore.getState().project.panelSheets[0];
    if (panel) {
      useStore.getState().resizePanel(panel.id, tpl.panel.widthMm, tpl.panel.heightMm);
      const sized = useStore.getState().project.panelSheets[0];
      const devices = applyTemplate(sized, defaultTemplate(sized), false);
      useStore.setState((s) => ({
        project: { ...s.project, panelSheets: s.project.panelSheets.map((p) => (p.id === sized.id ? { ...p, devices } : p)) },
      }));
    }
  }
  useStore.setState({ activeTab: 'wiring', activeSheetId: sheets[0].id, selection: null, selectedIds: [] });
  // the template is the starting point, not something to undo
  useHistory.setState({ past: [], future: [] });
}
