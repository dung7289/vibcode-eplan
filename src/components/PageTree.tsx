import { useState } from 'react';
import { useStore } from '../store';
import { paperLabel } from '../paper';

/**
 * Page navigator (EPLAN style): the project as a folder tree, every wiring diagram page with its
 * number and name. Click opens a page; ✎, "Đổi tên" or double-click renames it.
 */
export function PageTree() {
  const project = useStore((s) => s.project);
  const activeTab = useStore((s) => s.activeTab);
  const activeSheetId = useStore((s) => s.activeSheetId);
  const activePanelId = useStore((s) => s.activePanelId);
  const setActiveSheet = useStore((s) => s.setActiveSheet);
  const setActivePanel = useStore((s) => s.setActivePanel);
  const setActiveTab = useStore((s) => s.setActiveTab);
  const addSchematicSheet = useStore((s) => s.addSchematicSheet);
  const duplicateSheet = useStore((s) => s.duplicateSheet);
  const renameSheet = useStore((s) => s.renameSheet);
  const [open, setOpen] = useState({ wiring: true, panel: true });
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [collapsed, setCollapsed] = useState(false);

  if (collapsed) {
    return (
      <div className="page-tree collapsed">
        <button className="page-tree-toggle" title="Hiện cây trang bản vẽ" onClick={() => setCollapsed(false)}>
          »
        </button>
      </div>
    );
  }

  const sheets = project.schematicSheets;
  const panels = project.panelSheets;
  const digits = String(sheets.length).length;
  const startEdit = (id: string, name: string) => {
    setEditing(id);
    setDraft(name);
  };
  const commit = (kind: 'schematic' | 'panel', id: string) => {
    const name = draft.trim();
    if (name) renameSheet(kind, id, name);
    setEditing(null);
  };
  const nameInput = (kind: 'schematic' | 'panel', id: string) => (
    <input
      className="page-tree-edit"
      autoFocus
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => commit(kind, id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit(kind, id);
        if (e.key === 'Escape') setEditing(null);
        e.stopPropagation();
      }}
    />
  );

  const renameButton = (id: string, name: string) => (
    <button
      className="tree-rename"
      title="Đổi tên bản vẽ"
      onClick={(e) => {
        e.stopPropagation();
        startEdit(id, name);
      }}
    >
      ✎
    </button>
  );
  const current = project.schematicSheets.find((sh) => sh.id === activeSheetId);

  return (
    <div className="page-tree">
      <div className="page-tree-head">
        <span>Trang bản vẽ</span>
        <button className="page-tree-toggle" title="Thu gọn" onClick={() => setCollapsed(true)}>
          «
        </button>
      </div>
      <div className="page-tree-body">
        <div className="tree-node tree-root" title={project.name}>
          🗂 {project.name || 'Dự án'}
        </div>

        <div className="tree-node tree-folder" onClick={() => setOpen({ ...open, wiring: !open.wiring })}>
          <span className="tree-caret">{open.wiring ? '▾' : '▸'}</span>📂 Sơ đồ nguyên lý
          <span className="tree-count">{sheets.length}</span>
        </div>
        {open.wiring && (
          <>
            {sheets.map((sh, i) => {
              const active = activeTab === 'wiring' && sh.id === activeSheetId;
              return (
                <div
                  key={sh.id}
                  className={`tree-node tree-page${active ? ' active' : ''}`}
                  title={`Trang ${i + 1}: ${sh.name} (${paperLabel(sh.paper)}). Bấm đúp để đổi tên.`}
                  onClick={() => {
                    if (activeTab !== 'wiring') setActiveTab('wiring');
                    setActiveSheet(sh.id);
                  }}
                  onDoubleClick={() => startEdit(sh.id, sh.name)}
                >
                  <span className="tree-no">{String(i + 1).padStart(digits, '0')}</span>
                  {editing === sh.id ? nameInput('schematic', sh.id) : <span className="tree-name">{sh.name}</span>}
                  {editing !== sh.id && renameButton(sh.id, sh.name)}
                </div>
              );
            })}
            <div className="tree-actions">
              <button className="small" onClick={addSchematicSheet} title="Thêm trang mới ở cuối">
                + Trang
              </button>
              <button className="small" disabled={!current} onClick={() => current && startEdit(current.id, current.name)} title="Đổi tên trang đang mở (hoặc bấm ✎ / bấm đúp vào trang)">
                Đổi tên
              </button>
              <button className="small" onClick={() => duplicateSheet(activeSheetId)} title="Nhân bản trang đang mở (bản sao ở cuối)">
                Nhân bản
              </button>
            </div>
          </>
        )}

        <div className="tree-node tree-folder" onClick={() => setOpen({ ...open, panel: !open.panel })}>
          <span className="tree-caret">{open.panel ? '▾' : '▸'}</span>📂 Layout tủ điện
          <span className="tree-count">{panels.length}</span>
        </div>
        {open.panel &&
          panels.map((p) => {
            const active = activeTab === 'panel' && p.id === activePanelId;
            return (
              <div
                key={p.id}
                className={`tree-node tree-page${p.door ? ' tree-door' : ''}${active ? ' active' : ''}`}
                title={`${p.name}: ${p.widthMm} × ${p.heightMm} mm. Bấm đúp để đổi tên.`}
                onClick={() => {
                  if (activeTab !== 'panel') setActiveTab('panel');
                  setActivePanel(p.id);
                }}
                onDoubleClick={() => startEdit(p.id, p.name)}
              >
                <span className="tree-no">{p.door ? '🚪' : '▭'}</span>
                {editing === p.id ? nameInput('panel', p.id) : <span className="tree-name">{p.name}</span>}
                {editing !== p.id && renameButton(p.id, p.name)}
              </div>
            );
          })}
      </div>
    </div>
  );
}
