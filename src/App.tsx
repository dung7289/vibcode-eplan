import { useStore } from './store';
import { Toolbar } from './components/Toolbar';
import { SymbolPalette } from './components/SymbolPalette';
import { DevicePalette } from './components/DevicePalette';
import { WiringCanvas } from './components/WiringCanvas';
import { PanelCanvas } from './components/PanelCanvas';
import { PropertiesPanel } from './components/PropertiesPanel';
import { DevicePropertiesPanel } from './components/DevicePropertiesPanel';
import { WireListPanel } from './components/WireListPanel';
import { BomPanel } from './components/BomPanel';
import { IoListPanel } from './components/IoListPanel';
import { CablePanel, CheckPanel, TerminalPanel, useIssues } from './components/ReportPanels';
import { useState } from 'react';
import { useCadUi } from './cadUi';
import { CadWorkspace } from './components/cad/CadWorkspace';

function SheetTabs() {
  const activeTab = useStore((s) => s.activeTab);
  const project = useStore((s) => s.project);
  const activeSheetId = useStore((s) => s.activeSheetId);
  const activePanelId = useStore((s) => s.activePanelId);
  const setActiveSheet = useStore((s) => s.setActiveSheet);
  const setActivePanel = useStore((s) => s.setActivePanel);
  const addSchematicSheet = useStore((s) => s.addSchematicSheet);
  const addPanelSheet = useStore((s) => s.addPanelSheet);
  const addDoorSheet = useStore((s) => s.addDoorSheet);

  if (activeTab === 'wiring') {
    return (
      <div className="sheet-tabs">
        {project.schematicSheets.map((sh) => (
          <button key={sh.id} className={sh.id === activeSheetId ? 'active' : ''} onClick={() => setActiveSheet(sh.id)}>
            {sh.name}
          </button>
        ))}
        <button className="add-sheet" onClick={addSchematicSheet}>
          + Trang
        </button>
      </div>
    );
  }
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

  const activeSheet = project.schematicSheets.find((s) => s.id === activeSheetId) ?? project.schematicSheets[0];
  const activePanel = project.panelSheets.find((p) => p.id === activePanelId) ?? project.panelSheets[0];

  if (mode === 'cad') {
    return (
      <div className="app">
        <Toolbar />
        <CadWorkspace />
      </div>
    );
  }

  return (
    <div className="app">
      <Toolbar />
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
            <SymbolPalette />
            <div className="canvas-area">
              <WiringCanvas sheet={activeSheet} />
              <div className="bottom-tabs">
                <button className={bottom === 'wires' ? 'active' : ''} onClick={() => setBottom('wires')}>
                  Danh sách dây
                </button>
                <button className={bottom === 'io' ? 'active' : ''} onClick={() => setBottom('io')}>
                  Địa chỉ PLC (I/Q)
                </button>
                <button className={bottom === 'terminals' ? 'active' : ''} onClick={() => setBottom('terminals')}>
                  Hàng kẹp
                </button>
                <button className={bottom === 'cables' ? 'active' : ''} onClick={() => setBottom('cables')}>
                  Danh sách cáp
                </button>
                <button className={bottom === 'check' ? 'active' : ''} onClick={() => setBottom('check')}>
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
            <PropertiesPanel sheetId={activeSheet.id} />
          </>
        ) : (
          <>
            <DevicePalette />
            <div className="canvas-area">
              <PanelCanvas key={activePanel.id} panel={activePanel} />
              <BomPanel />
            </div>
            <DevicePropertiesPanel panelId={activePanel.id} />
          </>
        )}
      </div>
    </div>
  );
}

export default App;
