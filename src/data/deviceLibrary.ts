import type { DeviceDef, DeviceInstance, DeviceShape } from '../types';

// Reusable detail fragments, in percent of the device's own width/height (0-100).
const terminalRow = (yPct: number, count: number): DeviceShape[] => {
  const shapes: DeviceShape[] = [];
  const gap = 70 / count;
  for (let i = 0; i < count; i++) {
    const x = 15 + i * gap;
    shapes.push({ kind: 'rect', xPct: x, yPct, wPct: gap * 0.55, hPct: 7, fill: '#2b2b2b' });
  }
  return shapes;
};

const toggleLever = (): DeviceShape[] => [
  { kind: 'rect', xPct: 38, yPct: 38, wPct: 24, hPct: 28, fill: '#1f1f1f', radiusPct: 30 },
  { kind: 'rect', xPct: 44, yPct: 20, wPct: 12, hPct: 22, fill: '#f2f2f2', radiusPct: 30 },
];

const MCCB_SHAPES: DeviceShape[] = [...terminalRow(4, 3), ...toggleLever(), ...terminalRow(89, 3)];
const MCB_SHAPES: DeviceShape[] = [...terminalRow(5, 1), ...toggleLever(), ...terminalRow(88, 1)];

const CONTACTOR_SHAPES: DeviceShape[] = [
  ...terminalRow(4, 3),
  { kind: 'rect', xPct: 10, yPct: 20, wPct: 80, hPct: 36, fill: 'rgba(0,0,0,0.18)', radiusPct: 10 },
  ...terminalRow(60, 3),
  { kind: 'rect', xPct: 25, yPct: 74, wPct: 50, hPct: 20, fill: '#1f1f1f', radiusPct: 15 },
  { kind: 'text', xPct: 30, yPct: 78, text: 'A1 A2', fontSizePct: 13 },
  { kind: 'circle', xPct: 30, yPct: 90, rPct: 4, fill: '#888' },
  { kind: 'circle', xPct: 70, yPct: 90, rPct: 4, fill: '#888' },
];

const THERMAL_RELAY_SHAPES: DeviceShape[] = [
  ...terminalRow(4, 3),
  { kind: 'circle', xPct: 50, yPct: 50, rPct: 22, fill: 'rgba(0,0,0,0.15)' },
  { kind: 'line', pointsPct: [50, 50, 68, 34], stroke: '#1f1f1f' },
  ...terminalRow(89, 3),
];

const PLC_SHAPES: DeviceShape[] = [
  { kind: 'line', pointsPct: [62, 0, 62, 100], stroke: '#00000055' },
  { kind: 'circle', xPct: 70, yPct: 12, rPct: 3, fill: '#4ade80' },
  { kind: 'circle', xPct: 78, yPct: 12, rPct: 3, fill: '#4ade80' },
  { kind: 'circle', xPct: 86, yPct: 12, rPct: 3, fill: '#f97316' },
  { kind: 'circle', xPct: 94, yPct: 12, rPct: 3, fill: '#4ade80' },
  { kind: 'rect', xPct: 10, yPct: 30, wPct: 40, hPct: 16, fill: 'rgba(0,0,0,0.15)' },
  { kind: 'text', xPct: 14, yPct: 32, text: 'CPU', fontSizePct: 12 },
  ...terminalRow(90, 6),
];

const RELAY_SHAPES: DeviceShape[] = [
  { kind: 'circle', xPct: 80, yPct: 18, rPct: 6, fill: '#f97316' },
  { kind: 'rect', xPct: 20, yPct: 15, wPct: 60, hPct: 45, fill: 'rgba(0,0,0,0.12)' },
  { kind: 'circle', xPct: 25, yPct: 85, rPct: 5, fill: '#2b2b2b' },
  { kind: 'circle', xPct: 42, yPct: 85, rPct: 5, fill: '#2b2b2b' },
  { kind: 'circle', xPct: 58, yPct: 85, rPct: 5, fill: '#2b2b2b' },
  { kind: 'circle', xPct: 75, yPct: 85, rPct: 5, fill: '#2b2b2b' },
];

