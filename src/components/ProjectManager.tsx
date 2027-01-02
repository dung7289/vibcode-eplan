import { useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import { loadProjectFromFile } from '../persistence/projectFile';
import type { BadFile } from '../persistence/projectFolder';
import type { Project } from '../types';
import { NewProjectDialog } from './NewProjectDialog';
import {
  allowFolder,
  chooseFolder,
  copyAllToFolder,
  deleteProject,
  duplicateProject,
  forgetFolder,
  importProject,
  listProjects,
  openProject,
  storedProjectInfo,
  useSaveStatus,
  type ProjectEntry,
} from '../persistence/projectSync';

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function message(err: unknown): string {
  if (err instanceof DOMException && err.name === 'AbortError') return '';
  return err instanceof Error ? err.message : String(err);
}

export function ProjectManager({ onClose }: { onClose: () => void }) {
  const currentId = useStore((s) => s.project.id);
  const folderState = useSaveStatus((s) => s.folderState);
  const folderName = useSaveStatus((s) => s.folderName);
  const [rows, setRows] = useState<ProjectEntry[] | null>(null);
  /** Project files of the folder that cannot be opened. */
  const [bad, setBad] = useState<BadFile[]>([]);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [query, setQuery] = useState('');
  const [showNew, setShowNew] = useState(false);
  /** A .json file of a project this computer already has: replace it or open as a copy? */
  const [clash, setClash] = useState<{ project: Project; name: string; updatedAt: string; open: boolean } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    try {
      const found = await listProjects();
      setRows(found.projects);
      setBad(found.bad);
    } catch (err) {
      setError(message(err));
      setRows([]);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function act(job: () => Promise<unknown>, close = false) {
    setError('');
    setNote('');
    try {
      await job();
      if (close) onClose();
      else await refresh();
    } catch (err) {
      setError(message(err));
    }
  }

  async function handleImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    try {
      const project = await loadProjectFromFile(file);
      const have = await storedProjectInfo(project.id);
      if (have) {
        setClash({ project, name: have.name, updatedAt: have.updatedAt, open: project.id === currentId });
        return;
      }
      await act(() => importProject(project), true);
    } catch (err) {
      setError(message(err));
    }
  }

  function clashBox() {
    if (!clash) return null;
    const fileTime = clash.project.updatedAt ?? '';
    const older = !!fileTime && fileTime < clash.updatedAt;
    return (
      <div className="pm-clash">
        <div>
          File này là dự án <b>{clash.name}</b> đã có trong máy{clash.open ? ' (đang mở)' : ''}.
          <br />
          Bản trong máy sửa lần cuối: <b>{formatTime(clash.updatedAt)}</b> · bản trong file: <b>{fileTime ? formatTime(fileTime) : 'không rõ'}</b>
          {older && <div className="pm-clash-warn">⚠ File CŨ hơn bản trong máy: ghi đè sẽ mất các thay đổi mới hơn.</div>}
        </div>
        <div className="pm-clash-actions">
          <button className="primary" onClick={() => act(() => importProject(clash.project, true), true)}>
            Mở thành bản sao (giữ bản trong máy)
          </button>
          <button
            className={older ? 'danger' : ''}
            onClick={() => {
              if (older && !confirm('Ghi đè bản trong máy bằng file cũ hơn? Không hoàn tác được.')) return;
              void act(() => importProject(clash.project), true);
            }}
          >
            Ghi đè bản trong máy
          </button>
          <button onClick={() => setClash(null)}>Hủy</button>
        </div>
      </div>
    );
  }

  const shown = (rows ?? []).filter((r) => r.name.toLowerCase().includes(query.trim().toLowerCase()));

  if (showNew) return <NewProjectDialog onClose={() => setShowNew(false)} onDone={onClose} />;

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal project-manager">
        <h3>Dự án</h3>

        <div className="pm-folder">
          {folderState === 'unsupported' && (
            <span>
              Trình duyệt này không lưu thẳng vào thư mục được (cần Chrome hoặc Edge). Dự án vẫn được tự lưu trong trình
              duyệt.
            </span>
          )}
          {folderState === 'none' && (
            <>
              <span>
                Dự án đang tự lưu <b>trong trình duyệt</b>. Chọn một thư mục trên máy để lưu thêm thành file <code>.json</code>{' '}
                (nên đặt trong OneDrive / Google Drive để sao lưu).
              </span>
              <button className="primary" onClick={() => act(chooseFolder)}>
                Chọn thư mục lưu…
              </button>
            </>
          )}
          {(folderState === 'granted' || folderState === 'prompt') && (
            <>
              <span>
                Thư mục lưu: <b>📁 {folderName}</b>
                {folderState === 'prompt' && ' — trình duyệt cần bạn cho phép lại sau khi khởi động.'}
              </span>
              {folderState === 'prompt' && (
                <button className="primary" onClick={() => act(allowFolder)}>
                  Cho phép truy cập
                </button>
              )}
              {folderState === 'granted' && (
                <button
                  title="Ghi mọi dự án đang có trong trình duyệt thành file trong thư mục"
                  onClick={() =>
                    act(async () => {
                      const { written, skipped } = await copyAllToFolder();
                      setNote(
                        `Đã ghi ${written} dự án vào thư mục.` +
                          (skipped.length ? ` Chưa ghi ${skipped.join(', ')}: trong thư mục có bản do máy khác sửa, mở dự án để chọn bản giữ lại.` : ''),
                      );
                    })
                  }
                >
                  Ghi tất cả vào thư mục
                </button>
              )}
              <button onClick={() => act(chooseFolder)}>Đổi thư mục…</button>
              <button
                title="Thôi lưu vào thư mục (các file đã có vẫn giữ nguyên)"
                onClick={() => confirm('Bỏ liên kết thư mục? Các file đã lưu trong thư mục vẫn giữ nguyên.') && act(forgetFolder)}
              >
                Bỏ liên kết
              </button>
            </>
          )}
        </div>

        <div className="pm-actions">
          <button className="primary" onClick={() => setShowNew(true)}>
            + Dự án mới
          </button>
          <button onClick={() => fileInputRef.current?.click()}>Mở file JSON…</button>
          <input ref={fileInputRef} type="file" accept="application/json,.json" hidden onChange={handleImport} />
          <span style={{ flex: 1 }} />
          <input className="pm-search" placeholder="Tìm dự án…" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>

        {clashBox()}

        <div className="pm-list">
          <table className="data-table">
            <thead>
              <tr>
                <th>Tên dự án</th>
                <th>Sửa lần cuối</th>
                <th>Nơi lưu</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {rows === null && (
                <tr>
                  <td colSpan={4} className="empty-row">
                    Đang tải…
                  </td>
                </tr>
              )}
              {rows !== null && shown.length === 0 && (
                <tr>
                  <td colSpan={4} className="empty-row">
                    {query ? 'Không có dự án nào khớp.' : 'Chưa có dự án nào được lưu.'}
                  </td>
                </tr>
              )}
              {shown.map((r) => {
                const isOpen = r.id === currentId;
                return (
                  <tr key={r.id} className={isOpen ? 'pm-current' : ''} onDoubleClick={() => !isOpen && act(() => openProject(r), true)}>
                    <td>
                      <b>{r.name}</b>
                      {isOpen && <span className="pm-badge">đang mở</span>}
                      <div className="pm-sub">
                        {r.sheets} trang sơ đồ · {r.panels} tủ điện
                      </div>
                    </td>
                    <td>{formatTime(r.updatedAt)}</td>
                    <td className="pm-where">
                      {r.inBrowser && <div>Trình duyệt</div>}
                      {r.fileName && <div title={r.fileName}>📁 {r.fileName}</div>}
                    </td>
                    <td className="pm-row-actions">
                      <button className="small" disabled={isOpen} onClick={() => act(() => openProject(r), true)}>
                        Mở
                      </button>
                      <button className="small" onClick={() => act(() => duplicateProject(r))}>
                        Nhân bản
                      </button>
                      <button
                        className="small danger"
                        disabled={isOpen}
                        title={isOpen ? 'Đang mở: mở dự án khác trước khi xóa' : 'Xóa dự án'}
                        onClick={() => {
                          if (!confirm(`Xóa dự án "${r.name}" khỏi trình duyệt?`)) return;
                          const alsoFile =
                            !!r.fileName &&
                            confirm(`Xóa luôn file "${r.fileName}" trong thư mục?\nFile bị xóa hẳn, không vào Thùng rác.\n\nBấm Cancel để giữ lại file.`);
                          void act(() => deleteProject(r, alsoFile));
                        }}
                      >
                        Xóa
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {bad.length > 0 && (
          <div className="pm-clash-warn">
            {bad.map((b) => (
              <div key={b.fileName}>
                ⚠ {b.fileName}: {b.reason}
              </div>
            ))}
          </div>
        )}

        <div className="modal-actions">
          {error && <span className="toolbar-error">{error}</span>}
          {note && <span className="modal-status">{note}</span>}
          <span style={{ flex: 1 }} />
          <button onClick={onClose}>Đóng</button>
        </div>
      </div>
    </div>
  );
}
