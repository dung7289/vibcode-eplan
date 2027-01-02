import type { ReactNode } from 'react';
import { Circle, Ellipse, Group, Line, Rect } from 'react-konva';
import { UprightText } from './SymbolShapeRenderer';
import { partFront } from '../data/partFronts';
import { PartFront } from './PartFront';
import { plcModuleLabel } from '../data/deviceLibrary';
import type { DeviceDef, DeviceInstance } from '../types';

/**
 * "Realistic" look of panel layout devices (view style Thực tế): vector drawings with shaded
 * bodies, screw terminals, levers, windows and labels, sized from the device's real footprint
 * so the layout stays to scale. A kind without a drawing here keeps its technical look.
 */

interface P {
  def: DeviceDef;
  device: DeviceInstance;
  /** Size in px. */
  w: number;
  h: number;
  /** px per mm. */
  k: number;
  /** Device rotation, for upright texts. */
  turn: number;
}

// ---- small helpers ------------------------------------------------------------------------

type Stops = (number | string)[];
/**
 * Linear gradient fill props from (x0,y0) to (x1,y1), the edges of the rect it fills in device
 * coordinates. Konva measures gradients from the shape's own origin, hence the shift to 0.
 */
const lin = (x0: number, y0: number, x1: number, y1: number, stops: Stops) => ({
  fillLinearGradientStartPoint: { x: 0, y: 0 },
  fillLinearGradientEndPoint: { x: x1 - x0, y: y1 - y0 },
  fillLinearGradientColorStops: stops,
});
/** Radial gradient centred on (x,y) of the shape's own coordinates, lit from the top left. */
const rad = (r: number, stops: Stops, lit = 0.35) => ({
  fillRadialGradientStartPoint: { x: -r * lit, y: -r * lit },
  fillRadialGradientStartRadius: 0,
  fillRadialGradientEndPoint: { x: 0, y: 0 },
  fillRadialGradientEndRadius: r,
  fillRadialGradientColorStops: stops,
});

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const textOf = (d: DeviceInstance) => `${d.name ?? ''} ${d.spec ?? ''}`;

/** Number of poles written in the name/spec ("MCB 3P 16A" → 3). */
function polesOf(d: DeviceInstance, fallback: number): number {
  const m = /\b([1-4])\s*P\b/i.exec(textOf(d));
  return m ? Number(m[1]) : fallback;
}

/** Current rating ("16A", "C16") for the front label. */
function ratingOf(d: DeviceInstance): string {
  const t = textOf(d);
  const curve = /\b([BCDK])\s?(\d{1,3})\b/.exec(t);
  if (curve) return `${curve[1]}${curve[2]}`;
  const amps = /(\d+(?:[.,]\d+)?(?:\s*-\s*\d+(?:[.,]\d+)?)?)\s*A\b/i.exec(t);
  return amps ? `${amps[1]}A` : '';
}

/** Colour named in the spec of a lamp / button (đỏ, xanh, vàng…), else the given one. */
function namedColor(d: DeviceInstance, fallback: string): string {
  const t = textOf(d).toLowerCase();
  if (/xanh\s*(dương|lam|nước)|blue/.test(t)) return '#2563eb';
  if (/đỏ|dừng|sự cố|lỗi|\b(red|stop|trip|off)\b/.test(t)) return '#dc2626';
  if (/xanh|chạy|\b(green|run|on)\b/.test(t)) return '#16a34a';
  if (/vàng|\b(yellow|amber)\b/.test(t)) return '#facc15';
  if (/\b(cam|orange)\b/.test(t)) return '#f97316';
  if (/trắng|white/.test(t)) return '#f1f5f9';
  if (/đen|black/.test(t)) return '#1f2937';
  return fallback;
}

/** Darker / lighter version of #rrggbb. */
function shade(hex: string, amount: number): string {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return hex;
  const ch = (i: number) => {
    const v = parseInt(hex.slice(i, i + 2), 16);
    const out = amount < 0 ? v * (1 + amount) : v + (255 - v) * amount;
    return Math.round(clamp(out, 0, 255)).toString(16).padStart(2, '0');
  };
  return `#${ch(1)}${ch(3)}${ch(5)}`;
}

function Txt({ p, x, y, width, text, size, color = '#1f2430', bold, align = 'center' }: { p: P; x: number; y: number; width: number; text: string; size: number; color?: string; bold?: boolean; align?: 'left' | 'center' | 'right' }) {
  if (!text || size < 0.6) return null;
  return (
    <UprightText
      turn={p.turn}
      x={x}
      y={y}
      width={width}
      align={align}
      text={text}
      fontSize={size}
      fontStyle={bold ? 'bold' : 'normal'}
      fill={color}
      wrap="none"
      ellipsis
      listening={false}
    />
  );
}

/** Cross-head screw seen from the front. */
function Screw({ x, y, r }: { x: number; y: number; r: number }) {
  const s = r * 0.62;
  return (
    <>
      <Circle x={x} y={y} radius={r} {...rad(r, [0, '#ffffff', 0.55, '#c3c8cf', 1, '#7c838d'])} stroke="#5b616b" strokeWidth={r * 0.14} />
      <Line points={[x - s, y, x + s, y]} stroke="#4b5058" strokeWidth={r * 0.26} lineCap="round" />
      <Line points={[x, y - s, x, y + s]} stroke="#4b5058" strokeWidth={r * 0.26} lineCap="round" />
    </>
  );
}