const TERMINAL_BLOCK_SHAPES: DeviceShape[] = (() => {
  const shapes: DeviceShape[] = [];
  const count = 6;
  const gap = 100 / count;
  for (let i = 0; i < count; i++) {
    const x = i * gap;
    shapes.push({ kind: 'rect', xPct: x + 3, yPct: 10, wPct: gap - 6, hPct: 80, fill: 'rgba(0,0,0,0.12)' });
    shapes.push({ kind: 'circle', xPct: x + gap / 2, yPct: 50, rPct: 4, fill: '#2b2b2b' });
  }
  return shapes;
})();

const DIN_RAIL_SHAPES: DeviceShape[] = (() => {
  const shapes: DeviceShape[] = [{ kind: 'rect', xPct: 0, yPct: 20, wPct: 100, hPct: 60, fill: '#777' }];
  for (let x = 4; x < 100; x += 6) {
    shapes.push({ kind: 'line', pointsPct: [x, 20, x, 80], stroke: '#5a5a5a' });
  }
  return shapes;
})();

const POWER_SUPPLY_SHAPES: DeviceShape[] = [
  ...terminalRow(4, 3),
  { kind: 'circle', xPct: 85, yPct: 20, rPct: 4, fill: '#4ade80' },
  { kind: 'line', pointsPct: [15, 35, 15, 70], stroke: '#00000040' },
  { kind: 'line', pointsPct: [22, 35, 22, 70], stroke: '#00000040' },
  { kind: 'line', pointsPct: [29, 35, 29, 70], stroke: '#00000040' },
  { kind: 'line', pointsPct: [36, 35, 36, 70], stroke: '#00000040' },
  { kind: 'text', xPct: 48, yPct: 45, text: '24VDC', fontSizePct: 12 },
  ...terminalRow(89, 3),
];

const VFD_SHAPES: DeviceShape[] = [
  { kind: 'rect', xPct: 20, yPct: 8, wPct: 60, hPct: 18, fill: 'rgba(0,0,0,0.25)' },
  { kind: 'circle', xPct: 30, yPct: 36, rPct: 4, fill: '#2b2b2b' },
  { kind: 'circle', xPct: 50, yPct: 36, rPct: 4, fill: '#2b2b2b' },
  { kind: 'circle', xPct: 70, yPct: 36, rPct: 4, fill: '#2b2b2b' },
  { kind: 'circle', xPct: 30, yPct: 48, rPct: 4, fill: '#2b2b2b' },
  { kind: 'circle', xPct: 50, yPct: 48, rPct: 4, fill: '#2b2b2b' },
  { kind: 'circle', xPct: 70, yPct: 48, rPct: 4, fill: '#2b2b2b' },
  { kind: 'line', pointsPct: [15, 85, 85, 85], stroke: '#00000040' },
  { kind: 'line', pointsPct: [15, 90, 85, 90], stroke: '#00000040' },
  { kind: 'line', pointsPct: [15, 95, 85, 95], stroke: '#00000040' },
];

const METER_SHAPES: DeviceShape[] = [
  { kind: 'rect', xPct: 10, yPct: 10, wPct: 80, hPct: 80, fill: '#fafafa' },
  { kind: 'line', pointsPct: [20, 70, 50, 30], stroke: '#d1455b' },
  { kind: 'circle', xPct: 50, yPct: 72, rPct: 5, fill: '#333' },
];

const TRANSFORMER_SHAPES: DeviceShape[] = [
  { kind: 'rect', xPct: 30, yPct: 15, wPct: 40, hPct: 70, fill: 'rgba(0,0,0,0.25)' },
  { kind: 'rect', xPct: 15, yPct: 25, wPct: 15, hPct: 50, fill: '#c27c3a' },
  { kind: 'rect', xPct: 70, yPct: 25, wPct: 15, hPct: 50, fill: '#c27c3a' },
];

