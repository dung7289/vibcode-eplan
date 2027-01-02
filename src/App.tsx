import { useStore } from './store';
import { Toolbar } from './components/Toolbar';
import { QuickSymbols, SymbolPalette } from './components/SymbolPalette';
import { DevicePalette } from './components/DevicePalette';
import { WiringCanvas } from './components/WiringCanvas';
import { PanelCanvas } from './components/PanelCanvas';
import { PropertiesPanel } from './components/PropertiesPanel';
import { DevicePropertiesPanel } from './components/DevicePropertiesPanel';
import { WireListPanel } from './components/WireListPanel';
import { BomPanel } from './components/BomPanel';
import { IoListPanel } from './components/IoListPanel';
import { CablePanel, CheckPanel, TerminalPanel, useIssues } from './components/ReportPanels';
import { lazy, Suspense, useState } from 'react';
import { useCadUi } from './cadUi';
// The 2D CAD workspace loads when it is first opened.
const CadWorkspace = lazy(() => import('./components/cad/CadWorkspace').then((m) => ({ default: m.CadWorkspace })));
import { PageTree } from './components/PageTree';
import { Splitter } from './components/Splitter';
import { TooltipLayer } from './components/icons';
import { collapseClasses, paneVars, usePaneCollapse, usePaneSizes } from './layoutSizes';

function SheetTabs() {
  const activeTab = useStore((s) => s.activeTab);
  const project = useStore((s) => s.project);
  const activePanelId = useStore((s) => s.activePanelId);
  const setActivePanel = useStore((s) => s.setActivePanel);
  const addPanelSheet = useStore((s) => s.addPanelSheet);
  const addDoorSheet = useStore((s) => s.addDoorSheet);

  // diagram pages are chosen in the page tree on the left
  if (activeTab === 'wiring') return null;
  return (
    <div className="sheet-tabs">
      {project.panelSheets.map((p) => (
        <button key={p.id} className={p.id === activePanelId ? 'active' : ''} onClick={() => setActivePanel(p.id)}>
          {p.door ? '🚪 ' : ''}
          {p.name}
        </button>
      ))}
      <button className="add-sheet" onClick={addPanelSheet}>
        + Tủ điện
      </button>
      {activePanelId && (
        <button
          className="add-sheet"
          title="Mở trang mặt cửa của tủ đang xem (tạo mới nếu chưa có): đèn báo, nút nhấn, đồng hồ lắp trên cửa"
          onClick={() => addDoorSheet(activePanelId)}
        >
          + Mặt cửa
        </button>
      )}
    </div>
  );
}

function App() {
  const activeTab = useStore((s) => s.activeTab);
  const setActiveTab = useStore((s) => s.setActiveTab);
  const project = useStore((s) => s.project);
  const activeSheetId = useStore((s) => s.activeSheetId);
  const activePanelId = useStore((s) => s.activePanelId);
  // Table under the diagram: this page's wire list, or the project's PLC address list.
  const [bottom, setBottom] = useState<'wires' | 'io' | 'terminals' | 'cables' | 'check'>('wires');
  const issues = useIssues();
  const errors = issues.filter((i) => i.level === 'error').length;
  const warns = issues.filter((i) => i.level === 'warn').length;
  const mode = useCadUi((s) => s.mode);
  const sizes = usePaneSizes((s) => s.sizes);
  const collapsed = usePaneCollapse((s) => s.collapsed);
  const setCollapsed = usePaneCollapse((s) => s.setCollapsed);
  const appClass = `app${collapseClasses(collapsed)}`;
  /** Opening a table also brings the folded lower pane back. */
  const openBottom = (k: typeof bottom) => {
    setBottom(k);
    if (collapsed.bottom) setCollapsed('bottom', false);
  };

  const activeSheet = project.schematicSheets.find((s) => s.id === activeSheetId) ?? project.schematicSheets[0];
  const activePanel = project.panelSheets.find((p) => p.id === activePanelId) ?? project.panelSheets[0];

  if (mode === 'cad') {
    return (
      <div className={appClass} style={paneVars(sizes)}>
        <Toolbar />
        <TooltipLayer />
        <Suspense fallback={<div className="lazy-loading">Đang tải CAD 2D…</div>}>
          <CadWorkspace />
        </Suspense>
      </div>
    );
  }

  return (
    <div className={appClass} style={paneVars(sizes)}>
      <Toolbar />
      <TooltipLayer />
      <div className="main-tabs">
        <button className={activeTab === 'wiring' ? 'active' : ''} onClick={() => setActiveTab('wiring')}>
          Sơ đồ đấu nối dây
        </button>
        <button className={activeTab === 'panel' ? 'active' : ''} onClick={() => setActiveTab('panel')}>
          Layout tủ điện
        </button>
      </div>
      <SheetTabs />
      <div className="workspace">
        {activeTab === 'wiring' ? (
          <>
            <PageTree />
            <Splitter pane="tree" dir="x" sign={1} />
            <SymbolPalette />
            <Splitter pane="palette" dir="x" sign={1} />
            <div className="canvas-area">
              <WiringCanvas sheet={activeSheet} />
              <Splitter pane="bottom" dir="y" sign={-1} />
              <div className="bottom-tabs">
                <button className={bottom === 'wires' ? 'active' : ''} onClick={() => openBottom('wires')}>
                  Danh sách dây
                </button>
                <button className={bottom === 'io' ? 'active' : ''} onClick={() => openBottom('io')}>
                  Địa chỉ PLC (I/Q)
                </button>
                <button className={bottom === 'terminals' ? 'active' : ''} onClick={() => openBottom('terminals')}>
                  Hàng kẹp
                </button>
                <button className={bottom === 'cables' ? 'active' : ''} onClick={() => openBottom('cables')}>
                  Danh sách cáp
                </button>
                <button className={bottom === 'check' ? 'active' : ''} onClick={() => openBottom('check')}>
                  Kiểm tra
                  {errors > 0 && <span className="tab-badge issue-badge-error">{errors}</span>}
                  {warns > 0 && <span className="tab-badge issue-badge-warn">{warns}</span>}
                </button>
              </div>
              {bottom === 'wires' && <WireListPanel sheet={activeSheet} />}
              {bottom === 'io' && <IoListPanel />}
              {bottom === 'terminals' && <TerminalPanel />}
              {bottom === 'cables' && <CablePanel />}
              {bottom === 'check' && <CheckPanel />}
            </div>
            <Splitter pane="props" dir="x" sign={-1} />
            <div className="props-column">
              <QuickSymbols />
              <PropertiesPanel sheetId={activeSheet.id} />
            </div>
          </>
        ) : (
          <>
            <PageTree />
            <Splitter pane="tree" dir="x" sign={1} />
            <DevicePalette />
            <Splitter pane="palette" dir="x" sign={1} />
            <div className="canvas-area">
              <PanelCanvas key={activePanel.id} panel={activePanel} />
              <Splitter pane="bottom" dir="y" sign={-1} />
              <BomPanel />
            </div>
            <Splitter pane="props" dir="x" sign={-1} />
            <DevicePropertiesPanel panelId={activePanel.id} />
          </>
        )}
      </div>
    </div>
  );
}

export default App;
