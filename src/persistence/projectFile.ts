import type { Project } from '../types';

export function saveProjectToFile(project: Project): void {
  downloadText(JSON.stringify(project, null, 2), `${project.name || 'du-an'}.json`, 'application/json');
}

/** Download `text` as file `name` (characters Windows does not allow become _). */
export function downloadText(text: string, name: string, type = 'text/plain'): void {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const dot = name.lastIndexOf('.');
  const base = (dot > 0 ? name.slice(0, dot) : name).replace(/[<>:"/\\|?*]+/g, '_').trim() || 'file';
  a.download = base + (dot > 0 ? name.slice(dot) : '');
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revoked later: some browsers (Firefox) still read the link after click() returns.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function isValidProject(value: unknown): value is Project {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return Array.isArray(v.schematicSheets) && Array.isArray(v.panelSheets) && typeof v.name === 'string';
}

export function loadProjectFromFile(file: File): Promise<Project> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!isValidProject(parsed)) {
          reject(new Error('File không đúng định dạng dự án.'));
          return;
        }
        resolve(parsed);
      } catch {
        reject(new Error('Không thể đọc file JSON.'));
      }
    };
    reader.onerror = () => reject(new Error('Không thể đọc file.'));
    reader.readAsText(file);
  });
}