const PUSH_BUTTON_SHAPES: DeviceShape[] = [
  { kind: 'circle', xPct: 50, yPct: 50, rPct: 46, fill: '#2b2b2b' },
  { kind: 'circle', xPct: 50, yPct: 50, rPct: 30 },
  { kind: 'circle', xPct: 50, yPct: 50, rPct: 20, fill: 'rgba(255,255,255,0.35)' },
];

const SELECTOR_SHAPES: DeviceShape[] = [
  { kind: 'circle', xPct: 50, yPct: 50, rPct: 46, fill: '#2b2b2b' },
  { kind: 'circle', xPct: 50, yPct: 50, rPct: 32 },
  { kind: 'rect', xPct: 44, yPct: 20, wPct: 12, hPct: 60, fill: '#1f1f1f', radiusPct: 30 },
];

const ESTOP_SHAPES: DeviceShape[] = [
  { kind: 'circle', xPct: 50, yPct: 50, rPct: 48, fill: '#facc15' },
  { kind: 'circle', xPct: 50, yPct: 50, rPct: 34, fill: '#dc2626' },
];

const HMI_SHAPES: DeviceShape[] = [
  { kind: 'rect', xPct: 8, yPct: 10, wPct: 84, hPct: 72, fill: '#1e3a5f' },
  { kind: 'rect', xPct: 12, yPct: 15, wPct: 76, hPct: 62, fill: '#93c5fd' },
  { kind: 'circle', xPct: 50, yPct: 90, rPct: 3, fill: '#333' },
];

const CT_SHAPES: DeviceShape[] = [
  { kind: 'circle', xPct: 50, yPct: 50, rPct: 44, fill: 'rgba(0,0,0,0.25)' },
  { kind: 'circle', xPct: 50, yPct: 50, rPct: 22, fill: '#f4f4f4' },
];

const FUSE_SHAPES: DeviceShape[] = [
  ...terminalRow(5, 1),
  { kind: 'rect', xPct: 25, yPct: 25, wPct: 50, hPct: 50, fill: 'rgba(0,0,0,0.2)', radiusPct: 10 },
  ...terminalRow(88, 1),
];

const INDICATOR_LAMP_SHAPES: DeviceShape[] = [
  { kind: 'circle', xPct: 50, yPct: 50, rPct: 46, fill: '#2b2b2b' },
  { kind: 'circle', xPct: 50, yPct: 50, rPct: 34 },
];

const FAN_SHAPES: DeviceShape[] = (() => {
  const shapes: DeviceShape[] = [
    { kind: 'rect', xPct: 6, yPct: 6, wPct: 88, hPct: 88, fill: '#e5e7eb', radiusPct: 6 },
    { kind: 'circle', xPct: 50, yPct: 50, rPct: 40, fill: '#9ca3af' },
  ];
  for (let y = 22; y <= 78; y += 8) shapes.push({ kind: 'line', pointsPct: [14, y, 86, y], stroke: '#4b5563' });
  shapes.push({ kind: 'circle', xPct: 50, yPct: 50, rPct: 8, fill: '#374151' });
  return shapes;
})();

const HORN_SHAPES: DeviceShape[] = [
  { kind: 'circle', xPct: 50, yPct: 50, rPct: 46, fill: '#2b2b2b' },
  { kind: 'circle', xPct: 50, yPct: 50, rPct: 32, fill: '#555' },
  { kind: 'circle', xPct: 50, yPct: 50, rPct: 18, fill: '#2b2b2b' },
  { kind: 'circle', xPct: 50, yPct: 50, rPct: 6, fill: '#888' },
];

