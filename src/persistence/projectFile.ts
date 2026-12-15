import type { Project } from '../types';

export function saveProjectToFile(project: Project): void {
  const blob = new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${project.name || 'du-an'}.json`;
  a.click();
  URL.revokeObjectURL(url);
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
