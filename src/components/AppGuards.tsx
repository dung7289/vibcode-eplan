import { Component, useState, type ErrorInfo, type ReactNode } from 'react';
import { useStore } from '../store';
import { undo, useHistory } from '../history';
import { exportBackup, newProject, resolveConflict, takeBackProject, useSaveStatus } from '../persistence/projectSync';

interface BoundaryState {
  error: Error | null;
  stack: string;
}

/**
 * A drawing error must not leave a blank page: the project is still in memory (and saved), so
 * offer to download it, undo the last change, or start an empty project.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, BoundaryState> {
  state: BoundaryState = { error: null, stack: '' };

  static getDerivedStateFromError(error: Error): Partial<BoundaryState> {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Lỗi hiển thị:', error, info.componentStack);
    this.setState({ stack: info.componentStack ?? '' });
  }

  private retry = () => this.setState({ error: null, stack: '' });

  render() {
    const { error, stack } = this.state;
    if (!error) return this.props.children;
    const canUndo = useHistory.getState().past.length > 0;
    return (
      <div className="crash-screen">
        <div className="crash-box">
          <h2>Phần mềm gặp lỗi khi hiển thị</h2>
          <p>
            Dự án của bạn <b>chưa mất</b>: nó vẫn nằm trong bộ nhớ và đã được tự lưu. Nên tải một bản sao lưu <code>.json</code>{' '}
            trước, rồi thử các cách bên dưới.
          </p>
          <div className="crash-actions">
            <button className="primary" onClick={() => exportBackup(useStore.getState().project)}>
              Tải bản sao lưu JSON
            </button>
            <button
              disabled={!canUndo}
              title="Bỏ thao tác vừa làm (thường là nguyên nhân gây lỗi) rồi hiển thị lại"
              onClick={() => {
                undo();
                this.retry();
              }}
            >
              Hoàn tác thao tác vừa rồi
            </button>
            <button onClick={this.retry}>Thử hiển thị lại</button>
            <button
              title="Dự án hiện tại vẫn giữ trong danh sách Dự án"
              onClick={() => {
                void newProject().then(this.retry);
              }}
            >
              Mở dự án trống
            </button>
            <button onClick={() => location.reload()}>Tải lại trang</button>
          </div>
          <details>
            <summary>Chi tiết lỗi (gửi cho người phát triển)</summary>
            <pre>
              {error.name}: {error.message}
              {'\n'}
              {error.stack}
              {stack}
            </pre>
          </details>
        </div>
      </div>
    );
  }
}

/**
 * The same project opened in another tab: this tab stops saving (two tabs saving in turn would
 * overwrite each other's work) until the user takes it back here.
 */
export function TabTakenOverlay() {
  const takenOver = useSaveStatus((s) => s.takenOver);
  const name = useStore((s) => s.project.name);
  if (!takenOver) return null;
  return (
    <div className="modal-backdrop tab-taken">
      <div className="modal">
        <h3>Dự án đang được mở ở tab khác</h3>
        <p>
          Dự án <b>{name}</b> vừa được mở ở một tab (hoặc cửa sổ) khác. Tab này đã <b>ngừng lưu</b> để hai nơi không ghi đè lên
          nhau; các thay đổi trước đó đã được lưu.
        </p>
        <p>Bạn có thể đóng tab này, hoặc tiếp tục làm việc ở đây (tab kia sẽ ngừng lưu).</p>
        <div className="modal-actions">
          <button className="primary" onClick={() => void takeBackProject()}>
            Làm việc ở tab này (tải bản mới nhất)
          </button>
        </div>
      </div>
    </div>
  );
}

const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? 'không rõ'
    : d.toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
};

/**
 * The project was changed here and, in the shared folder, by another computer. Nothing is
 * written to the folder until the user says which version goes on; the other one is kept as a
 * separate project.
 */
export function FolderConflictDialog() {
  const conflict = useSaveStatus((s) => s.conflict);
  const name = useStore((s) => s.project.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!conflict) return null;

  async function choose(keep: 'folder' | 'local') {
    setBusy(true);
    setError('');
    try {
      await resolveConflict(keep);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop tab-taken">
      <div className="modal">
        <h3>Dự án đã được sửa ở máy khác</h3>
        <p>
          File <b>{conflict.fileName}</b> trong thư mục chung vừa được máy khác lưu, trong khi <b>{name}</b> ở máy này cũng có thay
          đổi. Phần mềm <b>chưa ghi đè</b> lên file đó.
        </p>
        <ul>
          <li>
            Bản trong thư mục: lưu lúc <b>{when(conflict.folderAt)}</b>
          </li>
          <li>
            Bản đang mở ở máy này: lưu lúc <b>{when(conflict.localAt)}</b>
          </li>
        </ul>
        <p>Chọn bản để làm việc tiếp. Bản còn lại được giữ thành một dự án riêng trong danh sách Dự án, không bản nào bị mất.</p>
        {error && <p className="toolbar-error">⚠ {error}</p>}
        <div className="modal-actions">
          <button disabled={busy} onClick={() => void choose('local')}>
            Dùng bản đang mở
          </button>
          <button className="primary" disabled={busy} onClick={() => void choose('folder')}>
            Dùng bản trong thư mục
          </button>
        </div>
      </div>
    </div>
  );
}