const LIGHT_SHAPES: DeviceShape[] = [
  { kind: 'rect', xPct: 2, yPct: 20, wPct: 96, hPct: 60, fill: '#fefce8', radiusPct: 30 },
  { kind: 'rect', xPct: 0, yPct: 10, wPct: 4, hPct: 80, fill: '#6b7280' },
  { kind: 'rect', xPct: 96, yPct: 10, wPct: 4, hPct: 80, fill: '#6b7280' },
];

const DOOR_SWITCH_SHAPES: DeviceShape[] = [
  { kind: 'rect', xPct: 30, yPct: 0, wPct: 40, hPct: 25, fill: '#9ca3af', radiusPct: 20 },
  { kind: 'rect', xPct: 10, yPct: 25, wPct: 80, hPct: 70, fill: 'rgba(0,0,0,0.15)' },
  ...terminalRow(85, 2),
];

const SOCKET_SHAPES: DeviceShape[] = [
  ...terminalRow(4, 2),
  { kind: 'rect', xPct: 15, yPct: 25, wPct: 70, hPct: 50, fill: '#f4f4f4', radiusPct: 15 },
  { kind: 'circle', xPct: 38, yPct: 50, rPct: 6, fill: '#2b2b2b' },
  { kind: 'circle', xPct: 62, yPct: 50, rPct: 6, fill: '#2b2b2b' },
];

const MONITOR_RELAY_SHAPES: DeviceShape[] = [
  ...terminalRow(4, 3),
  { kind: 'rect', xPct: 15, yPct: 22, wPct: 70, hPct: 20, fill: 'rgba(255,255,255,0.6)' },
  { kind: 'circle', xPct: 30, yPct: 52, rPct: 6, fill: '#4ade80' },
  { kind: 'circle', xPct: 70, yPct: 52, rPct: 6, fill: '#f97316' },
  { kind: 'circle', xPct: 50, yPct: 68, rPct: 10, fill: '#e5e7eb' },
  ...terminalRow(89, 3),
];

const POWER_METER_SHAPES: DeviceShape[] = [
  { kind: 'rect', xPct: 6, yPct: 6, wPct: 88, hPct: 88, fill: '#1f2937' },
  { kind: 'rect', xPct: 14, yPct: 14, wPct: 72, hPct: 46, fill: '#a7f3d0' },
  { kind: 'text', xPct: 22, yPct: 28, text: '380.0V', fontSizePct: 14 },
  { kind: 'rect', xPct: 18, yPct: 70, wPct: 12, hPct: 10, fill: '#9ca3af' },
  { kind: 'rect', xPct: 36, yPct: 70, wPct: 12, hPct: 10, fill: '#9ca3af' },
  { kind: 'rect', xPct: 54, yPct: 70, wPct: 12, hPct: 10, fill: '#9ca3af' },
  { kind: 'rect', xPct: 72, yPct: 70, wPct: 12, hPct: 10, fill: '#9ca3af' },
];

const KNOB_SHAPES: DeviceShape[] = [
  { kind: 'circle', xPct: 50, yPct: 50, rPct: 46, fill: '#2b2b2b' },
  { kind: 'circle', xPct: 50, yPct: 50, rPct: 30, fill: '#4b5563' },
  { kind: 'line', pointsPct: [50, 50, 50, 22], stroke: '#f4f4f4' },
];

