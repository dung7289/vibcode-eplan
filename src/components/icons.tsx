import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';

/** Line icons (24×24, drawn with currentColor) for the canvas tool bars. */
const PATHS: Record<string, ReactNode> = {
  copy: (
    <>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" />
    </>
  ),
  paste: (
    <>
      <rect x="8" y="2" width="8" height="4" rx="1" />
      <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
      <path d="M9 12h6M9 16h4" />
    </>
  ),
  duplicate: (
    <>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" />
      <path d="M14.5 12v5M12 14.5h5" />
    </>
  ),
  copyPanel: (
    <>
      <rect x="8" y="2" width="12" height="16" rx="1" />
      <path d="M4 6v15a1 1 0 0 0 1 1h11" />
      <path d="M11 7h6M11 11h6M11 15h6" />
    </>
  ),
  copyPage: (
    <>
      <path d="M9 2h6l5 5v11a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1z" />
      <path d="M15 2v5h5" />
      <path d="M4 6v15a1 1 0 0 0 1 1h11" />
    </>
  ),
  fit: (
    <>
      <path d="M3 8V4a1 1 0 0 1 1-1h4M16 3h4a1 1 0 0 1 1 1v4M21 16v4a1 1 0 0 1-1 1h-4M8 21H4a1 1 0 0 1-1-1v-4" />
      <rect x="8" y="8" width="8" height="8" rx="1" />
    </>
  ),
  zap: <path d="M13 2 4 14h7l-1 8 9-12h-7z" />,
  rails: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="1" />
      <path d="M3 8h18M3 16h18M7 8v8" />
      <path d="M10 12h8" strokeDasharray="2 1.5" />
    </>
  ),
  ruler: (
    <>
      <path d="M3 17 17 3l4 4L7 21z" />
      <path d="m7 13 2 2M10 10l2 2M13 7l2 2" />
    </>
  ),
  measure: (
    <>
      <path d="M4 7v10M20 7v10M4 12h16" />
      <path d="M7.5 9.5 4 12l3.5 2.5M16.5 9.5 20 12l-3.5 2.5" />
    </>
  ),
  scissors: (
    <>
      <circle cx="6" cy="6" r="3" />
      <circle cx="6" cy="18" r="3" />
      <path d="M20 4 8.1 15.9M14.5 14.5 20 20M8.1 8.1 12 12" />
    </>
  ),
  eraser: (
    <>
      <path d="m7 21-4.3-4.3a1 1 0 0 1 0-1.4l10-10a1 1 0 0 1 1.4 0l5.6 5.6a1 1 0 0 1 0 1.4L11 21" />
      <path d="M22 21H7M5 11l9 9" />
    </>
  ),
  toTop: <path d="M5 3h14M12 21V8M6 14l6-6 6 6" />,
  up: <path d="M12 19V5M5 12l7-7 7 7" />,
  down: <path d="M12 5v14M19 12l-7 7-7-7" />,
  toBottom: <path d="M5 21h14M12 3v13M18 10l-6 6-6-6" />,
  saveMacro: (
    <>
      <path d="M19 21l-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
      <path d="M12 7v6M9 10h6" />
    </>
  ),
  importFile: (
    <>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <path d="M14 2v6h6M12 18v-6M9 15l3 3 3-3" />
    </>
  ),
  link: (
    <>
      <path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7" />
      <path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" />
    </>
  ),
  terminals: (
    <>
      <rect x="4.5" y="8" width="4" height="8" rx="0.5" />
      <rect x="10" y="8" width="4" height="8" rx="0.5" />
      <rect x="15.5" y="8" width="4" height="8" rx="0.5" />
      <path d="M6.5 3v5M12 3v5M17.5 3v5M6.5 16v5M12 16v5M17.5 16v5" />
    </>
  ),
  eye: (
    <>
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  layers: (
    <>
      <path d="m12 2 10 5-10 5L2 7z" />
      <path d="m2 17 10 5 10-5M2 12l10 5 10-5" />
    </>
  ),
};

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {PATHS[name]}
    </svg>
  );
}

type IconButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'title'> & {
  icon: IconName;
  /** Short name, shown in bold in the tooltip (and read by screen readers). */
  label: string;
  /** Longer explanation under the name. */
  tip?: string;
  /** Small number on the corner (e.g. how many dimensions would be cleared). */
  badge?: number;
};

/** Square icon button; its name and explanation show in a tooltip on hover. */
export function IconButton({ icon, label, tip, badge, className, ...rest }: IconButtonProps) {
  return (
    <button {...rest} type="button" className={`icon-btn ${className ?? ''}`} aria-label={label} data-tip={label} data-tip-desc={tip}>
      <Icon name={icon} />
      {badge != null && <span className="icon-btn-badge">{badge}</span>}
    </button>
  );
}

/**
 * One tooltip for the whole app: any element with data-tip shows it after a short
 * hover, placed below (or above when there is no room) and kept inside the window.
 */
export function TooltipLayer() {
  const [tip, setTip] = useState<{ label: string; desc?: string; x: number; y: number; above: boolean } | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [shift, setShift] = useState(0);

  useEffect(() => {
    let timer = 0;
    let current: Element | null = null;
    const hide = () => {
      window.clearTimeout(timer);
      current = null;
      setTip(null);
    };
    const over = (e: PointerEvent) => {
      const el = (e.target as Element | null)?.closest?.('[data-tip]') ?? null;
      if (el === current) return;
      hide();
      if (!el) return;
      current = el;
      timer = window.setTimeout(() => {
        if (current !== el || !el.isConnected) return;
        const r = el.getBoundingClientRect();
        const above = r.bottom + 90 > window.innerHeight;
        setShift(0);
        setTip({
          label: el.getAttribute('data-tip') ?? '',
          desc: el.getAttribute('data-tip-desc') ?? undefined,
          x: r.left + r.width / 2,
          y: above ? r.top - 6 : r.bottom + 6,
          above,
        });
      }, 300);
    };
    document.addEventListener('pointerover', over);
    document.addEventListener('pointerdown', hide, true);
    document.addEventListener('keydown', hide, true);
    window.addEventListener('blur', hide);
    window.addEventListener('scroll', hide, true);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('pointerover', over);
      document.removeEventListener('pointerdown', hide, true);
      document.removeEventListener('keydown', hide, true);
      window.removeEventListener('blur', hide);
      window.removeEventListener('scroll', hide, true);
    };
  }, []);

  // keep the box inside the window once its width is known
  useEffect(() => {
    const el = boxRef.current;
    if (!tip || !el) return;
    const r = el.getBoundingClientRect();
    const pad = 6;
    const s = r.left < pad ? pad - r.left : r.right > window.innerWidth - pad ? window.innerWidth - pad - r.right : 0;
    if (Math.abs(s) > 0.5) setShift((v) => v + s);
  }, [tip]);

  if (!tip) return null;
  return (
    <div
      ref={boxRef}
      className="app-tooltip"
      role="tooltip"
      style={{ left: tip.x + shift, top: tip.y, transform: `translate(-50%, ${tip.above ? '-100%' : '0'})` }}
    >
      <div className="app-tooltip-label">{tip.label}</div>
      {tip.desc && <div className="app-tooltip-desc">{tip.desc}</div>}
    </div>
  );
}