/** Recessed screw terminal (wire opening + screw). */
function Terminal({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  const r = Math.min(w, h) * 0.34;
  return (
    <>
      <Rect x={x} y={y} width={w} height={h} cornerRadius={Math.min(w, h) * 0.15} {...lin(0, y, 0, y + h, [0, '#15181d', 1, '#3a3f47'])} />
      <Screw x={x + w / 2} y={y + h / 2} r={r} />
    </>
  );
}

/** Row of n terminals spread over [x0, x0+span]. */
function TerminalRow({ n, x0, span, y, h, cell = 0.7 }: { n: number; x0: number; span: number; y: number; h: number; cell?: number }) {
  const pitch = span / n;
  const tw = pitch * cell;
  return (
    <>
      {Array.from({ length: n }, (_, i) => (
        <Terminal key={i} x={x0 + i * pitch + (pitch - tw) / 2} y={y} w={tw} h={h} />
      ))}
    </>
  );
}

/** One small label centred over each of n terminals (same spread as TerminalRow). */
function RowLabels({ p, labels, x0, span, y, size, color = '#4b5563' }: { p: P; labels: string[]; x0: number; span: number; y: number; size: number; color?: string }) {
  const pitch = span / labels.length;
  return (
    <>
      {labels.map((t, i) => (
        <Txt key={i} p={p} x={x0 + i * pitch} y={y} width={pitch} text={t} size={size} color={color} />
      ))}
    </>
  );
}

/** Moulded housing: drop shadow, side-lit body, thin outline. */
function Shell({ w, h, k, light = '#f7f8fa', dark = '#cdd2d9', r = 0.06, stroke = '#7d848e' }: { w: number; h: number; k: number; light?: string; dark?: string; r?: number; stroke?: string }) {
  const cr = Math.min(w, h) * r;
  return (
    <>
      <Rect x={0.8 * k} y={1.2 * k} width={w} height={h} cornerRadius={cr} fill="rgba(0,0,0,0.22)" listening={false} />
      <Rect width={w} height={h} cornerRadius={cr} {...lin(0, 0, w, 0, [0, dark, 0.12, light, 0.75, light, 1, dark])} stroke={stroke} strokeWidth={0.35 * k} />
    </>
  );
}

/** Chrome bezel ring of a 22 mm door device. */
function Bezel({ cx, cy, r }: { cx: number; cy: number; r: number }) {
  return (
    <>
      <Circle x={cx + r * 0.06} y={cy + r * 0.08} radius={r} fill="rgba(0,0,0,0.25)" listening={false} />
      <Circle x={cx} y={cy} radius={r} {...rad(r, [0, '#ffffff', 0.6, '#b9bfc7', 0.85, '#8d949e', 1, '#5f6670'], 0.5)} stroke="#4b5058" strokeWidth={r * 0.04} />
    </>
  );
}

// ---- DIN modular devices ------------------------------------------------------------------

function Mcb(p: P) {
  const { w, h, k } = p;
  const n = clamp(polesOf(p.device, Math.round(w / (18 * k)) || 1), 1, 4);
  const pw = w / n;
  const rating = ratingOf(p.device);
  return (
    <>
      <Shell w={w} h={h} k={k} r={0.03} />
      {/* raised front (the part through the cover) */}
      <Rect x={0} y={h * 0.27} width={w} height={h * 0.46} {...lin(0, h * 0.27, 0, h * 0.73, [0, '#ffffff', 1, '#e4e7eb'])} stroke="#a3a9b2" strokeWidth={0.25 * k} />
      {Array.from({ length: n }, (_, i) => {
        const x = i * pw;
        return (
          <Group key={i}>
            {i > 0 && <Line points={[x, 0, x, h]} stroke="#9aa1ab" strokeWidth={0.3 * k} />}
            <Terminal x={x + pw * 0.2} y={h * 0.03} w={pw * 0.6} h={h * 0.12} />
            <Terminal x={x + pw * 0.2} y={h * 0.85} w={pw * 0.6} h={h * 0.12} />
            {/* lever in ON position */}
            <Rect x={x + pw * 0.3} y={h * 0.31} width={pw * 0.4} height={h * 0.2} cornerRadius={pw * 0.06} fill="#1c1f24" />
            <Rect x={x + pw * 0.32} y={h * 0.32} width={pw * 0.36} height={h * 0.11} cornerRadius={pw * 0.05} {...lin(0, h * 0.32, 0, h * 0.43, [0, '#5c626b', 1, '#2b2f36'])} />
            {/* contact indicator window: red = closed */}
            <Rect x={x + pw * 0.38} y={h * 0.54} width={pw * 0.24} height={h * 0.04} fill="#dc2626" stroke="#6b7280" strokeWidth={0.15 * k} />
            <Txt p={p} x={x} y={h * 0.6} width={pw} text={rating} size={Math.min(pw * 0.3, h * 0.065)} bold />
            <Txt p={p} x={x} y={h * 0.2} width={pw} text={String(2 * i + 1)} size={Math.min(pw * 0.22, h * 0.045)} color="#6b7280" />
            <Txt p={p} x={x} y={h * 0.76} width={pw} text={String(2 * i + 2)} size={Math.min(pw * 0.22, h * 0.045)} color="#6b7280" />
          </Group>
        );
      })}
      {n > 1 && <Rect x={pw * 0.45} y={h * 0.36} width={w - pw * 0.9} height={h * 0.02} fill="#111317" />}
    </>
  );
}

function FuseHolder(p: P) {
  const { w, h, k } = p;
  const n = clamp(polesOf(p.device, Math.round(w / (18 * k)) || 1), 1, 4);
  const pw = w / n;
  return (
    <>
      <Shell w={w} h={h} k={k} r={0.03} light="#eef0f3" dark="#c3c8cf" />
      {Array.from({ length: n }, (_, i) => {
        const x = i * pw;
        return (
          <Group key={i}>
            {i > 0 && <Line points={[x, 0, x, h]} stroke="#9aa1ab" strokeWidth={0.3 * k} />}
            <Terminal x={x + pw * 0.2} y={h * 0.03} w={pw * 0.6} h={h * 0.12} />
            <Terminal x={x + pw * 0.2} y={h * 0.85} w={pw * 0.6} h={h * 0.12} />
            {/* hinged fuse carrier */}
            <Rect x={x + pw * 0.12} y={h * 0.22} width={pw * 0.76} height={h * 0.56} cornerRadius={pw * 0.08} {...lin(x, 0, x + pw, 0, [0, '#9aa1ab', 0.3, '#e5e7eb', 1, '#9aa1ab'])} stroke="#6b7280" strokeWidth={0.25 * k} />
            <Rect x={x + pw * 0.3} y={h * 0.3} width={pw * 0.4} height={h * 0.08} cornerRadius={pw * 0.05} fill="#4b5563" />
            <Rect x={x + pw * 0.38} y={h * 0.48} width={pw * 0.24} height={h * 0.06} fill="#ef4444" opacity={0.8} />
          </Group>
        );
      })}
      <Txt p={p} x={0} y={h * 0.62} width={w} text={ratingOf(p.device)} size={Math.min(pw * 0.28, h * 0.06)} bold />
    </>
  );
}

function Surge(p: P) {
  const { w, h, k } = p;
  const n = clamp(polesOf(p.device, Math.round(w / (18 * k)) || 1), 1, 4);
  const pw = w / n;
  return (
    <>
      <Shell w={w} h={h} k={k} r={0.03} light="#f3f4f6" dark="#c3c8cf" />
      {Array.from({ length: n }, (_, i) => {
        const x = i * pw;
        return (
          <Group key={i}>
            {i > 0 && <Line points={[x, 0, x, h]} stroke="#9aa1ab" strokeWidth={0.3 * k} />}
            <Terminal x={x + pw * 0.2} y={h * 0.03} w={pw * 0.6} h={h * 0.11} />
            <Terminal x={x + pw * 0.2} y={h * 0.86} w={pw * 0.6} h={h * 0.11} />
            {/* plug-in cartridge with status window */}
            <Rect x={x + pw * 0.08} y={h * 0.2} width={pw * 0.84} height={h * 0.6} cornerRadius={pw * 0.06} {...lin(0, h * 0.2, 0, h * 0.8, [0, '#9ca3af', 1, '#6b7280'])} stroke="#4b5563" strokeWidth={0.25 * k} />
            <Rect x={x + pw * 0.3} y={h * 0.27} width={pw * 0.4} height={h * 0.07} fill="#22c55e" stroke="#14532d" strokeWidth={0.2 * k} />
            <Line points={[x + pw * 0.5, h * 0.42, x + pw * 0.38, h * 0.55, x + pw * 0.56, h * 0.55, x + pw * 0.44, h * 0.68]} stroke="#facc15" strokeWidth={0.6 * k} lineJoin="round" />
          </Group>
        );
      })}
    </>
  );
}

function Mccb(p: P) {
  const { w, h, k } = p;
  const n = clamp(polesOf(p.device, 3), 2, 4);
  const rating = ratingOf(p.device);
  const tz = h * 0.15;
  return (
    <>
      <Shell w={w} h={h} k={k} light="#f1f3f5" dark="#b9c0c9" r={0.05} />
      {/* terminal zones with phase barriers */}
      <Rect x={w * 0.04} y={h * 0.01} width={w * 0.92} height={tz} cornerRadius={w * 0.02} fill="#2b2f36" />
      <Rect x={w * 0.04} y={h * 0.99 - tz} width={w * 0.92} height={tz} cornerRadius={w * 0.02} fill="#2b2f36" />
      <TerminalRow n={n} x0={w * 0.06} span={w * 0.88} y={h * 0.025} h={tz * 0.8} cell={0.72} />
      <TerminalRow n={n} x0={w * 0.06} span={w * 0.88} y={h * 0.99 - tz + tz * 0.12} h={tz * 0.8} cell={0.72} />
      {/* raised centre */}
      <Rect x={w * 0.12} y={h * 0.21} width={w * 0.76} height={h * 0.58} cornerRadius={w * 0.04} {...lin(0, h * 0.21, 0, h * 0.79, [0, '#ffffff', 1, '#dfe3e8'])} stroke="#98a0aa" strokeWidth={0.3 * k} />
      <Txt p={p} x={w * 0.12} y={h * 0.235} width={w * 0.76} text="MCCB" size={h * 0.045} color="#4b5563" bold />
      {/* handle slot and toggle (ON) */}
      <Rect x={w * 0.38} y={h * 0.3} width={w * 0.24} height={h * 0.3} cornerRadius={w * 0.03} fill="#16181c" />
      <Rect x={w * 0.4} y={h * 0.31} width={w * 0.2} height={h * 0.14} cornerRadius={w * 0.03} {...lin(0, h * 0.31, 0, h * 0.45, [0, '#6b717a', 0.4, '#3a3f47', 1, '#1f2329'])} />
      <Txt p={p} x={w * 0.645} y={h * 0.32} width={w * 0.23} text="I ON" size={h * 0.03} color="#dc2626" bold align="left" />
      <Txt p={p} x={w * 0.645} y={h * 0.55} width={w * 0.23} text="O OFF" size={h * 0.03} color="#16a34a" bold align="left" />
      {/* push to trip */}
      <Circle x={w * 0.75} y={h * 0.68} radius={w * 0.045} {...rad(w * 0.045, [0, '#fca5a5', 1, '#b91c1c'])} stroke="#7f1d1d" strokeWidth={0.2 * k} />
      {/* rating plate */}
      <Rect x={w * 0.18} y={h * 0.64} width={w * 0.44} height={h * 0.09} fill="#ffffff" stroke="#9ca3af" strokeWidth={0.25 * k} />
      <Txt p={p} x={w * 0.18} y={h * 0.655} width={w * 0.44} text={rating || `${n}P`} size={h * 0.055} bold />
    </>
  );
}

function Contactor(p: P) {
  const { w, h, k } = p;
  const rating = ratingOf(p.device);
  return (
    <>
      <Shell w={w} h={h} k={k} light="#eef0f3" dark="#b8bec7" r={0.05} />
      <TerminalRow n={3} x0={w * 0.06} span={w * 0.88} y={h * 0.03} h={h * 0.12} />
      <TerminalRow n={3} x0={w * 0.06} span={w * 0.88} y={h * 0.85} h={h * 0.12} />
      <RowLabels p={p} labels={['1/L1', '3/L2', '5/L3']} x0={w * 0.06} span={w * 0.88} y={h * 0.16} size={Math.min(w * 0.08, h * 0.035)} />
      <RowLabels p={p} labels={['2/T1', '4/T2', '6/T3']} x0={w * 0.06} span={w * 0.88} y={h * 0.8} size={Math.min(w * 0.08, h * 0.035)} />
      {/* front: dark cover with aux contact slot and the moving contact carrier */}
      <Rect x={w * 0.1} y={h * 0.22} width={w * 0.8} height={h * 0.42} cornerRadius={w * 0.05} {...lin(0, h * 0.22, 0, h * 0.64, [0, '#69707b', 1, '#3f454e'])} stroke="#2b2f36" strokeWidth={0.3 * k} />
      <Rect x={w * 0.2} y={h * 0.27} width={w * 0.6} height={h * 0.08} cornerRadius={w * 0.02} fill="#2b2f36" />
      <Rect x={w * 0.4} y={h * 0.39} width={w * 0.2} height={h * 0.12} cornerRadius={w * 0.02} {...lin(0, h * 0.39, 0, h * 0.51, [0, '#ffffff', 1, '#cbd5e1'])} />
      <Txt p={p} x={w * 0.1} y={h * 0.555} width={w * 0.8} text={rating || 'MC'} size={Math.min(w * 0.13, h * 0.06)} color="#ffffff" bold />
      {/* coil terminals */}
      <Terminal x={w * 0.08} y={h * 0.67} w={w * 0.2} h={h * 0.1} />
      <Terminal x={w * 0.72} y={h * 0.67} w={w * 0.2} h={h * 0.1} />
      <Txt p={p} x={w * 0.3} y={h * 0.7} width={w * 0.2} text="A1" size={Math.min(w * 0.1, h * 0.04)} bold align="left" />
      <Txt p={p} x={w * 0.5} y={h * 0.7} width={w * 0.2} text="A2" size={Math.min(w * 0.1, h * 0.04)} bold align="right" />
    </>
  );
}

function ThermalRelay(p: P) {
  const { w, h, k } = p;
  const r = Math.min(w * 0.2, h * 0.11);
  return (
    <>
      {/* copper pins that plug into the contactor */}
      {[0.25, 0.5, 0.75].map((f) => (
        <Rect key={f} x={w * f - w * 0.04} y={-h * 0.02} width={w * 0.08} height={h * 0.1} {...lin(0, 0, w * 0.08, 0, [0, '#8a5a2b', 0.5, '#e0a96d', 1, '#8a5a2b'])} />
      ))}
      <Rect x={0.8 * k} y={h * 0.06 + 1.2 * k} width={w} height={h * 0.94} cornerRadius={w * 0.05} fill="rgba(0,0,0,0.22)" />
      <Rect y={h * 0.06} width={w} height={h * 0.94} cornerRadius={w * 0.05} {...lin(0, 0, w, 0, [0, '#b8bec7', 0.12, '#eef0f3', 0.75, '#eef0f3', 1, '#b8bec7'])} stroke="#7d848e" strokeWidth={0.35 * k} />
      {/* current setting dial */}
      <Circle x={w * 0.36} y={h * 0.4} radius={r} {...rad(r, [0, '#93c5fd', 0.7, '#2563eb', 1, '#1e3a8a'])} stroke="#1e3a8a" strokeWidth={0.25 * k} />
      <Line points={[w * 0.36, h * 0.4, w * 0.36 + r * 0.7, h * 0.4 - r * 0.7]} stroke="#ffffff" strokeWidth={r * 0.18} lineCap="round" />
      {/* reset (blue) and test (red) */}
      <Rect x={w * 0.62} y={h * 0.3} width={w * 0.22} height={w * 0.22} cornerRadius={w * 0.04} {...lin(0, h * 0.3, 0, h * 0.3 + w * 0.22, [0, '#60a5fa', 1, '#1d4ed8'])} />
      <Txt p={p} x={w * 0.62} y={h * 0.3 + w * 0.05} width={w * 0.22} text="R" size={w * 0.12} color="#ffffff" bold />
      <Circle x={w * 0.73} y={h * 0.53} radius={w * 0.06} fill="#dc2626" stroke="#7f1d1d" strokeWidth={0.2 * k} />
      <Txt p={p} x={0} y={h * 0.58} width={w} text={ratingOf(p.device)} size={Math.min(w * 0.12, h * 0.055)} bold />
      <TerminalRow n={3} x0={w * 0.04} span={w * 0.66} y={h * 0.84} h={h * 0.12} />
      <TerminalRow n={2} x0={w * 0.7} span={w * 0.28} y={h * 0.7} h={h * 0.08} cell={0.85} />
      <TerminalRow n={2} x0={w * 0.7} span={w * 0.28} y={h * 0.86} h={h * 0.08} cell={0.85} />
      <Txt p={p} x={w * 0.68} y={h * 0.79} width={w * 0.32} text="95  96" size={Math.min(w * 0.07, h * 0.03)} color="#4b5563" />
    </>
  );
}

/** Plug-in relay on its socket (MY / 61F style). */
function Relay(p: P) {
  const { w, h, k } = p;
  const n = w > 34 * k ? 4 : 3;
  const text = textOf(p.device);
  const volts = /(\d+\s*V(?:AC|DC)?)/i.exec(text)?.[1] ?? (p.def.type === 'level_relay' ? '61F' : '24VDC');
  return (
    <>
      <Shell w={w} h={h} k={k} light="#5b616b" dark="#30353c" r={0.06} stroke="#1f2329" />
      <TerminalRow n={n} x0={w * 0.04} span={w * 0.92} y={h * 0.03} h={h * 0.13} cell={0.8} />
      <TerminalRow n={n} x0={w * 0.04} span={w * 0.92} y={h * 0.84} h={h * 0.13} cell={0.8} />
      {/* clear relay cover with coil and contacts inside */}
      <Rect x={w * 0.1} y={h * 0.2} width={w * 0.8} height={h * 0.6} cornerRadius={w * 0.06} {...lin(0, 0, w, 0, [0, 'rgba(203,213,225,0.95)', 0.3, 'rgba(241,245,249,0.95)', 1, 'rgba(148,163,184,0.95)'])} stroke="#64748b" strokeWidth={0.3 * k} />
      <Rect x={w * 0.22} y={h * 0.44} width={w * 0.56} height={h * 0.2} cornerRadius={w * 0.04} {...lin(0, h * 0.44, 0, h * 0.64, [0, '#e0a96d', 0.5, '#b87333', 1, '#7c4a1e'])} />
      {[0.3, 0.43, 0.57, 0.7].slice(0, n).map((f) => (
        <Line key={f} points={[w * f, h * 0.25, w * f, h * 0.4]} stroke="#9ca3af" strokeWidth={0.5 * k} />
      ))}
      <Circle x={w * 0.76} y={h * 0.28} radius={Math.min(w, h) * 0.05} {...rad(Math.min(w, h) * 0.05, [0, '#fecaca', 1, '#dc2626'])} />
      <Txt p={p} x={w * 0.1} y={h * 0.67} width={w * 0.8} text={volts} size={Math.min(w * 0.12, h * 0.05)} color="#1f2937" bold />
    </>
  );
}

/** Monitoring relay (phase, level, timer…): narrow modular housing with LEDs and knobs. */
function MonitorRelay(p: P) {
  const { w, h, k } = p;
  return (
    <>
      <Shell w={w} h={h} k={k} light="#f3f4f6" dark="#b8bec7" r={0.04} />
      <TerminalRow n={2} x0={w * 0.05} span={w * 0.9} y={h * 0.02} h={h * 0.09} cell={0.8} />
      <TerminalRow n={2} x0={w * 0.05} span={w * 0.9} y={h * 0.12} h={h * 0.09} cell={0.8} />
      <TerminalRow n={2} x0={w * 0.05} span={w * 0.9} y={h * 0.79} h={h * 0.09} cell={0.8} />
      <TerminalRow n={2} x0={w * 0.05} span={w * 0.9} y={h * 0.89} h={h * 0.09} cell={0.8} />
      <Rect x={w * 0.08} y={h * 0.25} width={w * 0.84} height={h * 0.5} cornerRadius={w * 0.06} fill="#e5e7eb" stroke="#9ca3af" strokeWidth={0.25 * k} />
      <Circle x={w * 0.3} y={h * 0.31} radius={w * 0.07} fill="#22c55e" stroke="#14532d" strokeWidth={0.15 * k} />
      <Circle x={w * 0.7} y={h * 0.31} radius={w * 0.07} fill="#f59e0b" stroke="#78350f" strokeWidth={0.15 * k} />
      {[0.45, 0.6].map((f) => (
        <Group key={f}>
          <Circle x={w * 0.5} y={h * f} radius={w * 0.17} {...rad(w * 0.17, [0, '#d1d5db', 1, '#4b5563'])} stroke="#374151" strokeWidth={0.2 * k} />
          <Line points={[w * 0.5, h * f, w * 0.5 + w * 0.1, h * f - w * 0.1]} stroke="#111827" strokeWidth={w * 0.04} lineCap="round" />
        </Group>
      ))}
    </>
  );
}

function PowerSupply(p: P) {
  const { w, h, k } = p;
  const volts = /(\d+\s*V\s*DC|\d+\s*VDC|\d+\s*V)/i.exec(textOf(p.device))?.[1]?.replace(/\s+/g, '') ?? '24VDC';
  const vents = [];
  for (let y = h * 0.24; y < h * 0.48; y += 2.5 * k) vents.push(<Line key={y} points={[w * 0.08, y, w * 0.62, y]} stroke="#6b7280" strokeWidth={0.9 * k} lineCap="round" />);
  return (
    <>
      <Shell w={w} h={h} k={k} light="#e5e7eb" dark="#9ca3af" r={0.03} stroke="#6b7280" />
      <Rect x={w * 0.03} y={h * 0.02} width={w * 0.94} height={h * 0.15} fill="#2b2f36" cornerRadius={w * 0.01} />
      <TerminalRow n={5} x0={w * 0.04} span={w * 0.92} y={h * 0.035} h={h * 0.12} cell={0.78} />
      <Rect x={w * 0.03} y={h * 0.83} width={w * 0.94} height={h * 0.15} fill="#2b2f36" cornerRadius={w * 0.01} />
      <TerminalRow n={5} x0={w * 0.04} span={w * 0.92} y={h * 0.845} h={h * 0.12} cell={0.78} />
      {vents}
      {/* label plate, DC OK LED, adjust pot */}
      <Rect x={w * 0.06} y={h * 0.53} width={w * 0.6} height={h * 0.24} fill="#1e3a8a" cornerRadius={w * 0.02} />
      <Txt p={p} x={w * 0.06} y={h * 0.57} width={w * 0.6} text={volts} size={Math.min(w * 0.11, h * 0.08)} color="#ffffff" bold />
      <Txt p={p} x={w * 0.06} y={h * 0.67} width={w * 0.6} text="POWER SUPPLY" size={Math.min(w * 0.05, h * 0.04)} color="#bfdbfe" />
      <Circle x={w * 0.82} y={h * 0.3} radius={Math.min(w, h) * 0.035} {...rad(Math.min(w, h) * 0.035, [0, '#bbf7d0', 1, '#16a34a'])} />
      <Txt p={p} x={w * 0.68} y={h * 0.35} width={w * 0.28} text="DC OK" size={Math.min(w * 0.05, h * 0.035)} color="#374151" />
      <Circle x={w * 0.82} y={h * 0.6} radius={Math.min(w, h) * 0.05} fill="#d1d5db" stroke="#4b5563" strokeWidth={0.3 * k} />
      <Line points={[w * 0.82 - Math.min(w, h) * 0.03, h * 0.6, w * 0.82 + Math.min(w, h) * 0.03, h * 0.6]} stroke="#374151" strokeWidth={0.6 * k} />
      <RowLabels p={p} labels={['L', 'N', '⏚', '', '']} x0={w * 0.04} span={w * 0.92} y={h * 0.18} size={Math.min(w * 0.06, h * 0.045)} />
      <RowLabels p={p} labels={['+', '+', '−', '−', '⏚']} x0={w * 0.04} span={w * 0.92} y={h * 0.78} size={Math.min(w * 0.06, h * 0.045)} />
    </>
  );
}

function Drive(p: P) {
  const { w, h, k } = p;
  const soft = p.def.type === 'soft_starter';
  const vents = [];
  for (let x = w * 0.15; x < w * 0.86; x += 3 * k) vents.push(<Line key={x} points={[x, h * 0.03, x, h * 0.1]} stroke="#111317" strokeWidth={1.2 * k} lineCap="round" />);
  return (
    <>
      <Shell w={w} h={h} k={k} light="#4b5058" dark="#24282e" r={0.04} stroke="#111317" />
      {vents}
      <Rect x={w * 0.08} y={h * 0.14} width={w * 0.84} height={h * 0.5} cornerRadius={w * 0.04} {...lin(0, h * 0.14, 0, h * 0.64, [0, '#e5e7eb', 1, '#c4c9d0'])} stroke="#6b7280" strokeWidth={0.3 * k} />
      {/* keypad */}
      <Rect x={w * 0.22} y={h * 0.19} width={w * 0.56} height={h * 0.13} cornerRadius={w * 0.02} fill="#1f2937" />
      <Rect x={w * 0.25} y={h * 0.205} width={w * 0.5} height={h * 0.1} {...lin(0, h * 0.2, 0, h * 0.3, [0, '#86efac', 1, '#4ade80'])} />
      <Txt p={p} x={w * 0.25} y={h * 0.225} width={w * 0.5} text={soft ? 'RUN' : '50.0Hz'} size={Math.min(w * 0.09, h * 0.055)} color="#14532d" bold />
      <Circle x={w * 0.35} y={h * 0.4} radius={w * 0.06} fill="#16a34a" stroke="#14532d" strokeWidth={0.2 * k} />
      <Circle x={w * 0.65} y={h * 0.4} radius={w * 0.06} fill="#dc2626" stroke="#7f1d1d" strokeWidth={0.2 * k} />
      <Circle x={w * 0.5} y={h * 0.48} radius={w * 0.08} fill="#9ca3af" stroke="#4b5563" strokeWidth={0.2 * k} />
      <Txt p={p} x={w * 0.08} y={h * 0.56} width={w * 0.84} text={soft ? 'SOFT STARTER' : 'INVERTER'} size={Math.min(w * 0.06, h * 0.035)} color="#374151" bold />
      {/* terminal cover */}
      <Rect x={w * 0.08} y={h * 0.7} width={w * 0.84} height={h * 0.25} cornerRadius={w * 0.03} fill="#30353c" stroke="#111317" strokeWidth={0.3 * k} />
      <TerminalRow n={6} x0={w * 0.1} span={w * 0.8} y={h * 0.82} h={h * 0.08} cell={0.72} />
      <Txt p={p} x={w * 0.08} y={h * 0.72} width={w * 0.84} text={ratingOf(p.device) || (p.device.spec ?? '')} size={Math.min(w * 0.07, h * 0.04)} color="#e5e7eb" />
    </>
  );
}

function Plc(p: P) {
  const { w, h, k } = p;
  const label = plcModuleLabel(textOf(p.device));
  const cols = Math.max(4, Math.round(w / (6 * k)));
  return (
    <>
      <Shell w={w} h={h} k={k} light="#5b6270" dark="#2f343c" r={0.03} stroke="#1f2329" />
      {/* terminal covers top and bottom */}
      <Rect x={w * 0.02} y={h * 0.02} width={w * 0.96} height={h * 0.2} cornerRadius={w * 0.01} {...lin(0, 0, 0, h * 0.2, [0, '#3a3f47', 1, '#24282e'])} />
      <Rect x={w * 0.02} y={h * 0.78} width={w * 0.96} height={h * 0.2} cornerRadius={w * 0.01} {...lin(0, h * 0.78, 0, h, [0, '#3a3f47', 1, '#24282e'])} />
      <TerminalRow n={cols} x0={w * 0.03} span={w * 0.94} y={h * 0.05} h={h * 0.1} cell={0.7} />
      <TerminalRow n={cols} x0={w * 0.03} span={w * 0.94} y={h * 0.85} h={h * 0.1} cell={0.7} />
      {/* front: label and status LEDs */}
      <Rect x={w * 0.04} y={h * 0.27} width={w * 0.52} height={h * 0.46} cornerRadius={w * 0.02} {...lin(0, h * 0.27, 0, h * 0.73, [0, '#e5e7eb', 1, '#c4c9d0'])} />
      <Txt p={p} x={w * 0.04} y={h * 0.36} width={w * 0.52} text={label} size={Math.min(w * 0.12, h * 0.16)} color="#0f766e" bold />
      <Txt p={p} x={w * 0.04} y={h * 0.56} width={w * 0.52} text={p.device.tag} size={Math.min(w * 0.06, h * 0.08)} color="#374151" />
      {Array.from({ length: 8 }, (_, i) => (
        <Circle key={i} x={w * (0.64 + (i % 4) * 0.09)} y={h * (0.36 + Math.floor(i / 4) * 0.16)} radius={Math.min(w, h) * 0.025} fill={i === 3 ? '#f59e0b' : '#22c55e'} opacity={i % 3 === 2 ? 0.35 : 1} />
      ))}
      <Txt p={p} x={w * 0.6} y={h * 0.62} width={w * 0.38} text="RUN  STOP  ERR" size={Math.min(w * 0.035, h * 0.05)} color="#d1d5db" />
    </>
  );
}

/** Strip of feed-through terminals, ~5.2 mm each. */
function TerminalStrip(p: P) {
  const { w, h, k } = p;
  const along = w >= h;
  const len = along ? w : h;
  const depth = along ? h : w;
  const n = Math.max(1, Math.floor(len / (5.2 * k)));
  const pitch = len / n;
  const cells: ReactNode[] = [];
  for (let i = 0; i < n; i++) {
    const t = i * pitch;
    const cw = pitch * 0.92;
    const r = Math.min(cw, depth) * 0.3;
    const pos = (a: number, b: number) => (along ? { x: t + a, y: b } : { x: b, y: t + a });
    const body = along ? { x: t, y: 0, width: cw, height: h } : { x: 0, y: t, width: w, height: cw };
    const s1 = pos(cw / 2, depth * 0.14);
    const s2 = pos(cw / 2, depth * 0.86);
    const m = pos(0, depth * 0.4);
    cells.push(
      <Group key={i}>
        <Rect {...body} {...(along ? lin(t, 0, t + cw, 0, [0, '#9aa1ab', 0.4, '#d5d9df', 1, '#8a919b']) : lin(0, t, 0, t + cw, [0, '#9aa1ab', 0.4, '#d5d9df', 1, '#8a919b']))} stroke="#6b7280" strokeWidth={0.2 * k} />
        <Screw x={s1.x} y={s1.y} r={r} />
        <Screw x={s2.x} y={s2.y} r={r} />
        <Rect {...(along ? { x: m.x + cw * 0.1, y: m.y, width: cw * 0.8, height: depth * 0.2 } : { x: m.x, y: m.y + cw * 0.1, width: depth * 0.2, height: cw * 0.8 })} fill="#ffffff" />
        {along && <Txt p={p} x={t} y={depth * 0.44} width={cw} text={String(i + 1)} size={Math.min(cw * 0.6, depth * 0.11)} />}
      </Group>,
    );
  }
  return (
    <>
      <Rect x={0.6 * k} y={0.9 * k} width={w} height={h} fill="rgba(0,0,0,0.2)" />
      {cells}
    </>
  );
}

function Rail(p: P) {
  const { w, h, k } = p;
  const along = w >= h;
  const len = along ? w : h;
  const depth = along ? h : w;
  const slots: ReactNode[] = [];
  for (let t = 5 * k; t + 15 * k <= len - 2; t += 25 * k) {
    const sd = depth * 0.2;
    slots.push(
      along ? (
        <Rect key={t} x={t} y={h / 2 - sd / 2} width={15 * k} height={sd} fill="#4b5563" cornerRadius={sd / 2} />
      ) : (
        <Rect key={t} x={w / 2 - sd / 2} y={t} width={sd} height={15 * k} fill="#4b5563" cornerRadius={sd / 2} />
      ),
    );
  }
  const g = along
    ? lin(0, 0, 0, h, [0, '#8d949e', 0.12, '#eef0f3', 0.2, '#b7bcc4', 0.5, '#e2e5e9', 0.8, '#b7bcc4', 0.88, '#eef0f3', 1, '#8d949e'])
    : lin(0, 0, w, 0, [0, '#8d949e', 0.12, '#eef0f3', 0.2, '#b7bcc4', 0.5, '#e2e5e9', 0.8, '#b7bcc4', 0.88, '#eef0f3', 1, '#8d949e']);
  return (
    <>
      <Rect width={w} height={h} {...g} stroke="#6b7280" strokeWidth={0.3 * k} />
      {slots}
    </>
  );
}

function Duct(p: P) {
  const { w, h, k } = p;
  const along = w >= h;
  const len = along ? w : h;
  const depth = along ? h : w;
  const pitch = 12 * k;
  const finger = depth * 0.26;
  const gaps: ReactNode[] = [];
  for (let t = pitch; t < len - 2; t += pitch) {
    const gw = 4 * k;
    gaps.push(
      along ? (
        <Group key={t}>
          <Rect x={t - gw / 2} y={0} width={gw} height={finger} fill="#7d848e" />
          <Rect x={t - gw / 2} y={h - finger} width={gw} height={finger} fill="#7d848e" />
        </Group>
      ) : (
        <Group key={t}>
          <Rect x={0} y={t - gw / 2} width={finger} height={gw} fill="#7d848e" />
          <Rect x={w - finger} y={t - gw / 2} width={finger} height={gw} fill="#7d848e" />
        </Group>
      ),
    );
  }
  const g = along ? lin(0, 0, 0, h, [0, '#b6bcc4', 0.3, '#dfe3e8', 0.7, '#dfe3e8', 1, '#b6bcc4']) : lin(0, 0, w, 0, [0, '#b6bcc4', 0.3, '#dfe3e8', 0.7, '#dfe3e8', 1, '#b6bcc4']);
  return (
    <>
      <Rect width={w} height={h} {...g} stroke="#8d949e" strokeWidth={0.3 * k} />
      {/* cover in the middle */}
      {along ? (
        <Rect x={0} y={finger} width={w} height={h - 2 * finger} {...lin(0, finger, 0, h - finger, [0, '#e9ecef', 1, '#cfd4da'])} stroke="#9aa1ab" strokeWidth={0.25 * k} />
      ) : (
        <Rect x={finger} y={0} width={w - 2 * finger} height={h} {...lin(finger, 0, w - finger, 0, [0, '#e9ecef', 1, '#cfd4da'])} stroke="#9aa1ab" strokeWidth={0.25 * k} />
      )}
      {gaps}
    </>
  );
}

// ---- door devices -------------------------------------------------------------------------

function PushButton(p: P) {
  const { w, h } = p;
  const r = Math.min(w, h) / 2;
  const c = namedColor(p.device, p.def.color);
  return (
    <>
      <Bezel cx={w / 2} cy={h / 2} r={r} />
      <Circle x={w / 2} y={h / 2} radius={r * 0.72} {...rad(r * 0.72, [0, shade(c, 0.55), 0.6, c, 1, shade(c, -0.45)])} stroke={shade(c, -0.5)} strokeWidth={r * 0.04} />
      <Ellipse x={w / 2 - r * 0.2} y={h / 2 - r * 0.28} radiusX={r * 0.3} radiusY={r * 0.14} fill="rgba(255,255,255,0.45)" rotation={-20} listening={false} />
    </>
  );
}

function Lamp(p: P) {
  const { w, h } = p;
  const r = Math.min(w, h) / 2;
  const c = namedColor(p.device, p.def.color);
  return (
    <>
      <Bezel cx={w / 2} cy={h / 2} r={r} />
      <Circle x={w / 2} y={h / 2} radius={r * 0.74} {...rad(r * 0.74, [0, '#ffffff', 0.25, shade(c, 0.5), 0.75, c, 1, shade(c, -0.5)])} />
      {/* lens rings */}
      <Circle x={w / 2} y={h / 2} radius={r * 0.5} stroke="rgba(255,255,255,0.35)" strokeWidth={r * 0.05} />
      <Circle x={w / 2} y={h / 2} radius={r * 0.28} stroke="rgba(255,255,255,0.3)" strokeWidth={r * 0.05} />
    </>
  );
}

function Selector(p: P) {
  const { w, h } = p;
  const r = Math.min(w, h) / 2;
  return (
    <>
      <Bezel cx={w / 2} cy={h / 2} r={r} />
      <Circle x={w / 2} y={h / 2} radius={r * 0.72} {...rad(r * 0.72, [0, '#6b7280', 1, '#111827'])} />
      <Group x={w / 2} y={h / 2} rotation={-45}>
        <Rect x={-r * 0.2} y={-r * 0.68} width={r * 0.4} height={r * 1.36} cornerRadius={r * 0.12} {...lin(-r * 0.2, 0, r * 0.2, 0, [0, '#1f2937', 0.5, '#4b5563', 1, '#111827'])} />
        <Rect x={-r * 0.05} y={-r * 0.6} width={r * 0.1} height={r * 0.4} fill="#ffffff" />
      </Group>
    </>
  );
}

function EStop(p: P) {
  const { w, h, k } = p;
  const r = Math.min(w, h) / 2;
  return (
    <>
      <Circle x={w / 2 + 0.6 * k} y={h / 2 + 0.9 * k} radius={r} fill="rgba(0,0,0,0.25)" />
      <Circle x={w / 2} y={h / 2} radius={r} {...rad(r, [0, '#fef08a', 0.7, '#facc15', 1, '#ca8a04'])} stroke="#a16207" strokeWidth={0.3 * k} />
      <Txt p={p} x={0} y={h * 0.055} width={w} text="STOP" size={r * 0.2} color="#1f2937" bold />
      <Circle x={w / 2} y={h / 2} radius={r * 0.62} {...rad(r * 0.62, [0, '#fca5a5', 0.5, '#dc2626', 1, '#7f1d1d'])} stroke="#7f1d1d" strokeWidth={0.3 * k} />
      <Ellipse x={w / 2 - r * 0.18} y={h / 2 - r * 0.25} radiusX={r * 0.25} radiusY={r * 0.12} fill="rgba(255,255,255,0.4)" rotation={-20} />
    </>
  );
}

function Meter(p: P) {
  const { w, h, k } = p;
  const unit = /\b(kWh|Hz|h|V|A)\b/.exec(textOf(p.device))?.[1] ?? (/giờ/i.test(textOf(p.device)) ? 'h' : 'V');
  const cx = w * 0.5;
  const cy = h * 0.78;
  const R = Math.min(w, h) * 0.55;
  const ticks: ReactNode[] = [];
  for (let i = 0; i <= 10; i++) {
    const ang = (-135 + i * 9) * (Math.PI / 180);
    const r1 = R * (i % 5 === 0 ? 0.82 : 0.88);
    ticks.push(<Line key={i} points={[cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1, cx + Math.cos(ang) * R * 0.95, cy + Math.sin(ang) * R * 0.95]} stroke="#1f2937" strokeWidth={0.4 * k} />);
  }
  const needle = -75 * (Math.PI / 180);
  return (
    <>
      <Rect x={0.8 * k} y={1.2 * k} width={w} height={h} fill="rgba(0,0,0,0.25)" />
      <Rect width={w} height={h} {...lin(0, 0, w, h, [0, '#4b5058', 1, '#111317'])} cornerRadius={Math.min(w, h) * 0.04} />
      <Rect x={w * 0.07} y={h * 0.07} width={w * 0.86} height={h * 0.86} fill="#fbfbf7" />
      {ticks}
      <Line points={[cx, cy, cx + Math.cos(needle) * R * 0.85, cy + Math.sin(needle) * R * 0.85]} stroke="#dc2626" strokeWidth={0.6 * k} lineCap="round" />
      <Circle x={cx} y={cy} radius={R * 0.06} fill="#111827" />
      <Txt p={p} x={0} y={h * 0.55} width={w} text={unit} size={Math.min(w, h) * 0.14} bold />
    </>
  );
}

function PowerMeter(p: P) {
  const { w, h, k } = p;
  return (
    <>
      <Rect x={0.8 * k} y={1.2 * k} width={w} height={h} fill="rgba(0,0,0,0.25)" />
      <Rect width={w} height={h} {...lin(0, 0, w, h, [0, '#4b5058', 1, '#111317'])} cornerRadius={Math.min(w, h) * 0.04} />
      <Rect x={w * 0.12} y={h * 0.12} width={w * 0.76} height={h * 0.52} cornerRadius={w * 0.02} {...lin(0, h * 0.12, 0, h * 0.64, [0, '#bfe3c9', 1, '#8ccaa0'])} stroke="#111317" strokeWidth={0.4 * k} />
      {['230.1 V', '12.45 A', '50.00 Hz'].map((t, i) => (
        <Txt key={t} p={p} x={w * 0.14} y={h * (0.16 + i * 0.155)} width={w * 0.72} text={t} size={h * 0.1} color="#0f2e1a" bold align="right" />
      ))}
      {[0.2, 0.4, 0.6, 0.8].map((f) => (
        <Rect key={f} x={w * f - w * 0.06} y={h * 0.75} width={w * 0.12} height={h * 0.1} cornerRadius={w * 0.02} {...lin(0, h * 0.75, 0, h * 0.85, [0, '#9ca3af', 1, '#4b5563'])} />
      ))}
    </>
  );
}

function Hmi(p: P) {
  const { w, h, k } = p;
  return (
    <>
      <Rect x={0.8 * k} y={1.2 * k} width={w} height={h} fill="rgba(0,0,0,0.25)" />
      <Rect width={w} height={h} {...lin(0, 0, 0, h, [0, '#3f454e', 1, '#16181c'])} cornerRadius={Math.min(w, h) * 0.03} />
      <Rect x={w * 0.06} y={h * 0.08} width={w * 0.88} height={h * 0.78} {...lin(0, h * 0.08, w, h * 0.86, [0, '#1e3a8a', 1, '#0b1a3e'])} />
      <Rect x={w * 0.09} y={h * 0.12} width={w * 0.82} height={h * 0.08} fill="#2563eb" />
      <Txt p={p} x={w * 0.1} y={h * 0.135} width={w * 0.8} text="HMI" size={h * 0.05} color="#ffffff" bold align="left" />
      {[0, 1, 2].map((i) => (
        <Rect key={i} x={w * (0.1 + i * 0.28)} y={h * 0.3} width={w * 0.24} height={h * 0.22} cornerRadius={w * 0.01} fill="rgba(255,255,255,0.12)" stroke="rgba(255,255,255,0.35)" strokeWidth={0.3 * k} />
      ))}
      <Rect x={w * 0.1} y={h * 0.6} width={w * 0.36} height={h * 0.16} cornerRadius={w * 0.01} fill="#16a34a" />
      <Rect x={w * 0.54} y={h * 0.6} width={w * 0.36} height={h * 0.16} cornerRadius={w * 0.01} fill="#dc2626" />
      <Circle x={w * 0.9} y={h * 0.93} radius={Math.min(w, h) * 0.015} fill="#22c55e" />
    </>
  );
}

function Horn(p: P) {
  const { w, h, k } = p;
  const r = Math.min(w, h) / 2;
  return (
    <>
      <Circle x={w / 2 + 0.6 * k} y={h / 2 + 0.9 * k} radius={r} fill="rgba(0,0,0,0.25)" />
      <Circle x={w / 2} y={h / 2} radius={r} {...rad(r, [0, '#6b7280', 1, '#111317'])} />
      {[0.75, 0.55, 0.35].map((f) => (
        <Circle key={f} x={w / 2} y={h / 2} radius={r * f} stroke="#0b0c0e" strokeWidth={r * 0.08} />
      ))}
      <Circle x={w / 2} y={h / 2} radius={r * 0.14} fill="#9ca3af" />
    </>
  );
}

function Knob(p: P) {
  const { w, h } = p;
  const r = Math.min(w, h) / 2;
  return (
    <>
      <Bezel cx={w / 2} cy={h / 2} r={r} />
      <Circle x={w / 2} y={h / 2} radius={r * 0.7} {...rad(r * 0.7, [0, '#6b7280', 1, '#111827'])} />
      {Array.from({ length: 12 }, (_, i) => {
        const a = (i * 30 * Math.PI) / 180;
        return <Line key={i} points={[w / 2 + Math.cos(a) * r * 0.55, h / 2 + Math.sin(a) * r * 0.55, w / 2 + Math.cos(a) * r * 0.7, h / 2 + Math.sin(a) * r * 0.7]} stroke="#374151" strokeWidth={r * 0.06} />;
      })}
      <Line points={[w / 2, h / 2, w / 2 + r * 0.35, h / 2 - r * 0.35]} stroke="#ffffff" strokeWidth={r * 0.1} lineCap="round" />
    </>
  );
}

// ---- other parts --------------------------------------------------------------------------

function Fan(p: P) {
  const { w, h, k } = p;
  const r = Math.min(w, h) * 0.44;
  return (
    <>
      <Shell w={w} h={h} k={k} light="#d1d5db" dark="#9ca3af" r={0.06} />
      {[1, 0.78, 0.56, 0.34].map((f) => (
        <Circle key={f} x={w / 2} y={h / 2} radius={r * f} stroke="#4b5563" strokeWidth={1 * k} />
      ))}
      <Line points={[w / 2 - r, h / 2, w / 2 + r, h / 2]} stroke="#4b5563" strokeWidth={1 * k} />
      <Line points={[w / 2, h / 2 - r, w / 2, h / 2 + r]} stroke="#4b5563" strokeWidth={1 * k} />
      <Circle x={w / 2} y={h / 2} radius={r * 0.16} fill="#374151" />
      {[0, 1, 2, 3].map((i) => (
        <Circle key={i} x={i % 2 ? w * 0.92 : w * 0.08} y={i < 2 ? h * 0.08 : h * 0.92} radius={Math.min(w, h) * 0.025} fill="#4b5563" />
      ))}
    </>
  );
}

function CabinetLight(p: P) {
  const { w, h, k } = p;
  return (
    <>
      <Shell w={w} h={h} k={k} light="#f9fafb" dark="#cbd5e1" r={0.3} />
      <Rect x={w * 0.03} y={h * 0.2} width={w * 0.94} height={h * 0.6} cornerRadius={h * 0.25} {...lin(0, h * 0.2, 0, h * 0.8, [0, '#ffffff', 0.5, '#fefce8', 1, '#e5e7eb'])} stroke="#cbd5e1" strokeWidth={0.3 * k} />
      <Txt p={p} x={0} y={h * 0.32} width={w} text="LED" size={h * 0.36} color="#9ca3af" bold />
    </>
  );
}

function Socket(p: P) {
  const { w, h, k } = p;
  const r = Math.min(w, h) * 0.3;
  return (
    <>
      <Shell w={w} h={h} k={k} light="#f3f4f6" dark="#c3c8cf" r={0.03} />
      <Terminal x={w * 0.15} y={h * 0.03} w={w * 0.3} h={h * 0.11} />
      <Terminal x={w * 0.55} y={h * 0.03} w={w * 0.3} h={h * 0.11} />
      <Circle x={w / 2} y={h * 0.55} radius={r} {...rad(r, [0, '#ffffff', 1, '#d1d5db'])} stroke="#9ca3af" strokeWidth={0.3 * k} />
      <Circle x={w / 2 - r * 0.38} y={h * 0.55} radius={r * 0.12} fill="#1f2937" />
      <Circle x={w / 2 + r * 0.38} y={h * 0.55} radius={r * 0.12} fill="#1f2937" />
      <Rect x={w / 2 - r * 0.08} y={h * 0.55 - r * 0.85} width={r * 0.16} height={r * 0.25} fill="#9ca3af" />
    </>
  );
}

function DoorSwitch(p: P) {
  const { w, h, k } = p;
  return (
    <>
      <Shell w={w} h={h} k={k} light="#9ca3af" dark="#4b5563" r={0.08} stroke="#374151" />
      <Rect x={w * 0.3} y={-h * 0.06} width={w * 0.4} height={h * 0.2} cornerRadius={w * 0.06} {...lin(w * 0.3, 0, w * 0.7, 0, [0, '#9ca3af', 0.5, '#f3f4f6', 1, '#6b7280'])} />
      <Screw x={w / 2} y={h * 0.4} r={Math.min(w, h) * 0.1} />
      <Screw x={w / 2} y={h * 0.8} r={Math.min(w, h) * 0.1} />
    </>
  );
}

function CurrentTransformer(p: P) {
  const { w, h, k } = p;
  const r = Math.min(w, h) / 2;
  return (
    <>
      <Circle x={w / 2 + 0.6 * k} y={h / 2 + 0.9 * k} radius={r} fill="rgba(0,0,0,0.25)" />
      <Circle x={w / 2} y={h / 2} radius={r} {...rad(r, [0, '#4b5563', 1, '#111317'])} />
      <Circle x={w / 2} y={h / 2} radius={r * 0.48} fill="#f8fafc" stroke="#111317" strokeWidth={0.4 * k} />
      <Rect x={w * 0.36} y={h * 0.9} width={w * 0.28} height={h * 0.1} fill="#1f2329" />
      <Txt p={p} x={0} y={h * 0.13} width={w} text={/\d+\s*\/\s*\d+/.exec(textOf(p.device))?.[0] ?? 'CT'} size={r * 0.2} color="#e5e7eb" bold />
    </>
  );
}

function Transformer(p: P) {
  const { w, h, k } = p;
  return (
    <>
      <Rect x={0.8 * k} y={1.2 * k} width={w} height={h} fill="rgba(0,0,0,0.22)" />
      <Rect width={w} height={h} {...lin(0, 0, 0, h, [0, '#6b7280', 1, '#374151'])} stroke="#1f2329" strokeWidth={0.3 * k} />
      {[0.1, 0.55].map((f) => (
        <Rect key={f} x={w * f} y={h * 0.15} width={w * 0.35} height={h * 0.7} cornerRadius={w * 0.04} {...lin(w * f, 0, w * (f + 0.35), 0, [0, '#7c4a1e', 0.3, '#e0a96d', 0.6, '#b87333', 1, '#7c4a1e'])} />
      ))}
      <TerminalRow n={4} x0={w * 0.05} span={w * 0.9} y={h * 0.02} h={h * 0.1} cell={0.6} />
    </>
  );
}

const RENDERERS: Record<string, (p: P) => ReactNode> = {
  mcb: Mcb,
  mccb_small: Mccb,
  mccb_large: Mccb,
  fuse_holder: FuseHolder,
  surge_arrester: Surge,
  contactor_small: Contactor,
  contactor_large: Contactor,
  thermal_relay: ThermalRelay,
  relay: Relay,
  level_relay: Relay,
  phase_relay: MonitorRelay,
  power_supply: PowerSupply,
  vfd: Drive,
  soft_starter: Drive,
  plc: Plc,
  terminal_block: TerminalStrip,
  din_rail: Rail,
  duct: Duct,
  duct_v: Duct,
  push_button: PushButton,
  indicator_lamp: Lamp,
  selector_switch: Selector,
  emergency_stop: EStop,
  meter: Meter,
  power_meter: PowerMeter,
  hmi: Hmi,
  horn: Horn,
  potentiometer: Knob,
  cabinet_fan: Fan,
  cabinet_light: CabinetLight,
  socket_din: Socket,
  door_switch: DoorSwitch,
  current_transformer: CurrentTransformer,
  transformer: Transformer,
};

/** Realistic drawing of a device in its own (unrotated) frame, or `fallback` if there is none. */
export function RealisticBody({ def, device, w, h, k, selected, fallback }: { def: DeviceDef; device: DeviceInstance; w: number; h: number; k: number; selected: boolean; fallback: ReactNode }) {
  const front = partFront(device.part);
  const render = RENDERERS[def.type];
  if (!front && !render) return fallback;
  return (
    <>
      {/* The painted front takes no clicks itself: a clear surface over it does. */}
      {front && <Rect width={w} height={h} fill="transparent" />}
      {front ? <PartFront front={front} w={w} h={h} /> : render({ def, device, w, h, k, turn: device.rotation })}
      {selected && <Rect width={w} height={h} stroke="#2563eb" strokeWidth={2.5} dash={[6, 3]} listening={false} />}
    </>
  );
}