export const DEVICE_LIBRARY: DeviceDef[] = [
  { type: 'mccb_small', label: 'MCCB nhỏ (≤100A)', category: 'Bảo vệ', tagPrefix: 'Q', widthMm: 75, heightMm: 130, color: '#5b7fb5', draw: MCCB_SHAPES },
  { type: 'mccb_large', label: 'MCCB lớn (>100A)', category: 'Bảo vệ', tagPrefix: 'Q', widthMm: 140, heightMm: 210, color: '#43628f', draw: MCCB_SHAPES },
  { type: 'mcb', label: 'MCB 1P/3P', category: 'Bảo vệ', tagPrefix: 'Q', widthMm: 54, heightMm: 80, color: '#7a9cd1', draw: MCB_SHAPES },
  { type: 'contactor_small', label: 'Contactor nhỏ', category: 'Khởi động từ', tagPrefix: 'K', widthMm: 45, heightMm: 75, color: '#d19a45', draw: CONTACTOR_SHAPES },
  { type: 'contactor_large', label: 'Contactor lớn', category: 'Khởi động từ', tagPrefix: 'K', widthMm: 90, heightMm: 120, color: '#b57c2e', draw: CONTACTOR_SHAPES },
  { type: 'thermal_relay', label: 'Rơ le nhiệt', category: 'Khởi động từ', tagPrefix: 'F', widthMm: 45, heightMm: 75, color: '#c98f3c', draw: THERMAL_RELAY_SHAPES },
  { type: 'plc', label: 'PLC (khối)', category: 'Điều khiển', tagPrefix: 'A', widthMm: 150, heightMm: 100, color: '#4f9c6a', draw: PLC_SHAPES },
  { type: 'relay', label: 'Relay trung gian', category: 'Điều khiển', tagPrefix: 'K', widthMm: 30, heightMm: 55, color: '#5fb080', draw: RELAY_SHAPES },
  { type: 'terminal_block', label: 'Terminal block (dải)', category: 'Đấu nối', tagPrefix: 'X', widthMm: 120, heightMm: 40, color: '#8a8a8a', draw: TERMINAL_BLOCK_SHAPES },

  { type: 'power_supply', label: 'Bộ nguồn 24VDC', category: 'Nguồn', tagPrefix: 'V', widthMm: 100, heightMm: 90, color: '#a05fb0', draw: POWER_SUPPLY_SHAPES },
  { type: 'vfd', label: 'Biến tần (VFD)', category: 'Nguồn', tagPrefix: 'U', widthMm: 120, heightMm: 180, color: '#b05f8e', draw: VFD_SHAPES },
  { type: 'indicator_lamp', label: 'Đèn báo', category: 'Mặt tủ', tagPrefix: 'H', widthMm: 22, heightMm: 22, color: '#d1455b', draw: INDICATOR_LAMP_SHAPES },
  { type: 'meter', label: 'Đồng hồ đo (V, A, giờ)', category: 'Mặt tủ', tagPrefix: 'P', widthMm: 72, heightMm: 72, color: '#e5e7eb', draw: METER_SHAPES },
  { type: 'push_button', label: 'Nút nhấn', category: 'Mặt tủ', tagPrefix: 'S', widthMm: 22, heightMm: 22, color: '#16a34a', draw: PUSH_BUTTON_SHAPES },
  { type: 'selector_switch', label: 'Công tắc xoay', category: 'Mặt tủ', tagPrefix: 'S', widthMm: 22, heightMm: 22, color: '#9ca3af', draw: SELECTOR_SHAPES },
  { type: 'emergency_stop', label: 'Nút dừng khẩn', category: 'Mặt tủ', tagPrefix: 'S', widthMm: 40, heightMm: 40, color: '#facc15', draw: ESTOP_SHAPES },
  { type: 'hmi', label: 'Màn hình HMI', category: 'Mặt tủ', tagPrefix: 'A', widthMm: 200, heightMm: 150, color: '#334155', draw: HMI_SHAPES },
  { type: 'fuse_holder', label: 'Cầu chì (đế DIN)', category: 'Bảo vệ', tagPrefix: 'F', widthMm: 18, heightMm: 80, color: '#7a9cd1', draw: FUSE_SHAPES },
  { type: 'surge_arrester', label: 'Chống sét lan truyền', category: 'Bảo vệ', tagPrefix: 'F', widthMm: 36, heightMm: 90, color: '#e2a03f', draw: FUSE_SHAPES },
  { type: 'current_transformer', label: 'Biến dòng (CT)', category: 'Nguồn', tagPrefix: 'T', widthMm: 60, heightMm: 60, color: '#6b7280', draw: CT_SHAPES },
  { type: 'soft_starter', label: 'Khởi động mềm', category: 'Nguồn', tagPrefix: 'U', widthMm: 100, heightMm: 150, color: '#8e5fb0', draw: VFD_SHAPES },
  { type: 'transformer', label: 'Biến áp', category: 'Nguồn', tagPrefix: 'T', widthMm: 100, heightMm: 90, color: '#8c6d4f', draw: TRANSFORMER_SHAPES },
  { type: 'level_relay', label: 'Rơ le mực nước (61F)', category: 'Điều khiển', tagPrefix: 'K', widthMm: 38, heightMm: 80, color: '#5f8fb0', draw: RELAY_SHAPES },
  { type: 'phase_relay', label: 'Rơ le bảo vệ pha', category: 'Bảo vệ', tagPrefix: 'F', widthMm: 23, heightMm: 90, color: '#6a7fb0', draw: MONITOR_RELAY_SHAPES },
  { type: 'socket_din', label: 'Ổ cắm gắn DIN', category: 'Phụ kiện tủ', tagPrefix: 'X', widthMm: 45, heightMm: 80, color: '#d4d4d4', draw: SOCKET_SHAPES },
  { type: 'cabinet_fan', label: 'Quạt hút tủ', category: 'Phụ kiện tủ', tagPrefix: 'E', widthMm: 120, heightMm: 120, color: '#9ca3af', draw: FAN_SHAPES },
  { type: 'cabinet_light', label: 'Đèn tủ LED', category: 'Phụ kiện tủ', tagPrefix: 'E', widthMm: 300, heightMm: 25, color: '#e5e7eb', draw: LIGHT_SHAPES },
  { type: 'door_switch', label: 'Công tắc hành trình cửa', category: 'Phụ kiện tủ', tagPrefix: 'S', widthMm: 30, heightMm: 60, color: '#6b7280', draw: DOOR_SWITCH_SHAPES },
  { type: 'horn', label: 'Còi báo', category: 'Mặt tủ', tagPrefix: 'H', widthMm: 40, heightMm: 40, color: '#2b2b2b', draw: HORN_SHAPES },
  { type: 'power_meter', label: 'Đồng hồ đa năng (96×96)', category: 'Mặt tủ', tagPrefix: 'P', widthMm: 96, heightMm: 96, color: '#374151', draw: POWER_METER_SHAPES },
  { type: 'potentiometer', label: 'Biến trở (núm xoay)', category: 'Mặt tủ', tagPrefix: 'R', widthMm: 22, heightMm: 22, color: '#9ca3af', draw: KNOB_SHAPES },
  { type: 'generic', label: 'Thiết bị khác', category: 'Điều khiển', tagPrefix: '', widthMm: 50, heightMm: 80, color: '#9aa5b1', draw: [] },
  // Ducts and rails: drawn from their real length, resized freely.
  { type: 'duct', label: 'Máng điện ngang', category: 'Máng & thanh DIN', tagPrefix: '', widthMm: 600, heightMm: 40, color: '#d4d8de', draw: [], body: 'duct', resizable: true },
  { type: 'duct_v', label: 'Máng điện dọc', category: 'Máng & thanh DIN', tagPrefix: '', widthMm: 40, heightMm: 600, color: '#d4d8de', draw: [], body: 'duct', resizable: true },
  { type: 'din_rail', label: 'Thanh DIN rail', category: 'Máng & thanh DIN', tagPrefix: '', widthMm: 300, heightMm: 35, color: '#b9bec6', draw: DIN_RAIL_SHAPES, body: 'rail', resizable: true },
  // Plain drawing shapes (not parts): outline only, any size.
  { type: 'shape_rect', label: 'Hình chữ nhật', category: 'Hình học', tagPrefix: '', widthMm: 200, heightMm: 120, color: 'transparent', draw: [], body: 'rect', resizable: true, noBom: true },
  { type: 'shape_ellipse', label: 'Hình tròn / elip', category: 'Hình học', tagPrefix: '', widthMm: 100, heightMm: 100, color: 'transparent', draw: [], body: 'ellipse', resizable: true, noBom: true },
  { type: 'shape_line', label: 'Đường thẳng', category: 'Hình học', tagPrefix: '', widthMm: 200, heightMm: 10, color: 'transparent', draw: [], body: 'line', resizable: true, noBom: true },
  { type: 'shape_text', label: 'Chữ ghi chú', category: 'Hình học', tagPrefix: '', widthMm: 160, heightMm: 30, color: 'transparent', draw: [], body: 'text', resizable: true, noBom: true },
];

