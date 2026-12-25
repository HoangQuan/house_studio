export type RoofTumBlockKind = 'enclosure' | 'pergola' | 'planter' | 'water_tank';
export type EnclosureRoofKind =
  | 'none'
  | 'flat'
  | 'shed-left'
  | 'shed-right'
  | 'shed-front'
  | 'shed-back'
  | 'japanese'
  | 'thai'
  | 'arch';
export type BlockDoorSide = 'auto' | 'front' | 'back' | 'left' | 'right';

export interface RoofTumBlock {
  kind: RoofTumBlockKind;
  /** Normalized X start (0 = left wall, 1 = right wall) */
  x1: number;
  /** Normalized Z start (0 = rear wall, 1 = front facade) */
  z1: number;
  /** Normalized X end (x1 < x2 <= 1) */
  x2: number;
  /** Normalized Z end (z1 < z2 <= 1) */
  z2: number;
  roof?: EnclosureRoofKind;
  height_m?: number;
  overhang_m?: number;
  door_side?: BlockDoorSide;
  label?: string;
}

const VALID_KINDS = new Set<RoofTumBlockKind>(['enclosure', 'pergola', 'planter', 'water_tank']);
const VALID_ROOFS = new Set<EnclosureRoofKind>([
  'none',
  'flat',
  'shed-left',
  'shed-right',
  'shed-front',
  'shed-back',
  'japanese',
  'thai',
  'arch',
]);
const VALID_DOORS = new Set<BlockDoorSide>(['auto', 'front', 'back', 'left', 'right']);

export function validateRoofTumBlocks(raw: unknown): {
  valid: boolean;
  errors: string[];
  blocks: RoofTumBlock[];
} {
  if (raw == null) return { valid: true, errors: [], blocks: [] };
  if (!Array.isArray(raw)) {
    return { valid: false, errors: ['Trường "blocks" phải là một mảng danh sách [ ... ].'], blocks: [] };
  }
  const errors: string[] = [];
  const blocks: RoofTumBlock[] = [];
  if (raw.length > 6) {
    errors.push(`Tối đa 6 khối mỗi mẫu để đảm bảo hiệu năng 3D (hiện có ${raw.length} khối).`);
  }

  raw.slice(0, 6).forEach((item, idx) => {
    const tag = `Khối #${idx + 1}`;
    if (!item || typeof item !== 'object') {
      errors.push(`${tag}: Phải là đối tượng JSON hợp lệ.`);
      return;
    }
    const obj = item as Record<string, unknown>;
    const kind = String(obj.kind || '') as RoofTumBlockKind;
    if (!VALID_KINDS.has(kind)) {
      errors.push(`${tag}: "kind" phải là 1 trong: enclosure, pergola, planter, water_tank.`);
      return;
    }
    const x1 = Number(obj.x1);
    const z1 = Number(obj.z1);
    const x2 = Number(obj.x2);
    const z2 = Number(obj.z2);
    if ([x1, z1, x2, z2].some((n) => Number.isNaN(n))) {
      errors.push(`${tag}: Tọa độ x1, z1, x2, z2 phải là số trong khoảng 0.0 → 1.0.`);
      return;
    }
    if (x1 < 0 || x2 > 1 || x1 >= x2 || z1 < 0 || z2 > 1 || z1 >= z2) {
      errors.push(`${tag}: Bắt buộc 0 <= x1 < x2 <= 1 và 0 <= z1 < z2 <= 1 (hiện: x=${x1}..${x2}, z=${z1}..${z2}).`);
      return;
    }
    if (kind === 'enclosure' && (x2 - x1 < 0.18 || z2 - z1 < 0.18)) {
      errors.push(`${tag}: Khối phòng kín (enclosure) cần rộng và sâu tối thiểu 0.18 (18% sàn).`);
      return;
    }

    let roof: EnclosureRoofKind | undefined;
    if (obj.roof != null) {
      const rVal = String(obj.roof) as EnclosureRoofKind;
      if (!VALID_ROOFS.has(rVal)) {
        errors.push(`${tag}: "roof" không hợp lệ (${rVal}). Hỗ trợ: none, flat, shed-left, shed-right, shed-front, shed-back, japanese, thai, arch.`);
        return;
      }
      roof = rVal;
    } else if (kind === 'enclosure') {
      roof = 'flat';
    }

    let height_m: number | undefined;
    const rawHeight = obj.height_m !== undefined ? obj.height_m : obj.height;
    if (rawHeight != null) {
      const h = Number(rawHeight);
      const minH = kind === 'planter' || kind === 'water_tank' ? 0.25 : 2.2;
      const maxH = kind === 'planter' || kind === 'water_tank' ? 1.8 : 4.2;
      if (Number.isNaN(h) || h < minH || h > maxH) {
        errors.push(`${tag}: Chiều cao ("height_m" / "height") phải từ ${minH} đến ${maxH} mét (hiện: ${String(rawHeight)}).`);
        return;
      }
      height_m = Math.round(h * 100) / 100;
    }

    let overhang_m: number | undefined;
    const rawOverhang = obj.overhang_m !== undefined ? obj.overhang_m : obj.overhang;
    if (rawOverhang != null) {
      const ov = Number(rawOverhang);
      if (Number.isNaN(ov) || ov < 0 || ov > 1.2) {
        errors.push(`${tag}: Độ đua mái ("overhang_m" / "overhang") phải từ 0 đến 1.2 mét (hiện: ${String(rawOverhang)}).`);
        return;
      }
      overhang_m = Math.round(ov * 100) / 100;
    }

    let door_side: BlockDoorSide = 'auto';
    if (obj.door_side != null) {
      const ds = String(obj.door_side) as BlockDoorSide;
      if (!VALID_DOORS.has(ds)) {
        errors.push(`${tag}: "door_side" phải là auto, front, back, left hoặc right.`);
        return;
      }
      door_side = ds;
    }

    blocks.push({
      kind,
      x1: Math.round(x1 * 100) / 100,
      z1: Math.round(z1 * 100) / 100,
      x2: Math.round(x2 * 100) / 100,
      z2: Math.round(z2 * 100) / 100,
      roof,
      height_m,
      overhang_m,
      door_side,
      label: typeof obj.label === 'string' ? obj.label.slice(0, 32) : undefined,
    });
  });

  return { valid: errors.length === 0, errors, blocks };
}

