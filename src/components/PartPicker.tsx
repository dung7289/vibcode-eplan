import { useMemo } from 'react';
import { useStore } from '../store';
import { builtinParts, findPart, useGlobalParts } from '../partLibrary';

/** "Mã vật tư hãng" field: give the selected device a part of the project / global library. */
export function PartPicker({ value, onChange }: { value: string | undefined; onChange: (key: string | undefined) => void }) {
  const project = useStore((s) => s.project);
  const globalParts = useGlobalParts((s) => s.parts);
  const options = useMemo(() => {
    const own = project.partLibrary ?? [];
    const keys = new Set(own.map((p) => p.key));
    const global = globalParts.filter((p) => !keys.has(p.key));
    for (const p of global) keys.add(p.key);
    return { own, global, builtin: builtinParts().filter((p) => !keys.has(p.key)) };
  }, [project.partLibrary, globalParts]);
  const part = findPart(project, value);

  return (
    <div className="field">
      <label>Mã vật tư hãng</label>
      <select value={value ?? ''} onChange={(e) => onChange(e.target.value || undefined)}>
        <option value="">— Chưa gán —</option>
        {value && !part && <option value={value}>{value} (không có trong thư viện)</option>}
        {options.own.length > 0 && (
          <optgroup label="Thư viện dự án">
            {options.own.map((p) => (
              <option key={p.key} value={p.key}>
                {p.manufacturer} {p.orderNr} · {p.description}
              </option>
            ))}
          </optgroup>
        )}
        {options.global.length > 0 && (
          <optgroup label="Thư viện chung">
            {options.global.map((p) => (
              <option key={p.key} value={p.key}>
                {p.manufacturer} {p.orderNr} · {p.description}
              </option>
            ))}
          </optgroup>
        )}
        <optgroup label="Có sẵn: Siemens S7-1200">
          {options.builtin.map((p) => (
            <option key={p.key} value={p.key}>
              {p.manufacturer} {p.orderNr} · {p.description}
            </option>
          ))}
        </optgroup>
      </select>
      {part && (
        <div className="part-dim">
          {part.manufacturer} · {part.orderNr}
          {part.widthMm ? ` · ${part.widthMm}×${part.heightMm ?? '?'}×${part.depthMm ?? '?'} mm` : ''}
        </div>
      )}
    </div>
  );
}