export const DEVICE_BY_TYPE: Record<string, DeviceDef> = Object.fromEntries(
  DEVICE_LIBRARY.map((d) => [d.type, d]),
);

/** Size of a placed device in mm: its own override, else the library footprint. */
export function deviceSize(device: DeviceInstance, def: DeviceDef): { widthMm: number; heightMm: number } {
  return { widthMm: device.widthMm ?? def.widthMm, heightMm: device.heightMm ?? def.heightMm };
}

/** Axis-aligned box of a placed device in mm (90°/270° swap width and height about the centre). */
export function deviceBox(device: DeviceInstance, def: DeviceDef) {
  const { widthMm: w, heightMm: h } = deviceSize(device, def);
  const cx = device.xMm + w / 2;
  const cy = device.yMm + h / 2;
  const sideways = device.rotation % 180 !== 0;
  const hw = (sideways ? h : w) / 2;
  const hh = (sideways ? w : h) / 2;
  return { x1: cx - hw, y1: cy - hh, x2: cx + hw, y2: cy + hh };
}

/**
 * Short module label for a PLC device drawn in the layout, from its name / order text:
 * CPU, DI, DO, DI/DO, AI, AO, AI/AO, CM, PS… ('CPU' when nothing matches: a plain PLC block).
 */
export function plcModuleLabel(text: string): string {
  const t = ` ${text.toUpperCase()} `;
  if (/\bCPU\b/.test(t)) return 'CPU';
  if (/\bPS\b|POWER|NGUỒN|NGUON/.test(t)) return 'PS';
  if (/\bC[MP]\s?\d|\bCOMM|PROFIBUS|PROFINET|RS ?485|RS ?232|MODBUS|ETHERNET/.test(t)) return 'CM';
  const digital = /DIGITAL|\bSM ?122[123]\b|\d+\s*D[IOQ]\b/.test(t) && !/ANALOG/.test(t);
  const analog = /ANALOG|\bSM ?123[1-4]\b|\d+\s*A[IOQ]\b|\bRTD\b|\bTC\b|THERMO/.test(t);
  const io = (p: 'D' | 'A') => {
    const inp = new RegExp(`\\d+\\s*${p}I\\b|\\b${p}I\\b`).test(t);
    const out = new RegExp(`\\d+\\s*${p}[OQ]\\b|\\b${p}[OQ]\\b`).test(t);
    const word = p === 'D' ? 'DIGITAL' : 'ANALOG';
    const both = (inp && out) || new RegExp(`${word} I/O|${word} INPUT/OUTPUT|\\bSM ?12(23|34)\\b`).test(t);
    const isIn = inp || new RegExp(`${word} INPUT|\\bSM ?12(21|31)\\b|\\bRTD\\b|\\bTC\\b|THERMO`).test(t);
    const isOut = out || new RegExp(`${word} OUTPUT|\\bSM ?12(22|32)\\b`).test(t);
    if (both || (isIn && isOut)) return `${p}I/${p}O`;
    if (isIn) return `${p}I`;
    if (isOut) return `${p}O`;
    return null;
  };
  if (analog) return io('A') ?? 'AI/AO';
  if (digital) return io('D') ?? 'DI/DO';
  return io('D') ?? io('A') ?? 'CPU';
}