export const ROOF_TUM_BLOCK_PRESETS: Array<{
  id: string;
  label: string;
  blocks: RoofTumBlock[];
}> = [
  {
    id: 'shed-pergola',
    label: '📐 Tum mái chéo lệch + Lam chữ L',
    blocks: [
      { kind: 'enclosure', x1: 0.0, z1: 0.0, x2: 0.58, z2: 0.42, roof: 'shed-right', height_m: 3.1, overhang_m: 0.4, door_side: 'front', label: 'Khối Tum mái chéo' },
      { kind: 'pergola', x1: 0.58, z1: 0.05, x2: 0.98, z2: 0.62, label: 'Giàn lam hông' },
      { kind: 'planter', x1: 0.06, z1: 0.88, x2: 0.94, z2: 0.98, label: 'Bồn cây trước' },
    ],
  },
  {
    id: 'twin-courtyard',
    label: '🏛️ Tum 2 khối sân giữa',
    blocks: [
      { kind: 'enclosure', x1: 0.0, z1: 0.0, x2: 0.42, z2: 0.46, roof: 'flat', height_m: 3.0, overhang_m: 0.3, door_side: 'right', label: 'Khối trái' },
      { kind: 'enclosure', x1: 0.58, z1: 0.0, x2: 1.0, z2: 0.46, roof: 'flat', height_m: 3.0, overhang_m: 0.3, door_side: 'left', label: 'Khối phải' },
      { kind: 'pergola', x1: 0.42, z1: 0.06, x2: 0.58, z2: 0.52, label: 'Giàn lam giữa' },
      { kind: 'planter', x1: 0.08, z1: 0.88, x2: 0.92, z2: 0.98, label: 'Bồn hoa mặt tiền' },
    ],
  },
  {
    id: 'arch-med',
    label: '🌙 Tum mái vòm Địa Trung Hải',
    blocks: [
      { kind: 'enclosure', x1: 0.12, z1: 0.02, x2: 0.88, z2: 0.44, roof: 'arch', height_m: 3.0, overhang_m: 0.25, door_side: 'front', label: 'Tum mái vòm' },
      { kind: 'planter', x1: 0.06, z1: 0.88, x2: 0.44, z2: 0.98, label: 'Bồn cây trái' },
      { kind: 'planter', x1: 0.56, z1: 0.88, x2: 0.94, z2: 0.98, label: 'Bồn cây phải' },
    ],
  },
  {
    id: 'open-pergola',
    label: '🌿 Sân thượng Pergola thoáng',
    blocks: [
      { kind: 'pergola', x1: 0.06, z1: 0.08, x2: 0.94, z2: 0.55, label: 'Giàn lam Pergola' },
      { kind: 'water_tank', x1: 0.72, z1: 0.04, x2: 0.96, z2: 0.22, label: 'Bồn nước' },
      { kind: 'planter', x1: 0.06, z1: 0.88, x2: 0.94, z2: 0.98, label: 'Bồn cây xanh' },
    ],
  },
];
