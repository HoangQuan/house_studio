import React, { useEffect, useImperativeHandle, useMemo, useRef, useState, forwardRef } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Lightbulb,
  Move,
  PackagePlus,
  Power,
  RotateCcw,
  RotateCw,
  Search,
  Trash2,
  Tv,
  Wind,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

// Soft radial contact shadow texture (cached once globally, ~0ms GPU cost)
let _contactShadowTex: THREE.CanvasTexture | null = null;
let _sharedWebGLRenderer: THREE.WebGLRenderer | null = null;
let _sharedRoomEnvRT: THREE.WebGLRenderTarget | null = null;

/**
 * Reuses ONE single WebGLRenderer + RoomEnvironment across the entire SPA lifecycle
 * (Step 2 <-> Step 3, 3D <-> 2D, Home <-> DesignDetail <-> Studio) so Chrome/Safari
 * NEVER exhaust the browser's 8-16 WebGL context limit even after 100+ page switches!
 */
function acquireSharedRenderer(): {
  renderer: THREE.WebGLRenderer;
  envTexture: THREE.Texture | null;
} | null {
  if (_sharedWebGLRenderer) {
    try {
      const gl = _sharedWebGLRenderer.getContext();
      if (gl && !gl.isContextLost()) {
        return { renderer: _sharedWebGLRenderer, envTexture: _sharedRoomEnvRT?.texture || null };
      }
    } catch {
      // recreate below
    }
    try {
      _sharedRoomEnvRT?.dispose();
    } catch {
      // ignore
    }
    try {
      _sharedWebGLRenderer.dispose();
    } catch {
      // ignore
    }
    _sharedRoomEnvRT = null;
    _sharedWebGLRenderer = null;
  }

  const attempts: THREE.WebGLRendererParameters[] = [
    { antialias: true, alpha: true, preserveDrawingBuffer: true, powerPreference: 'default' },
    { antialias: false, alpha: true, preserveDrawingBuffer: true, powerPreference: 'low-power' },
    { antialias: false, alpha: true, preserveDrawingBuffer: false },
  ];

  for (const opts of attempts) {
    try {
      const r = new THREE.WebGLRenderer(opts);
      r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
      r.shadowMap.enabled = true;
      r.shadowMap.type = THREE.PCFSoftShadowMap;
      r.outputColorSpace = THREE.SRGBColorSpace;
      r.toneMapping = THREE.ACESFilmicToneMapping;
      r.toneMappingExposure = 0.9;
      _sharedWebGLRenderer = r;
      try {
        const pmrem = new THREE.PMREMGenerator(r);
        _sharedRoomEnvRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
        pmrem.dispose();
      } catch {
        _sharedRoomEnvRT = null;
      }
      return { renderer: r, envTexture: _sharedRoomEnvRT?.texture || null };
    } catch {
      // Try next lighter WebGL context config
    }
  }
  return null;
}
function getContactShadowTexture(): THREE.CanvasTexture | null {
  if (_contactShadowTex) return _contactShadowTex;
  if (typeof document === 'undefined') return null;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const grad = ctx.createRadialGradient(size / 2, size / 2, size * 0.08, size / 2, size / 2, size * 0.5);
  grad.addColorStop(0, 'rgba(24, 18, 12, 0.42)');
  grad.addColorStop(0.52, 'rgba(24, 18, 12, 0.21)');
  grad.addColorStop(0.82, 'rgba(24, 18, 12, 0.05)');
  grad.addColorStop(1, 'rgba(24, 18, 12, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  _contactShadowTex = tex;
  return tex;
}

function addFloorContactShadow(parent: THREE.Group, width: number, depth: number, y = 0.106): void {
  const tex = getContactShadowTexture();
  if (!tex) return;
  const geo = new THREE.PlaneGeometry(Math.max(0.35, width * 1.14), Math.max(0.35, depth * 1.14));
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const shadowPlane = new THREE.Mesh(geo, mat);
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.set(0, y, 0);
  shadowPlane.renderOrder = 1;
  parent.add(shadowPlane);
}

// ================= REAL PBR PHOTO TEXTURES & .GLB 3D MODEL CACHE =================
const _realTexLoader = new THREE.TextureLoader();
_realTexLoader.setCrossOrigin('anonymous');
const _realPhotoTexCache = new Map<string, THREE.Texture>();

// Built-in seamless 2x2-verified unit textures (from ngoi-nha-so-texture-don-vi-v1.zip) with real-world meter coverage (`repeatM`)
const DEFAULT_UNIT_TEXTURES: Record<string, { url: string; repeatM: number }> = {
  'partition-brick': { url: '/static/textures/unit/brick-red-unit-v1.jpg', repeatM: 1.2 },
  'item-partition-brick': { url: '/static/textures/unit/brick-red-unit-v1.jpg', repeatM: 1.2 },
  'vertical-wood': { url: '/static/textures/unit/wood-slat-oak-unit-v1.jpg', repeatM: 1.0 },
  'wp-vertical-wood': { url: '/static/textures/unit/wood-slat-oak-unit-v1.jpg', repeatM: 1.0 },
  botanical: { url: '/static/textures/unit/wallpaper-botanical-unit-v1.jpg', repeatM: 1.5 },
  'wp-botanical': { url: '/static/textures/unit/wallpaper-botanical-unit-v1.jpg', repeatM: 1.5 },
  'brick-white': { url: '/static/textures/unit/brick-white-unit-v1.jpg', repeatM: 0.8 },
  'wp-brick-white': { url: '/static/textures/unit/brick-white-unit-v1.jpg', repeatM: 0.8 },
  'marble-white': { url: '/static/textures/unit/tile-marble-white-unit-v1.jpg', repeatM: 1.2 },
  'tile-marble-white': { url: '/static/textures/unit/tile-marble-white-unit-v1.jpg', repeatM: 1.2 },
  'marble-grey': { url: '/static/textures/unit/tile-marble-grey-unit-v1.jpg', repeatM: 1.2 },
  'tile-marble-grey': { url: '/static/textures/unit/tile-marble-grey-unit-v1.jpg', repeatM: 1.2 },
  'ceramic-cream': { url: '/static/textures/unit/tile-ceramic-cream-unit-v1.jpg', repeatM: 1.2 },
  'tile-ceramic-cream': { url: '/static/textures/unit/tile-ceramic-cream-unit-v1.jpg', repeatM: 1.2 },
  terrazzo: { url: '/static/textures/unit/tile-terrazzo-unit-v1.jpg', repeatM: 1.2 },
  'tile-terrazzo': { url: '/static/textures/unit/tile-terrazzo-unit-v1.jpg', repeatM: 1.2 },
  'wood-oak': { url: '/static/textures/unit/floor-oak-unit-v1.jpg', repeatM: 1.8 },
  'tile-wood-oak': { url: '/static/textures/unit/floor-oak-unit-v1.jpg', repeatM: 1.8 },
};

function isRasterPhotoUrl(url?: string | null): boolean {
  return Boolean(url && /\.(jpe?g|png|webp)(\?.*)?$/i.test(url.trim()));
}

function loadRealPhotoTexture(url: string, repeatX = 1, repeatY = 1): THREE.Texture {
  const key = `${url}|${repeatX.toFixed(2)}|${repeatY.toFixed(2)}`;
  const cached = _realPhotoTexCache.get(key);
  if (cached) return cached;
  const tex = _realTexLoader.load(url, (loaded) => {
    loaded.needsUpdate = true;
  });
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(Math.max(0.25, repeatX), Math.max(0.25, repeatY));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  _realPhotoTexCache.set(key, tex);
  return tex;
}

const _glbLoader = new GLTFLoader();
const _glbScenePromiseCache = new Map<string, Promise<THREE.Group>>();

interface GlbColorSlotInfo {
  hasNamedSlots: boolean;
  hasMain: boolean;
  hasMain2: boolean;
  mainLabel?: string;
  main2Label?: string;
}
const _glbSlotInfoCache = new Map<string, GlbColorSlotInfo>();

function normalizeGlbMatName(name?: string): string {
  // Strip optional Blender duplicate suffix like ".001"
  return (name || '').trim().replace(/\.\d+$/, '').toUpperCase();
}

function getGlbMaterialRole(name?: string): 'main' | 'main2' | 'keep' | 'other' {
  const n = normalizeGlbMatName(name);
  if (n.endsWith('_MAIN2') || n === 'MAIN2') return 'main2';
  if (n.endsWith('_MAIN') || n === 'MAIN') return 'main';
  if (n.endsWith('_KEEP') || n === 'KEEP') return 'keep';
  return 'other';
}

function friendlySlotPrefix(name?: string): string | undefined {
  const n = normalizeGlbMatName(name);
  const prefix = n.replace(/_(MAIN2|MAIN|KEEP)$/, '');
  const map: Record<string, string> = {
    WOOD: 'Gỗ',
    FABRIC: 'Vải / Đệm',
    CLOTH: 'Vải',
    LEATHER: 'Da',
    METAL: 'Kim loại',
    IRON: 'Sắt / Kim loại',
    STONE: 'Đá',
    MARBLE: 'Đá Marble',
    CERAMIC: 'Gốm / Sứ',
    GLASS: 'Kính',
    PAINT: 'Sơn',
    CUSHION: 'Đệm / Gối',
    FRAME: 'Khung',
  };
  return map[prefix] || undefined;
}

function inspectGlbColorSlots(root: THREE.Object3D): GlbColorSlotInfo {
  let hasMain = false;
  let hasMain2 = false;
  let hasKeep = false;
  let mainLabel: string | undefined;
  let main2Label: string | undefined;

  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      const role = getGlbMaterialRole(m?.name);
      if (role === 'main') {
        hasMain = true;
        if (!mainLabel) mainLabel = friendlySlotPrefix(m?.name);
      } else if (role === 'main2') {
        hasMain2 = true;
        if (!main2Label) main2Label = friendlySlotPrefix(m?.name);
      } else if (role === 'keep') {
        hasKeep = true;
      }
    }
  });

  return {
    hasNamedSlots: hasMain || hasMain2 || hasKeep,
    hasMain,
    hasMain2,
    mainLabel,
    main2Label,
  };
}

function loadGlbModelCached(url: string): Promise<THREE.Group> {
  let promise = _glbScenePromiseCache.get(url);
  if (!promise) {
    promise = new Promise<THREE.Group>((resolve, reject) => {
      _glbLoader.load(
        url,
        (gltf) => resolve(gltf.scene),
        undefined,
        (err) => {
          _glbScenePromiseCache.delete(url);
          reject(err);
        }
      );
    });
    _glbScenePromiseCache.set(url, promise);
  }
  return promise.then((scene) => scene.clone(true));
}

const DEFAULT_GLB_TARGET_WIDTH: Record<string, number> = {
  'sofa-set': 2.2,
  'double-bed': 1.9,
  'bunk-bed': 1.25,
  bathtub: 1.65,
  'dining-set': 1.7,
  toilet: 0.65,
  'sink-vanity': 0.9,
  'tv-set': 1.6,
  'tv-wall': 1.5,
  'altar-cabinet': 1.5,
  'wine-cabinet': 1.3,
  wardrobe: 1.5,
  'wardrobe-glass': 1.6,
  fridge: 0.85,
  'plant-pot': 0.6,
  'washing-machine': 0.65,
  'ac-unit': 0.95,
  'coffee-table': 1.1,
  'study-desk': 1.2,
  'shoe-cabinet': 1.1,
  'shower-stall': 1.0,
  'partition-wood': 1.8,
  'partition-glass': 1.8,
  'partition-gypsum': 1.8,
  'partition-brick': 1.8,
  elevator: 1.3,
  'pool-indoor-lap': 3.2,
  'pool-glass-infinity': 3.4,
  'pool-jacuzzi-spa': 2.0,
  'pool-garden-mini': 2.6,
  'wooden-pavilion-unit': 3.4,
};
import {
  AltarStyle,
  BedStyle,
  BulbType,
  CameraViewMode,
  CatalogItemKind,
  CeilingStyle,
  DiningStyle,
  DoorMaterial,
  DoorMechanism,
  FacadeStyle,
  FloorTileType,
  FloorWallOverride,
  HouseConfig,
  InteriorDesignConfig,
  InteriorObjectType,
  LightFixtureStyle,
  PaintZone,
  PlacedCatalogItem,
  RoofType,
  RoomRect,
  SofaStyle,
  TumStyle,
  TVChannel,
  TVMountType,
  TVSizeInch,
  WallpaperPattern,
  WallRailingMaterial,
  WindowGlassTint,
  WindowMechanism,
} from '../types/house';
import { createFloorTileTexture, createTVScreenTexture, createWallpaperTexture } from '../utils/interiorTextures';
import { computeBuildingLayout, computeTumEnclosureBounds, getFloorOverride, getFloorRoomSpecs } from '../utils/roomLayout';
import { computeAuxiliaryFloorLayouts } from '../utils/layoutEngine';
import { isIrregularLandPolygon } from '../utils/landPolygon';
import { buildIrregularShellPlan } from '../utils/layoutEngine/polygonSolver';
import { getUnifiedFloorAreaM2 } from '../utils/calculations';
import { getV2SharedInteriorWallsM, getV2ShellPolygonM, getV2WedgeRenderItems, shouldUseSolverV2ForConfig, solveIrregularConfigV2 } from '../utils/solverV2/adapterV2';
import { validateRoofTumBlocks } from '../utils/roofTumBlocks';
import {
  fetchPublicCatalogAssets,
  fetchPublicCatalogThumbs,
  PublicCatalogAssetRow,
} from '../services/backendApi';
import { getStoredUser } from '../services/authApi';

interface CatalogMeta {
  kind: CatalogItemKind;
  category: 'door' | 'bedroom' | 'bathroom' | 'living';
  label: string;
  emoji: string;
  defaultColor: string;
  desc: string;
  hasPower?: boolean;
  isDoor?: boolean;
  isWindow?: boolean;
  isCurtain?: boolean;
  isTV?: boolean;
  isWallMounted?: boolean;
  colorable?: boolean;
}

const CATALOG_ITEMS: CatalogMeta[] = [
  // Nhà vệ sinh (WC)
  { kind: 'toilet', category: 'bathroom', label: 'Bồn cầu sứ', emoji: '🚽', defaultColor: '#F8FAFC', desc: 'Bệt liền khối + chỉnh cỡ', colorable: true },
  { kind: 'sink-only', category: 'bathroom', label: 'Bồn rửa mặt (Lavabo)', emoji: '💧', defaultColor: '#F8FAFC', desc: 'Chậu rửa + vòi nước, chỉnh cỡ', colorable: true },
  { kind: 'wall-mirror', category: 'bathroom', label: 'Gương treo tường LED', emoji: '🪞', defaultColor: '#D4AF37', desc: 'Bám tường, đèn LED bật/tắt', hasPower: true, isWallMounted: true, colorable: true },
  { kind: 'sink-vanity', category: 'bathroom', label: 'Combo Tủ chậu + Gương', emoji: '🚰', defaultColor: '#E5DDD0', desc: 'Tủ lavabo + vòi + gương LED', hasPower: true, colorable: true },
  { kind: 'shower-head', category: 'bathroom', label: 'Vòi hoa sen đứng', emoji: '🚿', defaultColor: '#E2E8F0', desc: 'Bát sen trần + tay sen, xả nước', hasPower: true, isWallMounted: true, colorable: true },
  { kind: 'shower-glass', category: 'bathroom', label: 'Vách kính + Vòi sen', emoji: '🚿', defaultColor: '#26292E', desc: 'Vách tắm kính + sen đứng xả nước', hasPower: true, colorable: true },
  { kind: 'bathtub', category: 'bathroom', label: 'Bồn tắm + Vòi nước', emoji: '🛁', defaultColor: '#F8FAFC', desc: 'Bồn tắm nằm + vòi xả', colorable: true },
  // Phòng ngủ
  { kind: 'bunk-bed', category: 'bedroom', label: 'Giường tầng', emoji: '🛏️', defaultColor: '#5B8A72', desc: '2 tầng + thang leo', colorable: true },
  { kind: 'double-bed', category: 'bedroom', label: 'Giường đôi', emoji: '🛌', defaultColor: '#A38F78', desc: 'Nệm + 2 gối êm', colorable: true },
  { kind: 'wardrobe', category: 'bedroom', label: 'Tủ quần áo gỗ', emoji: '🗄️', defaultColor: '#F5F5F4', desc: 'Tủ 2 cánh hiện đại', colorable: true },
  { kind: 'wardrobe-glass', category: 'bedroom', label: 'Tủ áo cánh kính LED', emoji: '👗', defaultColor: '#3F3F46', desc: 'Tủ cánh kính + đèn LED trong', hasPower: true, colorable: true },
  { kind: 'vanity-desk', category: 'bedroom', label: 'Bàn trang điểm', emoji: '💄', defaultColor: '#F5EFE6', desc: 'Bàn phấn + gương LED + ghế', hasPower: true, colorable: true },
  { kind: 'study-desk', category: 'bedroom', label: 'Bàn làm việc', emoji: '💻', defaultColor: '#C99B6B', desc: 'Bàn + màn hình + ghế', colorable: true },
  { kind: 'bookshelf', category: 'bedroom', label: 'Tủ sách 5 tầng', emoji: '📚', defaultColor: '#8B5A2B', desc: 'Kệ sách đứng kèm sách trang trí', colorable: true },
  { kind: 'fridge', category: 'bedroom', label: 'Tủ lạnh (Mini / Lớn)', emoji: '🧊', defaultColor: '#CBD5E1', desc: 'Chỉnh cỡ mini phòng ngủ / bếp', colorable: true },
  { kind: 'ac-unit', category: 'bedroom', label: 'Điều hòa', emoji: '❄️', defaultColor: '#F8FAFC', desc: 'Treo tường, bật/tắt', hasPower: true },
  // Tường, Cửa & Rèm
  { kind: 'wall-custom', category: 'door', label: 'Bức tường ngăn mới', emoji: '🧱', defaultColor: '#F7F4EC', desc: 'Tự vẽ thêm tường, đục cửa được', hasPower: true, colorable: true },
  { kind: 'railing-glass', category: 'door', label: 'Lan can kính 1.1m', emoji: '🛡️', defaultColor: '#26292E', desc: 'Kính cường lực + tay vịn, kéo dài', colorable: true },
  { kind: 'railing-iron', category: 'door', label: 'Lan can sắt 1.1m', emoji: '⛓️', defaultColor: '#26292E', desc: 'Nan sắt sơn tĩnh điện, đổi màu', colorable: true },
  { kind: 'railing-wood', category: 'door', label: 'Lan can gỗ 1.1m', emoji: '🪵', defaultColor: '#8B5A2B', desc: 'Lan can gỗ ngoài trời 1.1m', colorable: true },
  { kind: 'door-single', category: 'door', label: 'Cửa 1 cánh', emoji: '🚪', defaultColor: '#9C663B', desc: 'Mở/đóng, kéo đặt mọi nơi', isDoor: true, isWallMounted: true, colorable: true },
  { kind: 'door-double', category: 'door', label: 'Cửa đôi / Trượt', emoji: '🪟', defaultColor: '#5A3A28', desc: 'Cửa 2 cánh rộng, mở trượt', isDoor: true, isWallMounted: true, colorable: true },
  { kind: 'window-custom', category: 'door', label: 'Cửa sổ 3D', emoji: '🪟', defaultColor: '#26292E', desc: 'Kéo thả dọc tường, mở/đóng', isWindow: true, isWallMounted: true, colorable: true },
  { kind: 'curtain-fabric', category: 'door', label: 'Rèm vải 2 lớp', emoji: '🎀', defaultColor: '#D6CFC2', desc: 'Kéo mở/đóng, bám sát tường', isCurtain: true, isWallMounted: true, colorable: true },
  { kind: 'curtain-blind', category: 'door', label: 'Rèm cầu vồng', emoji: '🎞️', defaultColor: '#E5DDD0', desc: 'Cuốn lên/xuống hiện đại', isCurtain: true, isWallMounted: true, colorable: true },
  // Phòng khách & Bếp
  { kind: 'tv-wall', category: 'living', label: 'TV treo tường', emoji: '🖼️', defaultColor: '#1E293B', desc: 'Siêu mỏng, bám sát tường', hasPower: true, isTV: true, isWallMounted: true, colorable: true },
  { kind: 'tv-rolling', category: 'living', label: 'TV chân bánh xe', emoji: '🛒', defaultColor: '#334155', desc: 'Có bánh xe đẩy đi mọi nơi', hasPower: true, isTV: true, colorable: true },
  { kind: 'tv-set', category: 'living', label: 'Smart TV + Kệ tủ', emoji: '📺', defaultColor: '#9C663B', desc: 'TV kèm kệ tủ gỗ phòng khách', hasPower: true, isTV: true, colorable: true },
  { kind: 'sofa-set', category: 'living', label: 'Sofa + Bàn trà', emoji: '🛋️', defaultColor: '#6E7B85', desc: 'Sofa chữ L đổi màu', colorable: true },
  { kind: 'dining-set', category: 'living', label: 'Bộ bàn ăn', emoji: '🍽️', defaultColor: '#9C663B', desc: 'Bàn gỗ + 4 ghế', colorable: true },
  { kind: 'altar-cabinet', category: 'living', label: 'Tủ thờ gia tiên', emoji: '🏮', defaultColor: '#6B3E26', desc: 'Án gian gỗ + bàn cơm + đèn thờ', hasPower: true, colorable: true },
  { kind: 'wine-cabinet', category: 'living', label: 'Tủ rượu cánh kính LED', emoji: '🍷', defaultColor: '#4A2E1B', desc: 'Kệ trưng bày rượu + cánh kính + LED', hasPower: true, colorable: true },
  { kind: 'partition-slat', category: 'living', label: 'Vách lam gỗ CNC', emoji: '🪵', defaultColor: '#8B5A2B', desc: 'Vách lam gỗ đặt sàn, đổi rộng', colorable: true },
  { kind: 'partition-glass', category: 'living', label: 'Vách kính cường lực', emoji: '🪟', defaultColor: '#2B3038', desc: 'Khung nhôm kính trong thoáng sáng', colorable: true },
  { kind: 'partition-gypsum', category: 'living', label: 'Vách ngăn thạch cao', emoji: '⬜', defaultColor: '#F5F3EE', desc: 'Phẳng mịn, len chân tường gọn đẹp', colorable: true },
  { kind: 'partition-brick', category: 'living', label: 'Vách tường gạch', emoji: '🧱', defaultColor: '#B35B3F', desc: 'Tường gạch xây mộc/gạch thẻ nổi khối', colorable: true },
  { kind: 'plant-pot', category: 'living', label: 'Chậu cây xanh', emoji: '🪴', defaultColor: '#3F7D44', desc: 'Trang trí góc phòng', colorable: true },
  { kind: 'washing-machine', category: 'bathroom', label: 'Máy giặt cửa trước', emoji: '🫧', defaultColor: '#E2E8F0', desc: 'Đặt phòng giặt hoặc sân thượng Tum', hasPower: true, colorable: true },
  { kind: 'water-tank', category: 'bathroom', label: 'Bồn nước / Bể nước', emoji: '🛢️', defaultColor: '#CBD5E1', desc: 'Bồn inox hoặc bể nước đặt sân thượng', colorable: true },
  { kind: 'drying-rack', category: 'bathroom', label: 'Giàn phơi inox', emoji: '👕', defaultColor: '#94A3B8', desc: 'Giàn phơi 2 thanh đặt sân thượng / ban công', colorable: true },
  { kind: 'terrace-table-set', category: 'living', label: 'Bộ bàn ghế sân thượng', emoji: '🪑', defaultColor: '#92400E', desc: 'Bàn tròn gỗ ngoài trời + 2 ghế thư giãn sân thượng', colorable: true },
  { kind: 'pool-indoor-lap', category: 'living', label: 'Bể bơi trong nhà Mosaic', emoji: '🏊', defaultColor: '#0EA5E9', desc: 'Bể bơi chữ nhật ốp gạch mosaic xanh, đặt được trên tầng 2 / sân vườn', colorable: true },
  { kind: 'pool-glass-infinity', category: 'living', label: 'Bể bơi vách kính tràn viền', emoji: '🏊', defaultColor: '#06B6D4', desc: 'Bể bơi thành kính cường lực trong suốt hiện đại', colorable: true },
  { kind: 'pool-jacuzzi-spa', category: 'living', label: 'Bể sục Jacuzzi & Spa', emoji: '♨️', defaultColor: '#38BDF8', desc: 'Bồn sục thủy lực viền gỗ ấm áp cho phòng gym / sân thượng', colorable: true },
  { kind: 'pool-garden-mini', category: 'living', label: 'Bể bơi sân vườn tiểu cảnh', emoji: '🌴', defaultColor: '#14B8A6', desc: 'Hồ bơi mini viền đá kèm chậu cây nhiệt đới', colorable: true },
  { kind: 'wooden-pavilion-unit', category: 'living', label: 'Nhà sàn gỗ cột lim & sập trà', emoji: '🏯', defaultColor: '#7C4A27', desc: 'Nhà sàn gỗ nâng có bậc bước, cột gỗ, lan can con tiện, mái ngói & sập trà', colorable: true },
  { kind: 'stair-compact', category: 'living', label: 'Cầu thang ướm', emoji: '🪜', defaultColor: '#C99B6B', desc: 'Ướm thử vị trí thang', colorable: true },
  { kind: 'elevator', category: 'living', label: 'Thang máy gia đình', emoji: '🛗', defaultColor: '#334155', desc: 'Lồng kính + cửa inox, đóng/mở', hasPower: true, colorable: true },
];

const WALLPAPER_OPTIONS: Array<{ id: WallpaperPattern; label: string; preview: string }> = [
  { id: 'none', label: 'Sơn trơn mặc định', preview: '#F7F4EC' },
  { id: 'vertical-wood', label: 'Lam sóng gỗ ốp tường', preview: '#B5835A' },
  { id: 'botanical', label: 'Giấy dán lá nhiệt đới', preview: '#7EA17B' },
  { id: 'geometric-gold', label: 'Chỉ vàng Luxury 3D', preview: '#D6B872' },
  { id: 'linen-weave', label: 'Giấy dán vải Linen', preview: '#E5DDD0' },
  { id: 'brick-white', label: 'Gạch thẻ trắng Bắc Âu', preview: '#EAECEF' },
];

function createRoomLabelSprite(title: string, dimensionText: string, scaleFactor = 1): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 148;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    // Rounded pill background
    ctx.fillStyle = 'rgba(24, 24, 27, 0.86)';
    const r = 24;
    const x = 8;
    const y = 8;
    const w = 496;
    const h = 132;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
    ctx.fill();

    // Subtle amber border
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.75)';
    ctx.lineWidth = 4;
    ctx.stroke();

    // Title
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 34px Inter, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(title, 256, 52);

    // Dimensions in amber
    ctx.fillStyle = '#FCD34D';
    ctx.font = '600 28px Inter, -apple-system, sans-serif';
    ctx.fillText(dimensionText, 256, 102);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.85 * scaleFactor, 0.82 * scaleFactor, 1);
  sprite.renderOrder = 999;
  sprite.userData.isRoomLabel = true;
  return sprite;
}

function createDoorHotspotSprite(label: string, scaleFactor = 1): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 560;
  canvas.height = 152;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    // High-contrast dark-stone + warm gold CTA pill (crystal clear in day/sunset/night lighting!)
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 6;

    const grad = ctx.createLinearGradient(0, 12, 560, 132);
    grad.addColorStop(0, '#1C1917');
    grad.addColorStop(1, '#292524');
    ctx.fillStyle = grad;

    const r = 56;
    const x = 18;
    const y = 14;
    const w = 524;
    const h = 114;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Bold amber-gold outer border
    ctx.strokeStyle = '#F59E0B';
    ctx.lineWidth = 7;
    ctx.stroke();

    // Inner amber badge dot + razor-sharp white/gold text
    ctx.fillStyle = '#FBBF24';
    ctx.font = '800 46px Inter, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`🚪 ${label} →`, 280, 73);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: false,
    toneMapped: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.55 * scaleFactor, 0.7 * scaleFactor, 1);
  sprite.renderOrder = 1000;
  return sprite;
}

export type SnapshotAngleMode = 'front' | 'three-quarter-right' | 'three-quarter-left';

export interface House3DViewerHandle {
  captureSnapshot: (
    transparentBackground?: boolean,
    cleanFrontElevation?: boolean,
    angleMode?: SnapshotAngleMode
  ) => string | null;
  resetCamera: () => void;
}

interface House3DViewerProps {
  config: HouseConfig;
  activePaintZone: PaintZone | null;
  onSelectPaintZone?: (zone: PaintZone) => void;
  onEnterRoom?: (roomId: string) => void;
  onUpdateInterior?: (patch: Partial<InteriorDesignConfig>) => void;
  onUpdateInteriorWallColor?: (hex: string) => void;
  onUpdateWindowConfig?: (patch: Partial<Pick<HouseConfig, 'windowStyle' | 'sideWindowCount' | 'frontExtraWindows'>>) => void;
  onUpdateStairConfig?: (
    patch: Partial<Pick<HouseConfig, 'stairPosition' | 'stairDepthPosition' | 'stairMaterial' | 'stairRailing' | 'hasElevator'>>
  ) => void;
  onUpdateRoofConfig?: (
    patch: Partial<Pick<HouseConfig, 'roofType' | 'tumStyle' | 'hasRooftopGarden' | 'hasBasement' | 'hasMezzanine' | 'hasSolarPanels'>>
  ) => void;
  onUpdateFacadeStyle?: (style: FacadeStyle) => void;
  onUpdateFloorOverride?: (floorNum: number, patch: Partial<FloorWallOverride>) => void;
  onResizeRoomWeight?: (floorNum: number, roomId: string, nextWeight: number) => void;
  autoRotate?: boolean;
  cameraViewMode?: CameraViewMode;
  cutawayFloor?: number;
  selectedRoomId?: string;
  readOnly?: boolean;
  previewCatalogAsset?: PublicCatalogAssetRow;
  previewEmptyShowcase?: boolean;
  className?: string;
}

export const House3DViewer = forwardRef<House3DViewerHandle, House3DViewerProps>(
  (
    {
      config,
      activePaintZone,
      onSelectPaintZone,
      onEnterRoom,
      onUpdateInterior,
      onUpdateInteriorWallColor,
      onUpdateWindowConfig,
      onUpdateStairConfig,
      onUpdateRoofConfig,
      onUpdateFacadeStyle,
      onUpdateFloorOverride,
      onResizeRoomWeight,
      autoRotate = false,
      cameraViewMode = 'exterior',
      cutawayFloor = 1,
      selectedRoomId,
      readOnly = false,
      previewCatalogAsset,
      previewEmptyShowcase = false,
      className = '',
    },
    ref
  ) => {
    const readOnlyRef = useRef(readOnly);
    readOnlyRef.current = readOnly;
    const [selectedObject, setSelectedObject] = useState<InteriorObjectType | null>(null);
    const [selectedWallId, setSelectedWallId] = useState<string | null>(null);
    const [selectedWallRoomId, setSelectedWallRoomId] = useState<string | null>(null);
    const [selectedDoorId, setSelectedDoorId] = useState<string | null>(null);
    // Ephemeral door open/close overrides for readOnly Tour Mode so visitors on shared links can open doors & walk into rooms without mutating the saved design!
    const [tourDoorOverrides, setTourDoorOverrides] = useState<Record<string, boolean>>({});
    const [tourAllDoorsOpen, setTourAllDoorsOpen] = useState<boolean | null>(null);
    const [selectedWindowId, setSelectedWindowId] = useState<string | null>(null);
    const [selectedCatalogItemId, setSelectedCatalogItemId] = useState<string | null>(null);
    const [editScope, setEditScope] = useState<'single' | 'all'>('single');
    const [showCatalogDrawer, setShowCatalogDrawer] = useState(false);
    const [fetchedCatalogAssets, setFetchedCatalogAssets] = useState<PublicCatalogAssetRow[]>([]);
    const liveCatalogAssets = useMemo(() => {
      if (!previewCatalogAsset) return fetchedCatalogAssets;
      const filtered = fetchedCatalogAssets.filter(
        (a) => a.id !== previewCatalogAsset.id && a.slug !== previewCatalogAsset.slug
      );
      return [previewCatalogAsset, ...filtered];
    }, [fetchedCatalogAssets, previewCatalogAsset]);
    const [liveCatalogThumbs, setLiveCatalogThumbs] = useState<Record<string, string>>({});
    const [glbSlotMap, setGlbSlotMap] = useState<Record<string, GlbColorSlotInfo>>({});
    const [showCutawayFrontWall, setShowCutawayFrontWall] = useState(true);
    const [showRoomLabels, setShowRoomLabels] = useState(true);
    const showRoomLabelsRef = useRef(true);
    showRoomLabelsRef.current = showRoomLabels;
    const [showInsideQuickMenu, setShowInsideQuickMenu] = useState<boolean>(() =>
      typeof window !== 'undefined' ? window.innerWidth >= 768 : true
    );
    const [showInsideRoomBanner, setShowInsideRoomBanner] = useState<boolean>(true);
    const [accessGateModal, setAccessGateModal] = useState<{
      tier: 'login' | 'paid';
      label: string;
    } | null>(null);
    const [placementNotice, setPlacementNotice] = useState<string | null>(null);

    const getAssetAccessTier = (asset?: PublicCatalogAssetRow): 'free' | 'login' | 'paid' => {
      const t = asset?.metadata_json?.access_tier;
      if (t === 'login' || t === 'paid') return t;
      return 'free';
    };

    const getSurfaceSemanticKey = (assetType: string, kind: string, name: string): string => {
      const cleaned = normalizeVi(
        `${name || ''} ${kind || ''}`
          .replace(/\[.*?\]|\(.*?\)/g, ' ')
          .replace(/\b(mau moi|ban moi|moi|new|v2)\b/gi, ' ')
      )
        .replace(/\s+/g, ' ')
        .trim();
      if (assetType === 'wallpaper') {
        if (cleaned.includes('lam go') || cleaned.includes('vertical wood') || cleaned.includes('wood slat')) return 'vertical-wood';
        if (cleaned.includes('botanical') || cleaned.includes('dan la') || cleaned.includes('la sage') || cleaned.includes('la nhiet doi')) return 'botanical';
        if (cleaned.includes('gach the trang') || cleaned.includes('brick white')) return 'brick-white';
      } else if (assetType === 'floor_tile') {
        if (cleaned.includes('marble trang') || cleaned.includes('marble white')) return 'marble-white';
        if (cleaned.includes('marble xam') || cleaned.includes('marble grey')) return 'marble-grey';
        if (cleaned.includes('ceramic kem') || cleaned.includes('men kem') || cleaned.includes('ceramic cream')) return 'ceramic-cream';
        if (cleaned.includes('terrazzo')) return 'terrazzo';
        if (cleaned.includes('go soi') || cleaned.includes('wood oak')) return 'wood-oak';
      }
      return cleaned;
    };

    const findDbAsset = (assetType: string, keys: string[]): PublicCatalogAssetRow | undefined => {
      const direct = liveCatalogAssets.find(
        (a) =>
          a.asset_type === assetType &&
          (keys.includes(a.kind) ||
            keys.includes(a.slug) ||
            (Array.isArray(a.metadata_json?.alias_kinds) &&
              (a.metadata_json.alias_kinds as string[]).some((al) => keys.includes(al))))
      );
      if (direct) return direct;
      const targetBuckets = new Set(keys.map((k) => getSurfaceSemanticKey(assetType, k, '')).filter(Boolean));
      return liveCatalogAssets.find(
        (a) => a.asset_type === assetType && targetBuckets.has(getSurfaceSemanticKey(assetType, a.kind, a.name))
      );
    };

    const isAssetLocked = (tier: 'free' | 'login' | 'paid'): boolean => {
      if (tier === 'free') return false;
      const user = getStoredUser();
      const roleLower = String(user?.role || '').toLowerCase();
      // Admin / Company Admin ALWAYS have full access to preview and test every material/3D model
      if (user && (roleLower === 'admin' || roleLower === 'company_admin' || roleLower === 'superadmin')) {
        return false;
      }
      if (tier === 'login') {
        return !user;
      }
      if (user && user.plan && user.plan.toLowerCase() !== 'free') {
        return false;
      }
      return true;
    };

    const checkAssetAccess = (tier: 'free' | 'login' | 'paid', label: string): boolean => {
      if (!isAssetLocked(tier)) return true;
      setAccessGateModal({ tier: tier === 'paid' ? 'paid' : 'login', label });
      return false;
    };

    useEffect(() => {
      let active = true;
      Promise.all([fetchPublicCatalogAssets(true), fetchPublicCatalogThumbs(true)]).then(([assets, map]) => {
        if (!active) return;
        if (assets.length > 0) setFetchedCatalogAssets(assets);
        if (Object.keys(map).length > 0) setLiveCatalogThumbs(map);
      });
      return () => {
        active = false;
      };
    }, []);

    const resolveCatalogThumb = (keys: string[], fallback: string) => {
      for (const k of keys) {
        if (liveCatalogThumbs[k]) return liveCatalogThumbs[k];
      }
      return fallback;
    };

    /**
     * Resolves the seamless PBR unit texture URL & real-world meter coverage (`repeatM`) for 3D materials:
     * 1. Priority: dedicated seamless `metadata_json.texture_url` + `metadata_json.texture_repeat_m` from Admin
     * 2. Priority: verified built-in seamless unit textures (`DEFAULT_UNIT_TEXTURES`) — NEVER stretches full-room thumbnails!
     * 3. Fallback: raster `thumbnail_url` (.jpg/.png/.webp) only for custom Admin materials without a dedicated texture_url
     */
    const resolveSurfaceTexture = (keys: string[], defaultRepeatM = 1.2): { url: string; repeatM: number } | undefined => {
      let adminRepeatM: number | undefined;
      const expandedKeys = [...keys];
      // Support legacy / merged duplicate material kinds so old saved designs always render seamlessly!
      for (const k of keys) {
        const low = k.toLowerCase();
        if (low.includes('lam-go') || low.includes('lam_go') || low.includes('wood-slat')) {
          expandedKeys.push('wp-vertical-wood', 'vertical-wood');
        } else if (low.includes('la-sage') || low.includes('la_sage') || low.includes('botanical')) {
          expandedKeys.push('wp-botanical', 'botanical');
        }
      }
      for (const k of expandedKeys) {
        const asset = liveCatalogAssets.find(
          (a) =>
            a.slug === k ||
            a.kind === k ||
            (Array.isArray(a.metadata_json?.alias_kinds) && (a.metadata_json.alias_kinds as string[]).includes(k))
        );
        if (
          typeof asset?.metadata_json?.texture_repeat_m === 'number' &&
          asset.metadata_json.texture_repeat_m >= 0.2
        ) {
          adminRepeatM = Number(Number(asset.metadata_json.texture_repeat_m).toFixed(2));
        }
        const texUrl =
          typeof asset?.metadata_json?.texture_url === 'string' && asset.metadata_json.texture_url.trim()
            ? asset.metadata_json.texture_url.trim()
            : undefined;
        if (isRasterPhotoUrl(texUrl) && texUrl) {
          return { url: texUrl, repeatM: adminRepeatM ?? DEFAULT_UNIT_TEXTURES[k]?.repeatM ?? defaultRepeatM };
        }
      }
      for (const k of expandedKeys) {
        if (DEFAULT_UNIT_TEXTURES[k]) {
          return {
            url: DEFAULT_UNIT_TEXTURES[k].url,
            repeatM: adminRepeatM ?? DEFAULT_UNIT_TEXTURES[k].repeatM,
          };
        }
      }
      for (const k of keys) {
        const thumb = liveCatalogThumbs[k];
        if (isRasterPhotoUrl(thumb) && thumb) {
          return { url: thumb, repeatM: adminRepeatM ?? defaultRepeatM };
        }
      }
      return undefined;
    };
    const [catalogTab, setCatalogTab] = useState<'furniture' | 'materials'>('furniture');
    const [catalogCategory, setCatalogCategory] = useState<'all' | 'bathroom' | 'bedroom' | 'door' | 'living'>('all');
    const [catalogSearch, setCatalogSearch] = useState('');
    const [hoveredCatalogItem, setHoveredCatalogItem] = useState<{
      label: string;
      desc?: string;
      emoji?: string;
      tier?: 'free' | 'login' | 'paid';
    } | null>(null);
    const normalizeVi = (s: string) =>
      s
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd');
    const [dragModeActive, setDragModeActive] = useState(false);
    const [isDragging3D, setIsDragging3D] = useState(false);
    const dragModeRef = useRef(false);
    dragModeRef.current = dragModeActive;
    const selectedObjectRef = useRef<InteriorObjectType | null>(null);
    selectedObjectRef.current = selectedObject;
    const onUpdateInteriorRef = useRef(onUpdateInterior);
    onUpdateInteriorRef.current = onUpdateInterior;
    const onUpdateFloorOverrideRef = useRef(onUpdateFloorOverride);
    onUpdateFloorOverrideRef.current = onUpdateFloorOverride;
    const onResizeRoomWeightRef = useRef(onResizeRoomWeight);
    onResizeRoomWeightRef.current = onResizeRoomWeight;
    const wallResizeDragRef = useRef<{
      kind: 'outer' | 'split' | 'room-weight' | 'bath-depth';
      floor: number;
      side?: 'frontDelta' | 'backDelta' | 'leftDelta' | 'rightDelta';
      roomId?: string;
      axis: 'x' | 'z';
      sign: number;
      startVal: number;
      plane: THREE.Plane;
      startHit: THREE.Vector3;
      handleMesh: THREE.Object3D;
      origHandlePos: THREE.Vector3;
    } | null>(null);
    const lastClickedWallRef = useRef<{ floor: number; x: number; z: number } | null>(null);
    const activeDragRef = useRef<{
      kind: 'builtin' | 'catalog' | 'window';
      key: string;
      isDoorCatalog?: boolean;
      floor?: number;
      windowAxis?: 'x' | 'z';
      windowMin?: number;
      windowMax?: number;
      group: THREE.Object3D;
      plane: THREE.Plane;
      startHit: THREE.Vector3;
      origGroupPos: THREE.Vector3;
      origOffset: { dx: number; dz: number; rotY?: number };
    } | null>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
    const sceneRef = useRef<THREE.Scene | null>(null);
    const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
    const controlsRef = useRef<OrbitControls | null>(null);
    const houseGroupRef = useRef<THREE.Group | null>(null);
    const envGroupRef = useRef<THREE.Group | null>(null);
    const lightsRef = useRef<{
      ambient: THREE.AmbientLight;
      hemi: THREE.HemisphereLight;
      sun: THREE.DirectionalLight;
      dynamicLights: THREE.PointLight[];
    } | null>(null);

    const onSelectRef = useRef(onSelectPaintZone);
    onSelectRef.current = onSelectPaintZone;

    const onEnterRoomRef = useRef(onEnterRoom);
    onEnterRoomRef.current = onEnterRoom;

    const pulseMeshesRef = useRef<THREE.Mesh[]>([]);

    const autoRotateRef = useRef(autoRotate);
    autoRotateRef.current = autoRotate;

    const cameraModeRef = useRef(cameraViewMode);
    cameraModeRef.current = cameraViewMode;

    const keysPressedRef = useRef<Set<string>>(new Set());
    const walkPathRef = useRef<THREE.Vector3[]>([]);
    const walkCursorRef = useRef<THREE.Mesh | null>(null);
    const walkBoundsRef = useRef<{ minX: number; maxX: number; minZ: number; maxZ: number }>({
      minX: -2,
      maxX: 2,
      minZ: -5,
      maxZ: 5,
    });
    const walkObstaclesRef = useRef<Array<{ minX: number; maxX: number; minZ: number; maxZ: number; solid: boolean }>>([]);
    const builtInObstaclesRef = useRef<Array<{ floor: number; minX: number; maxX: number; minZ: number; maxZ: number; solid: boolean }>>([]);
    const activeInsideFloorRef = useRef<number>(1);
    const insideEyeYRef = useRef<number>(1.95);

    // Lightweight 2D A* pathfinder + string-pulling smoother for 'inside' walkthrough:
    // routes smoothly AROUND tables, sofas, beds, and through open doorways instead of getting stuck!
    const planInsideWalkPath = (
      startX: number,
      startZ: number,
      rawTargetX: number,
      rawTargetZ: number,
      eyeY: number
    ): THREE.Vector3[] => {
      const b = walkBoundsRef.current;
      const sx = Math.max(b.minX, Math.min(b.maxX, startX));
      const sz = Math.max(b.minZ, Math.min(b.maxZ, startZ));
      const tx = Math.max(b.minX, Math.min(b.maxX, rawTargetX));
      const tz = Math.max(b.minZ, Math.min(b.maxZ, rawTargetZ));

      const curFl = activeInsideFloorRef.current;
      const allObs = [
        ...walkObstaclesRef.current,
        ...builtInObstaclesRef.current.filter((o) => o.floor === curFl),
      ];
      const hardObs = allObs.filter((o) => o.solid);
      const softObs = allObs.filter((o) => !o.solid);

      const hitsAny = (x: number, z: number, list: typeof allObs) => {
        for (let i = 0; i < list.length; i++) {
          const o = list[i];
          if (x > o.minX && x < o.maxX && z > o.minZ && z < o.maxZ) return true;
        }
        return false;
      };

      const segmentClear = (x0: number, z0: number, x1: number, z1: number, checkSoft: boolean) => {
        const d = Math.hypot(x1 - x0, z1 - z0);
        const steps = Math.max(2, Math.ceil(d / 0.14));
        for (let s = 1; s < steps; s++) {
          const t = s / steps;
          const px = x0 + (x1 - x0) * t;
          const pz = z0 + (z1 - z0) * t;
          if (hitsAny(px, pz, hardObs)) return false;
          if (checkSoft && hitsAny(px, pz, softObs)) return false;
        }
        return true;
      };

      // Fast path: straight line is completely clear of walls & furniture
      if (segmentClear(sx, sz, tx, tz, true) && !hitsAny(tx, tz, hardObs)) {
        return [new THREE.Vector3(tx, eyeY, tz)];
      }

      const spanX = Math.max(0.5, b.maxX - b.minX);
      const spanZ = Math.max(0.5, b.maxZ - b.minZ);
      const cellSize = 0.24;
      const cols = Math.max(2, Math.min(110, Math.ceil(spanX / cellSize) + 1));
      const rows = Math.max(2, Math.min(110, Math.ceil(spanZ / cellSize) + 1));
      const stepX = spanX / (cols - 1);
      const stepZ = spanZ / (rows - 1);
      const total = cols * rows;

      // 0 = solid wall/stairwell (blocked), 1 = open floor, 18 = furniture (avoidable soft obstacle)
      const gridCost = new Uint8Array(total);
      for (let r = 0; r < rows; r++) {
        const gz = b.minZ + r * stepZ;
        for (let c = 0; c < cols; c++) {
          const gx = b.minX + c * stepX;
          const idx = r * cols + c;
          if (hitsAny(gx, gz, hardObs)) {
            gridCost[idx] = 0;
          } else if (hitsAny(gx, gz, softObs)) {
            gridCost[idx] = 18;
          } else {
            gridCost[idx] = 1;
          }
        }
      }

      const toCell = (x: number, z: number): [number, number] => [
        Math.max(0, Math.min(cols - 1, Math.round((x - b.minX) / stepX))),
        Math.max(0, Math.min(rows - 1, Math.round((z - b.minZ) / stepZ))),
      ];

      const snapToOpen = (c0: number, r0: number): [number, number] => {
        if (gridCost[r0 * cols + c0] > 0) return [c0, r0];
        let bestC = c0;
        let bestR = r0;
        let bestD = Infinity;
        for (let rad = 1; rad <= 5; rad++) {
          for (let dr = -rad; dr <= rad; dr++) {
            for (let dc = -rad; dc <= rad; dc++) {
              const nc = c0 + dc;
              const nr = r0 + dr;
              if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
              const cost = gridCost[nr * cols + nc];
              if (cost === 0) continue;
              const d = Math.hypot(dc, dr) + (cost > 1 ? 0.5 : 0);
              if (d < bestD) {
                bestD = d;
                bestC = nc;
                bestR = nr;
              }
            }
          }
          if (bestD < Infinity) return [bestC, bestR];
        }
        return [c0, r0];
      };

      const [sc, sr] = snapToOpen(...toCell(sx, sz));
      const [gc, gr] = snapToOpen(...toCell(tx, tz));
      const startIdx = sr * cols + sc;
      const goalIdx = gr * cols + gc;
      if (startIdx === goalIdx) {
        return [new THREE.Vector3(tx, eyeY, tz)];
      }

      const gScore = new Float32Array(total);
      gScore.fill(Infinity);
      const cameFrom = new Int32Array(total);
      cameFrom.fill(-1);
      const closed = new Uint8Array(total);

      // Binary min-heap storing [fScore, nodeIdx]
      const heapF: number[] = [];
      const heapN: number[] = [];
      const pushHeap = (fVal: number, node: number) => {
        heapF.push(fVal);
        heapN.push(node);
        let i = heapF.length - 1;
        while (i > 0) {
          const p = (i - 1) >> 1;
          if (heapF[p] <= heapF[i]) break;
          const tf = heapF[p]; heapF[p] = heapF[i]; heapF[i] = tf;
          const tn = heapN[p]; heapN[p] = heapN[i]; heapN[i] = tn;
          i = p;
        }
      };
      const popHeap = (): number => {
        const top = heapN[0];
        const lastF = heapF.pop()!;
        const lastN = heapN.pop()!;
        if (heapF.length > 0) {
          heapF[0] = lastF;
          heapN[0] = lastN;
          let i = 0;
          const len = heapF.length;
          while (true) {
            const l = (i << 1) + 1;
            const r = l + 1;
            let smallest = i;
            if (l < len && heapF[l] < heapF[smallest]) smallest = l;
            if (r < len && heapF[r] < heapF[smallest]) smallest = r;
            if (smallest === i) break;
            const tf = heapF[i]; heapF[i] = heapF[smallest]; heapF[smallest] = tf;
            const tn = heapN[i]; heapN[i] = heapN[smallest]; heapN[smallest] = tn;
            i = smallest;
          }
        }
        return top;
      };

      gScore[startIdx] = 0;
      pushHeap(Math.hypot(gc - sc, gr - sr), startIdx);

      const dirs: ReadonlyArray<[number, number, number]> = [
        [1, 0, 1],
        [-1, 0, 1],
        [0, 1, 1],
        [0, -1, 1],
        [1, 1, 1.4142],
        [1, -1, 1.4142],
        [-1, 1, 1.4142],
        [-1, -1, 1.4142],
      ];

      let found = false;
      let iter = 0;
      while (heapF.length > 0 && iter < 12000) {
        iter++;
        const cur = popHeap();
        if (closed[cur]) continue;
        closed[cur] = 1;
        if (cur === goalIdx) {
          found = true;
          break;
        }
        const cc = cur % cols;
        const cr = (cur - cc) / cols;
        const curG = gScore[cur];

        for (let d = 0; d < dirs.length; d++) {
          const [dc, dr, baseCost] = dirs[d];
          const nc = cc + dc;
          const nr = cr + dr;
          if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
          const nIdx = nr * cols + nc;
          if (closed[nIdx]) continue;
          const cellW = gridCost[nIdx];
          if (cellW === 0) continue;
          // Prevent diagonal corner-cutting across solid walls
          if (dc !== 0 && dr !== 0) {
            if (gridCost[cr * cols + nc] === 0 || gridCost[nr * cols + cc] === 0) continue;
          }
          const tentativeG = curG + baseCost * cellW;
          if (tentativeG < gScore[nIdx]) {
            cameFrom[nIdx] = cur;
            gScore[nIdx] = tentativeG;
            pushHeap(tentativeG + Math.hypot(gc - nc, gr - nr), nIdx);
          }
        }
      }

      if (!found) {
        return [new THREE.Vector3(tx, eyeY, tz)];
      }

      // Reconstruct world-space points from start -> goal
      const rawPts: Array<{ x: number; z: number }> = [];
      let trace = goalIdx;
      while (trace !== -1) {
        const tc = trace % cols;
        const tr = (trace - tc) / cols;
        rawPts.push({ x: b.minX + tc * stepX, z: b.minZ + tr * stepZ });
        trace = cameFrom[trace];
      }
      rawPts.reverse();
      rawPts[0] = { x: sx, z: sz };
      if (!hitsAny(tx, tz, hardObs)) {
        rawPts[rawPts.length - 1] = { x: tx, z: tz };
      }

      // String-pulling smoothing so camera glides in natural arcs around tables/sofas instead of grid zig-zags
      const smoothed: THREE.Vector3[] = [];
      let anchor = 0;
      while (anchor < rawPts.length - 1) {
        const aPt = rawPts[anchor];
        const aInSoft = hitsAny(aPt.x, aPt.z, softObs);
        let nextIdx = anchor + 1;
        for (let j = rawPts.length - 1; j > anchor + 1; j--) {
          const jPt = rawPts[j];
          const checkSoft = !aInSoft && !hitsAny(jPt.x, jPt.z, softObs);
          if (segmentClear(aPt.x, aPt.z, jPt.x, jPt.z, checkSoft)) {
            nextIdx = j;
            break;
          }
        }
        smoothed.push(new THREE.Vector3(rawPts[nextIdx].x, eyeY, rawPts[nextIdx].z));
        anchor = nextIdx;
      }

      return smoothed.length > 0 ? smoothed : [new THREE.Vector3(tx, eyeY, tz)];
    };
    const configRef = useRef(config);
    configRef.current = config;

    const buildingLayouts = useMemo(() => computeBuildingLayout(config), [config]);
    const buildingLayoutsRef = useRef(buildingLayouts);
    buildingLayoutsRef.current = buildingLayouts;
    const mezzanineLayout = useMemo(
      () => (config.hasMezzanine ? computeAuxiliaryFloorLayouts(config).mezzanine : undefined),
      [config]
    );
    const mezzanineLayoutRef = useRef(mezzanineLayout);
    mezzanineLayoutRef.current = mezzanineLayout;

    // Snap any door position (x, z) onto the nearest REAL exterior or interior partition wall on that floor and align rotY flush!
    // When avoidMainDoor is true (1-click Catalog add), pick a FREE real wall segment (no open-plan air edges, no overlap with main door/other doors/items)!
    const snapDoorToNearestWall = (floor: number, rawX: number, rawZ: number, avoidMainDoor = false) => {
      const fl = buildingLayoutsRef.current[Math.max(0, floor - 1)];
      if (!fl) return { x: rawX, z: rawZ, rotY: 0, found: false };
      const b = fl.bounds;
      const wallT = 0.18;
      const f1MainDoor = floor === 1 ? fl.doors?.find((d) => d.kind === 'main') : undefined;
      const mainDoorX = (f1MainDoor?.x ?? 0) + (configRef.current.interior?.mainDoorOffsetX ?? 0);
      const removedWallSet = new Set(configRef.current.interior?.removedWalls || []);

      type Seg = { axis: 'x' | 'z'; fixed: number; min: number; max: number; rotY: number; isFrontExt?: boolean; isInterior?: boolean };
      const segs: Seg[] = [
        { axis: 'x', fixed: b.maxZ - wallT / 2, min: b.minX + 0.75, max: b.maxX - 0.75, rotY: Math.PI, isFrontExt: true },
        { axis: 'z', fixed: b.minX + wallT / 2, min: b.minZ + 0.75, max: b.maxZ - 0.75, rotY: Math.PI / 2 },
        { axis: 'z', fixed: b.maxX - wallT / 2, min: b.minZ + 0.75, max: b.maxZ - 0.75, rotY: -Math.PI / 2 },
      ];
      // Add back exterior wall only if not covered by an open rear balcony/laundry on upper floors
      const hasOpenRearBalcony =
        floor > 1 &&
        fl.rooms.some(
          (rm) => (rm.type === 'balcony' || rm.type === 'laundry') && Math.abs(rm.cz - rm.depth / 2 - (b.minZ + wallT)) < 0.55
        );
      if (!hasOpenRearBalcony) {
        segs.push({ axis: 'x', fixed: b.minZ + wallT / 2, min: b.minX + 0.75, max: b.maxX - 0.75, rotY: 0 });
      }

      // ONLY include REAL enclosed-room partition walls (never open-plan living/kitchen/hallway air edges!)
      fl.rooms.forEach((rm) => {
        const isPrivate =
          rm.type === 'bedroom' ||
          rm.type === 'study' ||
          rm.type === 'gym' ||
          rm.type === 'storage' ||
          rm.type === 'bathroom' ||
          rm.type === 'altar';
        if (!isPrivate) return;
        const wallId = `part-${rm.id}`;
        if (removedWallSet.has(wallId)) return;
        const rMinX = rm.cx - rm.width / 2;
        const rMaxX = rm.cx + rm.width / 2;
        const rMinZ = rm.cz - rm.depth / 2;
        const rMaxZ = rm.cz + rm.depth / 2;
        if (rMaxZ < b.maxZ - 0.45 && rMaxX - rMinX >= 1.25) {
          segs.push({ axis: 'x', fixed: rMaxZ, min: rMinX + 0.58, max: rMaxX - 0.58, rotY: 0, isInterior: true });
        }
        if (rMinZ > b.minZ + 0.45 && rMaxX - rMinX >= 1.25) {
          segs.push({ axis: 'x', fixed: rMinZ, min: rMinX + 0.58, max: rMaxX - 0.58, rotY: 0, isInterior: true });
        }
        if (rMaxX < b.maxX - 0.45 && rMaxZ - rMinZ >= 1.25) {
          segs.push({ axis: 'z', fixed: rMaxX, min: rMinZ + 0.58, max: rMaxZ - 0.58, rotY: Math.PI / 2, isInterior: true });
        }
        if (rMinX > b.minX + 0.45 && rMaxZ - rMinZ >= 1.25) {
          segs.push({ axis: 'z', fixed: rMinX, min: rMinZ + 0.58, max: rMaxZ - 0.58, rotY: Math.PI / 2, isInterior: true });
        }
      });
      // Also allow snapping doors cleanly onto user-added custom interior walls (`wall-custom`)!
      (configRef.current.interior?.placedItems || []).forEach((it) => {
        if (it.floor !== floor || it.kind !== 'wall-custom') return;
        const halfLen = Math.max(0.55, (2.0 * (it.scaleW || 1)) / 2 - 0.48);
        const isRotZ = Math.abs(Math.sin(it.rotY || 0)) > 0.7;
        if (isRotZ) {
          segs.push({ axis: 'z', fixed: it.x, min: it.z - halfLen, max: it.z + halfLen, rotY: Math.PI / 2, isInterior: true });
        } else {
          segs.push({ axis: 'x', fixed: it.z, min: it.x - halfLen, max: it.x + halfLen, rotY: 0, isInterior: true });
        }
      });

      const existingItemsOnFloor = (configRef.current.interior?.placedItems || []).filter((it) => it.floor === floor);
      const isOccupied = (cx: number, cz: number): boolean => {
        if (floor === 1 && Math.hypot(cx - mainDoorX, cz - (b.maxZ - wallT / 2)) < 1.65) return true;
        if (fl.doors?.some((d) => Math.hypot(cx - d.x, cz - d.z) < 1.05)) return true;
        for (const it of existingItemsOnFloor) {
          if (it.kind === 'wall-custom') continue;
          const minDist = it.kind.startsWith('door-') || it.kind.startsWith('window-') ? 1.15 : 0.7;
          if (Math.hypot(cx - it.x, cz - it.z) < minDist) return true;
        }
        return false;
      };

      const searchIn = (list: Seg[], checkFree: boolean) => {
        let best = { x: rawX, z: rawZ, rotY: 0, dist: Infinity, found: false };
        for (const s of list) {
          if (s.max <= s.min) continue;
          if (avoidMainDoor && floor === 1 && s.isFrontExt) continue;
          const rawAlong = s.axis === 'x' ? rawX : rawZ;
          const clamped = Math.max(s.min, Math.min(s.max, rawAlong));
          const candidates = checkFree
            ? [clamped, (s.min + s.max) / 2, s.min + (s.max - s.min) * 0.25, s.min + (s.max - s.min) * 0.75]
            : [clamped];
          for (const along of candidates) {
            const cx = s.axis === 'x' ? along : s.fixed;
            const cz = s.axis === 'x' ? s.fixed : along;
            if (checkFree && isOccupied(cx, cz)) continue;
            const dist = Math.hypot(rawX - cx, rawZ - cz);
            if (dist < best.dist) best = { x: cx, z: cz, rotY: s.rotY, dist, found: true };
          }
        }
        return best;
      };

      let chosen = avoidMainDoor
        ? searchIn(segs.filter((s) => s.isInterior), true)
        : searchIn(segs, false);
      if (avoidMainDoor && !chosen.found) {
        // Fallback to free exterior walls (left/right/back, never overlapping main front door)
        chosen = searchIn(segs.filter((s) => !s.isInterior), true);
      }
      if (!chosen.found) {
        return { x: rawX, z: rawZ, rotY: 0, found: false };
      }
      return {
        x: Math.round(chosen.x * 20) / 20,
        z: Math.round(chosen.z * 20) / 20,
        rotY: chosen.rotY,
        found: true,
      };
    };
    const allRooms = useMemo(() => buildingLayouts.flatMap((fl) => fl.rooms), [buildingLayouts]);
    const activeRoomObj: RoomRect | undefined = useMemo(
      () => allRooms.find((r) => r.id === selectedRoomId) || allRooms[0],
      [allRooms, selectedRoomId]
    );

    // Helper to position camera cleanly for each mode
    const applyCameraPreset = (
      mode: CameraViewMode,
      floorIdx: number,
      roomObj: RoomRect | undefined,
      cfg: HouseConfig
    ) => {
      const camera = cameraRef.current;
      const controls = controlsRef.current;
      if (!camera || !controls) return;

      const W = Math.max(3.5, Math.min(18, cfg.landWidth));
      const D = Math.max(8, Math.min(30, cfg.landDepth));
      const setback = Math.max(0, Math.min(D - 6, cfg.frontSetback));
      const rearSetback = cfg.rearSetback != null ? Math.max(0, Math.min(5, cfg.rearSetback)) : 1.0;
      const houseD = Math.max(5.5, D - setback - rearSetback);
      const fH = cfg.floorHeight || 3.4;
      const houseCenterZ = -D / 2 + rearSetback + houseD / 2;

      if (mode === 'exterior') {
        const maxDim = Math.max(W, D, cfg.floors * fH);
        camera.up.set(0, 1, 0);
        controls.enablePan = true;
        controls.minPolarAngle = 0;
        controls.maxPolarAngle = Math.PI / 2 - 0.03;
        controls.minDistance = 4;
        controls.maxDistance = 65;
        camera.fov = 42;
        camera.near = 0.1;
        camera.updateProjectionMatrix();
        camera.position.set(maxDim * 0.88, maxDim * 0.58, maxDim * 1.12);
        controls.target.set(0, (cfg.floors * fH) * 0.36, 0);
        controls.update();
      } else if (mode === 'cutaway') {
        const isMezCut = floorIdx === 1.5 && Boolean(cfg.hasMezzanine);
        const targetFloor = isMezCut ? 1.5 : Math.min(cfg.floors, Math.max(1, floorIdx));
        const yFocus = isMezCut ? 0.4 + fH * 0.64 + 0.8 : 0.4 + (targetFloor - 1) * fH + 1.0;
        const maxPlan = Math.max(W, houseD);
        camera.up.set(0, 1, 0);
        controls.enablePan = true;
        controls.minPolarAngle = 0;
        controls.maxPolarAngle = Math.PI / 2 - 0.05;
        controls.minDistance = 3;
        controls.maxDistance = 45;
        camera.fov = 44;
        camera.near = 0.1;
        camera.updateProjectionMatrix();
        camera.position.set(
          maxPlan * (previewEmptyShowcase ? 0.5 : 0.62),
          yFocus + maxPlan * (previewEmptyShowcase ? 0.72 : 1.08),
          houseCenterZ + maxPlan * (previewEmptyShowcase ? 0.64 : 0.72)
        );
        controls.target.set(0, previewEmptyShowcase ? yFocus - 0.15 : yFocus, houseCenterZ);
        controls.update();
      } else if (roomObj) {
        // 'inside' first-person room tour: lock upright horizon (no tilt/roll), disable pan, clamp strictly inside active room walls & obstacles!
        camera.up.set(0, 1, 0);
        controls.enablePan = false;
        controls.minPolarAngle = Math.PI * 0.28;
        controls.maxPolarAngle = Math.PI * 0.72;
        controls.minDistance = 0.05;
        controls.maxDistance = 1.25;
        camera.fov = 68;
        camera.near = 0.04;
        camera.updateProjectionMatrix();

        // Allow free-roaming across the ENTIRE active floor's inner footprint so the user can walk
        // out through open doors into the corridor and other rooms, while solid interior walls (with
        // doorway cutouts), stairwell & furniture obstacles prevent clipping!
        const isMezRoom = roomObj.floor === 1.5;
        const fl = buildingLayoutsRef.current[isMezRoom ? 0 : Math.max(0, roomObj.floor - 1)];
        const flB = fl?.bounds;
        const floorPad = 0.34;
        const mezDeckMaxZ =
          isMezRoom && flB
            ? flB.minZ + 0.18 + flB.depth * 0.52 - 0.22
            : flB
            ? flB.maxZ - floorPad
            : roomObj.cz + roomObj.depth / 2 - floorPad;
        walkBoundsRef.current = flB
          ? {
              minX: flB.minX + floorPad,
              maxX: flB.maxX - floorPad,
              minZ: flB.minZ + floorPad,
              maxZ: isMezRoom ? Math.max(flB.minZ + 1.5, mezDeckMaxZ) : flB.maxZ - floorPad,
            }
          : {
              minX: roomObj.cx - roomObj.width / 2 + floorPad,
              maxX: roomObj.cx + roomObj.width / 2 - floorPad,
              minZ: roomObj.cz - roomObj.depth / 2 + floorPad,
              maxZ: roomObj.cz + roomObj.depth / 2 - floorPad,
            };

        // Collect floor obstacles: stairwell is hard-solid; floor furniture is soft-avoidable (A* routes cleanly around it);
        // lamps, ceiling lights, wall-mounted items, mirrors, curtains & small plants NEVER block walking!
        const obs: Array<{ minX: number; maxX: number; minZ: number; maxZ: number; solid: boolean }> = [];
        if (fl?.stairwell && !isMezRoom) {
          const sw = fl.stairwell;
          obs.push({
            minX: sw.cx - sw.width / 2 - 0.14,
            maxX: sw.cx + sw.width / 2 + 0.14,
            minZ: sw.cz - sw.depth / 2 - 0.14,
            maxZ: sw.cz + sw.depth / 2 + 0.14,
            solid: true,
          });
        }
        (cfg.interior?.placedItems || []).forEach((it) => {
          if (it.floor !== roomObj.floor) return;
          const k = String(it.kind || '').toLowerCase();
          const lbl = String(it.label || '').toLowerCase();
          if (
            k.startsWith('door-') ||
            k.startsWith('window-') ||
            k.startsWith('curtain-') ||
            k.startsWith('railing-') ||
            k === 'ac-unit' ||
            k === 'tv-wall' ||
            k === 'wall-mirror' ||
            k === 'shower-head' ||
            k === 'plant-pot' ||
            /(lamp|light|chandelier|pendant|rug|carpet|painting|mirror|clock|đèn|tranh|thảm|gương)/i.test(k + ' ' + lbl)
          ) {
            return;
          }
          const isPartition = k.startsWith('partition-') || k === 'wall-custom' || k === 'elevator';
          const halfW = Math.min(0.95, Math.max(0.26, 0.42 * (it.scaleW || 1))) + (isPartition ? 0.12 : 0.14);
          const halfD = Math.min(0.85, Math.max(0.26, 0.38 * (it.scaleW || 1))) + (isPartition ? 0.12 : 0.14);
          obs.push({
            minX: it.x - halfW,
            maxX: it.x + halfW,
            minZ: it.z - halfD,
            maxZ: it.z + halfD,
            solid: isPartition,
          });
        });
        walkObstaclesRef.current = obs;
        const prevInsideFloor = activeInsideFloorRef.current;
        activeInsideFloorRef.current = roomObj.floor;

        const eyeY = isMezRoom ? 0.4 + fH * 0.64 + 0.07 + 1.55 : 0.4 + (roomObj.floor - 1) * fH + 1.55;
        insideEyeYRef.current = eyeY;
        const padX = Math.min(0.45, Math.max(0.22, roomObj.width * 0.15));
        const padZ = Math.min(0.45, Math.max(0.22, roomObj.depth * 0.15));
        const roomMinX = roomObj.cx - roomObj.width / 2 + padX;
        const roomMaxX = roomObj.cx + roomObj.width / 2 - padX;
        const roomMinZ = roomObj.cz - roomObj.depth / 2 + padZ;
        const roomMaxZ = roomObj.cz + roomObj.depth / 2 - padZ;
        const marginX = Math.max(0.28, Math.min(roomObj.width * 0.28, 0.95));
        const marginZ = Math.max(0.28, Math.min(roomObj.depth * 0.28, 0.95));
        const startX = Math.max(roomMinX, Math.min(roomMaxX, roomObj.cx - marginX));
        const startZ = Math.max(roomMinZ, Math.min(roomMaxZ, roomObj.cz + marginZ));
        const camPos = new THREE.Vector3(startX, eyeY, startZ);
        const lookAtRoom = new THREE.Vector3(roomObj.cx + marginX * 0.35, eyeY - 0.08, roomObj.cz - marginZ * 0.35);
        const dir = lookAtRoom.clone().sub(camPos).normalize();

        // If already walking inside on the SAME floor (e.g. clicking a doorway ring or adjacent room chip),
        // glide smoothly to the target room instead of teleporting in 1 frame!
        const alreadyInsideSameFloor =
          cameraModeRef.current === 'inside' &&
          prevInsideFloor === roomObj.floor &&
          Math.abs(camera.position.y - eyeY) < 0.25 &&
          camera.position.distanceTo(camPos) < 12;

        if (alreadyInsideSameFloor) {
          walkPathRef.current = planInsideWalkPath(camera.position.x, camera.position.z, camPos.x, camPos.z, eyeY);
        } else {
          camera.position.copy(camPos);
          controls.target.copy(camPos).add(dir.multiplyScalar(0.45));
          walkPathRef.current = [];
          controls.update();
        }
      }
    };

    useImperativeHandle(ref, () => ({
      captureSnapshot: (
        transparentBackground = false,
        cleanFrontElevation = false,
        angleMode: SnapshotAngleMode = 'front'
      ) => {
        const renderer = rendererRef.current;
        const scene = sceneRef.current;
        const camera = cameraRef.current;
        const controls = controlsRef.current;
        const envGroup = envGroupRef.current;
        const houseGroup = houseGroupRef.current;
        if (!renderer || !scene || !camera) return null;

        const prevBg = scene.background;
        const prevEnvVisible = envGroup ? envGroup.visible : true;
        const prevCamPos = camera.position.clone();
        const prevCamFov = camera.fov;
        const prevTarget = controls ? controls.target.clone() : null;

        // Temporarily hide interactive UI helpers (floating "Vào nhà ->" sprites, orange floor rings, yellow drag bars)
        const hiddenHelpers: Array<{ obj: THREE.Object3D; prevVisible: boolean }> = [];
        if (houseGroup && (transparentBackground || cleanFrontElevation)) {
          houseGroup.traverse((obj) => {
            const isSprite = obj instanceof THREE.Sprite;
            const isRing =
              obj instanceof THREE.Mesh && obj.geometry instanceof THREE.RingGeometry;
            const isDragHandle = Boolean(obj.userData?.wallDragHandle || obj.userData?.isUiHelper);
            if ((isSprite || isRing || isDragHandle) && obj.visible) {
              hiddenHelpers.push({ obj, prevVisible: obj.visible });
              obj.visible = false;
            }
          });
        }

        if (cleanFrontElevation) {
          const cfg = configRef.current;
          const W = Math.max(3.5, Math.min(18, cfg.landWidth));
          const D = Math.max(8, Math.min(30, cfg.landDepth));
          const fH = cfg.floorHeight || 3.4;
          const roofExtraH =
            cfg.roofType === 'thai' || cfg.roofType === 'japanese' ? 2.2 : 0.7;
          const totalH = cfg.floors * fH + roofExtraH;
          const aspect =
            renderer.domElement.width / Math.max(1, renderer.domElement.height);
          const snapFov = 36;
          const vFovRad = (snapFov * Math.PI) / 180;
          const distForH = (totalH * 1.32) / (2 * Math.tan(vFovRad / 2));
          const distForW = (W * 1.32) / (2 * Math.tan(vFovRad / 2) * aspect);
          const dist = Math.max(distForH, distForW, 11);
          const targetY = Math.max(1.8, totalH * 0.44);
          const eyeY = Math.max(2.3, totalH * 0.34);

          camera.fov = snapFov;
          camera.up.set(0, 1, 0);
          if (angleMode === 'three-quarter-right' || angleMode === 'three-quarter-left') {
            const sign = angleMode === 'three-quarter-left' ? -1 : 1;
            // Street-level 22° architectural oblique perspective so the ground plane matches real street-level land photos cleanly
            const azimuthRad = (22 * Math.PI) / 180;
            const diagW = Math.hypot(W * 0.94, D * 0.42);
            const distForDiagW = (diagW * 1.28) / (2 * Math.tan(vFovRad / 2) * aspect);
            const orbitDist = Math.max(distForH * 1.06, distForDiagW, 13.0);
            const heroEyeY = Math.min(2.15, Math.max(1.65, totalH * 0.18));
            const lookY = Math.max(1.9, totalH * 0.42);
            camera.position.set(
              sign * Math.sin(azimuthRad) * orbitDist,
              heroEyeY,
              D * 0.24 + Math.cos(azimuthRad) * orbitDist
            );
            camera.lookAt(0, lookY, -D * 0.02);
          } else {
            camera.position.set(0, eyeY, D / 2 + dist * 0.78);
            camera.lookAt(0, targetY, 0);
          }
          camera.updateProjectionMatrix();
        }

        if (transparentBackground) {
          scene.background = null;
          if (envGroup) envGroup.visible = false;
          renderer.setClearAlpha(0);
        }

        renderer.render(scene, camera);
        const dataUrl = renderer.domElement.toDataURL('image/png');

        // Restore everything cleanly so user's viewport does not flicker or jump
        hiddenHelpers.forEach(({ obj, prevVisible }) => {
          obj.visible = prevVisible;
        });
        if (cleanFrontElevation) {
          camera.position.copy(prevCamPos);
          camera.fov = prevCamFov;
          camera.updateProjectionMatrix();
          if (controls && prevTarget) {
            controls.target.copy(prevTarget);
            controls.update();
          }
        }
        if (transparentBackground) {
          scene.background = prevBg;
          if (envGroup) envGroup.visible = prevEnvVisible;
          renderer.setClearAlpha(1);
        }
        renderer.render(scene, camera);
        return dataUrl;
      },
      resetCamera: () => {
        applyCameraPreset(cameraViewMode, cutawayFloor, activeRoomObj, config);
      },
    }));

    // Initialize Three.js scene once
    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;

      const scene = new THREE.Scene();
      scene.background = new THREE.Color('#DCEBFA');
      sceneRef.current = scene;

      const width = container.clientWidth || 640;
      const height = container.clientHeight || 480;

      const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 300);
      camera.position.set(13, 9.5, 16);
      cameraRef.current = camera;

      const acquired = acquireSharedRenderer();
      if (!acquired) {
        console.error('[House3DViewer] WebGL initialization failed across all fallback tiers');
        container.innerHTML =
          '<div style="height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:24px;text-align:center;color:#57534e;font-size:13px;"><div>Trình duyệt tạm thời hết bộ nhớ đồ họa 3D (WebGL). Vui lòng chuyển sang tab <strong>Mặt bằng 2D</strong> hoặc đóng bớt tab 3D rồi tải lại trang (F5).</div></div>';
        return;
      }
      const { renderer, envTexture } = acquired;
      renderer.setSize(width, height);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 0.9;
      container.innerHTML = '';
      container.appendChild(renderer.domElement);
      rendererRef.current = renderer;

      const handleContextLost = (ev: Event) => {
        ev.preventDefault();
      };
      renderer.domElement.addEventListener('webglcontextlost', handleContextLost, false);

      // Studio IBL Environment (shared RoomEnvironment via PMREMGenerator) for soft multi-directional shading & realistic metals
      if (envTexture) {
        scene.environment = envTexture;
        scene.environmentIntensity = 0.5;
      }

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;
      controls.dampingFactor = 0.06;
      controls.maxPolarAngle = Math.PI / 2 - 0.03;
      controls.minDistance = 4;
      controls.maxDistance = 65;
      controls.target.set(0, 4, 0);
      controls.update();
      controlsRef.current = controls;

      // Lights: Minimal flat ambient + warm balanced Hemisphere + warm golden key DirectionalLight for rich walnut/leather contrast
      const ambient = new THREE.AmbientLight('#fff5e6', 0.04);
      scene.add(ambient);

      const hemi = new THREE.HemisphereLight('#fff8ee', '#b59e82', 0.3);
      scene.add(hemi);

      const sun = new THREE.DirectionalLight('#ffe4c2', 1.28);
      sun.position.set(14, 22, 16);
      sun.castShadow = true;
      const shadowRes = typeof window !== 'undefined' && window.innerWidth < 768 ? 1024 : 2048;
      sun.shadow.mapSize.width = shadowRes;
      sun.shadow.mapSize.height = shadowRes;
      sun.shadow.radius = 4;
      sun.shadow.camera.near = 2;
      sun.shadow.camera.far = 80;
      const d = 24;
      sun.shadow.camera.left = -d;
      sun.shadow.camera.right = d;
      sun.shadow.camera.top = d;
      sun.shadow.camera.bottom = -d;
      sun.shadow.bias = -0.00035;
      sun.shadow.normalBias = 0.02;
      scene.add(sun);

      lightsRef.current = { ambient, hemi, sun, dynamicLights: [] };

      const envGroup = new THREE.Group();
      scene.add(envGroup);
      envGroupRef.current = envGroup;

      const houseGroup = new THREE.Group();
      scene.add(houseGroup);
      houseGroupRef.current = houseGroup;

      // Matterport-style glowing floor walk cursor ring (visible on floor hover in 'inside' mode)
      const walkCursor = new THREE.Mesh(
        new THREE.RingGeometry(0.18, 0.28, 32),
        new THREE.MeshBasicMaterial({
          color: '#FFFFFF',
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.85,
          depthTest: false,
        })
      );
      walkCursor.rotation.x = -Math.PI / 2;
      walkCursor.visible = false;
      walkCursor.renderOrder = 998;
      scene.add(walkCursor);
      walkCursorRef.current = walkCursor;

      // Click raycasting for interactive doorways, floor-walking & paint zone selection
      const raycaster = new THREE.Raycaster();
      const pointer = new THREE.Vector2();
      let downX = 0;
      let downY = 0;

      const handlePointerDown = (e: PointerEvent) => {
        downX = e.clientX;
        downY = e.clientY;

        // Priority 0: In Cutaway mode, allow direct 1-drag stretching/shrinking on any golden 3D Wall Handle (disabled in readOnly tour mode)
        if (!readOnlyRef.current && cameraModeRef.current === 'cutaway' && houseGroupRef.current) {
          const rect = renderer.domElement.getBoundingClientRect();
          pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
          raycaster.setFromCamera(pointer, camera);
          const hits = raycaster.intersectObjects(houseGroupRef.current.children, true);
          const handleHit = hits.find((h) => Boolean(h.object.userData?.wallHandle));
          if (handleHit) {
            const wh = handleHit.object.userData.wallHandle as {
              kind: 'outer' | 'split' | 'room-weight' | 'bath-depth';
              floor: number;
              side?: 'frontDelta' | 'backDelta' | 'leftDelta' | 'rightDelta';
              roomId?: string;
              axis: 'x' | 'z';
              sign: number;
              startVal: number;
              planeY: number;
            };
            const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -wh.planeY);
            const startHit = new THREE.Vector3();
            if (raycaster.ray.intersectPlane(plane, startHit)) {
              wallResizeDragRef.current = {
                kind: wh.kind,
                floor: wh.floor,
                side: wh.side,
                roomId: wh.roomId,
                axis: wh.axis,
                sign: wh.sign,
                startVal: wh.startVal,
                plane,
                startHit: startHit.clone(),
                handleMesh: handleHit.object,
                origHandlePos: handleHit.object.position.clone(),
              };
              controls.enabled = false;
              e.stopPropagation();
              renderer.domElement.style.cursor = wh.axis === 'x' ? 'ew-resize' : 'ns-resize';
              return;
            }
          }
        }

        // Start 3D object dragging if Drag Mode is active OR holding Shift (disabled in readOnly tour mode)
        if (
          !readOnlyRef.current &&
          houseGroupRef.current &&
          (dragModeRef.current || e.shiftKey)
        ) {
          const rect = renderer.domElement.getBoundingClientRect();
          pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
          raycaster.setFromCamera(pointer, camera);
          const hits = raycaster.intersectObjects(houseGroupRef.current.children, true);

          for (const hit of hits) {
            let cur: THREE.Object3D | null = hit.object;
            while (cur && cur !== houseGroupRef.current) {
              const winDragId = cur.userData?.draggableWindowId as string | undefined;
              if (winDragId) {
                const winY = (cur.userData?.floorY as number) ?? cur.position.y;
                const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -winY);
                const startHit = new THREE.Vector3();
                if (raycaster.ray.intersectPlane(plane, startHit)) {
                  const existingShift = configRef.current.interior?.windowOffsets?.[winDragId] || 0;
                  activeDragRef.current = {
                    kind: 'window',
                    key: winDragId,
                    windowAxis: (cur.userData?.windowAxis as 'x' | 'z') || 'x',
                    windowMin: cur.userData?.windowMin as number | undefined,
                    windowMax: cur.userData?.windowMax as number | undefined,
                    group: cur,
                    plane,
                    startHit: startHit.clone(),
                    origGroupPos: cur.position.clone(),
                    origOffset: { dx: existingShift, dz: 0 },
                  };
                  controls.enabled = false;
                  e.stopPropagation();
                  setIsDragging3D(true);
                  renderer.domElement.style.cursor = 'grabbing';
                  return;
                }
              }
              const dragKeyEarly = cur.userData?.draggableKey as InteriorObjectType | undefined;
              if (cameraModeRef.current === 'exterior' && dragKeyEarly !== 'gardenTree') {
                cur = cur.parent;
                continue;
              }
              const catalogId = cur.userData?.draggableCatalogId as string | undefined;
              if (catalogId) {
                const floorY = (cur.userData?.floorY as number) ?? 0.5;
                const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -floorY);
                const startHit = new THREE.Vector3();
                if (raycaster.ray.intersectPlane(plane, startHit)) {
                  const existingItem = (configRef.current.interior?.placedItems || []).find((i) => i.id === catalogId);
                  activeDragRef.current = {
                    kind: 'catalog',
                    key: catalogId,
                    isDoorCatalog:
                      existingItem?.kind === 'door-single' ||
                      existingItem?.kind === 'door-double' ||
                      existingItem?.kind === 'window-custom' ||
                      existingItem?.kind === 'curtain-fabric' ||
                      existingItem?.kind === 'curtain-blind' ||
                      existingItem?.kind === 'tv-wall' ||
                      existingItem?.kind === 'shower-head' ||
                      existingItem?.kind === 'wall-mirror',
                    floor: existingItem?.floor || 1,
                    group: cur,
                    plane,
                    startHit: startHit.clone(),
                    origGroupPos: cur.position.clone(),
                    origOffset: { dx: existingItem?.x ?? cur.position.x, dz: existingItem?.z ?? cur.position.z, rotY: existingItem?.rotY ?? 0 },
                  };
                  controls.enabled = false;
                  e.stopPropagation();
                  setIsDragging3D(true);
                  renderer.domElement.style.cursor = 'grabbing';
                  return;
                }
              }
              const dragKey = cur.userData?.draggableKey as string | undefined;
              if (dragKey) {
                const floorY = (cur.userData?.floorY as number) ?? 0.5;
                const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -floorY);
                const startHit = new THREE.Vector3();
                if (raycaster.ray.intersectPlane(plane, startHit)) {
                  const existingOff = configRef.current.interior?.objectOffsets?.[dragKey] || { dx: 0, dz: 0 };
                  activeDragRef.current = {
                    kind: 'builtin',
                    key: dragKey,
                    group: cur,
                    plane,
                    startHit: startHit.clone(),
                    origGroupPos: cur.position.clone(),
                    origOffset: { ...existingOff },
                  };
                  controls.enabled = false;
                  e.stopPropagation();
                  setIsDragging3D(true);
                  renderer.domElement.style.cursor = 'grabbing';
                  return;
                }
              }
              cur = cur.parent;
            }
          }
        }
      };

      const handlePointerMove = (e: PointerEvent) => {
        if (!houseGroupRef.current) return;
        const rect = renderer.domElement.getBoundingClientRect();
        pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(pointer, camera);

        // Live 60fps 3D Cutaway Wall Stretching / Shrinking!
        if (wallResizeDragRef.current) {
          const wd = wallResizeDragRef.current;
          const hitPt = new THREE.Vector3();
          if (raycaster.ray.intersectPlane(wd.plane, hitPt)) {
            if (wd.axis === 'x') {
              const dx = Math.max(-2.5, Math.min(2.5, hitPt.x - wd.startHit.x));
              wd.handleMesh.position.set(wd.origHandlePos.x + dx, wd.origHandlePos.y, wd.origHandlePos.z);
            } else {
              const dz = Math.max(-2.5, Math.min(2.5, hitPt.z - wd.startHit.z));
              wd.handleMesh.position.set(wd.origHandlePos.x, wd.origHandlePos.y, wd.origHandlePos.z + dz);
            }
          }
          return;
        }

        // Live 60fps 3D object drag along floor plane (with automatic wall-snapping for doors!)
        if (activeDragRef.current) {
          const hitPt = new THREE.Vector3();
          if (raycaster.ray.intersectPlane(activeDragRef.current.plane, hitPt)) {
            const dx = hitPt.x - activeDragRef.current.startHit.x;
            const dz = hitPt.z - activeDragRef.current.startHit.z;
            const targetX = activeDragRef.current.origGroupPos.x + dx;
            const targetZ = activeDragRef.current.origGroupPos.z + dz;
            if (activeDragRef.current.kind === 'window') {
              if (activeDragRef.current.windowAxis === 'z') {
                const rawZ = activeDragRef.current.origGroupPos.z + dz;
                const clampedZ =
                  activeDragRef.current.windowMin != null && activeDragRef.current.windowMax != null
                    ? Math.max(activeDragRef.current.windowMin, Math.min(activeDragRef.current.windowMax, rawZ))
                    : rawZ;
                activeDragRef.current.group.position.set(
                  activeDragRef.current.origGroupPos.x,
                  activeDragRef.current.origGroupPos.y,
                  clampedZ
                );
              } else {
                const rawX = activeDragRef.current.origGroupPos.x + dx;
                const clampedX =
                  activeDragRef.current.windowMin != null && activeDragRef.current.windowMax != null
                    ? Math.max(activeDragRef.current.windowMin, Math.min(activeDragRef.current.windowMax, rawX))
                    : rawX;
                activeDragRef.current.group.position.set(
                  clampedX,
                  activeDragRef.current.origGroupPos.y,
                  activeDragRef.current.origGroupPos.z
                );
              }
            } else if (activeDragRef.current.isDoorCatalog) {
              const snapped = snapDoorToNearestWall(activeDragRef.current.floor || 1, targetX, targetZ);
              activeDragRef.current.group.position.set(snapped.x, activeDragRef.current.origGroupPos.y, snapped.z);
              activeDragRef.current.group.rotation.y = snapped.rotY;
            } else {
              // Clamp inside floor bounds so furniture never flies outside into the yard!
              const fl = buildingLayoutsRef.current[Math.max(0, (activeDragRef.current.floor || 1) - 1)];
              const clampedX = fl ? Math.max(fl.bounds.minX + 0.45, Math.min(fl.bounds.maxX - 0.45, targetX)) : targetX;
              const clampedZ = fl ? Math.max(fl.bounds.minZ + 0.45, Math.min(fl.bounds.maxZ - 0.45, targetZ)) : targetZ;
              activeDragRef.current.group.position.set(clampedX, activeDragRef.current.origGroupPos.y, clampedZ);
            }
          }
          return;
        }

        const hits = raycaster.intersectObjects(houseGroupRef.current.children, true);
        const wallHandleHit = hits.find((h) => Boolean(h.object.userData?.wallHandle));
        if (wallHandleHit && cameraModeRef.current === 'cutaway') {
          const wh = wallHandleHit.object.userData.wallHandle as { axis: 'x' | 'z' };
          renderer.domElement.style.cursor = wh.axis === 'x' ? 'ew-resize' : 'ns-resize';
          return;
        }
        const overDoor = hits.some((h) => Boolean(h.object.userData?.enterRoomId));
        const overInteriorObj = hits.some((h) => {
          const obj = h.object.userData?.interiorObject as InteriorObjectType | undefined;
          if (!obj) return false;
          return cameraModeRef.current !== 'exterior' || obj === 'door' || obj === 'window' || obj === 'roof';
        });

        if (cameraModeRef.current === 'inside' && !overDoor && !overInteriorObj && !dragModeRef.current) {
          const floorHit = hits.find((h) => h.object.userData?.walkableFloor);
          if (floorHit && walkCursorRef.current) {
            walkCursorRef.current.position.set(floorHit.point.x, floorHit.point.y + 0.04, floorHit.point.z);
            walkCursorRef.current.visible = true;
            renderer.domElement.style.cursor = 'pointer';
            return;
          }
        }

        if (walkCursorRef.current) walkCursorRef.current.visible = false;
        renderer.domElement.style.cursor =
          dragModeRef.current && overInteriorObj ? 'grab' : overDoor || overInteriorObj ? 'pointer' : '';
      };

      const handlePointerUp = (e: PointerEvent) => {
        // Commit 3D Cutaway Wall Stretch / Shrink to room layout!
        if (wallResizeDragRef.current) {
          const wd = wallResizeDragRef.current;
          const deltaM =
            wd.axis === 'x'
              ? wd.handleMesh.position.x - wd.origHandlePos.x
              : wd.handleMesh.position.z - wd.origHandlePos.z;
          const snap = (v: number, min: number, max: number) =>
            Math.max(min, Math.min(max, Math.round(v * 5) / 5));

          if (Math.abs(deltaM) >= 0.08) {
            if (wd.kind === 'outer' && wd.side) {
              const minLim = wd.side === 'frontDelta' ? -3.5 : wd.side === 'backDelta' ? -3.0 : -2.0;
              const maxLim = wd.side === 'frontDelta' ? 2.5 : 2.0;
              onUpdateFloorOverrideRef.current?.(wd.floor, {
                [wd.side]: snap(wd.startVal + deltaM * wd.sign, minLim, maxLim),
              });
            } else if (wd.kind === 'split') {
              onUpdateFloorOverrideRef.current?.(wd.floor, {
                splitShift: snap(wd.startVal + deltaM * wd.sign, -2.5, 2.5),
              });
            } else if (wd.kind === 'bath-depth') {
              onUpdateFloorOverrideRef.current?.(wd.floor, {
                bathDepthDelta: snap(wd.startVal + deltaM * wd.sign, -1.2, 3.5),
              });
            } else if (wd.kind === 'room-weight' && wd.roomId) {
              // Stretching wall by +1m grows room weight by ~0.35
              const nextW = Math.max(0.45, Math.min(2.6, wd.startVal + deltaM * wd.sign * 0.35));
              onResizeRoomWeightRef.current?.(wd.floor, wd.roomId, nextW);
            }
          }
          wallResizeDragRef.current = null;
          controls.enabled = true;
          renderer.domElement.style.cursor = '';
          return;
        }

        // Finish 3D object drag and commit exact visual drop position to config!
        if (activeDragRef.current) {
          const drag = activeDragRef.current;
          const movedDx = drag.group.position.x - drag.origGroupPos.x;
          const movedDz = drag.group.position.z - drag.origGroupPos.z;
          const didActuallyMove = Math.hypot(movedDx, movedDz) > 0.06;

          if (drag.kind === 'window') {
            if (didActuallyMove) {
              const deltaAxis = drag.windowAxis === 'z' ? movedDz : movedDx;
              const nextWinOffsets = {
                ...(configRef.current.interior?.windowOffsets || {}),
                [drag.key]: Math.round((drag.origOffset.dx + deltaAxis) * 20) / 20,
              };
              onUpdateInteriorRef.current?.({ windowOffsets: nextWinOffsets });
            } else {
              setSelectedObject('window');
              setSelectedWindowId(drag.key);
            }
          } else if (drag.kind === 'catalog') {
            if (didActuallyMove) {
              const finalX = Math.round(drag.group.position.x * 20) / 20;
              const finalZ = Math.round(drag.group.position.z * 20) / 20;
              const nextItems = (configRef.current.interior?.placedItems || []).map((item) =>
                item.id === drag.key
                  ? {
                      ...item,
                      x: finalX,
                      z: finalZ,
                      rotY: drag.isDoorCatalog ? drag.group.rotation.y : item.rotY,
                    }
                  : item
              );
              onUpdateInteriorRef.current?.({ placedItems: nextItems });
            } else {
              setSelectedObject('catalogItem');
              setSelectedCatalogItemId(drag.key);
            }
          } else {
            if (didActuallyMove) {
              const nextOffsets = {
                ...(configRef.current.interior?.objectOffsets || {}),
                [drag.key]: {
                  ...drag.origOffset,
                  dx: Math.round((drag.origOffset.dx + movedDx) * 20) / 20,
                  dz: Math.round((drag.origOffset.dz + movedDz) * 20) / 20,
                },
              };
              onUpdateInteriorRef.current?.({ objectOffsets: nextOffsets });
            } else {
              setSelectedObject(drag.key as InteriorObjectType);
            }
          }
          activeDragRef.current = null;
          setIsDragging3D(false);
          controls.enabled = true;
          renderer.domElement.style.cursor = '';
          return;
        }

        const dist = Math.hypot(e.clientX - downX, e.clientY - downY);
        if (dist > 6 || !houseGroupRef.current) return;

        const rect = renderer.domElement.getBoundingClientRect();
        pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

        raycaster.setFromCamera(pointer, camera);
        const hits = raycaster.intersectObjects(houseGroupRef.current.children, true);

        // Priority 1: Check clickable doorway hotspots to enter a room (in exterior/cutaway mode; in 'inside' mode, clicking the floor or doorway ring walks smoothly there instead of teleporting/no-oping!)
        if (cameraModeRef.current !== 'inside') {
          for (const hit of hits) {
            const roomId = hit.object.userData?.enterRoomId as string | undefined;
            if (roomId && onEnterRoomRef.current) {
              onEnterRoomRef.current(roomId);
              return;
            }
          }
        }

        // Priority 2 (Inside mode): If the CLOSEST solid hit is a walkable floor (e.g. Floor 2/3 slab),
        // walk there IMMEDIATELY instead of raycasting through the floor into the ceiling of the floor below!
        if (cameraModeRef.current === 'inside') {
          const firstFloorHit = hits.find((h) => h.object.userData?.walkableFloor);
          const firstObjHit = hits.find((h) => {
            const t = h.object.userData?.interiorObject as InteriorObjectType | undefined;
            if (!t) return false;
            // Ignore ceilings below the camera's eye level (those belong to the floor underneath!)
            if (t === 'ceiling' && h.point.y < camera.position.y) return false;
            return true;
          });
          if (firstFloorHit && (!firstObjHit || firstFloorHit.distance <= firstObjHit.distance)) {
            const b = walkBoundsRef.current;
            const targetX = Math.max(b.minX, Math.min(b.maxX, firstFloorHit.point.x));
            const targetZ = Math.max(b.minZ, Math.min(b.maxZ, firstFloorHit.point.z));
            walkPathRef.current = planInsideWalkPath(camera.position.x, camera.position.z, targetX, targetZ, camera.position.y);
            return;
          }
        }

        // Priority 3: Clickable interior objects (and Doors/Windows/Roof/GardenTree in Exterior mode — NEVER X-ray through solid roof/walls to hidden interior doors!)
        for (const hit of hits) {
          const objType = hit.object.userData?.interiorObject as InteriorObjectType | undefined;
          if (objType === 'ceiling' && cameraModeRef.current === 'inside' && hit.point.y < camera.position.y) {
            continue;
          }
          if (
            objType &&
            (cameraModeRef.current !== 'exterior' ||
              objType === 'door' ||
              objType === 'window' ||
              objType === 'roof' ||
              objType === 'gardenTree')
          ) {
            setSelectedObject(objType);
            setSelectedWallId((hit.object.userData?.wallId as string) || null);
            setSelectedWallRoomId((hit.object.userData?.wallRoomId as string) || null);
            setSelectedDoorId((hit.object.userData?.doorId as string) || (objType === 'door' ? 'main-door' : null));
            setSelectedWindowId((hit.object.userData?.windowId as string) || null);
            setSelectedCatalogItemId((hit.object.userData?.catalogItemId as string) || null);
            if (objType === 'roof' && onSelectRef.current) {
              onSelectRef.current('roof');
            }
            if (objType === 'door' || objType === 'window' || objType === 'interiorWall') {
              const fH = configRef.current.floorHeight || 3.4;
              const hitFloor = Math.max(1, Math.min(configRef.current.floors, Math.floor((hit.point.y - 0.35) / fH) + 1));
              lastClickedWallRef.current = { floor: hitFloor, x: hit.point.x, z: hit.point.z };
            }
            return;
          }
          // In Exterior mode, stop at the first solid painted exterior surface (wall/trim/roof) so clicks NEVER pass through walls to hidden interior doors!
          if (cameraModeRef.current === 'exterior' && hit.object.userData?.paintZone) {
            if (hit.object.userData.paintZone === 'roof') {
              setSelectedObject('roof');
              onSelectRef.current?.('roof');
              return;
            }
            break;
          }
        }

        // Priority 4: Fallback Click-on-Floor walk when in 'inside' mode
        if (cameraModeRef.current === 'inside') {
          const floorHit = hits.find((h) => h.object.userData?.walkableFloor);
          if (floorHit) {
            const b = walkBoundsRef.current;
            const targetX = Math.max(b.minX, Math.min(b.maxX, floorHit.point.x));
            const targetZ = Math.max(b.minZ, Math.min(b.maxZ, floorHit.point.z));
            walkPathRef.current = planInsideWalkPath(camera.position.x, camera.position.z, targetX, targetZ, camera.position.y);
            return;
          }
        }

        // Priority 4: Check exterior paint zone click
        if (!onSelectRef.current) return;
        for (const hit of hits) {
          const zone = hit.object.userData?.paintZone as PaintZone | undefined;
          if (zone) {
            onSelectRef.current(zone);
            break;
          }
        }
      };

      // Keyboard WASD / Arrow walkthrough when inside
      const handleKeyDown = (e: KeyboardEvent) => {
        if (
          document.activeElement?.tagName === 'INPUT' ||
          document.activeElement?.tagName === 'TEXTAREA'
        ) {
          return;
        }
        keysPressedRef.current.add(e.key.toLowerCase());
      };
      const handleKeyUp = (e: KeyboardEvent) => {
        keysPressedRef.current.delete(e.key.toLowerCase());
      };

      const handleWindowPointerMove = (e: PointerEvent) => {
        if (activeDragRef.current || wallResizeDragRef.current) {
          handlePointerMove(e);
        }
      };
      const handleWindowPointerUp = (e: PointerEvent) => {
        if (activeDragRef.current || wallResizeDragRef.current) {
          handlePointerUp(e);
        }
      };

      // Use capture phase on pointerdown so 3D object dragging intercepts cleanly BEFORE OrbitControls!
      renderer.domElement.addEventListener('pointerdown', handlePointerDown, { capture: true });
      renderer.domElement.addEventListener('pointermove', handlePointerMove);
      renderer.domElement.addEventListener('pointerup', handlePointerUp);
      window.addEventListener('pointermove', handleWindowPointerMove);
      window.addEventListener('pointerup', handleWindowPointerUp);
      window.addEventListener('pointercancel', handleWindowPointerUp);
      window.addEventListener('keydown', handleKeyDown);
      window.addEventListener('keyup', handleKeyUp);

      // Resize observer
      const resizeObserver = new ResizeObserver(() => {
        if (!container || !rendererRef.current || !cameraRef.current) return;
        const w = container.clientWidth;
        const h = container.clientHeight;
        if (w === 0 || h === 0) return;
        cameraRef.current.aspect = w / h;
        cameraRef.current.updateProjectionMatrix();
        rendererRef.current.setSize(w, h);
      });
      resizeObserver.observe(container);

      // Animation loop
      let animId = 0;
      let lastFrameTime = performance.now();
      let walkCurrentSpeed = 0;
      const keyVelocity = new THREE.Vector3();
      const forward = new THREE.Vector3();
      const right = new THREE.Vector3();

      const animate = () => {
        animId = requestAnimationFrame(animate);
        const nowMs = performance.now();
        const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastFrameTime) / 1000));
        lastFrameTime = nowMs;
        controls.autoRotate = autoRotateRef.current && cameraModeRef.current === 'exterior';
        controls.autoRotateSpeed = 0.85;

        // Gentle pulsing glow on doorway portal rings
        if (pulseMeshesRef.current.length > 0) {
          const t = performance.now() * 0.0035;
          const pulse = 1 + Math.sin(t) * 0.14;
          const opacity = 0.55 + Math.sin(t) * 0.25;
          pulseMeshesRef.current.forEach((m) => {
            m.scale.set(pulse, pulse, 1);
            const mat = m.material as THREE.MeshBasicMaterial;
            if (mat) mat.opacity = opacity;
          });
        }

        // Helper: clamp an (x, z) point strictly inside floor bounds & outside SOLID walls/stairwell
        // (furniture is softly routed around by A* so the user NEVER gets trapped on a table or lamp!)
        const clampInsidePos = (rawX: number, rawZ: number): { x: number; z: number; hit: boolean } => {
          const b = walkBoundsRef.current;
          let x = Math.max(b.minX, Math.min(b.maxX, rawX));
          let z = Math.max(b.minZ, Math.min(b.maxZ, rawZ));
          let hit = x !== rawX || z !== rawZ;
          const curFl = activeInsideFloorRef.current;
          const solidObs = [
            ...walkObstaclesRef.current.filter((o) => o.solid),
            ...builtInObstaclesRef.current.filter((o) => o.floor === curFl && o.solid),
          ];
          for (let pass = 0; pass < 2; pass++) {
            for (const ob of solidObs) {
              if (x > ob.minX && x < ob.maxX && z > ob.minZ && z < ob.maxZ) {
                hit = true;
                const dLeft = x - ob.minX;
                const dRight = ob.maxX - x;
                const dBack = z - ob.minZ;
                const dFront = ob.maxZ - z;
                const minD = Math.min(dLeft, dRight, dBack, dFront);
                if (minD === dLeft) x = ob.minX;
                else if (minD === dRight) x = ob.maxX;
                else if (minD === dBack) z = ob.minZ;
                else z = ob.maxZ;
                x = Math.max(b.minX, Math.min(b.maxX, x));
                z = Math.max(b.minZ, Math.min(b.maxZ, z));
              }
            }
          }
          return { x, z, hit };
        };

        // Axis-separated sliding movement helper: lets the user glide smoothly along a wall and RIGHT THROUGH open 0.70m+ WC/room doorways!
        const slideInsideMove = (curX: number, curZ: number, dx: number, dz: number): { x: number; z: number; hit: boolean } => {
          const direct = clampInsidePos(curX + dx, curZ + dz);
          if (!direct.hit) return direct;
          // Try X-only then Z-only sliding so diagonal movement into a doorframe slides into the opening instead of bouncing back!
          const tryX = clampInsidePos(curX + dx, curZ);
          const tryZ = clampInsidePos(tryX.x, curZ + dz);
          const distSlide = Math.hypot(tryZ.x - curX, tryZ.z - curZ);
          const distDirect = Math.hypot(direct.x - curX, direct.z - curZ);
          if (distSlide > distDirect + 0.002) {
            return { x: tryZ.x, z: tryZ.z, hit: tryX.hit && tryZ.hit };
          }
          // Also try Z-only then X-only
          const tryZFirst = clampInsidePos(curX, curZ + dz);
          const tryXSecond = clampInsidePos(curX + dx, tryZFirst.z);
          const distSlide2 = Math.hypot(tryXSecond.x - curX, tryXSecond.z - curZ);
          if (distSlide2 > distDirect + 0.002) {
            return { x: tryXSecond.x, z: tryXSecond.z, hit: tryZFirst.hit && tryXSecond.hit };
          }
          return direct;
        };

        // Smooth frame-rate-independent click-to-walk waypoint glide in 'inside' mode
        // (follows A* smoothed path around tables/sofas/walls with ease-in & final-leg ease-out!)
        if (cameraModeRef.current === 'inside' && walkPathRef.current.length > 0) {
          const path = walkPathRef.current;
          let wp = path[0];
          let delta = wp.clone().sub(camera.position);
          delta.y = 0;
          let distToWp = delta.length();
          // Advance seamlessly past intermediate waypoints without stopping
          while (path.length > 1 && distToWp < 0.22) {
            path.shift();
            wp = path[0];
            delta = wp.clone().sub(camera.position);
            delta.y = 0;
            distToWp = delta.length();
          }
          if (path.length === 1 && distToWp < 0.04) {
            walkPathRef.current = [];
            walkCurrentSpeed = 0;
          } else {
            let totalRem = distToWp;
            for (let i = 0; i < path.length - 1; i++) {
              totalRem += Math.hypot(path[i + 1].x - path[i].x, path[i + 1].z - path[i].z);
            }
            // Smooth ease-in up to 2.8 m/s, decelerate smoothly only on the final 0.85m
            const desiredSpeed = Math.min(2.8, Math.max(0.35, totalRem * 3.1));
            walkCurrentSpeed += (desiredSpeed - walkCurrentSpeed) * Math.min(1, dt * 8.5);
            const stepLen = Math.min(distToWp, walkCurrentSpeed * dt);
            const step = delta.normalize().multiplyScalar(stepLen);
            const res = slideInsideMove(camera.position.x, camera.position.z, step.x, step.z);
            const dx = res.x - camera.position.x;
            const dz = res.z - camera.position.z;
            camera.position.x = res.x;
            camera.position.z = res.z;
            controls.target.x += dx;
            controls.target.z += dz;
            if (Math.hypot(dx, dz) < 0.0008 && walkCurrentSpeed > 0.25) {
              walkPathRef.current = [];
              walkCurrentSpeed = 0;
            }
          }
        } else {
          walkCurrentSpeed = 0;
        }

        // Smooth keyboard & on-screen D-pad walking in 'inside' mode (interpolated velocity for silky start & stop!)
        if (cameraModeRef.current === 'inside') {
          const desiredVel = new THREE.Vector3();
          if (keysPressedRef.current.size > 0) {
            walkPathRef.current = [];
            const maxKeySpeed = 2.8;
            camera.getWorldDirection(forward);
            forward.y = 0;
            forward.normalize();
            right.crossVectors(forward, camera.up).normalize();

            if (keysPressedRef.current.has('w') || keysPressedRef.current.has('arrowup')) desiredVel.add(forward);
            if (keysPressedRef.current.has('s') || keysPressedRef.current.has('arrowdown')) desiredVel.sub(forward);
            if (keysPressedRef.current.has('d') || keysPressedRef.current.has('arrowright')) desiredVel.add(right);
            if (keysPressedRef.current.has('a') || keysPressedRef.current.has('arrowleft')) desiredVel.sub(right);

            if (desiredVel.lengthSq() > 0) {
              desiredVel.normalize().multiplyScalar(maxKeySpeed);
            }
          }
          keyVelocity.lerp(desiredVel, Math.min(1, dt * 11));
          if (keyVelocity.lengthSq() > 0.0004) {
            const res = slideInsideMove(
              camera.position.x,
              camera.position.z,
              keyVelocity.x * dt,
              keyVelocity.z * dt
            );
            const appliedX = res.x - camera.position.x;
            const appliedZ = res.z - camera.position.z;
            camera.position.x = res.x;
            camera.position.z = res.z;
            controls.target.x += appliedX;
            controls.target.z += appliedZ;
          } else {
            keyVelocity.set(0, 0, 0);
          }
        } else {
          keyVelocity.set(0, 0, 0);
        }

        controls.update();
        // Hard-clamp BOTH camera.position AND controls.target inside active room bounds & outside TV/furniture/stairwell!
        if (cameraModeRef.current === 'inside') {
          const res = clampInsidePos(camera.position.x, camera.position.z);
          if (res.hit) {
            const dx = res.x - camera.position.x;
            const dz = res.z - camera.position.z;
            camera.position.x = res.x;
            camera.position.z = res.z;
            controls.target.x += dx;
            controls.target.z += dz;
          }
          // Also keep controls.target inside room bounds so OrbitControls never pulls camera behind a wall or TV!
          const b = walkBoundsRef.current;
          controls.target.x = Math.max(b.minX - 0.15, Math.min(b.maxX + 0.15, controls.target.x));
          controls.target.z = Math.max(b.minZ - 0.15, Math.min(b.maxZ + 0.15, controls.target.z));
        }
        renderer.render(scene, camera);
      };
      animate();

      return () => {
        cancelAnimationFrame(animId);
        resizeObserver.disconnect();
        renderer.domElement.removeEventListener('pointerdown', handlePointerDown, { capture: true });
        renderer.domElement.removeEventListener('pointermove', handlePointerMove);
        renderer.domElement.removeEventListener('pointerup', handlePointerUp);
        window.removeEventListener('pointermove', handleWindowPointerMove);
        window.removeEventListener('pointerup', handleWindowPointerUp);
        window.removeEventListener('pointercancel', handleWindowPointerUp);
        window.removeEventListener('keydown', handleKeyDown);
        window.removeEventListener('keyup', handleKeyUp);
        renderer.domElement.removeEventListener('webglcontextlost', handleContextLost, false);
        controls.dispose();
        scene.environment = null;
        // Dispose scene geometries/materials while keeping the shared singleton WebGLRenderer alive for instant remounts
        scene.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (mesh.geometry) mesh.geometry.dispose();
          if (mesh.material) {
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            mats.forEach((m) => m.dispose());
          }
        });
        if (renderer.domElement.parentElement === container) {
          container.removeChild(renderer.domElement);
        }
        rendererRef.current = null;
      };
    }, []);

    // Move camera smoothly whenever view mode / room / cutaway floor changes
    useEffect(() => {
      applyCameraPreset(cameraViewMode, cutawayFloor, activeRoomObj, config);
    }, [cameraViewMode, cutawayFloor, activeRoomObj?.id]);

    // Rebuild house, interior rooms, car/garage & environment whenever config or cutaway changes
    useEffect(() => {
      const scene = sceneRef.current;
      const houseGroup = houseGroupRef.current;
      const envGroup = envGroupRef.current;
      const lights = lightsRef.current;
      if (!scene || !houseGroup || !envGroup || !lights) return;

      const clearGroup = (group: THREE.Group) => {
        while (group.children.length > 0) {
          const child = group.children[0];
          group.remove(child);
          child.traverse((obj) => {
            const m = obj as THREE.Mesh;
            if (m.geometry) m.geometry.dispose();
            if (m.material) {
              if (Array.isArray(m.material)) m.material.forEach((mat) => mat.dispose());
              else m.material.dispose();
            }
          });
        }
      };

      clearGroup(houseGroup);
      clearGroup(envGroup);
      lights.dynamicLights.forEach((nl) => scene.remove(nl));
      lights.dynamicLights = [];
      pulseMeshesRef.current = [];
      builtInObstaclesRef.current = [];

      // Lighting preset + Rich Outdoor Landscape (default) vs Minimal Studio backdrop
      const isStudioBackdrop = config.studioBackdrop === 'studio';
      const rendererInstance = rendererRef.current;
      if (config.lighting === 'day') {
        const bgHex = isStudioBackdrop ? '#E5DFD4' : '#BDDDF4';
        scene.background = new THREE.Color(bgHex);
        scene.fog = new THREE.FogExp2(bgHex, isStudioBackdrop ? 0.0045 : 0.0072);
        scene.environmentIntensity = cameraViewMode === 'inside' ? 0.56 : 0.48;
        if (rendererInstance) rendererInstance.toneMappingExposure = cameraViewMode === 'inside' ? 0.94 : 0.9;
        lights.ambient.intensity = cameraViewMode === 'inside' ? 0.08 : 0.04;
        lights.hemi.intensity = cameraViewMode === 'inside' ? 0.34 : isStudioBackdrop ? 0.3 : 0.34;
        lights.hemi.color.set(isStudioBackdrop ? '#fff8ee' : '#dff0ff');
        lights.hemi.groundColor.set(isStudioBackdrop ? '#b59e82' : '#6d8258');
        lights.sun.color.set('#ffe4c2');
        lights.sun.intensity = cameraViewMode === 'inside' ? 1.05 : isStudioBackdrop ? 1.28 : 1.35;
        lights.sun.position.set(14, 21, 15);
      } else if (config.lighting === 'sunset') {
        const bgHex = isStudioBackdrop ? '#EDE0D0' : '#F2B880';
        scene.background = new THREE.Color(bgHex);
        scene.fog = new THREE.FogExp2(bgHex, 0.008);
        scene.environmentIntensity = 0.44;
        if (rendererInstance) rendererInstance.toneMappingExposure = 0.92;
        lights.ambient.intensity = 0.05;
        lights.hemi.intensity = 0.28;
        lights.hemi.color.set('#ffd6a8');
        lights.hemi.groundColor.set('#8f725c');
        lights.sun.color.set('#ff964c');
        lights.sun.intensity = 1.4;
        lights.sun.position.set(24, 10, 14);
      } else {
        scene.background = new THREE.Color('#131C2B');
        scene.fog = new THREE.FogExp2('#131C2B', 0.011);
        scene.environmentIntensity = cameraViewMode === 'inside' ? 0.36 : 0.22;
        if (rendererInstance) rendererInstance.toneMappingExposure = 0.95;
        lights.ambient.intensity = cameraViewMode === 'inside' ? 0.12 : 0.06;
        lights.hemi.intensity = 0.16;
        lights.hemi.color.set('#354b70');
        lights.hemi.groundColor.set('#1f2633');
        lights.sun.color.set('#7fa4d6');
        lights.sun.intensity = 0.38;
        lights.sun.position.set(-14, 22, 14);
      }

      // Dimensions
      const W = Math.max(3.5, Math.min(18, config.landWidth));
      const D = Math.max(8, Math.min(30, config.landDepth));
      const setback = Math.max(0, Math.min(D - 6, config.frontSetback));
      const rearSetback = config.rearSetback != null ? Math.max(0, Math.min(5, config.rearSetback)) : 1.0;
      const houseW = W;
      const houseD = Math.max(5.5, D - setback - rearSetback);
      const floors = Math.max(1, Math.min(5, Math.round(config.floors)));
      const fH = config.floorHeight || 3.4;
      const totalH = floors * fH;
      const wallT = 0.18;

      const houseCenterZ = -D / 2 + rearSetback + houseD / 2;
      const frontZ = houseCenterZ + houseD / 2;
      const backZ = houseCenterZ - houseD / 2;

      // Update walkable interior bounds (keep active room tight bounds when already in 'inside' mode!)
      if (cameraViewMode !== 'inside') {
        walkBoundsRef.current = {
          minX: -houseW / 2 + wallT + 0.32,
          maxX: houseW / 2 - wallT - 0.32,
          minZ: backZ + wallT + 0.32,
          maxZ: frontZ - wallT - 0.32,
        };
      }

      const visibleFloors =
        cameraViewMode === 'cutaway'
          ? cutawayFloor === 1.5 && config.hasMezzanine
            ? 1
            : Math.min(floors, Math.max(1, Math.floor(cutawayFloor)))
          : floors;

      // Materials
      const makePaintMat = (hex: string, roughness = 0.78, metalness = 0.05) =>
        new THREE.MeshStandardMaterial({ color: hex, roughness, metalness });

      const mainWallMat = makePaintMat(config.paint.mainWall.hex, 0.82, 0.02);
      const accentWallMat = makePaintMat(config.paint.accentWall.hex, 0.72, 0.05);
      const trimMat = makePaintMat(config.paint.trim.hex, 0.65, 0.06);
      const roofMat = makePaintMat(config.paint.roof.hex, 0.68, 0.08);
      const gateMat = makePaintMat(config.paint.gate.hex, 0.55, 0.25);
      const interiorWallMat = makePaintMat(config.interiorWallColor || '#F7F4EC', 0.88, 0.0);

      const glassMat = new THREE.MeshPhysicalMaterial({
        color: config.lighting === 'night' && cameraViewMode === 'exterior' ? '#FFE1A8' : '#E2EFF6',
        emissive: config.lighting === 'night' && cameraViewMode === 'exterior' ? '#FFAE42' : '#000000',
        emissiveIntensity: config.lighting === 'night' && cameraViewMode === 'exterior' ? 0.55 : 0.0,
        transparent: true,
        opacity: cameraViewMode === 'exterior' ? 0.34 : 0.2,
        roughness: 0.04,
        metalness: 0.08,
        reflectivity: 0.92,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
      });
      const frameMat = new THREE.MeshStandardMaterial({ color: '#26292E', roughness: 0.4, metalness: 0.6 });
      const woodMat = new THREE.MeshStandardMaterial({ color: '#9C663B', roughness: 0.72, metalness: 0.05 });
      const lightWoodMat = new THREE.MeshStandardMaterial({ color: '#C99B6B', roughness: 0.7, metalness: 0.04 });
      const concreteMat = new THREE.MeshStandardMaterial({ color: '#D4CFC7', roughness: 0.9 });

      const interiorCfg: InteriorDesignConfig = Object.assign(
        {
          tvOn: true,
          tvChannel: 'nature' as TVChannel,
          tvMount: 'wall' as TVMountType,
          tvSizeInch: 75 as TVSizeInch,
          sofaStyle: 'l-shape' as SofaStyle,
          sofaColor: '#6E7B85',
          bedStyle: 'modern' as BedStyle,
          bedColor: '#A38F78',
          kitchenCabinetColor: '#F2EFE9',
          floorTile: 'marble-white' as FloorTileType,
          doorOpen: false,
          doorMechanism: 'swing' as DoorMechanism,
          doorMaterial: 'glass-alu' as DoorMaterial,
          doorWidth: 2.6,
          doorHeight: 2.55,
          windowOpen: false,
          windowMechanism: 'casement' as WindowMechanism,
          windowFrameColor: '#26292E',
          windowGlassTint: 'clear-blue' as WindowGlassTint,
          lightsOn: true,
          lightFixtureStyle: 'modern-ring' as LightFixtureStyle,
          bulbType: 'warm-3000k' as BulbType,
          lightIntensity: 1.15,
          ceilingStyle: 'tray-led' as CeilingStyle,
          ceilingColor: '#FBFBF9',
          wallpaper: 'none' as WallpaperPattern,
          placedItems: [] as PlacedCatalogItem[],
        },
        config.interior || {}
      );

      const ceilingMat = new THREE.MeshStandardMaterial({
        color: interiorCfg.ceilingColor || '#FBFBF9',
        roughness: 0.84,
        metalness: 0.02,
      });
      const ceilingSoffitMat = new THREE.MeshStandardMaterial({
        color: interiorCfg.ceilingColor || '#FBFBF9',
        roughness: 0.78,
        metalness: 0.03,
      });

      // Apply decorative Wallpaper / Wall Cladding texture to interior walls when selected
      // Repeat count = real surface meters / texture_repeat_m (never stretches 1 tile across entire wall!)
      const wpRealTex =
        interiorCfg.wallpaper && interiorCfg.wallpaper !== 'none'
          ? resolveSurfaceTexture([`wp-${interiorCfg.wallpaper}`, interiorCfg.wallpaper], 1.2)
          : undefined;
      if (wpRealTex) {
        const wallSpanW = Math.max(3.0, houseW * 0.85);
        const wallSpanH = Math.max(2.6, config.floorHeight || 3.4);
        const realWpTex = loadRealPhotoTexture(
          wpRealTex.url,
          wallSpanW / wpRealTex.repeatM,
          wallSpanH / wpRealTex.repeatM
        );
        interiorWallMat.map = realWpTex;
        interiorWallMat.bumpMap = realWpTex;
        interiorWallMat.bumpScale = 0.02;
        interiorWallMat.color.set('#FFFFFF');
        interiorWallMat.roughness = interiorCfg.wallpaper === 'vertical-wood' ? 0.65 : 0.82;
        interiorWallMat.needsUpdate = true;
      } else {
        const wallpaperTex = createWallpaperTexture(
          interiorCfg.wallpaper || 'none',
          config.interiorWallColor || '#F7F4EC'
        );
        if (wallpaperTex) {
          interiorWallMat.map = wallpaperTex;
          interiorWallMat.color.set('#FFFFFF');
          interiorWallMat.roughness = interiorCfg.wallpaper === 'vertical-wood' ? 0.65 : 0.85;
          interiorWallMat.needsUpdate = true;
        }
      }

      // Smart Electrical & Bulb Color Temperature Mapping
      const isLightsOn = interiorCfg.lightsOn !== false;
      const bulbType = interiorCfg.bulbType || 'warm-3000k';
      const lightDimmer = Math.max(0.4, Math.min(2.0, interiorCfg.lightIntensity ?? 1.15));
      const bulbHex =
        bulbType === 'cool-6500k'
          ? '#E6F4FF'
          : bulbType === 'neutral-4000k'
          ? '#FFF6E8'
          : bulbType === 'rgb-mood'
          ? '#D8B4FE'
          : '#FFCC80';
      const bulbEmissiveMat = new THREE.MeshStandardMaterial({
        color: isLightsOn ? bulbHex : '#D6D3D1',
        emissive: isLightsOn ? bulbHex : '#000000',
        emissiveIntensity: isLightsOn ? 1.4 * lightDimmer : 0,
        roughness: 0.2,
      });
      const brassFixtureMat = new THREE.MeshStandardMaterial({ color: '#C8A252', roughness: 0.25, metalness: 0.85 });
      const switchPlateMat = new THREE.MeshStandardMaterial({ color: '#F8FAFC', roughness: 0.35 });

      const windowFrameMat = new THREE.MeshStandardMaterial({
        color: interiorCfg.windowFrameColor || '#26292E',
        roughness: 0.42,
        metalness: 0.52,
      });
      const windowGlassColor =
        interiorCfg.windowGlassTint === 'smoke-grey'
          ? '#2D3744'
          : interiorCfg.windowGlassTint === 'warm-bronze'
          ? '#A66F3E'
          : '#5BB2E6';
      const windowGlassMat = new THREE.MeshStandardMaterial({
        color: config.lighting === 'night' && cameraViewMode === 'exterior' ? '#FFE1A8' : windowGlassColor,
        emissive: config.lighting === 'night' && cameraViewMode === 'exterior' ? '#FFAE42' : windowGlassColor,
        emissiveIntensity: config.lighting === 'night' && cameraViewMode === 'exterior' ? 0.65 : 0.16,
        transparent: true,
        opacity: cameraViewMode === 'exterior' ? 0.82 : 0.55,
        roughness: 0.08,
        metalness: 0.42,
      });

      const doorGlassMat = new THREE.MeshPhysicalMaterial({
        color: '#9FD3EE',
        transparent: true,
        opacity: 0.42,
        roughness: 0.08,
        metalness: 0.22,
        clearcoat: 1.0,
        clearcoatRoughness: 0.06,
      });
      const xingfaAluMat = new THREE.MeshStandardMaterial({
        color: '#1E242B',
        roughness: 0.32,
        metalness: 0.68,
      });
      const makeDoorMatByType = (matType: DoorMaterial) =>
        matType === 'wood-oak'
          ? new THREE.MeshStandardMaterial({ color: '#C4915E', roughness: 0.65, metalness: 0.05 })
          : matType === 'wood-walnut'
          ? new THREE.MeshStandardMaterial({ color: '#5A3A28', roughness: 0.58, metalness: 0.08 })
          : matType === 'steel-black'
          ? new THREE.MeshStandardMaterial({ color: '#272A2E', roughness: 0.38, metalness: 0.72 })
          : doorGlassMat;
      const doorPanelMat = makeDoorMatByType(interiorCfg.doorMaterial);
      const getDoorState = (doorId: string) => {
        const dc = interiorCfg.doorCustoms?.[doorId];
        const baseOpen = dc?.open ?? Boolean(interiorCfg.doorOpen);
        const effOpen = readOnly
          ? doorId in tourDoorOverrides
            ? tourDoorOverrides[doorId]
            : tourAllDoorsOpen !== null
            ? tourAllDoorsOpen
            : baseOpen
          : baseOpen;
        return {
          open: effOpen,
          mechanism: dc?.mechanism ?? interiorCfg.doorMechanism,
          material: dc?.material ?? interiorCfg.doorMaterial,
          panelMat: dc?.material ? makeDoorMatByType(dc.material) : doorPanelMat,
          slideOffset: dc?.slideOffset,
        };
      };
      const doorHandleMat = new THREE.MeshStandardMaterial({ color: '#D4AF37', roughness: 0.25, metalness: 0.85 });

      // Renders a sleek interior door leaf (and crisp Xingfa dark aluminum perimeter + mid-transom frame when glass-alu so open/closed state is unmistakable!)
      const populateInteriorDoorLeaf = (
        pivot: THREE.Group,
        axis: 'x' | 'z',
        doorW: number,
        doorH: number,
        doorId: string,
        doorSt: { material: DoorMaterial; panelMat: THREE.Material }
      ) => {
        const leafW = doorW - 0.04;
        const leafT = doorSt.material === 'glass-alu' ? 0.024 : 0.045;
        const frameT = 0.052;
        const stileW = 0.045;
        const mid = doorW / 2;
        const dLeaf =
          axis === 'x'
            ? addBox(pivot, leafW, doorH, leafT, mid, 0, 0, doorSt.panelMat, undefined, 'door')
            : addBox(pivot, leafT, doorH, leafW, 0, 0, mid, doorSt.panelMat, undefined, 'door');
        dLeaf.userData.doorId = doorId;

        if (doorSt.material === 'glass-alu') {
          const bars: THREE.Mesh[] =
            axis === 'x'
              ? [
                  addBox(pivot, stileW, doorH, frameT, 0.02 + stileW / 2, 0, 0, xingfaAluMat, undefined, 'door'),
                  addBox(pivot, stileW, doorH, frameT, doorW - 0.02 - stileW / 2, 0, 0, xingfaAluMat, undefined, 'door'),
                  addBox(pivot, leafW, stileW, frameT, mid, doorH / 2 - stileW / 2, 0, xingfaAluMat, undefined, 'door'),
                  addBox(pivot, leafW, stileW, frameT, mid, -doorH / 2 + stileW / 2, 0, xingfaAluMat, undefined, 'door'),
                  addBox(pivot, leafW - stileW, 0.026, frameT * 0.85, mid, -0.18, 0, xingfaAluMat, undefined, 'door'),
                ]
              : [
                  addBox(pivot, frameT, doorH, stileW, 0, 0, 0.02 + stileW / 2, xingfaAluMat, undefined, 'door'),
                  addBox(pivot, frameT, doorH, stileW, 0, 0, doorW - 0.02 - stileW / 2, xingfaAluMat, undefined, 'door'),
                  addBox(pivot, frameT, stileW, leafW, 0, doorH / 2 - stileW / 2, mid, xingfaAluMat, undefined, 'door'),
                  addBox(pivot, frameT, stileW, leafW, 0, -doorH / 2 + stileW / 2, mid, xingfaAluMat, undefined, 'door'),
                  addBox(pivot, frameT * 0.85, 0.026, leafW - stileW, 0, -0.18, mid, xingfaAluMat, undefined, 'door'),
                ];
          bars.forEach((m) => (m.userData.doorId = doorId));
        }

        const dHandle =
          axis === 'x'
            ? addBox(pivot, 0.03, 0.24, 0.1, doorW - 0.13, -0.08, 0, doorHandleMat, undefined, 'door')
            : addBox(pivot, 0.1, 0.22, 0.03, 0, -0.08, doorW - 0.13, doorHandleMat, undefined, 'door');
        dHandle.userData.doorId = doorId;
      };

      const tileRealTex = resolveSurfaceTexture([`tile-${interiorCfg.floorTile}`, interiorCfg.floorTile], 1.2);
      const floorRepX = tileRealTex ? houseW / tileRealTex.repeatM : Math.max(2, Math.round(houseW / 1.4));
      const floorRepY = tileRealTex ? houseD / tileRealTex.repeatM : Math.max(3, Math.round(houseD / 1.4));
      const floorTex = tileRealTex
        ? loadRealPhotoTexture(tileRealTex.url, floorRepX, floorRepY)
        : createFloorTileTexture(interiorCfg.floorTile, floorRepX, floorRepY);
      const tileFloorMat = new THREE.MeshStandardMaterial({
        map: floorTex,
        bumpMap: tileRealTex ? floorTex : undefined,
        bumpScale: tileRealTex ? 0.032 : 0,
        roughness: interiorCfg.floorTile === 'wood-oak' ? 0.62 : 0.28,
        metalness: interiorCfg.floorTile === 'wood-oak' ? 0.04 : 0.12,
      });
      const woodFloorMat = tileFloorMat;

      const sofaFabricMat = new THREE.MeshStandardMaterial({ color: interiorCfg.sofaColor, roughness: 0.9 });
      const rugMat = new THREE.MeshStandardMaterial({ color: '#D9CFC1', roughness: 0.95 });
      const mattressMat = new THREE.MeshStandardMaterial({ color: '#F8F6F0', roughness: 0.85 });
      const blanketMat = new THREE.MeshStandardMaterial({ color: interiorCfg.bedColor, roughness: 0.88 });
      const kitchenCounterMat = new THREE.MeshStandardMaterial({ color: '#3E4247', roughness: 0.32, metalness: 0.18 });
      const cabinetMat = new THREE.MeshStandardMaterial({ color: interiorCfg.kitchenCabinetColor, roughness: 0.58 });
      const whiteCeramicMat = new THREE.MeshStandardMaterial({ color: '#F5F5F4', roughness: 0.35 });

      const tvTex = interiorCfg.tvOn ? createTVScreenTexture(interiorCfg.tvChannel) : null;
      if (tvTex) tvTex.colorSpace = THREE.SRGBColorSpace;
      const tvScreenMat =
        interiorCfg.tvOn && tvTex
          ? new THREE.MeshBasicMaterial({ map: tvTex })
          : new THREE.MeshStandardMaterial({ color: '#14171A', roughness: 0.15, metalness: 0.55 });

      const addBox = (
        parent: THREE.Object3D,
        w: number,
        h: number,
        d: number,
        x: number,
        y: number,
        z: number,
        mat: THREE.Material,
        paintZone?: PaintZone,
        interiorObject?: InteriorObjectType
      ) => {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
        mesh.position.set(x, y, z);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        if (paintZone) {
          mesh.userData.paintZone = paintZone;
          if (paintZone === 'roof' && !interiorObject) {
            mesh.userData.interiorObject = 'roof';
          }
        }
        if (interiorObject) mesh.userData.interiorObject = interiorObject;
        parent.add(mesh);
        return mesh;
      };

      // Soft bevelled RoundedBox helper for plush, realistic interior furniture (cushions, pillows, tables, beds)
      const addRoundedBox = (
        parent: THREE.Object3D,
        w: number,
        h: number,
        d: number,
        x: number,
        y: number,
        z: number,
        mat: THREE.Material,
        radius = 0.045,
        segments = 3,
        interiorObject?: InteriorObjectType,
        catalogItemId?: string
      ) => {
        const safeR = Math.max(0.005, Math.min(radius, w * 0.44, h * 0.44, d * 0.44));
        const mesh = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, segments, safeR), mat);
        mesh.position.set(x, y, z);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        if (interiorObject) mesh.userData.interiorObject = interiorObject;
        if (catalogItemId) mesh.userData.catalogItemId = catalogItemId;
        parent.add(mesh);
        return mesh;
      };

      // Sculpted ceramic vase (LatheGeometry) for realistic tabletop decor
      const addCeramicVase = (
        parent: THREE.Object3D,
        x: number,
        y: number,
        z: number,
        scale = 1,
        colorHex = '#A4532D',
        interiorObject?: InteriorObjectType,
        catalogItemId?: string
      ) => {
        const pts = [
          new THREE.Vector2(0.001, 0),
          new THREE.Vector2(0.048 * scale, 0),
          new THREE.Vector2(0.072 * scale, 0.055 * scale),
          new THREE.Vector2(0.068 * scale, 0.11 * scale),
          new THREE.Vector2(0.036 * scale, 0.155 * scale),
          new THREE.Vector2(0.044 * scale, 0.175 * scale),
          new THREE.Vector2(0.032 * scale, 0.175 * scale),
        ];
        const vase = new THREE.Mesh(
          new THREE.LatheGeometry(pts, 20),
          new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.58, metalness: 0.06 })
        );
        vase.position.set(x, y, z);
        vase.castShadow = true;
        vase.receiveShadow = true;
        if (interiorObject) vase.userData.interiorObject = interiorObject;
        if (catalogItemId) vase.userData.catalogItemId = catalogItemId;
        parent.add(vase);
        return vase;
      };

      // Patterned woven area rug texture (warm camel + dark teal & terracotta geometric border)
      const createWovenRugMat = () => {
        const rc = document.createElement('canvas');
        rc.width = 512;
        rc.height = 384;
        const rctx = rc.getContext('2d');
        if (rctx) {
          rctx.fillStyle = '#C4A47E';
          rctx.fillRect(0, 0, 512, 384);
          // Subtle woven fabric grain
          rctx.fillStyle = 'rgba(255,255,255,0.06)';
          for (let i = 0; i < 512; i += 6) rctx.fillRect(i, 0, 2, 384);
          // Outer dark-teal frame
          rctx.strokeStyle = '#1E4A4A';
          rctx.lineWidth = 10;
          rctx.strokeRect(20, 20, 472, 344);
          // Inner warm cream border
          rctx.strokeStyle = '#F3ECE0';
          rctx.lineWidth = 5;
          rctx.strokeRect(36, 36, 440, 312);
          // Terracotta geometric diamond accents along top/bottom borders
          rctx.fillStyle = '#B85D32';
          for (let dx = 64; dx <= 448; dx += 42) {
            [56, 328].forEach((dy) => {
              rctx.save();
              rctx.translate(dx, dy);
              rctx.rotate(Math.PI / 4);
              rctx.fillRect(-6, -6, 12, 12);
              rctx.restore();
            });
          }
        }
        const tex = new THREE.CanvasTexture(rc);
        tex.needsUpdate = true;
        return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.94, metalness: 0.02 });
      };
      const wovenRugMat = createWovenRugMat();

      // ================= ENVIRONMENT =================
      const groundPlane = new THREE.Mesh(
        new THREE.PlaneGeometry(140, 140),
        new THREE.MeshStandardMaterial({
          color:
            config.lighting === 'night'
              ? isStudioBackdrop
                ? '#1B2230'
                : '#1F2D21'
              : isStudioBackdrop
              ? '#DDD7CC'
              : '#6F9A58',
          roughness: 0.96,
        })
      );
      groundPlane.rotation.x = -Math.PI / 2;
      groundPlane.position.y = -0.02;
      groundPlane.receiveShadow = true;
      envGroup.add(groundPlane);

      // Paved plot base: Extrude exact custom irregular landPolygon if provided, else rectangle
      if (config.landPolygon && config.landPolygon.length >= 3) {
        const landShape = new THREE.Shape();
        config.landPolygon.forEach((pt, idx) => {
          // Shape lies in XY, rotated -90deg around X so shapeY = -worldZ
          if (idx === 0) landShape.moveTo(pt.x, -pt.z);
          else landShape.lineTo(pt.x, -pt.z);
        });
        landShape.closePath();

        // When Strategy C ('economical-box') builds a clean 0° rectangular house inside a strongly skewed plot,
        // turn the irregular side yard outside the house into lush landscaped lawn instead of dead grey concrete!
        const isEconSideGarden =
          shouldUseSolverV2ForConfig(config) && config.irregularStrategy === 'economical-box';
        const landBaseMat = isEconSideGarden
          ? new THREE.MeshStandardMaterial({ color: '#7FA964', roughness: 0.92 })
          : concreteMat;
        const landGeo = new THREE.ExtrudeGeometry(landShape, { depth: 0.14, bevelEnabled: false });
        landGeo.rotateX(-Math.PI / 2);
        const landMesh = new THREE.Mesh(landGeo, landBaseMat);
        landMesh.position.y = 0.0;
        landMesh.receiveShadow = true;
        envGroup.add(landMesh);

        // Render subtle perimeter boundary curb along every irregular edge so the true land shape stands out in 3D!
        const curbMat = new THREE.MeshStandardMaterial({ color: '#78716C', roughness: 0.85 });
        for (let i = 0; i < config.landPolygon.length; i++) {
          const a = config.landPolygon[i];
          const b = config.landPolygon[(i + 1) % config.landPolygon.length];
          const len = Math.hypot(b.x - a.x, b.z - a.z);
          if (len < 0.2) continue;
          const curb = new THREE.Mesh(new THREE.BoxGeometry(len, 0.26, 0.14), curbMat);
          curb.position.set((a.x + b.x) / 2, 0.16, (a.z + b.z) / 2);
          curb.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x);
          curb.castShadow = true;
          curb.receiveShadow = true;
          envGroup.add(curb);
        }
      } else {
        addBox(envGroup, W + 0.4, 0.14, D + 0.4, 0, 0.05, 0, concreteMat);
      }

      // Front yard paving + lighter pedestrian walkway strip (rectangular plots only; irregular plots build full polygon shell + acute skylight!)
      const hasIrregularPlot = isIrregularLandPolygon(config.landPolygon);
      const v2Solve3D = shouldUseSolverV2ForConfig(config) ? solveIrregularConfigV2(config) : null;
      const v2ShellPolyM = v2Solve3D && v2Solve3D.model.buildableEnvelope.length >= 3 ? getV2ShellPolygonM(v2Solve3D) : null;
      const irregularShell3D =
        !v2Solve3D && hasIrregularPlot && config.landPolygon && buildingLayouts[0]
          ? buildIrregularShellPlan(
              config.landPolygon,
              config.frontSetback,
              buildingLayouts[0].bounds,
              config.irregularWedgeOverrides
            )
          : null;
      const hasPolygonShell = Boolean(v2ShellPolyM || irregularShell3D);
      const yardCenterZ = frontZ + setback / 2;
      if (!hasIrregularPlot && setback > 1.2) {
        addBox(
          envGroup,
          W - 0.24,
          0.16,
          setback - 0.16,
          0,
          0.06,
          yardCenterZ,
          new THREE.MeshStandardMaterial({ color: isStudioBackdrop ? '#D0CAC0' : '#BDB6AA', roughness: 0.88 })
        );
        // Clean architectural pedestrian walkway strip along left side of courtyard
        if (W >= 4.5) {
          addBox(
            envGroup,
            1.05,
            0.17,
            setback - 0.26,
            -W / 2 + 0.85,
            0.065,
            yardCenterZ,
            new THREE.MeshStandardMaterial({ color: '#E8E4DC', roughness: 0.82 })
          );
        }
      }

      // Front road & sidewalk (soft studio gray in Studio mode, rich asphalt + white lane dashes + neighborhood greenery in default Garden mode!)
      addBox(
        envGroup,
        76,
        0.06,
        5.4,
        0,
        0.02,
        D / 2 + 3.3,
        new THREE.MeshStandardMaterial({ color: isStudioBackdrop ? '#C8C2B8' : '#3C4047', roughness: 0.92 })
      );
      addBox(
        envGroup,
        76,
        0.1,
        1.15,
        0,
        0.04,
        D / 2 + 0.58,
        new THREE.MeshStandardMaterial({ color: isStudioBackdrop ? '#DCD6CC' : '#C9C4BA', roughness: 0.88 })
      );
      if (!isStudioBackdrop) {
        // Road center dashed markings + curb strip
        const dashMat = new THREE.MeshStandardMaterial({ color: '#E2E8F0', roughness: 0.85 });
        for (let dx = -30; dx <= 30; dx += 4.2) {
          addBox(envGroup, 2.0, 0.015, 0.14, dx, 0.055, D / 2 + 3.3, dashMat);
        }
        // Surrounding neighborhood trees & lush backdrop (placed strictly outside the lot so they frame the house with high contrast!)
        const bgTrunkMat = new THREE.MeshStandardMaterial({ color: '#5C4332', roughness: 0.92 });
        const bgLeafDark = new THREE.MeshStandardMaterial({ color: '#3B6E3A', roughness: 0.88 });
        const bgLeafMid = new THREE.MeshStandardMaterial({ color: '#4F8546', roughness: 0.86 });
        const addLandscapeTree = (tx: number, tz: number, sc: number, dark = false) => {
          const tH = 1.9 * sc;
          const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.11 * sc, 0.16 * sc, tH, 8), bgTrunkMat);
          trunk.position.set(tx, tH / 2, tz);
          trunk.castShadow = true;
          envGroup.add(trunk);
          const crown1 = new THREE.Mesh(
            new THREE.DodecahedronGeometry(1.15 * sc, 1),
            dark ? bgLeafDark : bgLeafMid
          );
          crown1.position.set(tx, tH + 0.85 * sc, tz);
          crown1.castShadow = true;
          crown1.receiveShadow = true;
          envGroup.add(crown1);
          const crown2 = new THREE.Mesh(
            new THREE.DodecahedronGeometry(0.78 * sc, 1),
            dark ? bgLeafMid : bgLeafDark
          );
          crown2.position.set(tx + 0.45 * sc, tH + 1.35 * sc, tz - 0.25 * sc);
          crown2.castShadow = true;
          envGroup.add(crown2);
        };

        const sideOffset = W / 2 + 2.8;
        // Street trees flanking sidewalk on left & right
        addLandscapeTree(-sideOffset - 0.8, D / 2 - 0.3, 1.05, false);
        addLandscapeTree(sideOffset + 0.8, D / 2 - 0.3, 1.12, true);
        addLandscapeTree(-sideOffset - 5.2, D / 2 - 0.4, 0.95, true);
        addLandscapeTree(sideOffset + 5.2, D / 2 - 0.4, 1.0, false);
        // Side & rear garden park trees framing the white/cream house silhouette
        addLandscapeTree(-sideOffset - 1.6, -D / 2 + 1.2, 1.25, true);
        addLandscapeTree(sideOffset + 1.8, -D / 2 + 1.6, 1.18, false);
        addLandscapeTree(-W * 0.35, -D / 2 - 4.2, 1.35, false);
        addLandscapeTree(W * 0.4, -D / 2 - 4.8, 1.28, true);
      }

      // ================= FOUNDATION (Dark Granite Plinth + 3-Step Tam Cap Entrance Stairs) =================
      const graniteMat = new THREE.MeshStandardMaterial({ color: '#4A4E54', roughness: 0.55, metalness: 0.15 });
      const stairStoneMat = new THREE.MeshStandardMaterial({ color: '#D8D3CA', roughness: 0.65, metalness: 0.08 });
      const warmWoodSoffitMat = new THREE.MeshStandardMaterial({ color: '#B57B48', roughness: 0.65, metalness: 0.05 });
      const sconceGlowMat = new THREE.MeshStandardMaterial({
        color: '#FFF4CC',
        emissive: '#FFB347',
        emissiveIntensity: config.lighting === 'night' ? 2.4 : config.lighting === 'sunset' ? 1.2 : 0.25,
      });

      const plinthPoly = v2ShellPolyM || (irregularShell3D && irregularShell3D.shellPolygon.length >= 3 ? irregularShell3D.shellPolygon : null);
      if (plinthPoly) {
        const plinthShape = new THREE.Shape();
        plinthPoly.forEach((pt, idx) => {
          if (idx === 0) plinthShape.moveTo(pt.x, -pt.z);
          else plinthShape.lineTo(pt.x, -pt.z);
        });
        plinthShape.closePath();
        const plinthGeo = new THREE.ExtrudeGeometry(plinthShape, { depth: 0.38, bevelEnabled: false });
        plinthGeo.rotateX(-Math.PI / 2);
        const plinthMesh = new THREE.Mesh(plinthGeo, graniteMat);
        plinthMesh.position.y = 0.02;
        plinthMesh.receiveShadow = true;
        houseGroup.add(plinthMesh);
      } else {
        addBox(houseGroup, houseW + 0.24, 0.38, houseD + 0.24, 0, 0.21, houseCenterZ, graniteMat);
      }

      // 3-step architectural entrance stairs (Bậc tam cấp) — aligned cleanly to front edge (exact front span for V2 polygon shell!)
      let entranceCx = 0;
      let entranceW = houseW;
      let entranceFrontZ = frontZ;
      if (v2ShellPolyM && v2ShellPolyM.length >= 3) {
        const v2MaxZ = Math.max(...v2ShellPolyM.map((p) => p.z));
        const frontPts = v2ShellPolyM.filter((p) => Math.abs(p.z - v2MaxZ) < 0.28);
        if (frontPts.length >= 2) {
          const flx = Math.min(...frontPts.map((p) => p.x));
          const frx = Math.max(...frontPts.map((p) => p.x));
          entranceCx = (flx + frx) / 2;
          entranceW = Math.max(1.6, frx - flx);
          entranceFrontZ = v2MaxZ;
        }
      }
      const stepW = Math.min(entranceW * 0.56, 3.2);
      addBox(houseGroup, stepW + 0.5, 0.13, 1.05, entranceCx, 0.08, entranceFrontZ + 0.58, graniteMat);
      addBox(houseGroup, stepW + 0.25, 0.13, 0.72, entranceCx, 0.21, entranceFrontZ + 0.42, stairStoneMat);
      addBox(houseGroup, stepW, 0.13, 0.38, entranceCx, 0.34, entranceFrontZ + 0.25, stairStoneMat);

      // Natural stone base cladding strip on ground floor facade
      addBox(houseGroup, entranceW + 0.08, 0.55, 0.1, entranceCx, 0.68, entranceFrontZ + 0.02, graniteMat);

      // Semi-Basement Garage Plinth & Driveway Ramp (Tầng bán hầm để xe)
      if (config.hasBasement) {
        const bDoorW = Math.min(houseW * 0.52, 3.2);
        addBox(houseGroup, houseW + 0.3, 0.85, houseD + 0.3, 0, 0.42, houseCenterZ, graniteMat);
        // Rolling steel basement garage shutter + concrete slope ramp
        addBox(houseGroup, bDoorW, 0.72, 0.08, -houseW * 0.18, 0.44, frontZ + 0.16, frameMat);
        const ramp = new THREE.Mesh(new THREE.BoxGeometry(bDoorW + 0.3, 0.08, 1.45), concreteMat);
        ramp.position.set(-houseW * 0.18, 0.24, frontZ + 0.85);
        ramp.rotation.x = 0.22;
        houseGroup.add(ramp);
      }

      // Tracks exact 3D Tum roof surface (for floors >= 2 with roofType === 'tum-terrace') so rooftop solar panels sit FLUSH on the real Tum roof!
      let tumSolarAnchor: {
        cx: number;
        cz: number;
        w: number;
        d: number;
        topY: number;
        isPitched: boolean;
        slopeAngle: number;
      } | null = null;

      // ================= BUILD FLOORS WITH PER-FLOOR CANTILEVER / SETBACK WALLS + RICH INTERIOR =================
      for (let f = 0; f < visibleFloors; f++) {
        const yBase = 0.4 + f * fH;
        const yMid = yBase + fH / 2;
        const isCutawayTop = cameraViewMode === 'cutaway' && f === visibleFloors - 1;
        const wallDisplayH = isCutawayTop ? fH * 0.72 : fH;
        const wallDisplayMid = yBase + wallDisplayH / 2;

        // Per-floor exact bounds (supports văng sàn mặt trước/sau/trái/phải & lùi sân thượng!)
        const flBounds = buildingLayouts[f]?.bounds;
        const fW = flBounds ? flBounds.width : houseW;
        const fD = flBounds ? flBounds.depth : houseD;
        const fCx = flBounds ? (flBounds.minX + flBounds.maxX) / 2 : 0;
        const fCz = flBounds ? (flBounds.minZ + flBounds.maxZ) / 2 : houseCenterZ;
        const fFrontZ = flBounds ? flBounds.maxZ : frontZ;
        const fBackZ = flBounds ? flBounds.minZ : backZ;
        const fLeftX = flBounds ? flBounds.minX : -houseW / 2;
        const fRightX = flBounds ? flBounds.maxX : houseW / 2;

        // PURE SOLVER V2.1 3D SHELL & DISJOINT WEDGE EXTRUSION (100% synced with 2D & Cost!)
        if (v2Solve3D && v2Solve3D.model.buildableEnvelope.length >= 3) {
          const sp = getV2ShellPolygonM(v2Solve3D);
          const v2FrontCutZ = Math.max(...sp.map((p) => p.z));
          const shellShape = new THREE.Shape();
          sp.forEach((pt, idx) => {
            if (idx === 0) shellShape.moveTo(pt.x, -pt.z);
            else shellShape.lineTo(pt.x, -pt.z);
          });
          shellShape.closePath();

          const shellFloorGeo = new THREE.ExtrudeGeometry(shellShape, { depth: 0.14, bevelEnabled: false });
          shellFloorGeo.rotateX(-Math.PI / 2);
          const shellFloorMesh = new THREE.Mesh(shellFloorGeo, f === 0 ? tileFloorMat : woodFloorMat);
          shellFloorMesh.position.y = yBase - 0.02;
          shellFloorMesh.receiveShadow = true;
          shellFloorMesh.userData.walkableFloor = true;
          shellFloorMesh.userData.floorNumber = f + 1;
          houseGroup.add(shellFloorMesh);

          for (let ei = 0; ei < sp.length; ei++) {
            const a = sp[ei];
            const b = sp[(ei + 1) % sp.length];
            const len = Math.hypot(b.x - a.x, b.z - a.z);
            if (len < 0.25) continue;
            const isFrontCutEdge = Math.abs(a.z - v2FrontCutZ) < 0.18 && Math.abs(b.z - v2FrontCutZ) < 0.18;
            if (isFrontCutEdge) continue;
            const wallMesh = new THREE.Mesh(new THREE.BoxGeometry(len, wallDisplayH, 0.18), mainWallMat);
            wallMesh.position.set((a.x + b.x) / 2, wallDisplayMid, (a.z + b.z) / 2);
            wallMesh.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x);
            wallMesh.castShadow = true;
            wallMesh.receiveShadow = true;
            houseGroup.add(wallMesh);
          }

          if (cameraViewMode !== 'exterior') {
            // Single-wall interior partitions stretching cleanly from slanted left wall to slanted right wall (with doorway cutouts!)
            const v2InnerWalls = getV2SharedInteriorWallsM(v2Solve3D, f + 1);
            const v2PartWallMat = new THREE.MeshStandardMaterial({
              color: config.interiorWallColor || '#F7F4EC',
              roughness: 0.88,
            });
            const v2GlassPartMat = new THREE.MeshStandardMaterial({
              color: '#7DD3FC',
              transparent: true,
              opacity: 0.36,
              roughness: 0.12,
            });
            const partWallH = isCutawayTop ? fH * 0.68 : fH - 0.16;
            const partWallMidY = yBase + 0.12 + partWallH / 2;
            v2InnerWalls.forEach((pw) => {
              const dx = pw.x2 - pw.x1;
              const dz = pw.z2 - pw.z1;
              const len = Math.hypot(dx, dz);
              if (len < 0.35) return;
              const angY = -Math.atan2(dz, dx);
              const mat = pw.isGlass ? v2GlassPartMat : v2PartWallMat;
              const thick = pw.isGlass ? 0.06 : 0.12;

              if (pw.doorWidthM && pw.doorWidthM > 0.5 && len > pw.doorWidthM + 0.35) {
                const segLen = (len - pw.doorWidthM) / 2;
                const ux = dx / len;
                const uz = dz / len;
                // Left segment before door
                const m1 = new THREE.Mesh(new THREE.BoxGeometry(segLen, partWallH, thick), mat);
                m1.position.set(pw.x1 + ux * (segLen / 2), partWallMidY, pw.z1 + uz * (segLen / 2));
                m1.rotation.y = angY;
                m1.castShadow = true;
                m1.receiveShadow = true;
                houseGroup.add(m1);
                // Right segment after door
                const m2 = new THREE.Mesh(new THREE.BoxGeometry(segLen, partWallH, thick), mat);
                m2.position.set(pw.x2 - ux * (segLen / 2), partWallMidY, pw.z2 - uz * (segLen / 2));
                m2.rotation.y = angY;
                m2.castShadow = true;
                m2.receiveShadow = true;
                houseGroup.add(m2);
              } else {
                const m = new THREE.Mesh(new THREE.BoxGeometry(len, partWallH, thick), mat);
                m.position.set((pw.x1 + pw.x2) / 2, partWallMidY, (pw.z1 + pw.z2) / 2);
                m.rotation.y = angY;
                m.castShadow = true;
                m.receiveShadow = true;
                houseGroup.add(m);
              }
            });

            const v2Wedges = getV2WedgeRenderItems(v2Solve3D, f + 1);
            const cabMat = new THREE.MeshStandardMaterial({ color: '#C49A6C', roughness: 0.55 });
            const storMat = new THREE.MeshStandardMaterial({ color: '#D6CFC7', roughness: 0.52 });
            const openSlabMat = new THREE.MeshStandardMaterial({ color: '#CBD5E1', roughness: 0.78 });
            const leafMat = new THREE.MeshStandardMaterial({ color: '#3F7D3A', roughness: 0.85 });
            const skyMat = new THREE.MeshStandardMaterial({ color: '#7DD3FC', transparent: true, opacity: 0.32, roughness: 0.1 });

            v2Wedges.forEach((w) => {
              if (w.kind === 'unassigned' || w.polygonM.length < 3) return;
              const wShape = new THREE.Shape();
              w.polygonM.forEach((pt, idx) => {
                if (idx === 0) wShape.moveTo(pt.x, -pt.z);
                else wShape.lineTo(pt.x, -pt.z);
              });
              wShape.closePath();

              const isLight = w.kind === 'lightwell';
              const isOpen = !w.enclosed;
              const h = isLight ? 0.06 : isOpen ? 0.08 : w.kind === 'cabinet' ? Math.min(wallDisplayH - 0.2, 2.15) : 0.88;
              const mat = isLight ? skyMat : isOpen ? openSlabMat : w.kind === 'cabinet' ? cabMat : storMat;
              const g = new THREE.ExtrudeGeometry(wShape, { depth: h, bevelEnabled: false });
              g.rotateX(-Math.PI / 2);
              const mesh = new THREE.Mesh(g, mat);
              mesh.position.y = yBase + 0.12;
              mesh.receiveShadow = true;
              houseGroup.add(mesh);

              if ((isOpen || isLight) && f === 0) {
                const bush = new THREE.Mesh(new THREE.DodecahedronGeometry(0.32, 1), leafMat);
                bush.position.set(w.cx, yBase + 0.55, w.cz);
                houseGroup.add(bush);
              }
              if (isCutawayTop) {
                const wLbl = createRoomLabelSprite(w.label, `${w.areaM2} m²`, 0.5);
                wLbl.position.set(w.cx, yBase + wallDisplayH + 0.3, w.cz);
                houseGroup.add(wLbl);
              }
            });
          }

          if (f === visibleFloors - 1 && cameraViewMode === 'exterior') {
            const roofSlabGeo = new THREE.ExtrudeGeometry(shellShape, { depth: 0.24, bevelEnabled: false });
            roofSlabGeo.rotateX(-Math.PI / 2);
            const roofSlab = new THREE.Mesh(roofSlabGeo, roofMat);
            roofSlab.position.y = yBase + fH;
            roofSlab.castShadow = true;
            roofSlab.receiveShadow = true;
            houseGroup.add(roofSlab);
          }
        }

        // Full-Utilization Polygon Building Shell (V1 Fallback when solverV2Enabled === false):
        // Extrudes floor slab, slanted boundary exterior walls, roof cap, built-in slanted cabinets & acute-corner skylight!
        if (irregularShell3D && irregularShell3D.shellPolygon.length >= 3) {
          const sp = irregularShell3D.shellPolygon;
          const shellShape = new THREE.Shape();
          sp.forEach((pt, idx) => {
            if (idx === 0) shellShape.moveTo(pt.x, -pt.z);
            else shellShape.lineTo(pt.x, -pt.z);
          });
          shellShape.closePath();

          // Extended tiled interior floor slab covering 100% of the irregular shell
          const shellFloorGeo = new THREE.ExtrudeGeometry(shellShape, { depth: 0.14, bevelEnabled: false });
          shellFloorGeo.rotateX(-Math.PI / 2);
          const shellFloorMesh = new THREE.Mesh(shellFloorGeo, f === 0 ? tileFloorMat : woodFloorMat);
          shellFloorMesh.position.y = yBase - 0.02;
          shellFloorMesh.receiveShadow = true;
          shellFloorMesh.userData.walkableFloor = true;
          shellFloorMesh.userData.floorNumber = f + 1;
          houseGroup.add(shellFloorMesh);

          // Slanted perimeter exterior walls flush along every side/rear boundary of the irregular plot
          for (let ei = 0; ei < sp.length; ei++) {
            const a = sp[ei];
            const b = sp[(ei + 1) % sp.length];
            const len = Math.hypot(b.x - a.x, b.z - a.z);
            if (len < 0.25) continue;
            // Skip front horizontal cut edge (handled by main front facade with doors/windows!)
            const isFrontCutEdge =
              Math.abs(a.z - irregularShell3D.frontCutZ) < 0.15 &&
              Math.abs(b.z - irregularShell3D.frontCutZ) < 0.15;
            if (isFrontCutEdge) continue;

            const wallMesh = new THREE.Mesh(new THREE.BoxGeometry(len, wallDisplayH, 0.18), mainWallMat);
            wallMesh.position.set((a.x + b.x) / 2, wallDisplayMid, (a.z + b.z) / 2);
            wallMesh.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x);
            wallMesh.castShadow = true;
            wallMesh.receiveShadow = true;
            houseGroup.add(wallMesh);
          }

          // Smart interior wedges: TRUE clipped-polygon 3D architectural cabinets (body + plinth + crown + doors + handles) matching 2D 1-to-1!
          if (cameraViewMode !== 'exterior') {
            const builtInCabMat = new THREE.MeshStandardMaterial({ color: '#C49A6C', roughness: 0.58 });
            const cabDoorMat = new THREE.MeshStandardMaterial({ color: '#D8B48A', roughness: 0.45 });
            const cabTrimMat = new THREE.MeshStandardMaterial({ color: '#6F4E37', roughness: 0.65 });
            const handleMat = new THREE.MeshStandardMaterial({ color: '#292524', metalness: 0.75, roughness: 0.25 });
            const storageWedgeMat = new THREE.MeshStandardMaterial({ color: '#D6CFC7', roughness: 0.52 });
            const planterBoxMat = new THREE.MeshStandardMaterial({ color: '#A8A29E', roughness: 0.8 });
            const planterSoilMat = new THREE.MeshStandardMaterial({ color: '#5C4033', roughness: 0.95 });
            const planterLeafMat = new THREE.MeshStandardMaterial({ color: '#3F7D3A', roughness: 0.85 });
            irregularShell3D.smartWedges.forEach((w) => {
              if (w.polygon && w.polygon.length >= 3) {
                const wShape = new THREE.Shape();
                w.polygon.forEach((pt, idx) => {
                  if (idx === 0) wShape.moveTo(pt.x, -pt.z);
                  else wShape.lineTo(pt.x, -pt.z);
                });
                wShape.closePath();

                const isPlanter = w.role === 'planter';
                const isOpenBalcony = w.role === 'open-balcony';
                const isRear = w.kind === 'rear-utility';
                const extrudeH = isOpenBalcony
                  ? 0.08
                  : isPlanter
                  ? 0.45
                  : isRear || w.role === 'wet-kitchen'
                  ? 0.88
                  : Math.min(wallDisplayH - 0.18, 2.2);
                const mat = isOpenBalcony
                  ? new THREE.MeshStandardMaterial({ color: '#CBD5E1', roughness: 0.78 })
                  : isPlanter
                  ? planterBoxMat
                  : w.role === 'storage' || w.role === 'wet-kitchen'
                  ? storageWedgeMat
                  : builtInCabMat;

                // Main slanted polygon carcass (or open terrace anti-slip slab)
                const wGeo = new THREE.ExtrudeGeometry(wShape, { depth: extrudeH, bevelEnabled: false });
                wGeo.rotateX(-Math.PI / 2);
                const wMesh = new THREE.Mesh(wGeo, mat);
                wMesh.position.y = yBase + 0.12;
                wMesh.castShadow = !isOpenBalcony;
                wMesh.receiveShadow = true;
                houseGroup.add(wMesh);

                if (isOpenBalcony) {
                  // Open balcony / side garden / drying logia: safety railing + greenery (T1) or drying bar (T3+)!
                  if (f === 0) {
                    const foliage = new THREE.Mesh(new THREE.DodecahedronGeometry(0.32, 1), planterLeafMat);
                    foliage.position.set(w.cx, yBase + 0.55, w.cz);
                    foliage.castShadow = true;
                    houseGroup.add(foliage);
                  } else {
                    const railMat = new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.65, roughness: 0.3 });
                    addBox(houseGroup, Math.max(0.4, w.width * 0.75), 0.05, 0.05, w.cx, yBase + 1.05, w.cz, railMat);
                  }
                } else {
                  // Top cap / countertop & plinth trim so the cabinet reads unmistakably in 3D cutaway & inside!
                  const topGeo = new THREE.ExtrudeGeometry(wShape, { depth: 0.05, bevelEnabled: false });
                  topGeo.rotateX(-Math.PI / 2);
                  const topMesh = new THREE.Mesh(topGeo, isPlanter ? planterSoilMat : cabTrimMat);
                  topMesh.position.y = yBase + 0.12 + extrudeH;
                  houseGroup.add(topMesh);
                }

                if (isPlanter) {
                  const plantCount = Math.max(2, Math.min(4, Math.round(w.linearLengthM / 1.1)));
                  for (let pi = 0; pi < plantCount; pi++) {
                    const frac = plantCount === 1 ? 0.5 : (pi + 0.5) / plantCount;
                    const px = isRear ? w.cx - w.width * 0.35 + frac * w.width * 0.7 : w.cx;
                    const pz = isRear ? w.cz : w.cz - w.depth * 0.35 + frac * w.depth * 0.7;
                    const foliage = new THREE.Mesh(new THREE.DodecahedronGeometry(0.28, 1), planterLeafMat);
                    foliage.position.set(px, yBase + 0.78, pz);
                    foliage.castShadow = true;
                    houseGroup.add(foliage);
                  }
                } else if (!isOpenBalcony) {
                  // Recessed cabinet doors & vertical metallic handles facing inward toward room/corridor
                  const doorCount = Math.max(2, Math.min(7, Math.round(w.linearLengthM / 0.65)));
                  const doorH = Math.max(0.5, extrudeH - 0.18);
                  const doorCenterY = yBase + 0.18 + doorH / 2;
                  if (w.kind === 'side-cabinet-left' || w.kind === 'side-cabinet-right') {
                    const faceX =
                      w.kind === 'side-cabinet-left'
                        ? Math.max(...w.polygon.map((p) => p.x)) + 0.015
                        : Math.min(...w.polygon.map((p) => p.x)) - 0.015;
                    const zMin = Math.min(...w.polygon.map((p) => p.z)) + 0.15;
                    const zMax = Math.max(...w.polygon.map((p) => p.z)) - 0.15;
                    const spanZ = Math.max(0.6, zMax - zMin);
                    const segZ = spanZ / doorCount;
                    for (let di = 0; di < doorCount; di++) {
                      const dz = zMin + (di + 0.5) * segZ;
                      addBox(houseGroup, 0.03, doorH, Math.max(0.25, segZ - 0.04), faceX, doorCenterY, dz, cabDoorMat);
                      const handleOffsetX = w.kind === 'side-cabinet-left' ? 0.03 : -0.03;
                      addBox(houseGroup, 0.02, 0.24, 0.02, faceX + handleOffsetX, doorCenterY, dz + segZ * 0.32, handleMat);
                    }
                  } else {
                    const faceZ = Math.max(...w.polygon.map((p) => p.z)) + 0.015;
                    const xMin = Math.min(...w.polygon.map((p) => p.x)) + 0.15;
                    const xMax = Math.max(...w.polygon.map((p) => p.x)) - 0.15;
                    const spanX = Math.max(0.6, xMax - xMin);
                    const segX = spanX / doorCount;
                    for (let di = 0; di < doorCount; di++) {
                      const dx = xMin + (di + 0.5) * segX;
                      addBox(houseGroup, Math.max(0.25, segX - 0.04), doorH, 0.03, dx, doorCenterY, faceZ, cabDoorMat);
                      addBox(houseGroup, 0.02, 0.2, 0.02, dx + segX * 0.3, doorCenterY, faceZ + 0.03, handleMat);
                    }
                  }
                }
              }
              if (isCutawayTop) {
                const wLbl = createRoomLabelSprite(
                  f === 0 ? w.labelFloor1 : w.labelUpper,
                  `${w.areaM2} m²`,
                  0.52
                );
                wLbl.position.set(w.cx, yBase + wallDisplayH + 0.3, w.cz);
                houseGroup.add(wLbl);
              }
            });

            // Acute-corner triangular vertical Skylight Shaft + Floor 1 indoor greenery
            if (irregularShell3D.acuteLightwell) {
              const lw = irregularShell3D.acuteLightwell;
              const skyGlassMat = new THREE.MeshStandardMaterial({
                color: '#7DD3FC',
                transparent: true,
                opacity: 0.35,
                roughness: 0.1,
              });
              const p1 = lw.vertices[1];
              const p2 = lw.vertices[2];
              const diagLen = Math.hypot(p2.x - p1.x, p2.z - p1.z);
              if (diagLen > 0.4) {
                const glassPart = new THREE.Mesh(new THREE.BoxGeometry(diagLen, wallDisplayH, 0.05), skyGlassMat);
                glassPart.position.set((p1.x + p2.x) / 2, wallDisplayMid, (p1.z + p2.z) / 2);
                glassPart.rotation.y = -Math.atan2(p2.z - p1.z, p2.x - p1.x);
                houseGroup.add(glassPart);
              }
              if (f === 0) {
                const plantGreen = new THREE.MeshStandardMaterial({ color: '#3F7D3A', roughness: 0.85 });
                const bush = new THREE.Mesh(new THREE.DodecahedronGeometry(0.45, 1), plantGreen);
                bush.position.set(lw.cx, yBase + 0.65, lw.cz);
                houseGroup.add(bush);
              }
              if (isCutawayTop) {
                const sLbl = createRoomLabelSprite(`Giếng trời ${lw.angleDeg}°`, `${lw.areaM2} m²`, 0.5);
                sLbl.position.set(lw.cx, yBase + wallDisplayH + 0.35, lw.cz);
                houseGroup.add(sLbl);
              }
            }
          }

          // Full polygon roof cap + skylight frame on top floor in Exterior mode
          if (f === visibleFloors - 1 && cameraViewMode === 'exterior') {
            const roofSlabGeo = new THREE.ExtrudeGeometry(shellShape, { depth: 0.24, bevelEnabled: false });
            roofSlabGeo.rotateX(-Math.PI / 2);
            const roofSlabMesh = new THREE.Mesh(roofSlabGeo, roofMat);
            roofSlabMesh.position.y = yBase + fH;
            roofSlabMesh.castShadow = true;
            roofSlabMesh.receiveShadow = true;
            houseGroup.add(roofSlabMesh);
          }
        }

        // Interior floor slab (clickable for Matterport-style click-to-walk!)
        const floorSlabMesh = addBox(
          houseGroup,
          fW - wallT * 0.5,
          0.14,
          fD - wallT * 0.5,
          fCx,
          yBase + 0.05,
          fCz,
          f === 0 ? tileFloorMat : woodFloorMat
        );
        floorSlabMesh.userData.walkableFloor = true;
        floorSlabMesh.userData.floorNumber = f + 1;

        // Warm cedar wood soffit underside on upper floors (visible underneath cantilevered overhangs!)
        if (f > 0) {
          addBox(houseGroup, fW + 0.06, 0.06, fD + 0.06, fCx, yBase - 0.05, fCz, warmWoodSoffitMat);
        }

        // Interactive Mezzanine Gallery Floor (Tầng lửng thông tầng — hidden when viewing Mặt cắt Tầng 1 so Floor 1 rooms underneath are 100% visible!)
        const showMezzanineOnFloor0 =
          f === 0 &&
          config.hasMezzanine &&
          cameraViewMode !== 'exterior' &&
          !(cameraViewMode === 'cutaway' && cutawayFloor === 1);
        if (showMezzanineOnFloor0) {
          const mezRoomsAll = (mezzanineLayout?.rooms || []).filter(
            (r) => r.type !== 'skylight' && !/thông tầng/i.test(r.label)
          );
          const maxMezRoomZ = mezRoomsAll.reduce((mx, r) => Math.max(mx, r.cz + r.depth / 2), fBackZ + wallT + fD * 0.46);
          const mezD = Math.max(2.2, Math.min(fD * 0.62, maxMezRoomZ - (fBackZ + wallT)));
          const mezCz = fBackZ + wallT + mezD / 2;
          const mezY = yBase + fH * 0.64;
          const mezSlab = addBox(houseGroup, fW - wallT * 2.1, 0.14, mezD, fCx, mezY, mezCz, woodFloorMat);
          mezSlab.userData.walkableFloor = true;
          mezSlab.userData.floorNumber = 1.5;

          // Render actual 3D partition walls & room labels for every Mezzanine room (synced with 2D!)
          const mezWallH = cameraViewMode === 'cutaway' && cutawayFloor === 1.5 ? 1.55 : Math.min(2.1, fH * 0.36 + 0.95);
          const isMezCutawayActive = cameraViewMode === 'cutaway' && cutawayFloor === 1.5;
          const isMezInsideActive = cameraViewMode === 'inside' && activeRoomObj?.floor === 1.5;
          const mezMinX = fLeftX + wallT;
          const mezMaxX = fRightX - wallT;
          const mezMinZ = fBackZ + wallT;
          const mezMaxZ = fBackZ + wallT + mezD;
          const mezCorr = mezzanineLayout?.corridor;
          const mezDoorsList = mezzanineLayout?.doors || [];

          // Glass safety railing overlooking the double-height living room — WITH an open staircase-landing entrance gap aligned directly to Hành lang tầng lửng!
          const mezRailGlass = new THREE.MeshStandardMaterial({ color: '#A7CCE0', transparent: true, opacity: 0.42, roughness: 0.1 });
          const mezRailPostMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.35, metalness: 0.6 });
          const stairEntryDoor = mezDoorsList.find((d) => d.id === 'mez-stair-entry');
          const gapW = Math.min(1.25, Math.max(0.95, stairEntryDoor?.width || (mezCorr && mezCorr.width <= mezCorr.depth ? mezCorr.width : 1.1)));
          const gapCenterX = stairEntryDoor
            ? stairEntryDoor.x
            : mezCorr && mezCorr.width <= mezCorr.depth
            ? mezCorr.cx
            : mezMinX + gapW / 2 + 0.05;
          const gapMinX = Math.max(mezMinX, Math.min(mezMaxX - gapW, gapCenterX - gapW / 2));
          const gapMaxX = Math.min(mezMaxX, gapMinX + gapW);
          const railZ = mezMaxZ - 0.04;

          // Left railing span (before stair entry opening)
          const leftRailW = gapMinX - mezMinX;
          if (leftRailW > 0.15) {
            const lx = mezMinX + leftRailW / 2;
            addBox(houseGroup, leftRailW, 0.85, 0.04, lx, mezY + 0.48, railZ, mezRailGlass);
            addBox(houseGroup, leftRailW, 0.05, 0.07, lx, mezY + 0.92, railZ, woodMat);
            addBox(houseGroup, 0.05, 0.92, 0.05, gapMinX, mezY + 0.48, railZ, mezRailPostMat);
          }
          // Right railing span (after stair entry opening)
          const rightRailW = mezMaxX - gapMaxX;
          if (rightRailW > 0.15) {
            const rx = gapMaxX + rightRailW / 2;
            addBox(houseGroup, rightRailW, 0.85, 0.04, rx, mezY + 0.48, railZ, mezRailGlass);
            addBox(houseGroup, rightRailW, 0.05, 0.07, rx, mezY + 0.92, railZ, woodMat);
            addBox(houseGroup, 0.05, 0.92, 0.05, gapMaxX, mezY + 0.48, railZ, mezRailPostMat);
          }
          // Flush stair-landing bridge connecting staircase top smoothly into Hành lang tầng lửng
          const bridgeSlab = addBox(houseGroup, gapW, 0.12, 0.36, (gapMinX + gapMaxX) / 2, mezY, mezMaxZ + 0.16, woodFloorMat);
          bridgeSlab.userData.walkableFloor = true;
          bridgeSlab.userData.floorNumber = 1.5;

          // Subtle corridor floor strip & label on Mezzanine so the walkway is visually unmistakable
          if (mezCorr) {
            const cMinX = Math.max(mezMinX, mezCorr.cx - mezCorr.width / 2);
            const cMaxX = Math.min(mezMaxX, mezCorr.cx + mezCorr.width / 2);
            const cMinZ = Math.max(mezMinZ, mezCorr.cz - mezCorr.depth / 2);
            const cMaxZ = Math.min(mezMaxZ, mezCorr.cz + mezCorr.depth / 2);
            const cW = Math.max(0.4, cMaxX - cMinX);
            const cD = Math.max(0.4, cMaxZ - cMinZ);
            const corrMat = new THREE.MeshStandardMaterial({ color: '#EAE4D7', roughness: 0.72 });
            addBox(houseGroup, cW, 0.015, cD, (cMinX + cMaxX) / 2, mezY + 0.075, (cMinZ + cMaxZ) / 2, corrMat);
            if (isMezCutawayActive) {
              const cLbl = createRoomLabelSprite(
                'Hành lang tầng lửng',
                `Rộng ${Math.min(mezCorr.width, mezCorr.depth)}m • Kết nối các phòng`,
                0.56
              );
              cLbl.position.set((cMinX + cMaxX) / 2, mezY + mezWallH + 0.25, (cMinZ + cMaxZ) / 2);
              houseGroup.add(cLbl);
            }
          }

          const mezDoorFrameMat = new THREE.MeshStandardMaterial({ color: '#8B5E3C', roughness: 0.5 });

          mezRoomsAll.forEach((mr) => {
            // Strictly clamp every mezzanine room boundary inside [mezMinX..mezMaxX] x [mezMinZ..mezMaxZ] so NO wall ever protrudes outside!
            const mrLeft = Math.max(mezMinX, Math.min(mezMaxX, mr.cx - mr.width / 2));
            const mrRight = Math.max(mezMinX, Math.min(mezMaxX, mr.cx + mr.width / 2));
            const mrBack = Math.max(mezMinZ, Math.min(mezMaxZ, mr.cz - mr.depth / 2));
            const mrFront = Math.max(mezMinZ, Math.min(mezMaxZ, mr.cz + mr.depth / 2));
            const clampedW = Math.max(0.6, mrRight - mrLeft);
            const clampedD = Math.max(0.6, mrFront - mrBack);
            const clampedCx = (mrLeft + mrRight) / 2;
            const clampedCz = (mrBack + mrFront) / 2;
            const mFloorY = mezY + 0.07;

            // Helper: draw a partition wall segment along Z (at x = wx, from z0 to z1) with a real doorway opening if a Mezzanine door lies on it
            const drawMezWallZ = (wx: number, z0: number, z1: number) => {
              const span = z1 - z0;
              if (span < 0.2) return;
              const door = mezDoorsList.find(
                (d) => d.axis === 'z' && d.toId === mr.id && Math.abs(d.x - wx) < 0.35
              );
              if (door && span > door.width + 0.2) {
                const dHalf = Math.min(door.width / 2, span * 0.35);
                const dCenter = Math.max(z0 + dHalf + 0.08, Math.min(z1 - dHalf - 0.08, door.z));
                const seg1 = dCenter - dHalf - z0;
                const seg2 = z1 - (dCenter + dHalf);
                if (seg1 > 0.08) {
                  addBox(houseGroup, 0.09, mezWallH, seg1, wx, mFloorY + mezWallH / 2, z0 + seg1 / 2, interiorWallMat, undefined, 'interiorWall');
                }
                if (seg2 > 0.08) {
                  addBox(houseGroup, 0.09, mezWallH, seg2, wx, mFloorY + mezWallH / 2, z1 - seg2 / 2, interiorWallMat, undefined, 'interiorWall');
                }
                // Door jambs + open leaf indicator
                addBox(houseGroup, 0.12, Math.min(mezWallH, 2.05), 0.06, wx, mFloorY + Math.min(mezWallH, 2.05) / 2, dCenter - dHalf, mezDoorFrameMat);
                addBox(houseGroup, 0.12, Math.min(mezWallH, 2.05), 0.06, wx, mFloorY + Math.min(mezWallH, 2.05) / 2, dCenter + dHalf, mezDoorFrameMat);
              } else {
                addBox(houseGroup, 0.09, mezWallH, span, wx, mFloorY + mezWallH / 2, (z0 + z1) / 2, interiorWallMat, undefined, 'interiorWall');
              }
            };

            // Helper: draw a partition wall segment along X (at z = wz, from x0 to x1) with a real doorway opening if a Mezzanine door lies on it
            const drawMezWallX = (wz: number, x0: number, x1: number) => {
              const span = x1 - x0;
              if (span < 0.2) return;
              const door = mezDoorsList.find(
                (d) => d.axis === 'x' && d.toId === mr.id && Math.abs(d.z - wz) < 0.35
              );
              if (door && span > door.width + 0.2) {
                const dHalf = Math.min(door.width / 2, span * 0.35);
                const dCenter = Math.max(x0 + dHalf + 0.08, Math.min(x1 - dHalf - 0.08, door.x));
                const seg1 = dCenter - dHalf - x0;
                const seg2 = x1 - (dCenter + dHalf);
                if (seg1 > 0.08) {
                  addBox(houseGroup, seg1, mezWallH, 0.09, x0 + seg1 / 2, mFloorY + mezWallH / 2, wz, interiorWallMat, undefined, 'interiorWall');
                }
                if (seg2 > 0.08) {
                  addBox(houseGroup, seg2, mezWallH, 0.09, x1 - seg2 / 2, mFloorY + mezWallH / 2, wz, interiorWallMat, undefined, 'interiorWall');
                }
                addBox(houseGroup, 0.06, Math.min(mezWallH, 2.05), 0.12, dCenter - dHalf, mFloorY + Math.min(mezWallH, 2.05) / 2, wz, mezDoorFrameMat);
                addBox(houseGroup, 0.06, Math.min(mezWallH, 2.05), 0.12, dCenter + dHalf, mFloorY + Math.min(mezWallH, 2.05) / 2, wz, mezDoorFrameMat);
              } else {
                addBox(houseGroup, span, mezWallH, 0.09, (x0 + x1) / 2, mFloorY + mezWallH / 2, wz, interiorWallMat, undefined, 'interiorWall');
              }
            };

            // Draw interior partition walls on internal edges (never on outer walls, never past deck bounds!)
            if (mrLeft > mezMinX + 0.25) {
              drawMezWallZ(mrLeft, mrBack, mrFront);
            }
            if (mrRight < mezMaxX - 0.25) {
              drawMezWallZ(mrRight, mrBack, mrFront);
            }
            if (mrFront < mezMaxZ - 0.25) {
              drawMezWallX(mrFront, mrLeft, mrRight);
            }

            // Render iconic 3D room furniture on Mezzanine inside clamped room bounds!
            if (mr.type === 'bedroom' || mr.type === 'kids') {
              const bW = Math.min(1.6, Math.max(1.0, clampedW * 0.52));
              const bD = Math.min(1.95, Math.max(1.3, clampedD * 0.52));
              const bZ = mrBack + bD / 2 + 0.2;
              addBox(houseGroup, bW, 0.24, bD, clampedCx, mFloorY + 0.12, bZ, woodMat);
              addBox(houseGroup, bW - 0.08, 0.18, bD - 0.08, clampedCx, mFloorY + 0.33, bZ, new THREE.MeshStandardMaterial({ color: '#F3EFE6', roughness: 0.85 }));
              addBox(houseGroup, bW, 0.72, 0.08, clampedCx, mFloorY + 0.42, bZ - bD / 2 - 0.03, woodMat);
              addBox(houseGroup, bW * 0.36, 0.1, 0.32, clampedCx - bW * 0.22, mFloorY + 0.46, bZ - bD / 2 + 0.24, new THREE.MeshStandardMaterial({ color: '#E2D6C3', roughness: 0.9 }));
              addBox(houseGroup, bW * 0.36, 0.1, 0.32, clampedCx + bW * 0.22, mFloorY + 0.46, bZ - bD / 2 + 0.24, new THREE.MeshStandardMaterial({ color: '#E2D6C3', roughness: 0.9 }));
            } else if (mr.type === 'study') {
              const dW = Math.min(1.4, Math.max(0.85, clampedW * 0.48));
              addBox(houseGroup, dW, 0.06, 0.62, clampedCx, mFloorY + 0.72, mrBack + 0.45, woodMat);
              addBox(houseGroup, 0.06, 0.72, 0.58, clampedCx - dW / 2 + 0.05, mFloorY + 0.36, mrBack + 0.45, woodMat);
              addBox(houseGroup, 0.06, 0.72, 0.58, clampedCx + dW / 2 - 0.05, mFloorY + 0.36, mrBack + 0.45, woodMat);
            } else if (mr.type === 'altar') {
              const aW = Math.min(1.4, Math.max(0.85, clampedW * 0.46));
              const darkAltarWood = new THREE.MeshStandardMaterial({ color: '#5A341C', roughness: 0.55 });
              addBox(houseGroup, aW, 1.05, 0.58, clampedCx, mFloorY + 0.525, mrBack + 0.38, darkAltarWood);
            } else if (mr.type === 'bathroom') {
              const ceramicMat = new THREE.MeshStandardMaterial({ color: '#F8FAFC', roughness: 0.22 });
              addBox(houseGroup, 0.42, 0.42, 0.56, mrLeft + 0.38, mFloorY + 0.21, mrBack + 0.42, ceramicMat);
              addBox(houseGroup, 0.65, 0.78, 0.44, mrRight - 0.45, mFloorY + 0.39, mrBack + 0.35, ceramicMat);
            } else if (mr.type === 'living' || mr.type === 'tea-room' || mr.type === 'entertainment') {
              const sW = Math.min(1.8, Math.max(1.05, clampedW * 0.52));
              const sofaMat = new THREE.MeshStandardMaterial({ color: '#78858F', roughness: 0.85 });
              addBox(houseGroup, sW, 0.38, 0.75, clampedCx, mFloorY + 0.19, mrBack + 0.55, sofaMat);
              addBox(houseGroup, sW, 0.42, 0.16, clampedCx, mFloorY + 0.52, mrBack + 0.24, sofaMat);
              addBox(houseGroup, sW * 0.62, 0.34, 0.5, clampedCx, mFloorY + 0.17, Math.min(mrFront - 0.4, mrBack + 1.45), woodMat);
            }

            if (isMezCutawayActive) {
              const dimStr = `${mr.width}m × ${mr.depth}m • ${mr.areaM2} m²`;
              const mLbl = createRoomLabelSprite(mr.label, dimStr, 0.72);
              mLbl.position.set(clampedCx, mezY + mezWallH + 0.45, clampedCz);
              mLbl.userData.enterRoomId = mr.id;
              houseGroup.add(mLbl);
            }
            if (isMezCutawayActive || isMezInsideActive) {
              const mRing = new THREE.Mesh(
                new THREE.RingGeometry(0.22, 0.34, 28),
                new THREE.MeshBasicMaterial({ color: '#F59E0B', side: THREE.DoubleSide, transparent: true, opacity: 0.75 })
              );
              mRing.rotation.x = -Math.PI / 2;
              mRing.position.set(clampedCx, mezY + 0.09, clampedCz);
              mRing.userData.enterRoomId = mr.id;
              mRing.userData.walkableFloor = true;
              houseGroup.add(mRing);
              pulseMeshesRef.current.push(mRing);
            }
          });
          if (cameraViewMode === 'cutaway' && cutawayFloor === 1 && mezRoomsAll.length === 0) {
            const mezLabel = createRoomLabelSprite('Tầng lửng (Bấm tab Tầng lửng để chỉnh)', `Sàn lửng ${(fW * mezD).toFixed(0)} m²`, 0.56);
            mezLabel.position.set(fCx, mezY + 1.35, mezCz);
            houseGroup.add(mezLabel);
          }
        }

        // 4 HOLLOW EXTERIOR WALLS — automatically segmented at EVERY intersecting room boundary!
        // Clicking & deleting/punching/resizing ANY segment affects ONLY that room's wall (supports tường lửng + 4 railing materials!)
        const floorRemovedWalls = new Set(interiorCfg.removedWalls || []);
        const floorPunchedWalls = new Set(interiorCfg.punchedWalls || []);
        const wallCustomsMap = interiorCfg.wallCustoms || {};
        const curFloorRooms = buildingLayouts[f]?.rooms || [];
        const curFloorSw = buildingLayouts[f]?.stairwell;

        const inoxRailMat = new THREE.MeshStandardMaterial({ color: '#E2E8F0', roughness: 0.16, metalness: 0.92 });
        const ironRailMat = new THREE.MeshStandardMaterial({ color: '#1F2328', roughness: 0.42, metalness: 0.65 });
        const glassRailMat = new THREE.MeshStandardMaterial({
          color: '#A7CCE0',
          transparent: true,
          opacity: 0.4,
          roughness: 0.08,
          metalness: 0.25,
        });

        // Reusable 3D Architectural Railing renderer (Glass / Iron Black / Wood Slat / Inox 304)
        const renderWallRailing = (
          segId: string,
          axis: 'x' | 'z',
          cx: number,
          cz: number,
          length: number,
          baseY: number,
          railH: number,
          railType: WallRailingMaterial
        ) => {
          if (railType === 'none' || length < 0.2 || railH < 0.15) return;
          const tag = (m: THREE.Mesh) => {
            m.userData.wallId = segId;
          };
          const intObj = cameraViewMode !== 'exterior' ? ('interiorWall' as InteriorObjectType) : undefined;
          const postMat = railType === 'inox' ? inoxRailMat : railType === 'wood-slat' ? woodMat : ironRailMat;

          // Top handrail + 2 end posts
          tag(addBox(houseGroup, axis === 'x' ? length : 0.06, 0.045, axis === 'x' ? 0.06 : length, cx, baseY + railH, cz, postMat, undefined, intObj));
          ([-1, 1] as const).forEach((end) => {
            const px = axis === 'x' ? cx + end * (length / 2 - 0.03) : cx;
            const pz = axis === 'x' ? cz : cz + end * (length / 2 - 0.03);
            tag(addBox(houseGroup, 0.05, railH, 0.05, px, baseY + railH / 2, pz, postMat, undefined, intObj));
          });

          if (railType === 'glass') {
            const brightGlassRailMat = new THREE.MeshStandardMaterial({
              color: '#93C5FD',
              transparent: true,
              opacity: 0.54,
              roughness: 0.08,
              metalness: 0.24,
            });
            tag(
              addBox(
                houseGroup,
                axis === 'x' ? length - 0.04 : 0.036,
                railH - 0.06,
                axis === 'x' ? 0.036 : length - 0.04,
                cx,
                baseY + railH / 2,
                cz,
                brightGlassRailMat,
                undefined,
                intObj
              )
            );
            // Bottom frame + mid safety bar + intermediate posts every ~1.2m so glass railing reads clearly from exterior
            tag(addBox(houseGroup, axis === 'x' ? length : 0.055, 0.04, axis === 'x' ? 0.055 : length, cx, baseY + 0.03, cz, postMat, undefined, intObj));
            tag(addBox(houseGroup, axis === 'x' ? length : 0.045, 0.03, axis === 'x' ? 0.045 : length, cx, baseY + railH * 0.52, cz, postMat, undefined, intObj));
            const midPosts = Math.max(0, Math.floor(length / 1.2) - 1);
            for (let mp = 1; mp <= midPosts; mp++) {
              const frac = mp / (midPosts + 1) - 0.5;
              const px = axis === 'x' ? cx + frac * length : cx;
              const pz = axis === 'x' ? cz : cz + frac * length;
              tag(addBox(houseGroup, 0.045, railH, 0.045, px, baseY + railH / 2, pz, postMat, undefined, intObj));
            }
          } else if (railType === 'inox') {
            // 3 sleek horizontal stainless steel bars
            [0.25, 0.5, 0.75].forEach((frac) => {
              tag(
                addBox(
                  houseGroup,
                  axis === 'x' ? length - 0.04 : 0.025,
                  0.025,
                  axis === 'x' ? 0.025 : length - 0.04,
                  cx,
                  baseY + railH * frac,
                  cz,
                  inoxRailMat,
                  undefined,
                  intObj
                )
              );
            });
          } else {
            // Vertical pickets (iron-black or warm wood-slat)
            const spacing = railType === 'wood-slat' ? 0.14 : 0.16;
            const count = Math.max(2, Math.floor(length / spacing));
            const slatMat = railType === 'wood-slat' ? lightWoodMat : ironRailMat;
            const slatW = railType === 'wood-slat' ? 0.045 : 0.024;
            for (let k = 1; k < count; k++) {
              const offset = -length / 2 + (k * length) / count;
              const bx = axis === 'x' ? cx + offset : cx;
              const bz = axis === 'x' ? cz : cz + offset;
              tag(addBox(houseGroup, slatW, railH - 0.04, slatW, bx, baseY + railH / 2, bz, slatMat, undefined, intObj));
            }
          }
        };

        // True Tum + Large Open Terrace Top Floor (Tầng Tum + Sân thượng mở rộng chuẩn nhà phố/biệt thự VN!)
        const isTumTopFloor =
          config.roofType === 'tum-terrace' && config.floors >= 2 && f === config.floors - 1;
        const activeTumStylePre: TumStyle = config.tumStyle || 'rear-open';
        const dbTumPre = isTumTopFloor
          ? liveCatalogAssets.find(
              (a) =>
                a.asset_type === 'tum' &&
                (a.kind === activeTumStylePre || a.slug === activeTumStylePre || a.slug === `tum-${activeTumStylePre}`)
            )
          : undefined;
        const isMetaOpenOnly =
          dbTumPre?.metadata_json?.open_only === true ||
          String(dbTumPre?.metadata_json?.tum_roof || '') === 'none' ||
          String(dbTumPre?.metadata_json?.roof_style || '') === 'none';
        const tumRoofKindPre = isMetaOpenOnly
          ? 'none'
          : String(
              dbTumPre?.metadata_json?.tum_roof ||
                (activeTumStylePre === 'open-stairbox'
                  ? 'none'
                  : activeTumStylePre === 'japanese-tum'
                  ? 'japanese'
                  : 'flat')
            );
        const tumBlocksCheck = isTumTopFloor ? validateRoofTumBlocks(dbTumPre?.metadata_json?.blocks) : { valid: true, errors: [], blocks: [] };
        const customTumBlocks = tumBlocksCheck.valid ? tumBlocksCheck.blocks : [];
        const hasCustomTumBlocks = isTumTopFloor && customTumBlocks.length > 0;
        const isFullyOpenRooftop = isTumTopFloor && (tumRoofKindPre === 'none' || isMetaOpenOnly || hasCustomTumBlocks);

        // Compute EXACT closed Tum footprint rectangle(s) ONCE via shared `computeTumEnclosureBounds`
        // (strictly aligned around stairwell & closed Tum rooms so NO wall EVER slices between two stair flights or through an open side garden!)
        const tumMetaPre = (dbTumPre?.metadata_json || {}) as Record<string, unknown>;
        const tumBounds3D = computeTumEnclosureBounds(
          config,
          f + 1,
          { minX: fLeftX, maxX: fRightX, minZ: fBackZ, maxZ: fFrontZ, width: fW, depth: fD },
          curFloorRooms,
          buildingLayouts[f]?.corridor,
          curFloorSw,
          {
            tumPosOverride: typeof tumMetaPre.tum_position === 'string' ? tumMetaPre.tum_position : undefined,
            tumRoofKindOverride: tumRoofKindPre,
            tumDepthRatioOverride: typeof tumMetaPre.tum_depth_ratio === 'number' ? tumMetaPre.tum_depth_ratio : undefined,
          }
        );
        const tumPosPre = tumBounds3D.tumPos;
        const tumLeftXPre = tumBounds3D.minX;
        const tumWPre = Math.max(1.5, tumBounds3D.maxX - tumBounds3D.minX);
        const tumBackZPre = tumBounds3D.minZ;
        const tumFrontZ = tumBounds3D.maxZ;
        const tumDepthActual = Math.max(1.8, tumFrontZ - tumBackZPre);

        const tumClosedRects: Array<{ minX: number; maxX: number; minZ: number; maxZ: number }> = [];
        if (isTumTopFloor) {
          if (hasCustomTumBlocks) {
            for (const blk of customTumBlocks) {
              if (blk.kind !== 'enclosure') continue;
              tumClosedRects.push({
                minX: fLeftX + blk.x1 * fW,
                maxX: fLeftX + blk.x2 * fW,
                minZ: fBackZ + blk.z1 * fD,
                maxZ: fBackZ + blk.z2 * fD,
              });
            }
          } else {
            tumClosedRects.push(...tumBounds3D.closedRects);
          }
        }

        const isOnClosedTumEdge = (sideKey: 'left' | 'right' | 'back' | 'front', alongCoord: number): boolean => {
          if (tumClosedRects.length === 0) return false;
          if (sideKey === 'left') {
            return tumClosedRects.some(
              (r) => r.minX <= fLeftX + 0.35 && alongCoord >= r.minZ - 0.05 && alongCoord <= r.maxZ + 0.05
            );
          }
          if (sideKey === 'right') {
            return tumClosedRects.some(
              (r) => r.maxX >= fRightX - 0.35 && alongCoord >= r.minZ - 0.05 && alongCoord <= r.maxZ + 0.05
            );
          }
          if (sideKey === 'back') {
            return tumClosedRects.some(
              (r) => r.minZ <= fBackZ + 0.35 && alongCoord >= r.minX - 0.05 && alongCoord <= r.maxX + 0.05
            );
          }
          return tumClosedRects.some(
            (r) => r.maxZ >= fFrontZ - 0.35 && alongCoord >= r.minX - 0.05 && alongCoord <= r.maxX + 0.05
          );
        };

        const extManualDoorsOnFloor = (interiorCfg.placedItems || []).filter(
          (it) => it.floor === f + 1 && (it.kind === 'door-single' || it.kind === 'door-double')
        );
        const rearOpenBalconyRooms =
          f > 0
            ? curFloorRooms.filter(
                (rm) =>
                  (rm.type === 'balcony' || rm.type === 'laundry') &&
                  Math.abs((rm.cz - rm.depth / 2) - (fBackZ + wallT)) < 0.55
              )
            : [];

        const buildSegmentedExteriorWall = (
          sideKey: 'left' | 'right' | 'back' | 'front',
          axis: 'x' | 'z',
          fixedCoord: number,
          minC: number,
          maxC: number,
          rawCuts: number[]
        ) => {
          const validCuts = rawCuts.filter((c) => c > minC + 0.45 && c < maxC - 0.45);
          const sortedRaw = Array.from(new Set([minC, ...validCuts, maxC].map((v) => Math.round(v * 20) / 20))).sort((a, b) => a - b);
          // Merge close cut points (< 0.22m apart, e.g. 10cm partition gap between adjacent rooms) so we NEVER skip a sliver and leave a vertical sky-gap in the exterior wall!
          const pts: number[] = [sortedRaw[0]];
          for (let i = 1; i < sortedRaw.length - 1; i++) {
            if (sortedRaw[i] - pts[pts.length - 1] >= 0.22 && sortedRaw[sortedRaw.length - 1] - sortedRaw[i] >= 0.22) {
              pts.push(sortedRaw[i]);
            }
          }
          pts.push(sortedRaw[sortedRaw.length - 1]);

          for (let ci = 0; ci < pts.length - 1; ci++) {
            const c1 = pts[ci];
            const c2 = pts[ci + 1];
            const fullSegLen = c2 - c1;
            if (fullSegLen < 0.05) continue;
            const segMid = (c1 + c2) / 2;
            const segId = `ext-f${f + 1}-${sideKey}-${ci}`;
            const wCust = wallCustomsMap[segId];
            const effLen = Math.max(0.25, fullSegLen * (wCust?.lengthScale ?? 1));
            const align = wCust?.align ?? 'start';
            const ec1 = align === 'start' ? c1 : align === 'end' ? c2 - effLen : segMid - effLen / 2;
            const ec2 = ec1 + effLen;
            const effSegMid = (ec1 + ec2) / 2;

            // Open Terrace on Tum Top Floor: any exterior edge segment NOT belonging to a closed Tum enclosure becomes a 1.1m open terrace safety railing!
            if (isTumTopFloor && (isFullyOpenRooftop || !isOnClosedTumEdge(sideKey, effSegMid))) {
              const prefStyle = interiorCfg.balconyRailingStyle || 'glass';
              const mappedRail: WallRailingMaterial =
                wCust?.railing && wCust.railing !== 'none'
                  ? wCust.railing
                  : prefStyle === 'iron'
                  ? 'iron-black'
                  : prefStyle === 'wood'
                  ? 'wood-slat'
                  : 'glass';
              const rx = axis === 'x' ? effSegMid : fixedCoord;
              const rz = axis === 'x' ? fixedCoord : effSegMid;
              addBox(
                houseGroup,
                axis === 'x' ? effLen : wallT,
                0.18,
                axis === 'x' ? wallT : effLen,
                rx,
                yBase + 0.09,
                rz,
                trimMat,
                'trim'
              );
              renderWallRailing(segId, axis, rx, rz, effLen, yBase + 0.18, 1.06, mappedRail);
              continue;
            }

            // Open Rear Balcony / Laundry Terrace on upper floors: render curb + prominent 1.1m safety railing
            // instead of a solid flat exterior back wall so the rear balcony glass railing is clearly visible from outside!
            if (
              sideKey === 'back' &&
              f > 0 &&
              rearOpenBalconyRooms.some((rm) => {
                const rMin = rm.cx - rm.width / 2 - 0.25;
                const rMax = rm.cx + rm.width / 2 + 0.25;
                return effSegMid >= rMin && effSegMid <= rMax;
              })
            ) {
              const prefStyle = interiorCfg.balconyRailingStyle || 'glass';
              const mappedRail: WallRailingMaterial =
                wCust?.railing && wCust.railing !== 'none'
                  ? wCust.railing
                  : prefStyle === 'iron'
                  ? 'iron-black'
                  : prefStyle === 'wood'
                  ? 'wood-slat'
                  : 'glass';
              addBox(houseGroup, effLen, 0.14, wallT, effSegMid, yBase + 0.07, fixedCoord, trimMat, 'trim');
              renderWallRailing(segId, 'x', effSegMid, fixedCoord, effLen, yBase + 0.14, 1.06, mappedRail);
              continue;
            }

            if (floorRemovedWalls.has(segId)) {
              // On upper floors, removing an exterior wall turns that zone into an open-air terrace with customizable railing!
              if (f > 0) {
                const railType: WallRailingMaterial = wCust?.railing ?? 'glass';
                const rx = axis === 'x' ? effSegMid : fixedCoord;
                const rz = axis === 'x' ? fixedCoord : effSegMid;
                renderWallRailing(segId, axis, rx, rz, effLen, yBase + 0.1, 0.92, railType);
              }
              continue;
            }

            const effH =
              wCust?.height != null
                ? Math.max(0.15, Math.min(wallDisplayH, wCust.height))
                : wallDisplayH;
            const effMidY = yBase + effH / 2;

            const isPunched = floorPunchedWalls.has(segId) && effLen >= 1.5;
            const extDoorOpenings: Array<[number, number]> = [];
            if (isPunched) {
              const gap = Math.min(1.25, effLen * 0.42);
              const pier = Math.max(0.18, (effLen - gap) / 2);
              extDoorOpenings.push([ec1 + pier, ec2 - pier]);
            }
            for (const md of extManualDoorsOnFloor) {
              const mdFixed = axis === 'x' ? md.z : md.x;
              const mdAlong = axis === 'x' ? md.x : md.z;
              if (Math.abs(mdFixed - fixedCoord) > 0.42) continue;
              const baseDoorW = md.kind === 'door-double' ? 1.55 : 0.95;
              const openW = Math.min(effLen - 0.12, baseDoorW * (md.scaleW || 1));
              const oStart = Math.max(ec1, mdAlong - openW / 2);
              const oEnd = Math.min(ec2, mdAlong + openW / 2);
              if (oEnd - oStart >= 0.35) {
                extDoorOpenings.push([oStart, oEnd]);
              }
            }
            extDoorOpenings.sort((a, b) => a[0] - b[0]);
            const subSpans: Array<[number, number]> = [];
            let curPos = ec1;
            for (const [o1, o2] of extDoorOpenings) {
              if (o1 > curPos + 0.08) subSpans.push([curPos, o1]);
              // Render top lintel header above the real doorway opening so the opening reads as a true architectural cutout!
              const lintelBottom = Math.min(effH, 2.18);
              if (effH - lintelBottom > 0.12) {
                const lLen = o2 - o1;
                const lMid = (o1 + o2) / 2;
                const lH = effH - lintelBottom;
                const lMesh = addBox(
                  houseGroup,
                  axis === 'x' ? lLen : wallT,
                  lH,
                  axis === 'x' ? wallT : lLen,
                  axis === 'x' ? lMid : fixedCoord,
                  yBase + lintelBottom + lH / 2,
                  axis === 'x' ? fixedCoord : lMid,
                  mainWallMat,
                  'mainWall',
                  cameraViewMode !== 'exterior' ? 'interiorWall' : undefined
                );
                lMesh.userData.wallId = segId;
              }
              curPos = Math.max(curPos, o2);
            }
            if (ec2 > curPos + 0.08) subSpans.push([curPos, ec2]);

            subSpans.forEach(([s1, s2]) => {
              const sLen = s2 - s1;
              if (sLen < 0.12) return;
              const sMid = (s1 + s2) / 2;
              const w = axis === 'x' ? sLen : wallT;
              const d = axis === 'x' ? wallT : sLen;
              const wx = axis === 'x' ? sMid : fixedCoord;
              const wz = axis === 'x' ? fixedCoord : sMid;
              const wallMesh = addBox(
                houseGroup,
                w,
                effH,
                d,
                wx,
                effMidY,
                wz,
                mainWallMat,
                'mainWall',
                cameraViewMode !== 'exterior' ? 'interiorWall' : undefined
              );
              wallMesh.userData.wallId = segId;

              // Optional railing mounted cleanly on top of a half-height parapet wall (tường lửng + lan can!)
              if (wCust?.railing && wCust.railing !== 'none' && effH < wallDisplayH - 0.25) {
                const railTopH = effH <= 0.4 ? 0.92 : Math.max(0.42, Math.min(0.85, 1.35 - effH * 0.45));
                renderWallRailing(segId, axis, wx, wz, sLen, yBase + effH, railTopH, wCust.railing);
              }

              // Matching interior paint / wallpaper liner ONLY on existing (non-removed) segments!
              // Respects BOTH per-wall overrides (`wallCustomsMap[segId].color` / `.wallpaper`) AND global `interiorWallMat`!
              if (cameraViewMode !== 'exterior' && effH >= 0.4) {
                const linerH = Math.max(0.2, effH - 0.14);
                const linerMid = yBase + 0.1 + linerH / 2;
                const lOff =
                  sideKey === 'left'
                    ? wallT / 2 + 0.012
                    : sideKey === 'right'
                    ? -wallT / 2 - 0.012
                    : sideKey === 'front'
                    ? -wallT / 2 - 0.012
                    : wallT / 2 + 0.012;
                const lw = axis === 'x' ? sLen : 0.018;
                const ld = axis === 'x' ? 0.018 : sLen;
                const lx = axis === 'x' ? sMid : fixedCoord + lOff;
                const lz = axis === 'x' ? fixedCoord + lOff : sMid;
                let linerMat: THREE.Material = interiorWallMat;
                if (wCust && (wCust.color || wCust.wallpaper)) {
                  const segWp = wCust.wallpaper;
                  const baseHex = wCust.color || config.interiorWallColor || '#F7F4EC';
                  if (segWp && segWp !== 'none') {
                    const segWpInfo = resolveSurfaceTexture([`wp-${segWp}`, segWp], 1.2);
                    const segWpTex = segWpInfo
                      ? loadRealPhotoTexture(segWpInfo.url, sLen / segWpInfo.repeatM, linerH / segWpInfo.repeatM)
                      : createWallpaperTexture(segWp, baseHex);
                    linerMat = new THREE.MeshStandardMaterial({
                      color: '#FFFFFF',
                      map: segWpTex || undefined,
                      bumpMap: segWpInfo ? segWpTex || undefined : undefined,
                      bumpScale: segWpInfo ? 0.02 : 0,
                      roughness: segWp === 'vertical-wood' ? 0.65 : 0.84,
                    });
                  } else {
                    linerMat = new THREE.MeshStandardMaterial({
                      color: baseHex,
                      roughness: 0.88,
                      metalness: 0.0,
                    });
                  }
                }
                const linerMesh = addBox(houseGroup, lw, linerH, ld, lx, linerMid, lz, linerMat, undefined, 'interiorWall');
                linerMesh.userData.wallId = segId;
              }
            });
          }
        };

        const zCuts: number[] = [];
        const xCuts: number[] = [];
        curFloorRooms.forEach((rm) => {
          zCuts.push(rm.cz - rm.depth / 2, rm.cz + rm.depth / 2);
          xCuts.push(rm.cx - rm.width / 2, rm.cx + rm.width / 2);
        });
        if (curFloorSw) {
          zCuts.push(curFloorSw.cz - curFloorSw.depth / 2, curFloorSw.cz + curFloorSw.depth / 2);
          xCuts.push(curFloorSw.cx - curFloorSw.width / 2, curFloorSw.cx + curFloorSw.width / 2);
        }

        // Left, Right & Back exterior walls split cleanly per room (skipped for irregular polygon houses because the slanted shell walls ARE the single true exterior walls!)
        if (isTumTopFloor) {
          tumClosedRects.forEach((r) => {
            zCuts.push(r.minZ, r.maxZ);
            xCuts.push(r.minX, r.maxX);
          });
        }
        if (!hasPolygonShell) {
          buildSegmentedExteriorWall('left', 'z', fLeftX + wallT / 2, fBackZ, fFrontZ, zCuts);
          buildSegmentedExteriorWall('right', 'z', fRightX - wallT / 2, fBackZ, fFrontZ, zCuts);
          buildSegmentedExteriorWall('back', 'x', fBackZ + wallT / 2, fLeftX, fRightX, xCuts);
        }

        // Dedicated Tum Penthouse Architecture on Top Floor — supports BOTH custom Parametric Blocks JSON (`blocks`) AND legacy parameter styles!
        if (isTumTopFloor && hasCustomTumBlocks) {
          // Outdoor anti-slip terrace pad across entire rooftop floor (walkableFloor so clicking steps onto the terrace instead of opening Roof settings!)
          const outdoorTileMat = new THREE.MeshStandardMaterial({ color: '#C7C2B8', roughness: 0.88 });
          const customTerracePad = addBox(houseGroup, fW - 0.36, 0.04, fD - 0.36, fCx, yBase + 0.11, fCz, outdoorTileMat, undefined, undefined);
          customTerracePad.userData.walkableFloor = true;
          // Rooftop floor drain grate (Phễu thoát nước sàn sân thượng)
          const drainSteelMat = new THREE.MeshStandardMaterial({ color: '#94A3B8', roughness: 0.25, metalness: 0.85 });
          const drainSlotMat = new THREE.MeshStandardMaterial({ color: '#1E293B', roughness: 0.8 });
          const drainX = fRightX - 0.55;
          const drainZ = fFrontZ - 0.55;
          addBox(houseGroup, 0.2, 0.012, 0.2, drainX, yBase + 0.136, drainZ, drainSteelMat);
          for (let ds = -0.06; ds <= 0.061; ds += 0.04) {
            addBox(houseGroup, 0.14, 0.015, 0.014, drainX, yBase + 0.137, drainZ + ds, drainSlotMat);
          }
          if (cameraViewMode === 'cutaway' && isCutawayTop) {
            const drainLbl = createRoomLabelSprite('Thoát nước sàn', 'Phễu thu D90', 0.42);
            drainLbl.position.set(drainX - 0.2, yBase + 0.58, drainZ);
            houseGroup.add(drainLbl);
          }

          // Render every Admin-defined Parametric Block scaled cleanly to (fLeftX..fRightX, fBackZ..fFrontZ)
          const planterMat = new THREE.MeshStandardMaterial({ color: '#E7E5E4', roughness: 0.85 });
          const foliageMat = new THREE.MeshStandardMaterial({ color: '#3F7D44', roughness: 0.85 });
          const inoxMat = new THREE.MeshStandardMaterial({ color: '#CBD5E1', roughness: 0.22, metalness: 0.88 });

          for (const blk of customTumBlocks) {
            const bx1 = fLeftX + blk.x1 * fW;
            const bx2 = fLeftX + blk.x2 * fW;
            const bz1 = fBackZ + blk.z1 * fD;
            const bz2 = fBackZ + blk.z2 * fD;
            const bw = Math.max(0.35, bx2 - bx1);
            const bd = Math.max(0.35, bz2 - bz1);
            const bcx = (bx1 + bx2) / 2;
            const bcz = (bz1 + bz2) / 2;

            if (blk.kind === 'enclosure') {
              const bh = isCutawayTop ? Math.min(wallDisplayH, blk.height_m || fH) : blk.height_m || fH;
              const ov = blk.overhang_m ?? 0.35;
              // Determine which wall gets the glass doorway opening
              let doorSide = blk.door_side || 'auto';
              if (doorSide === 'auto') {
                const spaceFront = 1 - blk.z2;
                const spaceBack = blk.z1;
                const spaceLeft = blk.x1;
                const spaceRight = 1 - blk.x2;
                const maxSpace = Math.max(spaceFront, spaceBack, spaceLeft, spaceRight);
                doorSide =
                  maxSpace === spaceFront
                    ? 'front'
                    : maxSpace === spaceBack
                    ? 'back'
                    : maxSpace === spaceLeft
                    ? 'left'
                    : 'right';
              }

              // 4 enclosure walls (leave wide glass sliding door on doorSide!)
              const addBlockWall = (side: 'front' | 'back' | 'left' | 'right') => {
                const isX = side === 'front' || side === 'back';
                const len = isX ? bw : bd;
                const wx = side === 'left' ? bx1 + wallT / 2 : side === 'right' ? bx2 - wallT / 2 : bcx;
                const wz = side === 'back' ? bz1 + wallT / 2 : side === 'front' ? bz2 - wallT / 2 : bcz;
                if (side === doorSide && len >= 1.4) {
                  const dW = Math.min(2.0, len * 0.5);
                  const pW = Math.max(0.25, (len - dW) / 2);
                  if (isX) {
                    addBox(houseGroup, pW, bh, wallT, bx1 + pW / 2, yBase + bh / 2, wz, mainWallMat, 'mainWall', 'roof');
                    addBox(houseGroup, pW, bh, wallT, bx2 - pW / 2, yBase + bh / 2, wz, mainWallMat, 'mainWall', 'roof');
                    if (bh > 2.2) {
                      addBox(houseGroup, dW, bh - 2.15, wallT, bcx, yBase + 2.15 + (bh - 2.15) / 2, wz, mainWallMat, 'mainWall', 'roof');
                    }
                    addBox(houseGroup, dW - 0.08, Math.min(bh - 0.1, 2.12), 0.06, bcx, yBase + Math.min(bh - 0.1, 2.12) / 2 + 0.05, wz, glassMat, undefined, 'roof');
                  } else {
                    addBox(houseGroup, wallT, bh, pW, wx, yBase + bh / 2, bz1 + pW / 2, mainWallMat, 'mainWall', 'roof');
                    addBox(houseGroup, wallT, bh, pW, wx, yBase + bh / 2, bz2 - pW / 2, mainWallMat, 'mainWall', 'roof');
                    if (bh > 2.2) {
                      addBox(houseGroup, wallT, bh - 2.15, dW, wx, yBase + 2.15 + (bh - 2.15) / 2, bcz, mainWallMat, 'mainWall', 'roof');
                    }
                    addBox(houseGroup, 0.06, Math.min(bh - 0.1, 2.12), dW - 0.08, wx, yBase + Math.min(bh - 0.1, 2.12) / 2 + 0.05, bcz, glassMat, undefined, 'roof');
                  }
                } else {
                  addBox(
                    houseGroup,
                    isX ? bw : wallT,
                    bh,
                    isX ? wallT : bd,
                    wx,
                    yBase + bh / 2,
                    wz,
                    mainWallMat,
                    'mainWall',
                    'roof'
                  );
                }
              };
              addBlockWall('front');
              addBlockWall('back');
              addBlockWall('left');
              addBlockWall('right');

              // Roof geometry for this enclosure block (skip completely when roof === 'none' or open_only!)
              if (!isCutawayTop) {
                const rType = blk.roof || (isMetaOpenOnly ? 'none' : 'flat');
                const rw = bw + ov * 2;
                const rd = bd + ov * 2;
                const rTopY = yBase + bh;
                if (rType === 'none') {
                  // Open-top enclosure: no roof/ceiling slab drawn!
                } else if (rType === 'flat') {
                  addBox(houseGroup, rw, 0.22, rd, bcx, rTopY + 0.11, bcz, roofMat, 'roof', 'roof');
                } else if (rType === 'japanese' || rType === 'thai') {
                  const pitchH = Math.min(2.1, Math.max(0.95, Math.min(bw, bd) * (rType === 'thai' ? 0.36 : 0.24)));
                  const radius = Math.max(rw, rd) * 0.72;
                  const coneGeo = new THREE.ConeGeometry(radius, pitchH, 4);
                  coneGeo.rotateY(Math.PI / 4);
                  coneGeo.scale(rw / (radius * Math.SQRT2), 1, rd / (radius * Math.SQRT2));
                  const rMesh = new THREE.Mesh(coneGeo, roofMat);
                  rMesh.position.set(bcx, rTopY + pitchH / 2 + 0.06, bcz);
                  rMesh.castShadow = true;
                  rMesh.receiveShadow = true;
                  rMesh.userData.paintZone = 'roof';
                  rMesh.userData.interiorObject = 'roof';
                  houseGroup.add(rMesh);
                  addBox(houseGroup, rw, 0.14, rd, bcx, rTopY + 0.05, bcz, trimMat, 'trim', 'roof');
                } else if (rType === 'arch') {
                  // Barrel-vault Mediterranean arch roof
                  const archR = bw / 2 + ov * 0.4;
                  const archGeo = new THREE.CylinderGeometry(archR, archR, rd, 24, 1, false, 0, Math.PI);
                  archGeo.rotateZ(Math.PI / 2);
                  archGeo.rotateY(Math.PI / 2);
                  archGeo.scale(1, 0.48, 1);
                  const archMesh = new THREE.Mesh(archGeo, roofMat);
                  archMesh.position.set(bcx, rTopY + 0.06, bcz);
                  archMesh.castShadow = true;
                  archMesh.userData.paintZone = 'roof';
                  archMesh.userData.interiorObject = 'roof';
                  houseGroup.add(archMesh);
                  addBox(houseGroup, rw, 0.14, rd, bcx, rTopY + 0.05, bcz, trimMat, 'trim', 'roof');
                } else if (rType.startsWith('shed-')) {
                  // Mono-pitch slanted shed roof (shed-left / shed-right / shed-front / shed-back)
                  const tiltAngle = 0.18;
                  const slab = new THREE.Mesh(new THREE.BoxGeometry(rw, 0.2, rd), roofMat);
                  slab.position.set(bcx, rTopY + 0.32, bcz);
                  if (rType === 'shed-right') slab.rotation.z = -tiltAngle;
                  else if (rType === 'shed-left') slab.rotation.z = tiltAngle;
                  else if (rType === 'shed-front') slab.rotation.x = tiltAngle;
                  else if (rType === 'shed-back') slab.rotation.x = -tiltAngle;
                  slab.castShadow = true;
                  slab.receiveShadow = true;
                  slab.userData.paintZone = 'roof';
                  slab.userData.interiorObject = 'roof';
                  houseGroup.add(slab);
                }
              }
            } else if (blk.kind === 'pergola') {
              const ph = Math.min(fH, blk.height_m || 2.85);
              // 4 corner columns + top frame + wood louver beams
              [bx1 + 0.1, bx2 - 0.1].forEach((px) => {
                [bz1 + 0.1, bz2 - 0.1].forEach((pz) => {
                  addBox(houseGroup, 0.11, ph, 0.11, px, yBase + ph / 2, pz, frameMat, undefined, 'roof');
                });
              });
              addBox(houseGroup, bw, 0.12, 0.12, bcx, yBase + ph - 0.06, bz1 + 0.1, frameMat, undefined, 'roof');
              addBox(houseGroup, bw, 0.12, 0.12, bcx, yBase + ph - 0.06, bz2 - 0.1, frameMat, undefined, 'roof');
              addBox(houseGroup, 0.12, 0.12, bd, bx1 + 0.1, yBase + ph - 0.06, bcz, frameMat, undefined, 'roof');
              addBox(houseGroup, 0.12, 0.12, bd, bx2 - 0.1, yBase + ph - 0.06, bcz, frameMat, undefined, 'roof');
              const count = Math.max(3, Math.min(12, Math.floor(bd / 0.42)));
              for (let i = 0; i < count; i++) {
                const rz = bz1 + ((i + 0.5) * bd) / count;
                addBox(houseGroup, bw - 0.12, 0.09, 0.075, bcx, yBase + ph - 0.05, rz, woodMat, undefined, 'roof');
              }
            } else if (blk.kind === 'planter') {
              addBox(houseGroup, bw, 0.36, bd, bcx, yBase + 0.28, bcz, planterMat, undefined, 'roof');
              addBox(houseGroup, Math.max(0.2, bw - 0.12), 0.42, Math.max(0.2, bd - 0.12), bcx, yBase + 0.62, bcz, foliageMat, undefined, 'roof');
            } else if (blk.kind === 'water_tank') {
              const tLen = Math.min(1.5, Math.max(0.75, bw * 0.85));
              const tRad = Math.min(0.45, Math.max(0.26, bd * 0.38));
              addBox(houseGroup, tLen * 0.85, 0.3, tRad * 1.4, bcx, yBase + 0.25, bcz, frameMat, undefined, 'roof');
              const tank = new THREE.Mesh(new THREE.CylinderGeometry(tRad, tRad, tLen, 16), inoxMat);
              tank.rotation.z = Math.PI / 2;
              tank.position.set(bcx, yBase + 0.4 + tRad, bcz);
              tank.castShadow = true;
              tank.userData.interiorObject = 'roof';
              houseGroup.add(tank);
            }
          }
          // Front safety railing along open front edge
          const prefStyleB = interiorCfg.balconyRailingStyle || 'glass';
          const mappedRailB: WallRailingMaterial =
            prefStyleB === 'iron' ? 'iron-black' : prefStyleB === 'wood' ? 'wood-slat' : 'glass';
          addBox(houseGroup, fW, 0.18, wallT, fCx, yBase + 0.09, fFrontZ - wallT / 2, trimMat, 'trim', 'roof');
          renderWallRailing(`ext-f${f + 1}-front-tum-blk`, 'x', fCx, fFrontZ - wallT / 2, fW, yBase + 0.18, 1.06, mappedRailB);
        } else if (isTumTopFloor) {
          const activeTumStyle: TumStyle = config.tumStyle || 'rear-open';
          const dbTum = liveCatalogAssets.find(
            (a) => a.asset_type === 'tum' && (a.kind === activeTumStyle || a.slug === activeTumStyle || a.slug === `tum-${activeTumStyle}`)
          );
          const tumMeta = (dbTum?.metadata_json || {}) as Record<string, unknown>;
          const tumPos = String(
            tumMeta.tum_position ||
              (activeTumStyle === 'open-stairbox'
                ? 'stair-only'
                : activeTumStyle === 'corner-l'
                ? 'corner-l'
                : activeTumStyle === 'center-split'
                ? 'center'
                : 'rear')
          );
          const tumRoofKind = String(
            tumMeta.tum_roof ||
              (activeTumStyle === 'open-stairbox'
                ? 'none'
                : activeTumStyle === 'japanese-tum'
                ? 'japanese'
                : 'flat')
          );
          const tumRatio =
            typeof tumMeta.tum_depth_ratio === 'number'
              ? Math.max(0.2, Math.min(0.55, tumMeta.tum_depth_ratio))
              : tumPos === 'stair-only'
              ? 0.24
              : 0.38;
          const hasPergola =
            tumMeta.has_pergola != null ? Boolean(tumMeta.has_pergola) : activeTumStyle === 'pergola-garden';
          const hasWaterTank =
            tumMeta.has_water_tank != null
              ? Boolean(tumMeta.has_water_tank)
              : tumRoofKind === 'flat' && tumPos !== 'stair-only';

          const tumH = wallDisplayH;
          const isStairOnly = tumPos === 'stair-only';
          const isCornerL = tumPos === 'corner-l';
          const isCenterSplit = tumPos === 'center';
          // REUSE exact single-source-of-truth bounds from `tumBounds3D` (strictly aligned AROUND stairwell — NEVER slicing between stair flights!)
          const tumW = tumWPre;
          const tumLeftX = tumLeftXPre;
          const tumCenterX = tumLeftX + tumW / 2;
          const tumD = tumDepthActual;
          const tumBackZ = tumBackZPre;
          const tumFrontActualZ = tumFrontZ;
          const tumCenterZ = tumBackZ + tumD / 2;

          // Build Tum enclosure walls ONLY along the true boundaries of `tumClosedRects` (so open Sân vườn bên & Stairwell NEVER get sliced by a stray wall!)
          if (tumRoofKind !== 'none' && tumClosedRects.length > 0) {
            const topCorrForTum = buildingLayouts[f]?.corridor;
            const topSwForTum = buildingLayouts[f]?.stairwell;

            if (tumClosedRects.length >= 2) {
              // Stepped L-shaped Tum (e.g. Rear Phòng kho full-width + Mid Stairwell/Sảnh tum box beside open Sân vườn bên!):
              // 1. Front wall of mid Stairwell/Sảnh tum box (with glass sliding door aligned to Sảnh tum opening onto Sân thượng mở!)
              const rearRect = tumClosedRects[0];
              const stairRect = tumClosedRects[1];
              const srW = stairRect.maxX - stairRect.minX;
              const srD = stairRect.maxZ - stairRect.minZ;
              const doorW = Math.min(2.0, Math.max(1.1, srW * 0.36));
              const desiredDoorCx = topCorrForTum
                ? Math.max(stairRect.minX + doorW / 2 + 0.22, Math.min(stairRect.maxX - doorW / 2 - 0.22, topCorrForTum.cx))
                : stairRect.minX + srW * 0.35;
              const lpW = Math.max(0.2, desiredDoorCx - doorW / 2 - stairRect.minX);
              const rpW = Math.max(0.2, stairRect.maxX - (desiredDoorCx + doorW / 2));
              addBox(houseGroup, lpW, tumH, wallT, stairRect.minX + lpW / 2, yBase + tumH / 2, stairRect.maxZ, mainWallMat, 'mainWall', 'roof');
              addBox(houseGroup, rpW, tumH, wallT, stairRect.maxX - rpW / 2, yBase + tumH / 2, stairRect.maxZ, mainWallMat, 'mainWall', 'roof');
              if (tumH > 2.2) {
                addBox(houseGroup, doorW, tumH - 2.18, wallT, desiredDoorCx, yBase + 2.18 + (tumH - 2.18) / 2, stairRect.maxZ, mainWallMat, 'mainWall', 'roof');
              }
              addBox(houseGroup, doorW - 0.08, Math.min(tumH - 0.1, 2.15), 0.06, desiredDoorCx, yBase + Math.min(tumH - 0.1, 2.15) / 2 + 0.05, stairRect.maxZ, glassMat, undefined, 'roof');
              addBox(houseGroup, doorW, 0.06, 0.12, desiredDoorCx, yBase + Math.min(tumH - 0.05, 2.18), stairRect.maxZ, frameMat, undefined, 'roof');

              // 2. Side wall separating Sảnh tum box from open Sân vườn bên (with wide glass sliding door straight out to Sân vườn bên!)
              const innerSideX = stairRect.minX > rearRect.minX + 0.35 ? stairRect.minX : stairRect.maxX;
              const sideDoorW = Math.min(1.8, Math.max(1.0, srD * 0.45));
              const spD = Math.max(0.22, (srD - sideDoorW) / 2);
              const srCz = (stairRect.minZ + stairRect.maxZ) / 2;
              addBox(houseGroup, wallT, tumH, spD, innerSideX, yBase + tumH / 2, stairRect.minZ + spD / 2, mainWallMat, 'mainWall', 'roof');
              addBox(houseGroup, wallT, tumH, spD, innerSideX, yBase + tumH / 2, stairRect.maxZ - spD / 2, mainWallMat, 'mainWall', 'roof');
              addBox(houseGroup, 0.06, Math.min(tumH - 0.1, 2.15), sideDoorW - 0.08, innerSideX, yBase + Math.min(tumH - 0.1, 2.15) / 2 + 0.05, srCz, glassMat, undefined, 'roof');

              // 3. Exposed front wall of rear Phòng kho facing Sân vườn bên
              const exposedLeftW = stairRect.minX - rearRect.minX;
              if (exposedLeftW > 0.35) {
                addBox(houseGroup, exposedLeftW, tumH, wallT, rearRect.minX + exposedLeftW / 2, yBase + tumH / 2, rearRect.maxZ, mainWallMat, 'mainWall', 'roof');
              }
              const exposedRightW = rearRect.maxX - stairRect.maxX;
              if (exposedRightW > 0.35) {
                addBox(houseGroup, exposedRightW, tumH, wallT, stairRect.maxX + exposedRightW / 2, yBase + tumH / 2, rearRect.maxZ, mainWallMat, 'mainWall', 'roof');
              }
            } else {
              const doorW = Math.min(2.0, tumW * 0.38);
              const desiredDoorCx = topCorrForTum
                ? Math.max(tumLeftX + doorW / 2 + 0.32, Math.min(tumLeftX + tumW - doorW / 2 - 0.32, topCorrForTum.cx))
                : topSwForTum
                ? Math.max(tumLeftX + doorW / 2 + 0.32, Math.min(tumLeftX + tumW - doorW / 2 - 0.32, topSwForTum.cx))
                : tumLeftX + (tumW - doorW) * 0.42 + doorW / 2;
              const leftPierW = Math.max(0.32, desiredDoorCx - doorW / 2 - tumLeftX);
              const rightPierW = Math.max(0.32, tumLeftX + tumW - (desiredDoorCx + doorW / 2));
              addBox(houseGroup, leftPierW, tumH, wallT, tumLeftX + leftPierW / 2, yBase + tumH / 2, tumFrontActualZ, mainWallMat, 'mainWall', 'roof');
              addBox(houseGroup, rightPierW, tumH, wallT, tumLeftX + tumW - rightPierW / 2, yBase + tumH / 2, tumFrontActualZ, mainWallMat, 'mainWall', 'roof');
              const doorCx = tumLeftX + leftPierW + doorW / 2;
              if (tumH > 2.2) {
                const lintelH = tumH - 2.18;
                addBox(houseGroup, doorW, lintelH, wallT, doorCx, yBase + 2.18 + lintelH / 2, tumFrontActualZ, mainWallMat, 'mainWall', 'roof');
              }
              if (isCornerL || isStairOnly) {
                addBox(houseGroup, wallT, tumH, tumD, tumLeftX + wallT / 2, yBase + tumH / 2, tumCenterZ, mainWallMat, 'mainWall', 'roof');
              }
              if (isCenterSplit) {
                addBox(houseGroup, tumW, tumH, wallT, tumCenterX, yBase + tumH / 2, tumBackZ, mainWallMat, 'mainWall', 'roof');
              }
              addBox(houseGroup, doorW - 0.08, Math.min(tumH - 0.1, 2.15), 0.06, doorCx, yBase + Math.min(tumH - 0.1, 2.15) / 2 + 0.05, tumFrontActualZ, glassMat, undefined, 'roof');
              addBox(houseGroup, doorW, 0.06, 0.12, doorCx, yBase + Math.min(tumH - 0.05, 2.18), tumFrontActualZ, frameMat, undefined, 'roof');
            }
          } else {
            // Open rooftop (no overhead roof!): compact 1.1m safety glass surround around stairwell hatch only
            const prefStyle0 = interiorCfg.balconyRailingStyle || 'glass';
            const mappedRail0: WallRailingMaterial = prefStyle0 === 'iron' ? 'iron-black' : prefStyle0 === 'wood' ? 'wood-slat' : 'glass';
            renderWallRailing(`ext-f${f + 1}-stairbox-f`, 'x', tumCenterX, tumFrontActualZ, tumW, yBase + 0.12, 1.05, mappedRail0);
            renderWallRailing(`ext-f${f + 1}-stairbox-l`, 'z', tumLeftX, tumCenterZ, tumD, yBase + 0.12, 1.05, mappedRail0);
          }

          // Tum Roof Style: Japanese 4-slope pitched roof vs Modern Flat Overhang Canopy (covers exact `tumClosedRects` so open Sân vườn bên stays open to the sky!)
          if (!isCutawayTop && tumRoofKind !== 'none') {
            if (tumRoofKind === 'japanese') {
              const jRoofH = Math.min(1.65, Math.max(1.05, tumW * 0.22));
              const ov = 0.55;
              const radius = Math.max(tumW + ov * 2, tumD + ov * 2) * 0.72;
              const coneGeo = new THREE.ConeGeometry(radius, jRoofH, 4);
              coneGeo.rotateY(Math.PI / 4);
              const sx = (tumW + ov * 2) / (radius * Math.SQRT2);
              const sz = (tumD + ov * 2) / (radius * Math.SQRT2);
              coneGeo.scale(sx, 1, sz);
              const jMesh = new THREE.Mesh(coneGeo, roofMat);
              jMesh.position.set(tumCenterX, yBase + fH + jRoofH / 2 + 0.06, tumCenterZ);
              jMesh.castShadow = true;
              jMesh.receiveShadow = true;
              jMesh.userData.paintZone = 'roof';
              jMesh.userData.interiorObject = 'roof';
              houseGroup.add(jMesh);
              addBox(houseGroup, tumW + ov * 2, 0.14, tumD + ov * 2, tumCenterX, yBase + fH + 0.05, tumCenterZ, woodMat, 'trim', 'roof');
              tumSolarAnchor = {
                cx: tumCenterX,
                cz: tumCenterZ + tumD * 0.22,
                w: tumW,
                d: Math.max(1.2, tumD * 0.48),
                topY: yBase + fH + jRoofH * 0.54 + 0.12,
                isPitched: true,
                slopeAngle: Math.atan2(jRoofH, (tumD + ov * 2) / 2),
              };
            } else {
              let bestRectArea = -1;
              tumClosedRects.forEach((cr) => {
                const rw = cr.maxX - cr.minX + 0.4;
                const rd = cr.maxZ - cr.minZ + 0.45;
                const rcx = (cr.minX + cr.maxX) / 2;
                const rcz = (cr.minZ + cr.maxZ) / 2 + 0.08;
                addBox(houseGroup, rw, 0.22, rd, rcx, yBase + fH + 0.11, rcz, roofMat, 'roof', 'roof');
                const area = rw * rd;
                if (area > bestRectArea) {
                  bestRectArea = area;
                  tumSolarAnchor = {
                    cx: rcx,
                    cz: rcz,
                    w: Math.max(1.4, cr.maxX - cr.minX),
                    d: Math.max(1.4, cr.maxZ - cr.minZ),
                    topY: yBase + fH + 0.22,
                    isPitched: false,
                    slopeAngle: 0.22,
                  };
                }
              });
              if (hasWaterTank) {
                const inoxMat = new THREE.MeshStandardMaterial({ color: '#CBD5E1', roughness: 0.22, metalness: 0.88 });
                const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 1.35, 16), inoxMat);
                tank.rotation.z = Math.PI / 2;
                tank.position.set(tumLeftX + tumW - 1.0, yBase + fH + 0.72, tumBackZ + 1.0);
                tank.castShadow = true;
                tank.userData.interiorObject = 'roof';
                houseGroup.add(tank);
                addBox(houseGroup, 1.15, 0.26, 0.55, tumLeftX + tumW - 1.0, yBase + fH + 0.35, tumBackZ + 1.0, frameMat, undefined, 'roof');
              }
            }
          }

          // Pergola Wood/Steel Sunshade Beams over Front Terrace when hasPergola === true
          const terraceD = Math.max(1.8, fFrontZ - tumFrontActualZ);
          const terraceCz = tumFrontActualZ + terraceD / 2;
          const isWoodenStiltTum = activeTumStyle === 'wooden-stilt-tum' || activeTumStyle === 'wooden-tea-pavilion';
          if (isWoodenStiltTum && terraceD >= 1.9) {
            // Traditional Vietnamese Wooden Stilt Pavilion (Nhà sàn bằng gỗ) on Top Terrace
            const pavW = Math.min(fW - 0.8, 4.4);
            const pavD = Math.min(terraceD - 0.65, 3.6);
            const pavCx = fCx;
            const pavCz = terraceCz;
            const limMat = new THREE.MeshStandardMaterial({ color: '#6B3E20', roughness: 0.62, metalness: 0.04 });
            const plankMat = new THREE.MeshStandardMaterial({ color: '#9C663B', roughness: 0.68 });
            const tileMat = new THREE.MeshStandardMaterial({ color: '#8B3A2B', roughness: 0.58 });
            const deckH = 0.44;
            // Stilt support legs + raised timber deck
            [-pavW / 2 + 0.25, pavW / 2 - 0.25].forEach((px) => {
              [-pavD / 2 + 0.25, pavD / 2 - 0.25].forEach((pz) => {
                const post = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.095, deckH + 2.35, 14), limMat);
                post.position.set(pavCx + px, yBase + 0.1 + (deckH + 2.35) / 2, pavCz + pz);
                post.castShadow = true;
                houseGroup.add(post);
              });
            });
            // Raised timber platform + front wooden steps
            addBox(houseGroup, pavW, 0.12, pavD, pavCx, yBase + 0.1 + deckH, pavCz, plankMat);
            addBox(houseGroup, 1.0, 0.16, 0.28, pavCx, yBase + 0.18, pavCz + pavD / 2 + 0.14, limMat);
            addBox(houseGroup, 1.0, 0.16, 0.28, pavCx, yBase + 0.34, pavCz + pavD / 2 - 0.02, limMat);
            // Carved wooden railing along left, right & rear edges of stilt deck
            addBox(houseGroup, 0.06, 0.07, pavD - 0.2, pavCx - pavW / 2 + 0.12, yBase + 0.1 + deckH + 0.72, pavCz, limMat);
            addBox(houseGroup, 0.06, 0.07, pavD - 0.2, pavCx + pavW / 2 - 0.12, yBase + 0.1 + deckH + 0.72, pavCz, limMat);
            addBox(houseGroup, pavW - 0.2, 0.07, 0.06, pavCx, yBase + 0.1 + deckH + 0.72, pavCz - pavD / 2 + 0.12, limMat);
            // Low wooden tea table (sập gỗ) + cushions
            addBox(houseGroup, Math.min(1.4, pavW * 0.4), 0.32, Math.min(0.95, pavD * 0.34), pavCx, yBase + 0.1 + deckH + 0.22, pavCz, limMat);
            // Traditional pitched roof canopy over stilt pavilion (hidden in cutaway top so interior is clearly visible)
            if (!isCutawayTop) {
              const roofEaveY = yBase + 0.1 + deckH + 2.35;
              const roofGeo = new THREE.ConeGeometry(Math.hypot(pavW + 0.7, pavD + 0.7) * 0.52, 0.92, 4);
              const roofMesh = new THREE.Mesh(roofGeo, tileMat);
              roofMesh.rotation.y = Math.PI / 4;
              roofMesh.scale.set((pavW + 0.7) / Math.max(pavW + 0.7, pavD + 0.7), 1, (pavD + 0.7) / Math.max(pavW + 0.7, pavD + 0.7));
              roofMesh.position.set(pavCx, roofEaveY + 0.46, pavCz);
              roofMesh.castShadow = true;
              houseGroup.add(roofMesh);
            }
          } else if (!isCutawayTop && hasPergola) {
            const pergD = Math.min(terraceD - 0.3, 3.2);
            const pergStartZ = tumFrontActualZ + 0.25;
            const pergEndZ = pergStartZ + pergD;
            addBox(houseGroup, 0.12, fH, 0.12, fLeftX + 0.24, yBase + fH / 2, pergEndZ, frameMat, undefined, 'roof');
            addBox(houseGroup, 0.12, fH, 0.12, fRightX - 0.24, yBase + fH / 2, pergEndZ, frameMat, undefined, 'roof');
            addBox(houseGroup, fW - 0.36, 0.14, 0.14, fCx, yBase + fH - 0.08, pergEndZ, frameMat, undefined, 'roof');
            const beamCount = Math.max(4, Math.min(8, Math.floor(pergD / 0.42)));
            for (let b = 0; b < beamCount; b++) {
              const bz = pergStartZ + ((b + 0.5) * pergD) / beamCount;
              addBox(houseGroup, fW - 0.4, 0.1, 0.08, fCx, yBase + fH - 0.06, bz, woodMat, undefined, 'roof');
            }
          }

          // Front open terrace: outdoor anti-slip tile pad + built-in green planter boxes along front rail + stainless drying rack!
          const outdoorTileMat = new THREE.MeshStandardMaterial({ color: '#C7C2B8', roughness: 0.88 });
          const legacyTerracePad = addBox(houseGroup, fW - 0.36, 0.04, terraceD - 0.24, fCx, yBase + 0.11, terraceCz, outdoorTileMat, undefined, undefined);
          legacyTerracePad.userData.walkableFloor = true;
          // Rooftop floor drain grate (Phễu thoát nước sàn sân thượng)
          const lDrainSteel = new THREE.MeshStandardMaterial({ color: '#94A3B8', roughness: 0.25, metalness: 0.85 });
          const lDrainSlot = new THREE.MeshStandardMaterial({ color: '#1E293B', roughness: 0.8 });
          const lDrainX = fRightX - 0.55;
          const lDrainZ = terraceCz + terraceD / 2 - 0.48;
          addBox(houseGroup, 0.2, 0.012, 0.2, lDrainX, yBase + 0.136, lDrainZ, lDrainSteel);
          for (let ds = -0.06; ds <= 0.061; ds += 0.04) {
            addBox(houseGroup, 0.14, 0.015, 0.014, lDrainX, yBase + 0.137, lDrainZ + ds, lDrainSlot);
          }
          if (cameraViewMode === 'cutaway' && isCutawayTop) {
            const drainLbl = createRoomLabelSprite('Thoát nước sàn', 'Phễu thu D90', 0.42);
            drainLbl.position.set(lDrainX - 0.2, yBase + 0.58, lDrainZ);
            houseGroup.add(drainLbl);
          }
          // Lush planter boxes along the front terrace railing
          const planterMat = new THREE.MeshStandardMaterial({ color: '#E7E5E4', roughness: 0.85 });
          const foliageMat = new THREE.MeshStandardMaterial({ color: '#3F7D44', roughness: 0.85 });
          const planterW = Math.min(2.2, fW * 0.36);
          addBox(houseGroup, planterW, 0.36, 0.42, fLeftX + planterW / 2 + 0.32, yBase + 0.28, fFrontZ - 0.42, planterMat);
          addBox(houseGroup, planterW - 0.14, 0.42, 0.32, fLeftX + planterW / 2 + 0.32, yBase + 0.62, fFrontZ - 0.42, foliageMat);
          if (fW >= 5.2) {
            addBox(houseGroup, planterW * 0.8, 0.36, 0.42, fRightX - planterW * 0.4 - 0.32, yBase + 0.28, fFrontZ - 0.42, planterMat);
            addBox(houseGroup, planterW * 0.8 - 0.14, 0.42, 0.32, fRightX - planterW * 0.4 - 0.32, yBase + 0.62, fFrontZ - 0.42, foliageMat);
          }
          // Stainless steel laundry drying rack (placed on rear terrace for center-split, else side of terrace)
          const inoxRackMat = new THREE.MeshStandardMaterial({ color: '#E2E8F0', roughness: 0.2, metalness: 0.9 });
          const rackX = fRightX - Math.min(1.6, fW * 0.26);
          const rackZ = isCenterSplit
            ? fBackZ + Math.max(0.8, (tumBackZ - fBackZ) * 0.5)
            : tumFrontActualZ + Math.min(1.4, terraceD * 0.35);
          const rackLen = Math.min(1.8, fW * 0.3);
          addBox(houseGroup, 0.035, 1.4, 0.035, rackX - rackLen / 2, yBase + 0.8, rackZ, inoxRackMat);
          addBox(houseGroup, 0.035, 1.4, 0.035, rackX + rackLen / 2, yBase + 0.8, rackZ, inoxRackMat);
          addBox(houseGroup, rackLen + 0.08, 0.03, 0.03, rackX, yBase + 1.48, rackZ, inoxRackMat);
          // Front open terrace safety railing (1.1m)
          const prefStyle = interiorCfg.balconyRailingStyle || 'glass';
          const mappedRail: WallRailingMaterial =
            prefStyle === 'iron' ? 'iron-black' : prefStyle === 'wood' ? 'wood-slat' : 'glass';
          addBox(houseGroup, fW, 0.18, wallT, fCx, yBase + 0.09, fFrontZ - wallT / 2, trimMat, 'trim', 'roof');
          renderWallRailing(`ext-f${f + 1}-front-tum`, 'x', fCx, fFrontZ - wallT / 2, fW, yBase + 0.18, 1.06, mappedRail);
        }

        // Golden 3D Cutaway Wall Stretch/Shrink Handles on the 4 Outer Walls (drag directly to grow/shrink floor & rooms!)
        const activeFloorOv = getFloorOverride(config, f + 1);
        const wallHandleMat = new THREE.MeshStandardMaterial({
          color: '#F59E0B',
          emissive: '#D97706',
          emissiveIntensity: 0.45,
          roughness: 0.3,
        });
        if (isCutawayTop && onUpdateFloorOverrideRef.current) {
          const hY = yBase + wallDisplayH + 0.08;
          const addOuterHandle = (
            w: number,
            d: number,
            hx: number,
            hz: number,
            side: 'frontDelta' | 'backDelta' | 'leftDelta' | 'rightDelta',
            axis: 'x' | 'z',
            sign: number
          ) => {
            const hm = addBox(houseGroup, w, 0.14, d, hx, hY, hz, wallHandleMat);
            hm.userData.wallHandle = {
              kind: 'outer',
              floor: f + 1,
              side,
              axis,
              sign,
              startVal: activeFloorOv[side],
              planeY: hY,
            };
          };
          addOuterHandle(0.24, Math.min(2.2, fD * 0.25), fLeftX + wallT / 2, fCz, 'leftDelta', 'x', -1);
          addOuterHandle(0.24, Math.min(2.2, fD * 0.25), fRightX - wallT / 2, fCz, 'rightDelta', 'x', 1);
          addOuterHandle(Math.min(2.4, fW * 0.28), 0.24, fCx, fBackZ + wallT / 2, 'backDelta', 'z', -1);
          addOuterHandle(Math.min(2.4, fW * 0.28), 0.24, fCx, fFrontZ - wallT / 2, 'frontDelta', 'z', 1);
        }

        // Helper to render an interactive 3D Window (Draggable along wall, Removable, Casement/Sliding/Awning, Open/Closed!)
        const removedWindowSet = new Set(interiorCfg.removedWindows || []);
        const winOffsets = interiorCfg.windowOffsets || {};
        const addInteractiveWindow = (
          windowId: string,
          wx: number,
          wy: number,
          wz: number,
          wWidth: number,
          wHeight: number,
          rotY: number, // 0 = front (+Z outward), Math.PI = back (-Z outward), -Math.PI/2 = left (-X outward), Math.PI/2 = right (+X outward)
          axisMin?: number,
          axisMax?: number
        ) => {
          if (removedWindowSet.has(windowId)) return;

          const axis: 'x' | 'z' = Math.abs(Math.sin(rotY)) > 0.5 ? 'z' : 'x';
          const shift = winOffsets[windowId] || 0;
          let finalX = wx;
          let finalZ = wz;
          if (axis === 'z') {
            finalZ = wz + shift;
            if (axisMin != null && axisMax != null) finalZ = Math.max(axisMin, Math.min(axisMax, finalZ));
          } else {
            finalX = wx + shift;
            if (axisMin != null && axisMax != null) finalX = Math.max(axisMin, Math.min(axisMax, finalX));
          }

          const winGroup = new THREE.Group();
          winGroup.position.set(finalX, wy, finalZ);
          winGroup.rotation.y = rotY;
          winGroup.userData.draggableWindowId = windowId;
          winGroup.userData.windowAxis = axis;
          winGroup.userData.windowMin = axisMin;
          winGroup.userData.windowMax = axisMax;
          winGroup.userData.floorY = wy;

          const addWinBox = (parent: THREE.Object3D, w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material) => {
            const m = addBox(parent, w, h, d, x, y, z, mat, undefined, 'window');
            m.userData.windowId = windowId;
            return m;
          };

          const frameT = 0.048;
          const depth = wallT + 0.075;
          const outerFaceZ = wallT / 2 + 0.025;
          const innerFaceZ = -(wallT / 2 + 0.028);

          const wCustom = interiorCfg.windowCustoms?.[windowId];
          const winFrameMatLocal = wCustom?.frameColor
            ? new THREE.MeshStandardMaterial({ color: wCustom.frameColor, roughness: 0.42, metalness: 0.52 })
            : windowFrameMat;
          const winTintLocal = wCustom?.glassTint || interiorCfg.windowGlassTint;
          const winGlassMatLocal = wCustom?.glassTint
            ? new THREE.MeshStandardMaterial({
                color:
                  config.lighting === 'night' && cameraViewMode === 'exterior'
                    ? '#FFE1A8'
                    : winTintLocal === 'smoke-grey'
                    ? '#2D3744'
                    : winTintLocal === 'warm-bronze'
                    ? '#A66F3E'
                    : '#5BB2E6',
                emissive:
                  config.lighting === 'night' && cameraViewMode === 'exterior'
                    ? '#FFAE42'
                    : winTintLocal === 'smoke-grey'
                    ? '#2D3744'
                    : winTintLocal === 'warm-bronze'
                    ? '#A66F3E'
                    : '#5BB2E6',
                emissiveIntensity: config.lighting === 'night' && cameraViewMode === 'exterior' ? 0.65 : 0.16,
                transparent: true,
                opacity: cameraViewMode === 'exterior' ? 0.82 : 0.55,
                roughness: 0.08,
                metalness: 0.42,
              })
            : windowGlassMat;

          // Outer 4 frame bars protruding cleanly past both exterior & interior wall faces
          addWinBox(winGroup, wWidth + 0.1, frameT, depth, 0, wHeight / 2, 0, winFrameMatLocal);
          addWinBox(winGroup, wWidth + 0.1, frameT, depth, 0, -wHeight / 2, 0, winFrameMatLocal);
          addWinBox(winGroup, frameT, wHeight, depth, -wWidth / 2, 0, 0, winFrameMatLocal);
          addWinBox(winGroup, frameT, wHeight, depth, wWidth / 2, 0, 0, winFrameMatLocal);
          // Exterior windowsill
          const sill = addBox(winGroup, wWidth + 0.22, 0.07, depth + 0.1, 0, -wHeight / 2 - 0.05, 0.04, trimMat, 'trim', 'window');
          sill.userData.windowId = windowId;

          const isOpen = wCustom?.open ?? Boolean(interiorCfg.windowOpen);
          const mech = wCustom?.mechanism || interiorCfg.windowMechanism || 'casement';

          // Sky-lit window aperture on the interior face (bright sky & sunlight floods in when window is OPEN!)
          const skyBgHex =
            config.lighting === 'night'
              ? '#1E293B'
              : config.lighting === 'sunset'
              ? '#FFD59E'
              : '#D6F0FF';
          const innerApertureMat = new THREE.MeshStandardMaterial({
            color: isOpen ? skyBgHex : '#334155',
            emissive: isOpen ? skyBgHex : '#1E293B',
            emissiveIntensity: isOpen ? (config.lighting === 'night' ? 0.35 : 0.85) : 0.12,
            roughness: 0.4,
          });
          addWinBox(winGroup, wWidth - 0.08, wHeight - 0.08, 0.012, 0, 0, innerFaceZ + 0.01, innerApertureMat);
          // Subtle dark reveal behind exterior sashes so opening the window shows real depth from outside!
          const revealMat = new THREE.MeshStandardMaterial({ color: '#1F242B', roughness: 0.85 });
          addWinBox(winGroup, wWidth - 0.08, wHeight - 0.08, 0.01, 0, 0, outerFaceZ - 0.02, revealMat);

          // Render animated sashes on BOTH exterior face AND interior face so opening/closing is 100% visible from inside the room!
          const buildSashesOnFace = (faceZ: number, faceDir: 1 | -1) => {
            if (mech === 'awning') {
              const pivot = new THREE.Group();
              pivot.position.set(0, wHeight / 2 - 0.03, faceZ + faceDir * 0.015);
              if (isOpen) pivot.rotation.x = -faceDir * 0.62;
              addWinBox(pivot, wWidth - 0.08, wHeight - 0.08, 0.025, 0, -(wHeight - 0.08) / 2, 0, winGlassMatLocal);
              addWinBox(pivot, wWidth - 0.06, 0.04, 0.045, 0, -(wHeight - 0.08), 0, winFrameMatLocal);
              winGroup.add(pivot);
            } else {
              const sashW = wWidth / 2 - 0.04;
              ([-1, 1] as const).forEach((side) => {
                const pivot = new THREE.Group();
                const hingeX = side * (wWidth / 2 - 0.03);
                const slideShift = mech === 'sliding' && isOpen && side === 1 ? -sashW * 0.88 : 0;
                const zLayer = faceZ + faceDir * (mech === 'sliding' && side === 1 ? 0.04 : 0.015);

                pivot.position.set(hingeX + slideShift, 0, zLayer);
                if (mech === 'casement' && isOpen) {
                  pivot.rotation.y = faceDir * side * 1.15; // swings cleanly outward on exterior & visibly inward on interior!
                }

                const localX = -side * (sashW / 2);
                addWinBox(pivot, sashW, wHeight - 0.08, 0.025, localX, 0, 0, winGlassMatLocal);
                addWinBox(pivot, 0.04, wHeight - 0.06, 0.045, localX - side * (sashW / 2 - 0.02), 0, 0, winFrameMatLocal);
                addWinBox(pivot, sashW, 0.04, 0.045, localX, wHeight / 2 - 0.05, 0, winFrameMatLocal);
                addWinBox(pivot, sashW, 0.04, 0.045, localX, -wHeight / 2 + 0.05, 0, winFrameMatLocal);
                winGroup.add(pivot);
              });
            }
          };

          // Render sashes cleanly on the visible face(s):
          // - 'inside': interior face only (2 sashes)
          // - 'exterior': exterior face only (2 sashes)
          // - 'cutaway': BOTH faces (camera orbits above seeing both inner room walls and outer facade!)
          if (cameraViewMode === 'inside') {
            buildSashesOnFace(innerFaceZ, -1);
          } else if (cameraViewMode === 'cutaway') {
            buildSashesOnFace(outerFaceZ, 1);
            buildSashesOnFace(innerFaceZ, -1);
          } else {
            buildSashesOnFace(outerFaceZ, 1);
          }

          houseGroup.add(winGroup);
        };

        // REAL INTERACTIVE 3D SIDE & BACK WINDOWS (room-aware: centered strictly inside real closed wall spans — respects sideWindowCount === 0 & NEVER places windows on open Tum terraces!)
        const curFloorLayoutForWin = buildingLayouts[f];
        const floorRoomsForWin = curFloorLayoutForWin?.rooms || [];
        const isOpenAirRoomForWin = (r: RoomRect) =>
          r.type === 'balcony' ||
          r.type === 'skylight' ||
          /sân thượng|sân phơi|ban công|lô gia|logia|không gian mở|mặt thoáng/i.test(r.label);
        const sideWinCount = Math.max(0, Math.min(4, Math.round(config.sideWindowCount ?? 1)));
        const winScale = config.windowStyle === 'large' ? 1.25 : config.windowStyle === 'minimal' ? 0.8 : 1.0;
        const sideWinH = Math.min(wallDisplayH - 0.7, 1.55 * winScale);
        const winCenterY = yBase + Math.min(wallDisplayH * 0.54, 1.75);

        // Closed side spans per wall (on Tum top floor, strictly restricted to real closed Tum enclosure edges; empty on 100% open rooftop!)
        const getClosedSideSpans = (side: 'left' | 'right'): Array<[number, number]> => {
          if (!isTumTopFloor) return [[fBackZ, fFrontZ]];
          const spans: Array<[number, number]> = [];
          for (const r of tumClosedRects) {
            if (side === 'left' && r.minX <= fLeftX + 0.35) spans.push([r.minZ, r.maxZ]);
            if (side === 'right' && r.maxX >= fRightX - 0.35) spans.push([r.minZ, r.maxZ]);
          }
          return spans;
        };

        if (!hasPolygonShell && !isFullyOpenRooftop && sideWinCount > 0 && sideWinH > 0.5) {
          (['left', 'right'] as const).forEach((side) => {
            const closedSpans = getClosedSideSpans(side);
            if (closedSpans.length === 0) return;

            const sideRooms = floorRoomsForWin
              .filter(
                (r) =>
                  !isOpenAirRoomForWin(r) &&
                  (side === 'left'
                    ? Math.abs((r.cx - r.width / 2) - (fLeftX + wallT)) < 0.45
                    : Math.abs((r.cx + r.width / 2) - (fRightX - wallT)) < 0.45) &&
                  r.depth >= 1.4
              )
              .sort((a, b) => b.cz - a.cz);

            let placedCount = 0;
            for (const [spanMinZ, spanMaxZ] of closedSpans) {
              const spanDepth = spanMaxZ - spanMinZ;
              if (spanDepth < 1.35) continue;
              const maxSideWinD = Math.min(1.8 * winScale, (spanDepth - 0.9) / Math.max(1, isTumTopFloor ? 1 : sideWinCount) - 0.25);
              if (maxSideWinD < 0.48) continue;

              const matchingRooms = sideRooms.filter((rm) => {
                const ovStart = Math.max(spanMinZ + wallT, rm.cz - rm.depth / 2);
                const ovEnd = Math.min(spanMaxZ - wallT, rm.cz + rm.depth / 2);
                return ovEnd - ovStart >= 1.0;
              });

              if (matchingRooms.length > 0) {
                for (const rm of matchingRooms) {
                  if (placedCount >= sideWinCount) break;
                  const segStartZ = Math.max(spanMinZ + wallT, rm.cz - rm.depth / 2);
                  const segEndZ = Math.min(spanMaxZ - wallT, rm.cz + rm.depth / 2);
                  const closedSpanD = segEndZ - segStartZ;
                  if (closedSpanD < 0.95) continue;
                  const isSmallUtility = rm.type === 'bathroom' || rm.type === 'laundry' || rm.type === 'storage';
                  const wLen = Math.min(isSmallUtility ? 0.8 : maxSideWinD, Math.max(0.55, closedSpanD - 0.5));
                  const wH = isSmallUtility ? Math.min(0.75, sideWinH) : sideWinH;
                  const wCz = (segStartZ + segEndZ) / 2;
                  const zMin = segStartZ + wLen / 2 + 0.18;
                  const zMax = segEndZ - wLen / 2 - 0.18;
                  addInteractiveWindow(
                    `win-f${f + 1}-${side}-${placedCount}`,
                    side === 'left' ? fLeftX + wallT / 2 : fRightX - wallT / 2,
                    winCenterY,
                    wCz,
                    wLen,
                    wH,
                    side === 'left' ? -Math.PI / 2 : Math.PI / 2,
                    Math.min(zMin, wCz),
                    Math.max(zMax, wCz)
                  );
                  placedCount++;
                }
              } else if (isTumTopFloor) {
                // Closed Tum enclosure wall without an explicit matching room rect: place at most 1 compact window centered STRICTLY inside the closed Tum wall!
                const wLen = Math.min(1.1 * winScale, Math.max(0.55, spanDepth - 0.9));
                const wH = Math.min(0.95, sideWinH);
                const wCz = (spanMinZ + spanMaxZ) / 2;
                const zMin = spanMinZ + wallT + wLen / 2 + 0.18;
                const zMax = spanMaxZ - wallT - wLen / 2 - 0.18;
                if (zMax >= zMin - 0.05) {
                  addInteractiveWindow(
                    `win-f${f + 1}-${side}-${placedCount}`,
                    side === 'left' ? fLeftX + wallT / 2 : fRightX - wallT / 2,
                    winCenterY,
                    wCz,
                    wLen,
                    wH,
                    side === 'left' ? -Math.PI / 2 : Math.PI / 2,
                    Math.min(zMin, wCz),
                    Math.max(zMax, wCz)
                  );
                  placedCount++;
                }
              } else {
                const usableD = spanDepth - 1.4;
                const stepZ = usableD / sideWinCount;
                const zMin = spanMinZ + maxSideWinD / 2 + 0.35;
                const zMax = spanMaxZ - maxSideWinD / 2 - 0.35;
                for (let wi = 0; wi < sideWinCount; wi++) {
                  const wz = spanMinZ + 0.7 + stepZ * (wi + 0.5);
                  addInteractiveWindow(
                    `win-f${f + 1}-${side}-${wi}`,
                    side === 'left' ? fLeftX + wallT / 2 : fRightX - wallT / 2,
                    winCenterY,
                    wz,
                    maxSideWinD,
                    sideWinH,
                    side === 'left' ? -Math.PI / 2 : Math.PI / 2,
                    zMin,
                    zMax
                  );
                }
              }
            }
          });
        }

        // Back wall windows (-Z outward, centered strictly inside each closed rear wall!)
        const closedBackRects = isTumTopFloor ? tumClosedRects.filter((r) => r.minZ <= fBackZ + 0.35) : [{ minX: fLeftX, maxX: fRightX, minZ: fBackZ, maxZ: fFrontZ }];
        if (!hasPolygonShell && !isFullyOpenRooftop && sideWinH > 0.5 && closedBackRects.length > 0) {
          const backRooms = floorRoomsForWin
            .filter(
              (r) =>
                !isOpenAirRoomForWin(r) &&
                Math.abs((r.cz - r.depth / 2) - (fBackZ + wallT)) < 0.45 &&
                r.width >= 1.2 &&
                closedBackRects.some((br) => r.cx >= br.minX + 0.35 && r.cx <= br.maxX - 0.35)
            )
            .sort((a, b) => a.cx - b.cx);

          if (backRooms.length > 0) {
            backRooms.forEach((rm, bwi) => {
              // Skip placing a flat exterior window on upper-floor open rear balconies / laundry terraces (they have glass railings!)
              if (f > 0 && (rm.type === 'balcony' || rm.type === 'laundry')) return;
              const isSmallUtility = rm.type === 'bathroom' || rm.type === 'laundry' || rm.type === 'storage';
              const backWinW = Math.min(isSmallUtility ? 0.75 : 1.6 * winScale, Math.max(0.5, rm.width - 0.65));
              const backWinH = isSmallUtility ? Math.min(0.75, sideWinH) : sideWinH;
              const xMin = rm.cx - rm.width / 2 + backWinW / 2 + 0.22;
              const xMax = rm.cx + rm.width / 2 - backWinW / 2 - 0.22;
              addInteractiveWindow(
                `win-f${f + 1}-back-${bwi}`,
                rm.cx,
                winCenterY,
                fBackZ + wallT / 2,
                backWinW,
                backWinH,
                Math.PI,
                Math.min(xMin, rm.cx),
                Math.max(xMax, rm.cx)
              );
            });
          } else if (!isTumTopFloor && rearOpenBalconyRooms.length === 0) {
            const backWinCount = fW >= 6 ? 2 : 1;
            const backWinW = Math.min(1.6 * winScale, fW * 0.34);
            const xMin = fLeftX + backWinW / 2 + 0.35;
            const xMax = fRightX - backWinW / 2 - 0.35;
            for (let bwi = 0; bwi < backWinCount; bwi++) {
              const bx = backWinCount === 1 ? fCx : bwi === 0 ? fCx - fW * 0.24 : fCx + fW * 0.24;
              addInteractiveWindow(`win-f${f + 1}-back-${bwi}`, bx, winCenterY, fBackZ + wallT / 2, backWinW, sideWinH, Math.PI, xMin, xMax);
            }
          }
        }

        // Pre-compute Ground Floor Main Door dimensions & movable horizontal position (mainDoorOffsetX)
        // For V2.2 irregular polygon shell, align front facade wall EXACTLY to the polygon's front cut edge (zero overhang!)
        let frontLeftX = fLeftX;
        let frontRightX = fRightX;
        let frontEdgeZ = fFrontZ;
        if (v2ShellPolyM && v2ShellPolyM.length >= 3) {
          const v2MaxZ = Math.max(...v2ShellPolyM.map((p) => p.z));
          const frontPts = v2ShellPolyM.filter((p) => Math.abs(p.z - v2MaxZ) < 0.28);
          if (frontPts.length >= 2) {
            frontLeftX = Math.min(...frontPts.map((p) => p.x));
            frontRightX = Math.max(...frontPts.map((p) => p.x));
            frontEdgeZ = v2MaxZ;
          }
        }
        const frontW = Math.max(1.4, frontRightX - frontLeftX);
        const frontCx = (frontLeftX + frontRightX) / 2;

        const removedDoorSet = new Set(interiorCfg.removedDoors || []);
        const isMainDoorRemoved = removedDoorSet.has('main-door');
        const mainDoorW = Math.min(frontW * 0.72, Math.max(1.2, interiorCfg.doorWidth || 2.6));
        const mainDoorH = Math.min(fH - 0.32, Math.max(2.0, interiorCfg.doorHeight || 2.55));
        const maxDoorShift = Math.max(0, (frontW - mainDoorW) / 2 - 0.35);
        const mainDoorCenterX =
          f === 0
            ? frontCx + Math.max(-maxDoorShift, Math.min(maxDoorShift, interiorCfg.mainDoorOffsetX || 0))
            : frontCx;

        // Front wall: in cutaway mode, render at full cutaway height (`wallDisplayH`) with interactive door/windows & interior liner
        // by default so users can edit doors/windows, paint, or hang TV/artwork on the front wall; user can toggle low sill anytime!
        const frontWallH = isCutawayTop ? wallDisplayH : fH;
        const frontWallMid = yBase + frontWallH / 2;
        if (isCutawayTop && !showCutawayFrontWall) {
          addBox(houseGroup, frontW, 0.55, wallT, frontCx, yBase + 0.275, frontEdgeZ - wallT / 2, mainWallMat, 'mainWall');
        } else if (f === 0) {
          const effMainDoorH = Math.min(frontWallH - 0.12, mainDoorH);
          if (isMainDoorRemoved) {
            const fwMesh = addBox(
              houseGroup,
              frontW,
              frontWallH,
              wallT,
              frontCx,
              frontWallMid,
              frontEdgeZ - wallT / 2,
              mainWallMat,
              'mainWall',
              cameraViewMode !== 'exterior' ? 'interiorWall' : undefined
            );
            fwMesh.userData.wallId = `ext-f${f + 1}-front-0`;
          } else {
            // Dynamic Front Wall segments framing the movable Main Entrance Door opening!
            const doorLeftEdge = mainDoorCenterX - mainDoorW / 2;
            const doorRightEdge = mainDoorCenterX + mainDoorW / 2;
            const leftWallW = Math.max(0.25, doorLeftEdge - frontLeftX);
            const rightWallW = Math.max(0.25, frontRightX - doorRightEdge);
            const lwMesh = addBox(
              houseGroup,
              leftWallW,
              frontWallH,
              wallT,
              frontLeftX + leftWallW / 2,
              frontWallMid,
              frontEdgeZ - wallT / 2,
              mainWallMat,
              'mainWall',
              cameraViewMode !== 'exterior' ? 'interiorWall' : undefined
            );
            lwMesh.userData.wallId = `ext-f${f + 1}-front-L`;
            const rwMesh = addBox(
              houseGroup,
              rightWallW,
              frontWallH,
              wallT,
              frontRightX - rightWallW / 2,
              frontWallMid,
              frontEdgeZ - wallT / 2,
              mainWallMat,
              'mainWall',
              cameraViewMode !== 'exterior' ? 'interiorWall' : undefined
            );
            rwMesh.userData.wallId = `ext-f${f + 1}-front-R`;
            if (cameraViewMode !== 'exterior') {
              const linerH = Math.max(0.2, frontWallH - 0.14);
              const linerMid = yBase + 0.1 + linerH / 2;
              addBox(houseGroup, leftWallW, linerH, 0.015, frontLeftX + leftWallW / 2, linerMid, frontEdgeZ - wallT - 0.01, interiorWallMat, undefined, 'interiorWall');
              addBox(houseGroup, rightWallW, linerH, 0.015, frontRightX - rightWallW / 2, linerMid, frontEdgeZ - wallT - 0.01, interiorWallMat, undefined, 'interiorWall');
            }
            const headerH = frontWallH - effMainDoorH;
            if (headerH > 0.12) {
              addBox(houseGroup, mainDoorW + 0.08, headerH, wallT, mainDoorCenterX, yBase + effMainDoorH + headerH / 2, frontEdgeZ - wallT / 2, mainWallMat, 'mainWall');
            }
            // In cutaway mode with front wall shown, also render the interactive Main Entrance Door leaves!
            if (isCutawayTop) {
              const leafW = mainDoorW / 2 - 0.03;
              const dCx = mainDoorCenterX;
              const addCutDoorBox = (parent: THREE.Object3D, w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material) => {
                const m = addBox(parent, w, h, d, x, y, z, mat, undefined, 'door');
                m.userData.doorId = 'main-door';
                return m;
              };
              addCutDoorBox(houseGroup, 0.09, effMainDoorH + 0.06, 0.18, dCx - mainDoorW / 2 - 0.045, yBase + effMainDoorH / 2, frontEdgeZ - wallT / 2, frameMat);
              addCutDoorBox(houseGroup, 0.09, effMainDoorH + 0.06, 0.18, dCx + mainDoorW / 2 + 0.045, yBase + effMainDoorH / 2, frontEdgeZ - wallT / 2, frameMat);
              const mainDoorSt = getDoorState('main-door');
              ([-1, 1] as const).forEach((side) => {
                const pGrp = new THREE.Group();
                const hingeX = dCx + side * (mainDoorW / 2);
                const slideShift = mainDoorSt.mechanism === 'sliding' && mainDoorSt.open ? side * (leafW * 0.88) : 0;
                pGrp.position.set(hingeX + slideShift, yBase + effMainDoorH / 2, frontEdgeZ - wallT / 2);
                if (mainDoorSt.mechanism === 'swing' && mainDoorSt.open) {
                  pGrp.rotation.y = -side * 1.32;
                }
                addCutDoorBox(pGrp, leafW, effMainDoorH, 0.06, -side * (leafW / 2), 0, 0, mainDoorSt.panelMat);
                houseGroup.add(pGrp);
              });
            }
          }
        } else if (!isTumTopFloor) {
          if (isCutawayTop) {
            // Cutaway upper floor front wall: solid segmented wall + room-aligned interactive front windows!
            buildSegmentedExteriorWall('front', 'x', frontEdgeZ - wallT / 2, frontLeftX, frontRightX, xCuts);
            const frontRooms = floorRoomsForWin
              .filter((r) => Math.abs((r.cz + r.depth / 2) - (frontEdgeZ - wallT)) < 0.45 && r.width >= 1.4)
              .sort((a, b) => a.cx - b.cx);
            if (frontRooms.length > 0 && sideWinH > 0.5) {
              frontRooms.forEach((rm, fwi) => {
                const fwLen = Math.min(1.8 * winScale, Math.max(0.7, rm.width - 0.8));
                const xMin = rm.cx - rm.width / 2 + fwLen / 2 + 0.25;
                const xMax = rm.cx + rm.width / 2 - fwLen / 2 - 0.25;
                addInteractiveWindow(
                  `win-f${f + 1}-front-${fwi}`,
                  rm.cx,
                  winCenterY,
                  frontEdgeZ - wallT / 2,
                  fwLen,
                  sideWinH,
                  0,
                  Math.min(xMin, rm.cx),
                  Math.max(xMax, rm.cx)
                );
              });
            }
          } else {
            const sideWallW = frontW * 0.22;
            addBox(houseGroup, sideWallW, fH, wallT, frontLeftX + sideWallW / 2, yMid, frontEdgeZ - wallT / 2, mainWallMat, 'mainWall');
            addBox(houseGroup, sideWallW, fH, wallT, frontRightX - sideWallW / 2, yMid, frontEdgeZ - wallT / 2, mainWallMat, 'mainWall');
            addBox(houseGroup, frontW - sideWallW * 2, 0.72, wallT, frontCx, yBase + fH - 0.36, frontEdgeZ - wallT / 2, mainWallMat, 'mainWall');
            addBox(houseGroup, frontW - sideWallW * 2, 0.55, wallT, frontCx, yBase + 0.275, frontEdgeZ - wallT / 2, mainWallMat, 'mainWall');
          }
        }

        // Ceiling / floor slab trim + Bright Customizable Interior Ceiling (hidden on cutaway top floor, open Tum top floor, and polygonal V2 shells!)
        if (!isCutawayTop && !isTumTopFloor && !hasPolygonShell) {
          addBox(houseGroup, fW + 0.22, 0.22, fD + 0.22, fCx, yBase + fH - 0.04, fCz, trimMat, 'trim');

          // Interior Ceiling Liner (fixes dark trim slab showing inside rooms + clickable to customize ceiling!)
          const ceilW = Math.max(1, fW - wallT * 1.9);
          const ceilD = Math.max(1, fD - wallT * 1.9);
          const ceilY = yBase + fH - 0.16;
          addBox(houseGroup, ceilW, 0.04, ceilD, fCx, ceilY, fCz, ceilingMat, undefined, 'ceiling');

          const cStyle = interiorCfg.ceilingStyle || 'tray-led';
          if (cStyle === 'tray-led') {
            // Dropped perimeter gypsum tray + warm glowing LED cove strip around the ceiling!
            const borderW = Math.min(0.65, ceilW * 0.14);
            const dropH = 0.12;
            const dropY = ceilY - dropH / 2 - 0.01;
            addBox(houseGroup, ceilW, dropH, borderW, fCx, dropY, fCz + ceilD / 2 - borderW / 2, ceilingSoffitMat, undefined, 'ceiling');
            addBox(houseGroup, ceilW, dropH, borderW, fCx, dropY, fCz - ceilD / 2 + borderW / 2, ceilingSoffitMat, undefined, 'ceiling');
            addBox(houseGroup, borderW, dropH, ceilD - borderW * 2, fCx - ceilW / 2 + borderW / 2, dropY, fCz, ceilingSoffitMat, undefined, 'ceiling');
            addBox(houseGroup, borderW, dropH, ceilD - borderW * 2, fCx + ceilW / 2 - borderW / 2, dropY, fCz, ceilingSoffitMat, undefined, 'ceiling');

            // Glowing LED cove light strips tucked along the inner tray perimeter
            const innerW = Math.max(0.6, ceilW - borderW * 2);
            const innerD = Math.max(0.6, ceilD - borderW * 2);
            const ledY = ceilY - 0.045;
            addBox(houseGroup, innerW, 0.025, 0.035, fCx, ledY, fCz + innerD / 2, bulbEmissiveMat, undefined, 'ceiling');
            addBox(houseGroup, innerW, 0.025, 0.035, fCx, ledY, fCz - innerD / 2, bulbEmissiveMat, undefined, 'ceiling');
            addBox(houseGroup, 0.035, 0.025, innerD, fCx - innerW / 2, ledY, fCz, bulbEmissiveMat, undefined, 'ceiling');
            addBox(houseGroup, 0.035, 0.025, innerD, fCx + innerW / 2, ledY, fCz, bulbEmissiveMat, undefined, 'ceiling');
          } else if (cStyle === 'wood-slat') {
            // Warm architectural timber slats running cleanly across the ceiling
            const slatCount = Math.max(6, Math.min(18, Math.round(ceilW / 0.42)));
            const spacing = ceilW / slatCount;
            for (let s = 0; s < slatCount; s++) {
              const sx = fCx - ceilW / 2 + spacing * (s + 0.5);
              addBox(houseGroup, 0.08, 0.09, ceilD - 0.16, sx, ceilY - 0.06, fCz, lightWoodMat, undefined, 'ceiling');
            }
          } else if (cStyle === 'coffered') {
            // Classic Neoclassical coffered ceiling beam grid
            const beamCountX = Math.max(2, Math.round(ceilW / 2.6));
            const beamCountZ = Math.max(2, Math.round(ceilD / 2.6));
            for (let ix = 1; ix < beamCountX; ix++) {
              const bx = fCx - ceilW / 2 + (ceilW / beamCountX) * ix;
              addBox(houseGroup, 0.14, 0.13, ceilD, bx, ceilY - 0.075, fCz, ceilingSoffitMat, undefined, 'ceiling');
            }
            for (let iz = 1; iz < beamCountZ; iz++) {
              const bz = fCz - ceilD / 2 + (ceilD / beamCountZ) * iz;
              addBox(houseGroup, ceilW, 0.13, 0.14, fCx, ceilY - 0.075, bz, ceilingSoffitMat, undefined, 'ceiling');
            }
          } else if (cStyle === 'linear-magnetic') {
            // [PRO] Ultra-Modern Architectural Magnetic Track & Linear LED Channels
            const trackMat = new THREE.MeshStandardMaterial({ color: '#181C22', roughness: 0.32, metalness: 0.72 });
            const insetW = Math.max(0.9, ceilW - Math.min(1.1, ceilW * 0.24));
            const insetD = Math.max(1.2, ceilD - Math.min(1.4, ceilD * 0.22));
            const trY = ceilY - 0.026;
            const ledStripY = ceilY - 0.032;
            // Outer magnetic track rectangle (matte black channels)
            addBox(houseGroup, insetW, 0.028, 0.055, fCx, trY, fCz + insetD / 2, trackMat, undefined, 'ceiling');
            addBox(houseGroup, insetW, 0.028, 0.055, fCx, trY, fCz - insetD / 2, trackMat, undefined, 'ceiling');
            addBox(houseGroup, 0.055, 0.028, insetD, fCx - insetW / 2, trY, fCz, trackMat, undefined, 'ceiling');
            addBox(houseGroup, 0.055, 0.028, insetD, fCx + insetW / 2, trY, fCz, trackMat, undefined, 'ceiling');
            // Slim glowing linear LED diffusers tucked inside the magnetic tracks
            addBox(houseGroup, insetW - 0.1, 0.012, 0.022, fCx, ledStripY, fCz + insetD / 2, bulbEmissiveMat, undefined, 'ceiling');
            addBox(houseGroup, insetW - 0.1, 0.012, 0.022, fCx, ledStripY, fCz - insetD / 2, bulbEmissiveMat, undefined, 'ceiling');
            addBox(houseGroup, 0.022, 0.012, insetD - 0.1, fCx - insetW / 2, ledStripY, fCz, bulbEmissiveMat, undefined, 'ceiling');
            addBox(houseGroup, 0.022, 0.012, insetD - 0.1, fCx + insetW / 2, ledStripY, fCz, bulbEmissiveMat, undefined, 'ceiling');
            // Cross-beam linear accent channels + cylindrical magnetic spotlights
            const crossCount = Math.max(1, Math.min(3, Math.round(insetD / 3.8)));
            for (let k = 1; k <= crossCount; k++) {
              const czLine = fCz - insetD / 2 + (insetD / (crossCount + 1)) * k;
              addBox(houseGroup, insetW, 0.026, 0.048, fCx, trY, czLine, trackMat, undefined, 'ceiling');
              addBox(houseGroup, insetW * 0.72, 0.012, 0.02, fCx, ledStripY, czLine, bulbEmissiveMat, undefined, 'ceiling');
            }
            ([-insetW * 0.3, insetW * 0.3] as const).forEach((sx) => {
              ([-insetD / 2, insetD / 2] as const).forEach((sz) => {
                const spot = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.095, 14), trackMat);
                spot.position.set(fCx + sx, trY - 0.048, fCz + sz);
                spot.userData.interiorObject = 'ceiling';
                houseGroup.add(spot);
              });
            });
          } else if (cStyle === 'gold-trim-neoclassic') {
            // [PRO] Neoclassical Luxury Stepped Ceiling with Brushed-Gold Trim & Warm Cove LED
            const goldTrimMat = new THREE.MeshStandardMaterial({
              color: '#D4AF5A',
              roughness: 0.22,
              metalness: 0.88,
            });
            const borderW = Math.min(0.68, ceilW * 0.15);
            const dropH = 0.13;
            const dropY = ceilY - dropH / 2 - 0.01;
            // Perimeter stepped gypsum tray
            addBox(houseGroup, ceilW, dropH, borderW, fCx, dropY, fCz + ceilD / 2 - borderW / 2, ceilingSoffitMat, undefined, 'ceiling');
            addBox(houseGroup, ceilW, dropH, borderW, fCx, dropY, fCz - ceilD / 2 + borderW / 2, ceilingSoffitMat, undefined, 'ceiling');
            addBox(houseGroup, borderW, dropH, ceilD - borderW * 2, fCx - ceilW / 2 + borderW / 2, dropY, fCz, ceilingSoffitMat, undefined, 'ceiling');
            addBox(houseGroup, borderW, dropH, ceilD - borderW * 2, fCx + ceilW / 2 - borderW / 2, dropY, fCz, ceilingSoffitMat, undefined, 'ceiling');

            const innerW = Math.max(0.8, ceilW - borderW * 2);
            const innerD = Math.max(0.8, ceilD - borderW * 2);
            // Warm hidden LED cove strip
            const ledY = ceilY - 0.045;
            addBox(houseGroup, innerW, 0.024, 0.032, fCx, ledY, fCz + innerD / 2, bulbEmissiveMat, undefined, 'ceiling');
            addBox(houseGroup, innerW, 0.024, 0.032, fCx, ledY, fCz - innerD / 2, bulbEmissiveMat, undefined, 'ceiling');
            addBox(houseGroup, 0.032, 0.024, innerD, fCx - innerW / 2, ledY, fCz, bulbEmissiveMat, undefined, 'ceiling');
            addBox(houseGroup, 0.032, 0.024, innerD, fCx + innerW / 2, ledY, fCz, bulbEmissiveMat, undefined, 'ceiling');

            // Double brushed-gold trim frames (outer soffit edge + recessed inner molding)
            const goldOuterY = ceilY - dropH - 0.012;
            const g1W = innerW + 0.14;
            const g1D = innerD + 0.14;
            addBox(houseGroup, g1W, 0.024, 0.036, fCx, goldOuterY, fCz + g1D / 2, goldTrimMat, undefined, 'ceiling');
            addBox(houseGroup, g1W, 0.024, 0.036, fCx, goldOuterY, fCz - g1D / 2, goldTrimMat, undefined, 'ceiling');
            addBox(houseGroup, 0.036, 0.024, g1D, fCx - g1W / 2, goldOuterY, fCz, goldTrimMat, undefined, 'ceiling');
            addBox(houseGroup, 0.036, 0.024, g1D, fCx + g1W / 2, goldOuterY, fCz, goldTrimMat, undefined, 'ceiling');

            const g2W = Math.max(0.5, innerW * 0.72);
            const g2D = Math.max(0.5, innerD * 0.76);
            const goldInnerY = ceilY - 0.024;
            addBox(houseGroup, g2W, 0.018, 0.028, fCx, goldInnerY, fCz + g2D / 2, goldTrimMat, undefined, 'ceiling');
            addBox(houseGroup, g2W, 0.018, 0.028, fCx, goldInnerY, fCz - g2D / 2, goldTrimMat, undefined, 'ceiling');
            addBox(houseGroup, 0.028, 0.018, g2D, fCx - g2W / 2, goldInnerY, fCz, goldTrimMat, undefined, 'ceiling');
            addBox(houseGroup, 0.028, 0.018, g2D, fCx + g2W / 2, goldInnerY, fCz, goldTrimMat, undefined, 'ceiling');
            // Corner gold square medallions
            ([-1, 1] as const).forEach((sx) => {
              ([-1, 1] as const).forEach((sz) => {
                addBox(houseGroup, 0.12, 0.026, 0.12, fCx + sx * (g2W / 2), goldInnerY - 0.004, fCz + sz * (g2D / 2), goldTrimMat, undefined, 'ceiling');
              });
            });
          } else if (cStyle === 'starry-sky') {
            // [PRO] Luxury Fiber-Optic Starry Sky Ceiling with Indirect LED Cove Tray
            const borderW = Math.min(0.62, ceilW * 0.14);
            const dropH = 0.12;
            const dropY = ceilY - dropH / 2 - 0.01;
            const innerW = Math.max(0.8, ceilW - borderW * 2);
            const innerD = Math.max(0.8, ceilD - borderW * 2);
            // Perimeter soffit tray + warm LED cove
            addBox(houseGroup, ceilW, dropH, borderW, fCx, dropY, fCz + ceilD / 2 - borderW / 2, ceilingSoffitMat, undefined, 'ceiling');
            addBox(houseGroup, ceilW, dropH, borderW, fCx, dropY, fCz - ceilD / 2 + borderW / 2, ceilingSoffitMat, undefined, 'ceiling');
            addBox(houseGroup, borderW, dropH, ceilD - borderW * 2, fCx - ceilW / 2 + borderW / 2, dropY, fCz, ceilingSoffitMat, undefined, 'ceiling');
            addBox(houseGroup, borderW, dropH, ceilD - borderW * 2, fCx + ceilW / 2 - borderW / 2, dropY, fCz, ceilingSoffitMat, undefined, 'ceiling');

            const ledY = ceilY - 0.045;
            addBox(houseGroup, innerW, 0.024, 0.032, fCx, ledY, fCz + innerD / 2, bulbEmissiveMat, undefined, 'ceiling');
            addBox(houseGroup, innerW, 0.024, 0.032, fCx, ledY, fCz - innerD / 2, bulbEmissiveMat, undefined, 'ceiling');
            addBox(houseGroup, 0.032, 0.024, innerD, fCx - innerW / 2, ledY, fCz, bulbEmissiveMat, undefined, 'ceiling');
            addBox(houseGroup, 0.032, 0.024, innerD, fCx + innerW / 2, ledY, fCz, bulbEmissiveMat, undefined, 'ceiling');

            // Deep midnight-velvet recessed sky panel
            const skyPanelMat = new THREE.MeshStandardMaterial({ color: '#0B1324', roughness: 0.72, metalness: 0.12 });
            addBox(houseGroup, innerW - 0.04, 0.022, innerD - 0.04, fCx, ceilY - 0.024, fCz, skyPanelMat, undefined, 'ceiling');

            // Deterministic constellation of 48 glowing fiber-optic stars (warm gold + starlight white)
            const starWhiteMat = new THREE.MeshStandardMaterial({
              color: '#FFFFFF',
              emissive: '#E0F2FE',
              emissiveIntensity: isLightsOn ? 3.2 : 0.9,
            });
            const starGoldMat = new THREE.MeshStandardMaterial({
              color: '#FEF3C7',
              emissive: '#FBBF24',
              emissiveIntensity: isLightsOn ? 2.8 : 0.7,
            });
            const starGeoSm = new THREE.SphereGeometry(0.014, 8, 8);
            const starGeoLg = new THREE.SphereGeometry(0.024, 10, 10);
            for (let s = 0; s < 48; s++) {
              const rx = ((Math.sin(s * 12.9898 + 1.3) * 43758.5453) % 1 + 1) % 1;
              const rz = ((Math.sin(s * 78.233 + 4.7) * 24634.6345) % 1 + 1) % 1;
              const sx = fCx + (rx - 0.5) * (innerW - 0.28);
              const sz = fCz + (rz - 0.5) * (innerD - 0.28);
              const starMesh = new THREE.Mesh(
                s % 5 === 0 ? starGeoLg : starGeoSm,
                s % 3 === 0 ? starGoldMat : starWhiteMat
              );
              starMesh.position.set(sx, ceilY - 0.036, sz);
              starMesh.userData.interiorObject = 'ceiling';
              houseGroup.add(starMesh);
            }
          } else if (cStyle === 'curved-wave-led') {
            // [PRO] Organic Sculptural Oval Cove Ceiling with Warm Halo LED & Champagne Gold Inlay
            const goldRingMat = new THREE.MeshStandardMaterial({
              color: '#D4AF6A',
              roughness: 0.25,
              metalness: 0.85,
            });
            const rx = Math.max(0.85, ceilW * 0.38);
            const rz = Math.max(1.05, ceilD * 0.38);
            const scaleZ = rz / rx;

            // Outer sculptural curved gypsum cove ring
            const outerCove = new THREE.Mesh(new THREE.TorusGeometry(rx, 0.085, 14, 56), ceilingSoffitMat);
            outerCove.rotation.x = Math.PI / 2;
            outerCove.scale.set(1, scaleZ, 0.65);
            outerCove.position.set(fCx, ceilY - 0.055, fCz);
            outerCove.userData.interiorObject = 'ceiling';
            houseGroup.add(outerCove);

            // Outer warm LED halo tucked inside the curved cove
            const outerLed = new THREE.Mesh(new THREE.TorusGeometry(rx * 0.93, 0.018, 10, 56), bulbEmissiveMat);
            outerLed.rotation.x = Math.PI / 2;
            outerLed.scale.set(1, scaleZ, 1);
            outerLed.position.set(fCx, ceilY - 0.042, fCz);
            outerLed.userData.interiorObject = 'ceiling';
            houseGroup.add(outerLed);

            // Inner champagne-gold metallic architectural inlay ring + inner LED halo
            const innerGold = new THREE.Mesh(new THREE.TorusGeometry(rx * 0.62, 0.018, 10, 48), goldRingMat);
            innerGold.rotation.x = Math.PI / 2;
            innerGold.scale.set(1, scaleZ, 1);
            innerGold.position.set(fCx, ceilY - 0.028, fCz);
            innerGold.userData.interiorObject = 'ceiling';
            houseGroup.add(innerGold);

            const innerLed = new THREE.Mesh(new THREE.TorusGeometry(rx * 0.56, 0.014, 10, 48), bulbEmissiveMat);
            innerLed.rotation.x = Math.PI / 2;
            innerLed.scale.set(1, scaleZ, 1);
            innerLed.position.set(fCx, ceilY - 0.026, fCz);
            innerLed.userData.interiorObject = 'ceiling';
            houseGroup.add(innerLed);
          }
        }

        // ================= FACADE DETAILS (skip front clutter on cutaway top & open Tum top floor) =================
        if (!isCutawayTop && !isTumTopFloor) {
          const accentW = Math.min(houseW * 0.36, 2.5);
          const accentX = f % 2 === 0 ? -houseW / 2 + accentW / 2 + 0.12 : houseW / 2 - accentW / 2 - 0.12;

          if (config.style !== 'neoclassical') {
            addBox(houseGroup, accentW, fH - 0.25, 0.26, accentX, yMid, frontZ + 0.12, accentWallMat, 'accentWall');
          } else {
            const colOffsets = [-houseW / 2 + 0.35, houseW / 2 - 0.35];
            if (houseW >= 6.5) colOffsets.push(-houseW * 0.22, houseW * 0.22);
            colOffsets.forEach((cx) => {
              addBox(houseGroup, 0.4, fH, 0.4, cx, yMid, frontZ + 0.16, accentWallMat, 'accentWall');
              addBox(houseGroup, 0.54, 0.2, 0.54, cx, yBase + fH - 0.18, frontZ + 0.16, trimMat, 'trim');
              addBox(houseGroup, 0.52, 0.18, 0.52, cx, yBase + 0.12, frontZ + 0.16, trimMat, 'trim');
            });
          }

          // Interactive Main Entrance Door (or Wide Rolling Garage Shutter Door when Floor 1 is a Full-Lot Indoor Garage!)
          const floor1HasIndoorGarage =
            f === 0 && Boolean(buildingLayouts[0]?.rooms.some((r) => r.type === 'garage-room'));
          const openingW = houseW * 0.56;
          if (f === 0 && floor1HasIndoorGarage && !isMainDoorRemoved) {
            // Vietnamese Townhouse Motorized Rolling Garage Door (Cửa cuốn gara rộng + khe thoáng)
            const gDoorW = Math.min(fW - 0.8, Math.max(2.8, fW * 0.68));
            const gDoorH = Math.min(2.85, fH - 0.48);
            const shutterBoxMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.4, metalness: 0.5 });
            const shutterSlatMat = new THREE.MeshStandardMaterial({ color: '#CBD5E1', roughness: 0.45, metalness: 0.45 });
            const shutterGrooveMat = new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.55, metalness: 0.4 });
            // Outer guide rails & top roller box
            addBox(houseGroup, 0.14, gDoorH + 0.1, 0.2, fCx - gDoorW / 2 - 0.07, yBase + gDoorH / 2, frontZ + 0.02, shutterBoxMat);
            addBox(houseGroup, 0.14, gDoorH + 0.1, 0.2, fCx + gDoorW / 2 + 0.07, yBase + gDoorH / 2, frontZ + 0.02, shutterBoxMat);
            addBox(houseGroup, gDoorW + 0.28, 0.28, 0.26, fCx, yBase + gDoorH + 0.14, frontZ + 0.06, shutterBoxMat);
            // Horizontal aluminum rolling slats (with top ventilation slits)
            const slatCount = 12;
            const slatH = gDoorH / slatCount;
            for (let si = 0; si < slatCount; si++) {
              const sy = yBase + 0.05 + (si + 0.5) * slatH;
              addBox(houseGroup, gDoorW - 0.02, slatH - 0.025, 0.06, fCx, sy, frontZ + 0.01, shutterSlatMat);
              if (si >= slatCount - 3) {
                // Upper ventilation glass/slit strip
                addBox(houseGroup, gDoorW - 0.24, 0.03, 0.07, fCx, sy, frontZ + 0.015, shutterGrooveMat);
              }
            }
          } else if (f === 0 && !isMainDoorRemoved) {
            const doorW = mainDoorW;
            const doorH = mainDoorH;
            const leafW = doorW / 2 - 0.03;
            const dCx = mainDoorCenterX;
            const addMainDoorBox = (parent: THREE.Object3D, w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material) => {
              const m = addBox(parent, w, h, d, x, y, z, mat, undefined, 'door');
              m.userData.doorId = 'main-door';
              return m;
            };

            // Door outer frame (left, right jambs + top header)
            addMainDoorBox(houseGroup, 0.1, doorH + 0.1, 0.18, dCx - doorW / 2 - 0.05, yBase + doorH / 2, frontZ + 0.02, frameMat);
            addMainDoorBox(houseGroup, 0.1, doorH + 0.1, 0.18, dCx + doorW / 2 + 0.05, yBase + doorH / 2, frontZ + 0.02, frameMat);
            addMainDoorBox(houseGroup, doorW + 0.2, 0.12, 0.18, dCx, yBase + doorH + 0.05, frontZ + 0.02, frameMat);

            const mainDoorSt = getDoorState('main-door');
            // Overhead sliding track rail when mechanism === 'sliding'
            if (mainDoorSt.mechanism === 'sliding') {
              addMainDoorBox(houseGroup, doorW * 1.9, 0.08, 0.14, dCx, yBase + doorH + 0.12, frontZ + 0.1, frameMat);
            }

            // Build Left & Right door leaves with real pivot (swing) or slide offset (sliding)
            const buildDoorLeaf = (side: -1 | 1) => {
              const pivotGroup = new THREE.Group();
              const hingeX = dCx + side * (doorW / 2);
              const slideShift =
                mainDoorSt.mechanism === 'sliding' && mainDoorSt.open ? side * (leafW * 0.88) : 0;

              pivotGroup.position.set(hingeX + slideShift, yBase + doorH / 2, frontZ - wallT / 2);
              if (mainDoorSt.mechanism === 'swing' && mainDoorSt.open) {
                // Swing cleanly INWARD into the living room so opening the main door is immediately visible from inside!
                pivotGroup.rotation.y = -side * 1.32;
              }

              const offsetX = -side * (leafW / 2);
              // Leaf border frame
              addMainDoorBox(pivotGroup, leafW, doorH, 0.06, offsetX, 0, 0, mainDoorSt.panelMat);
              if (interiorCfg.doorMaterial === 'glass-alu') {
                // Sleek Xingfa aluminum stiles & horizontal bar
                addMainDoorBox(pivotGroup, 0.055, doorH, 0.08, offsetX - leafW / 2 + 0.03, 0, 0, frameMat);
                addMainDoorBox(pivotGroup, 0.055, doorH, 0.08, offsetX + leafW / 2 - 0.03, 0, 0, frameMat);
                addMainDoorBox(pivotGroup, leafW, 0.055, 0.08, offsetX, doorH * 0.28, 0, frameMat);
                addMainDoorBox(pivotGroup, leafW, 0.055, 0.08, offsetX, -doorH / 2 + 0.04, 0, frameMat);
                addMainDoorBox(pivotGroup, leafW, 0.055, 0.08, offsetX, doorH / 2 - 0.04, 0, frameMat);
              } else {
                // Decorative vertical recess line & metallic handle
                addMainDoorBox(pivotGroup, 0.03, 0.42, 0.11, offsetX - side * (leafW * 0.38), -0.1, 0, doorHandleMat);
              }
              houseGroup.add(pivotGroup);
            };

            buildDoorLeaf(-1);
            buildDoorLeaf(1);

            // Entrance canopy + warm wood soffit underside following the movable door!
            const canopyW = Math.min(houseW, Math.max(openingW * 0.72, doorW + 0.7));
            addBox(houseGroup, canopyW, 0.18, 1.05, dCx, yBase + doorH + 0.24, frontZ + 0.5, trimMat, 'trim');
            addBox(houseGroup, canopyW - 0.15, 0.05, 0.92, dCx, yBase + doorH + 0.14, frontZ + 0.48, warmWoodSoffitMat);

            // Architectural up/down wall sconces flanking the main door
            const leftSconceX = Math.max(-houseW / 2 + 0.28, dCx - doorW / 2 - 0.35);
            const rightSconceX = Math.min(houseW / 2 - 0.28, dCx + doorW / 2 + 0.35);
            [leftSconceX, rightSconceX].forEach((sx) => {
              addBox(houseGroup, 0.12, 0.32, 0.12, sx, yBase + 2.05, frontZ + 0.14, frameMat);
              addBox(houseGroup, 0.1, 0.06, 0.1, sx, yBase + 2.23, frontZ + 0.14, sconceGlowMat);
              addBox(houseGroup, 0.1, 0.06, 0.1, sx, yBase + 1.87, frontZ + 0.14, sconceGlowMat);
            });
          } else if (f > 0) {
            const winH = fH - 1.25;
            const frontWinW = fW * 0.56;
            addInteractiveWindow(
              `win-f${f + 1}-front-0`,
              fCx,
              yBase + 0.55 + winH / 2,
              fFrontZ - wallT / 2,
              frontWinW,
              winH,
              0,
              fLeftX + frontWinW / 2 + 0.35,
              fRightX - frontWinW / 2 - 0.35
            );

            const activeFacadeKind = String(config.facadeStyle || 'modern-box');
            const dbFacadeAsset = liveCatalogAssets.find(
              (a) =>
                a.asset_type === 'facade' &&
                (a.kind === activeFacadeKind || a.slug === activeFacadeKind || a.slug === `facade-${activeFacadeKind}`)
            );
            const fMeta = (dbFacadeAsset?.metadata_json || {}) as Record<string, unknown>;
            const activeFacadeStyle = String(fMeta.base_style || activeFacadeKind);
            const facadeRailingStyle = String(
              fMeta.railing_style ||
                (activeFacadeStyle === 'neoclassical-columns'
                  ? 'baluster'
                  : activeFacadeStyle === 'green-terrace'
                  ? 'planter'
                  : activeFacadeStyle === 'tropical-curved' ||
                    activeFacadeStyle === 'arch-classic' ||
                    activeFacadeStyle === 'indochine-louvers'
                  ? 'iron'
                  : 'glass')
            );
            const facadeShadingType = String(
              fMeta.shading_type ||
                (activeFacadeStyle === 'breeze-block'
                  ? 'breeze-block'
                  : activeFacadeStyle === 'japanese-timber' || activeFacadeStyle === 'green-terrace'
                  ? 'vertical-wood'
                  : activeFacadeStyle === 'indochine-louvers'
                  ? 'horizontal-slat'
                  : activeFacadeStyle === 'cantilever-box'
                  ? 'cnc-frame'
                  : 'none')
            );
            const facadeCladding = String(
              fMeta.cladding_material ||
                (activeFacadeStyle === 'neoclassical-columns' || activeFacadeStyle === 'full-glass-luxury'
                  ? 'stone'
                  : activeFacadeStyle === 'tropical-curved' ||
                    activeFacadeStyle === 'indochine-louvers' ||
                    activeFacadeStyle === 'japanese-timber'
                  ? 'wood'
                  : activeFacadeStyle === 'cantilever-box'
                  ? 'dark-frame'
                  : activeFacadeStyle === 'green-terrace'
                  ? 'concrete'
                  : 'none')
            );
            const facadeColumnStyle = String(
              fMeta.column_style ||
                (activeFacadeStyle === 'neoclassical-columns' || activeFacadeStyle === 'indochine-louvers'
                  ? 'classical'
                  : activeFacadeStyle === 'cantilever-box' || activeFacadeStyle === 'full-glass-luxury'
                  ? 'framed'
                  : 'minimal')
            );
            const facadeHasLed =
              fMeta.has_led_trim !== undefined
                ? Boolean(fMeta.has_led_trim)
                : ['neoclassical-columns', 'cantilever-box', 'full-glass-luxury', 'japanese-timber', 'green-terrace'].includes(
                    activeFacadeStyle
                  );
            const facadeHasPlanter =
              fMeta.has_planter_box !== undefined
                ? Boolean(fMeta.has_planter_box)
                : ['green-terrace', 'indochine-louvers', 'japanese-timber'].includes(activeFacadeStyle);
            const facadeAccentHex = String(
              fMeta.accent_color ||
                (activeFacadeStyle === 'cantilever-box' || activeFacadeStyle === 'full-glass-luxury'
                  ? '#26292E'
                  : activeFacadeStyle === 'neoclassical-columns'
                  ? '#D8CBB8'
                  : '#7C5638')
            );

            if (config.hasBalcony) {
              const balW =
                activeFacadeStyle === 'tropical-curved' || activeFacadeStyle === 'green-terrace'
                  ? fW * 0.88
                  : fW * 0.82;
              const balD = 1.25;
              // Balcony slab + warm cedar wood soffit underside
              addBox(houseGroup, balW, 0.18, balD, fCx, yBase + 0.08, fFrontZ + balD / 2, trimMat, 'trim');
              addBox(houseGroup, balW - 0.1, 0.04, balD - 0.08, fCx, yBase - 0.02, fFrontZ + balD / 2, warmWoodSoffitMat);

              if (facadeHasLed) {
                const ledMat = new THREE.MeshStandardMaterial({
                  color: '#FFF3C4',
                  emissive: '#FBBF24',
                  emissiveIntensity: config.lighting === 'night' ? 1.5 : 0.45,
                  roughness: 0.2,
                });
                addBox(houseGroup, balW - 0.16, 0.03, 0.05, fCx, yBase - 0.04, fFrontZ + balD - 0.12, ledMat);
              }

              if (facadeRailingStyle === 'baluster') {
                // Classical balustrade with molded bottom plinth, top handrail & balusters ("con tiện cổ điển")
                const stoneMat = new THREE.MeshStandardMaterial({ color: '#F3EFE6', roughness: 0.55 });
                addBox(houseGroup, balW, 0.14, 0.12, fCx, yBase + 0.22, fFrontZ + balD - 0.06, stoneMat, 'trim');
                addBox(houseGroup, balW + 0.06, 0.09, 0.16, fCx, yBase + 1.04, fFrontZ + balD - 0.06, stoneMat, 'trim');
                const balCount = Math.max(7, Math.round(balW / 0.26));
                for (let bi = 0; bi <= balCount; bi++) {
                  const bx = fCx - balW / 2 + 0.12 + ((balW - 0.24) * bi) / Math.max(1, balCount);
                  addBox(houseGroup, 0.085, 0.72, 0.085, bx, yBase + 0.64, fFrontZ + balD - 0.06, stoneMat, 'trim');
                }
                addBox(houseGroup, 0.12, 0.88, balD, fCx - balW / 2 + 0.06, yBase + 0.62, fFrontZ + balD / 2, stoneMat, 'trim');
                addBox(houseGroup, 0.12, 0.88, balD, fCx + balW / 2 - 0.06, yBase + 0.62, fFrontZ + balD / 2, stoneMat, 'trim');
              } else if (facadeRailingStyle === 'planter') {
                // Architectural concrete planter wall spanning the balcony edge + lush multi-layer greenery + safety glass behind
                const concreteCurbMat = new THREE.MeshStandardMaterial({ color: '#D6D2C8', roughness: 0.82 });
                const foliageDark = new THREE.MeshStandardMaterial({ color: '#466D48', roughness: 0.88 });
                const foliageLight = new THREE.MeshStandardMaterial({ color: '#64925E', roughness: 0.85 });
                addBox(houseGroup, balW, 0.52, 0.34, fCx, yBase + 0.42, fFrontZ + balD - 0.17, concreteCurbMat, 'trim');
                const bushCount = Math.max(4, Math.round(balW / 0.82));
                for (let gi = 0; gi < bushCount; gi++) {
                  const gx = fCx - balW * 0.42 + ((balW * 0.84) * gi) / Math.max(1, bushCount - 1);
                  const bushH = 0.28 + (gi % 2) * 0.14;
                  addBox(
                    houseGroup,
                    Math.min(0.68, (balW * 0.75) / bushCount),
                    bushH,
                    0.26,
                    gx,
                    yBase + 0.68 + bushH / 2,
                    fFrontZ + balD - 0.18,
                    gi % 2 === 0 ? foliageDark : foliageLight
                  );
                }
                const glassGuardMat = new THREE.MeshStandardMaterial({
                  color: '#A7CCE0',
                  transparent: true,
                  opacity: 0.34,
                  roughness: 0.08,
                });
                addBox(houseGroup, balW - 0.08, 0.52, 0.035, fCx, yBase + 0.84, fFrontZ + balD - 0.35, glassGuardMat);
                addBox(houseGroup, balW, 0.04, 0.05, fCx, yBase + 1.1, fFrontZ + balD - 0.35, frameMat);
              } else if (facadeRailingStyle === 'iron') {
                const darkIronMat = new THREE.MeshStandardMaterial({ color: '#2F2C29', roughness: 0.45, metalness: 0.55 });
                // Slim architectural top & bottom horizontal rails
                addBox(houseGroup, balW, 0.04, 0.045, fCx, yBase + 1.05, fFrontZ + balD - 0.04, darkIronMat);
                addBox(houseGroup, balW, 0.03, 0.035, fCx, yBase + 0.22, fFrontZ + balD - 0.04, darkIronMat);
                const picketCount = Math.max(8, Math.round(balW / 0.18));
                for (let pi = 0; pi <= picketCount; pi++) {
                  const px = fCx - balW / 2 + (balW * pi) / picketCount;
                  addBox(houseGroup, 0.022, 0.85, 0.022, px, yBase + 0.63, fFrontZ + balD - 0.04, darkIronMat);
                }
                // Side return rails
                addBox(houseGroup, 0.035, 0.04, balD, fCx - balW / 2 + 0.03, yBase + 1.05, fFrontZ + balD / 2, darkIronMat);
                addBox(houseGroup, 0.035, 0.04, balD, fCx + balW / 2 - 0.03, yBase + 1.05, fFrontZ + balD / 2, darkIronMat);
              } else {
                const railMat = new THREE.MeshStandardMaterial({
                  color: '#A7CCE0',
                  transparent: true,
                  opacity: 0.36,
                  roughness: 0.08,
                  metalness: 0.25,
                });
                addBox(houseGroup, balW - 0.08, 0.92, 0.04, fCx, yBase + 0.61, fFrontZ + balD - 0.04, railMat);
                addBox(houseGroup, balW, 0.045, 0.06, fCx, yBase + 1.08, fFrontZ + balD - 0.04, frameMat);
                addBox(houseGroup, 0.04, 0.92, balD, fCx - balW / 2 + 0.03, yBase + 0.61, fFrontZ + balD / 2, railMat);
                addBox(houseGroup, 0.04, 0.92, balD, fCx + balW / 2 - 0.03, yBase + 0.61, fFrontZ + balD / 2, railMat);
              }

              if ((config.hasGarden || facadeHasPlanter) && facadeRailingStyle !== 'planter') {
                const planterCurbMat = new THREE.MeshStandardMaterial({ color: '#D6D1C7', roughness: 0.85 });
                const planterMat1 = new THREE.MeshStandardMaterial({ color: '#5A7D56', roughness: 0.9 });
                const planterMat2 = new THREE.MeshStandardMaterial({ color: '#709668', roughness: 0.9 });
                addBox(houseGroup, balW * 0.34, 0.22, 0.32, fCx - balW * 0.24, yBase + 0.25, fFrontZ + balD - 0.22, planterCurbMat);
                addBox(houseGroup, balW * 0.3, 0.28, 0.24, fCx - balW * 0.24, yBase + 0.45, fFrontZ + balD - 0.22, planterMat1);
                addBox(houseGroup, balW * 0.16, 0.38, 0.2, fCx - balW * 0.29, yBase + 0.52, fFrontZ + balD - 0.22, planterMat2);
              }
            }

            // ================= SIGNATURE ARCHITECTURAL FACADES (ExtrudeGeometry) =================
            if (activeFacadeStyle === 'tropical-curved' && !isCutawayTop) {
              // 1. Contrasting dark-brown architectural cladding strip on the right bay
              const darkCladMat = new THREE.MeshStandardMaterial({ color: '#4A3F38', roughness: 0.72, metalness: 0.08 });
              const rightBayW = Math.min(1.65, fW * 0.32);
              addBox(houseGroup, rightBayW, fH - 0.06, 0.12, fRightX - rightBayW / 2 - 0.06, yMid, fFrontZ + 0.08, darkCladMat);

              // 2. Signature curved sun-shading screen ("mảng chắn nắng bo cong") on the left facade bay
              const scrW = Math.max(1.8, fW * 0.64);
              const scrH = fH + 0.12;
              const rCorner = Math.min(0.55, scrW * 0.22);
              const screenShape = new THREE.Shape();
              screenShape.moveTo(rCorner, 0);
              screenShape.lineTo(scrW, 0);
              screenShape.lineTo(scrW, scrH - rCorner * 0.6);
              screenShape.quadraticCurveTo(scrW, scrH, scrW - rCorner * 0.6, scrH);
              screenShape.lineTo(rCorner, scrH);
              screenShape.quadraticCurveTo(0, scrH, 0, scrH - rCorner);
              screenShape.lineTo(0, rCorner);
              screenShape.quadraticCurveTo(0, 0, rCorner, 0);

              if (f === visibleFloors - 1 && visibleFloors >= 3) {
                // Top floor: 3 organic leaf/teardrop ventilation cutouts ("ba ô thoáng hình lá")
                const leafPositions = [
                  { lx: scrW * 0.28, ly: scrH * 0.76, rx: 0.22, ry: 0.13, rot: -0.35 },
                  { lx: scrW * 0.46, ly: scrH * 0.56, rx: 0.24, ry: 0.14, rot: 0.25 },
                  { lx: scrW * 0.28, ly: scrH * 0.36, rx: 0.2, ry: 0.12, rot: -0.2 },
                ];
                leafPositions.forEach(({ lx, ly, rx, ry, rot }) => {
                  const hole = new THREE.Path();
                  const segs = 18;
                  for (let si = 0; si <= segs; si++) {
                    const t = (si / segs) * Math.PI * 2;
                    const px = Math.cos(t) * rx;
                    const py = Math.sin(t) * ry * (1 - 0.22 * Math.cos(t));
                    const rpx = lx + px * Math.cos(rot) - py * Math.sin(rot);
                    const rpy = ly + px * Math.sin(rot) + py * Math.cos(rot);
                    if (si === 0) hole.moveTo(rpx, rpy);
                    else hole.lineTo(rpx, rpy);
                  }
                  screenShape.holes.push(hole);
                });
              } else {
                // Lower upper floor (Floor 2): large smooth rounded balcony cutout
                const hx0 = scrW * 0.22;
                const hx1 = scrW - 0.12;
                const hy0 = 0.28;
                const hy1 = scrH - 0.42;
                const hr = Math.min(0.42, (hx1 - hx0) * 0.28);
                const winHole = new THREE.Path();
                winHole.moveTo(hx0 + hr, hy0);
                winHole.lineTo(hx1, hy0);
                winHole.lineTo(hx1, hy1 - hr);
                winHole.quadraticCurveTo(hx1, hy1, hx1 - hr, hy1);
                winHole.lineTo(hx0 + hr, hy1);
                winHole.quadraticCurveTo(hx0, hy1, hx0, hy1 - hr);
                winHole.lineTo(hx0, hy0 + hr);
                winHole.quadraticCurveTo(hx0, hy0, hx0 + hr, hy0);
                screenShape.holes.push(winHole);
              }

              const screenGeo = new THREE.ExtrudeGeometry(screenShape, {
                depth: 0.18,
                bevelEnabled: true,
                bevelThickness: 0.025,
                bevelSize: 0.025,
                bevelSegments: 3,
              });
              const screenMesh = new THREE.Mesh(screenGeo, mainWallMat);
              screenMesh.position.set(fLeftX + 0.02, yBase - 0.04, fFrontZ + (config.hasBalcony ? 1.18 : 0.24));
              screenMesh.castShadow = true;
              screenMesh.receiveShadow = true;
              screenMesh.userData.paintZone = 'mainWall';
              houseGroup.add(screenMesh);

              // Overhead dark-wood Pergola louver grid ("giàn lam pergola") on top floor terrace
              if (f === visibleFloors - 1) {
                const pergolaMat = new THREE.MeshStandardMaterial({ color: '#4B3A2E', roughness: 0.65 });
                const pergD = 1.65;
                const pergZ = fFrontZ + pergD / 2;
                addBox(houseGroup, fW * 0.92, 0.1, 0.12, fCx, yBase + fH - 0.05, fFrontZ + pergD - 0.08, pergolaMat);
                const slatCount = Math.max(6, Math.round((fW * 0.88) / 0.34));
                for (let ps = 0; ps < slatCount; ps++) {
                  const sx = fCx - (fW * 0.44) + ((fW * 0.88) * ps) / Math.max(1, slatCount - 1);
                  addBox(houseGroup, 0.06, 0.12, pergD, sx, yBase + fH - 0.04, pergZ, pergolaMat);
                }
              }
            } else if (activeFacadeStyle === 'arch-classic' && !isCutawayTop) {
              // Extruded Mediterranean / Neoclassical Roman Arch portal framing the balcony
              const archW = Math.min(fW * 0.86, fW - 0.25);
              const archH = fH - 0.08;
              const archShape = new THREE.Shape();
              archShape.moveTo(0, 0);
              archShape.lineTo(archW, 0);
              archShape.lineTo(archW, archH);
              archShape.lineTo(0, archH);
              archShape.closePath();

              const colW = Math.max(0.38, archW * 0.13);
              const innerHalfW = (archW - colW * 2) / 2;
              const springY = Math.max(1.25, archH - innerHalfW - 0.28);
              const archHole = new THREE.Path();
              archHole.moveTo(colW, 0);
              archHole.lineTo(archW - colW, 0);
              archHole.lineTo(archW - colW, springY);
              archHole.absarc(archW / 2, springY, innerHalfW, 0, Math.PI, false);
              archHole.lineTo(colW, 0);
              archShape.holes.push(archHole);

              const archGeo = new THREE.ExtrudeGeometry(archShape, {
                depth: 0.24,
                bevelEnabled: true,
                bevelThickness: 0.02,
                bevelSize: 0.02,
                bevelSegments: 2,
              });
              const archMesh = new THREE.Mesh(archGeo, mainWallMat);
              archMesh.position.set(fCx - archW / 2, yBase + 0.04, fFrontZ + (config.hasBalcony ? 1.06 : 0.14));
              archMesh.castShadow = true;
              archMesh.receiveShadow = true;
              archMesh.userData.paintZone = 'mainWall';
              houseGroup.add(archMesh);
              // Delicate top cornice trim
              addBox(houseGroup, archW + 0.14, 0.1, 0.34, fCx, yBase + fH - 0.02, fFrontZ + (config.hasBalcony ? 1.18 : 0.26), trimMat, 'trim');
            } else if (activeFacadeStyle === 'breeze-block' && !isCutawayTop) {
              // Architectural Breeze-Block Screen Wall ("Gạch bông gió") on left facade bay
              const bbW = Math.min(2.1, fW * 0.42);
              const bbH = fH - 0.28;
              const cols = Math.max(4, Math.round(bbW / 0.32));
              const rows = Math.max(5, Math.round(bbH / 0.32));
              const cellW = bbW / cols;
              const cellH = bbH / rows;
              const bbZ = fFrontZ + (config.hasBalcony ? 1.16 : 0.22);
              const bbMat = new THREE.MeshStandardMaterial({ color: '#EAE5DA', roughness: 0.82 });
              // Outer frame
              addBox(houseGroup, bbW + 0.08, 0.08, 0.16, fLeftX + bbW / 2 + 0.12, yBase + 0.12, bbZ, bbMat);
              addBox(houseGroup, bbW + 0.08, 0.08, 0.16, fLeftX + bbW / 2 + 0.12, yBase + 0.12 + bbH, bbZ, bbMat);
              for (let c = 0; c <= cols; c++) {
                addBox(houseGroup, 0.055, bbH, 0.14, fLeftX + 0.12 + c * cellW, yBase + 0.12 + bbH / 2, bbZ, bbMat);
              }
              for (let r = 1; r < rows; r++) {
                addBox(houseGroup, bbW, 0.055, 0.14, fLeftX + bbW / 2 + 0.12, yBase + 0.12 + r * cellH, bbZ, bbMat);
              }
            } else if (activeFacadeStyle === 'neoclassical-columns' && !isCutawayTop) {
              // Signature Neoclassical Facade: flanking classical columns (plinth + fluted shaft + molded capital) + projecting cornice crown
              const colMat = new THREE.MeshStandardMaterial({ color: facadeAccentHex || '#EFEAE0', roughness: 0.52 });
              const colOffset = fW * 0.41;
              const colZ = fFrontZ + (config.hasBalcony ? 1.12 : 0.18);
              [fCx - colOffset, fCx + colOffset].forEach((cxCol) => {
                addBox(houseGroup, 0.44, 0.24, 0.44, cxCol, yBase + 0.12, colZ, colMat, 'trim');
                addBox(houseGroup, 0.32, fH - 0.48, 0.32, cxCol, yMid, colZ, colMat, 'trim');
                addBox(houseGroup, 0.46, 0.22, 0.46, cxCol, yBase + fH - 0.11, colZ, colMat, 'trim');
              });
              // Stepped classical crown cornice spanning full facade width
              addBox(houseGroup, fW + 0.24, 0.14, 0.42, fCx, yBase + fH - 0.04, colZ + 0.04, trimMat, 'trim');
              addBox(houseGroup, fW + 0.36, 0.08, 0.52, fCx, yBase + fH + 0.05, colZ + 0.08, colMat, 'trim');
            } else if (activeFacadeStyle === 'indochine-louvers' && !isCutawayTop) {
              // Signature Indochine Facade: warm dark-timber horizontal louvered shutters flanking front bay + overhanging tile-style eave lintel
              const timberMat = new THREE.MeshStandardMaterial({ color: facadeAccentHex || '#6E4C32', roughness: 0.65 });
              const shutW = Math.min(1.05, fW * 0.2);
              const shutH = fH - 0.48;
              const shutZ = fFrontZ + 0.16;
              [fLeftX + shutW / 2 + 0.16, fRightX - shutW / 2 - 0.16].forEach((sx) => {
                addBox(houseGroup, shutW, 0.06, 0.08, sx, yBase + 0.28, shutZ, timberMat);
                addBox(houseGroup, shutW, 0.06, 0.08, sx, yBase + 0.28 + shutH, shutZ, timberMat);
                addBox(houseGroup, 0.06, shutH, 0.08, sx - shutW / 2 + 0.03, yBase + 0.28 + shutH / 2, shutZ, timberMat);
                addBox(houseGroup, 0.06, shutH, 0.08, sx + shutW / 2 - 0.03, yBase + 0.28 + shutH / 2, shutZ, timberMat);
                const slatRows = Math.max(8, Math.round(shutH / 0.18));
                for (let sr = 1; sr < slatRows; sr++) {
                  addBox(houseGroup, shutW - 0.08, 0.035, 0.065, sx, yBase + 0.28 + (shutH * sr) / slatRows, shutZ, timberMat);
                }
              });
              // Warm Indochine projecting eave canopy
              addBox(houseGroup, fW + 0.28, 0.12, 0.62, fCx, yBase + fH - 0.04, fFrontZ + 0.34, timberMat);
            } else if (activeFacadeStyle === 'cantilever-box' && !isCutawayTop) {
              // Signature Cantilever Box Facade: alternating offset architectural portal frame with dark steel rim & warm soffit
              const darkPortalMat = new THREE.MeshStandardMaterial({
                color: facadeAccentHex || '#26292E',
                roughness: 0.42,
                metalness: 0.32,
              });
              const boxW = fW * 0.78;
              const shiftX = (f % 2 === 1 ? -1 : 1) * Math.min(0.45, fW * 0.08);
              const boxCx = fCx + shiftX;
              const boxDepth = config.hasBalcony ? 1.38 : 0.65;
              const boxZ = fFrontZ + boxDepth / 2;
              const frameThick = 0.22;
              addBox(houseGroup, boxW, frameThick, boxDepth, boxCx, yBase + fH - frameThick / 2, boxZ, darkPortalMat, 'accentWall');
              addBox(houseGroup, boxW, frameThick * 0.85, boxDepth, boxCx, yBase + frameThick * 0.4, boxZ, darkPortalMat, 'accentWall');
              addBox(houseGroup, frameThick, fH, boxDepth, boxCx - boxW / 2 + frameThick / 2, yMid, boxZ, darkPortalMat, 'accentWall');
              addBox(houseGroup, frameThick, fH, boxDepth, boxCx + boxW / 2 - frameThick / 2, yMid, boxZ, darkPortalMat, 'accentWall');
              addBox(houseGroup, boxW - frameThick * 2, 0.04, boxDepth - 0.1, boxCx, yBase + fH - frameThick - 0.02, boxZ, warmWoodSoffitMat);
            } else if (activeFacadeStyle === 'full-glass-luxury' && !isCutawayTop) {
              // Signature Full-Glass Luxury Curtain Wall: tall black aluminum mullions + reflective tinted architectural glass + flanking stone piers
              const curtainGlassMat = new THREE.MeshStandardMaterial({
                color: '#7CB8D8',
                roughness: 0.08,
                metalness: 0.38,
                transparent: true,
                opacity: 0.58,
              });
              const mullionMat = new THREE.MeshStandardMaterial({
                color: facadeAccentHex || '#1E293B',
                roughness: 0.32,
                metalness: 0.55,
              });
              const stonePierMat = new THREE.MeshStandardMaterial({ color: '#CFCBC2', roughness: 0.72 });
              const pierW = Math.min(0.68, fW * 0.12);
              const glassW = Math.max(2.0, fW - pierW * 2 - 0.16);
              const glassZ = fFrontZ + 0.12;
              addBox(houseGroup, pierW, fH, 0.24, fLeftX + pierW / 2, yMid, fFrontZ + 0.1, stonePierMat, 'accentWall');
              addBox(houseGroup, pierW, fH, 0.24, fRightX - pierW / 2, yMid, fFrontZ + 0.1, stonePierMat, 'accentWall');
              addBox(houseGroup, glassW, fH - 0.26, 0.06, fCx, yMid, glassZ, curtainGlassMat);
              const mulCount = Math.max(3, Math.round(glassW / 1.15));
              for (let mi = 0; mi <= mulCount; mi++) {
                const mx = fCx - glassW / 2 + (glassW * mi) / mulCount;
                addBox(houseGroup, 0.055, fH - 0.22, 0.1, mx, yMid, glassZ + 0.02, mullionMat);
              }
              addBox(houseGroup, glassW + 0.06, 0.08, 0.12, fCx, yBase + fH - 0.12, glassZ + 0.02, mullionMat);
              addBox(houseGroup, glassW + 0.06, 0.08, 0.12, fCx, yBase + 0.14, glassZ + 0.02, mullionMat);
            } else if (activeFacadeStyle === 'japanese-timber' && !isCutawayTop) {
              // Signature Japandi Timber Screen: crisp vertical cedar slats on right bay + slim overhanging eave + stone base accent
              const cedarMat = new THREE.MeshStandardMaterial({ color: facadeAccentHex || '#A67C52', roughness: 0.62 });
              const screenW = Math.min(2.1, fW * 0.38);
              const slatNum = Math.max(6, Math.round(screenW / 0.16));
              const screenZ = fFrontZ + (config.hasBalcony ? 1.14 : 0.2);
              for (let si = 0; si < slatNum; si++) {
                const sx = fRightX - 0.18 - (screenW * si) / Math.max(1, slatNum - 1);
                addBox(houseGroup, 0.055, fH - 0.14, 0.12, sx, yMid, screenZ, cedarMat);
              }
              addBox(houseGroup, fW + 0.24, 0.1, 0.56, fCx, yBase + fH - 0.04, fFrontZ + 0.28, cedarMat);
            } else if (activeFacadeStyle === 'green-terrace' && !isCutawayTop) {
              // Signature Green Terrace Facade: continuous warm cedar soffit louvers + vertical green trellis fins
              const timberMat = new THREE.MeshStandardMaterial({ color: '#9C734B', roughness: 0.64 });
              const leafFinMat = new THREE.MeshStandardMaterial({ color: facadeAccentHex || '#4E7A51', roughness: 0.85 });
              const finZ = fFrontZ + (config.hasBalcony ? 1.15 : 0.24);
              [fLeftX + 0.22, fRightX - 0.22].forEach((fx) => {
                addBox(houseGroup, 0.12, fH - 0.16, 0.22, fx, yMid, finZ, timberMat);
                addBox(houseGroup, 0.22, fH * 0.55, 0.18, fx + (fx < fCx ? 0.14 : -0.14), yBase + fH * 0.35, finZ + 0.04, leafFinMat);
              });
              addBox(houseGroup, fW * 0.94, 0.08, 0.42, fCx, yBase + fH - 0.05, fFrontZ + 0.22, timberMat);
            }

            // Modular Admin Facade Overrides (apply cleanly when Admin mixes modules onto ANY base style!)
            if (!isCutawayTop) {
              if (facadeShadingType === 'cnc-frame' && activeFacadeStyle !== 'cantilever-box') {
                const cncMat = new THREE.MeshStandardMaterial({ color: facadeAccentHex || '#26292E', roughness: 0.45, metalness: 0.4 });
                const cncW = Math.min(1.6, fW * 0.3);
                const cncZ = fFrontZ + (config.hasBalcony ? 1.14 : 0.2);
                const bars = Math.max(5, Math.round(cncW / 0.18));
                for (let ci = 0; ci < bars; ci++) {
                  addBox(houseGroup, 0.04, fH - 0.22, 0.08, fLeftX + 0.18 + (cncW * ci) / Math.max(1, bars - 1), yMid, cncZ, cncMat);
                }
                addBox(houseGroup, cncW + 0.08, 0.06, 0.1, fLeftX + 0.18 + cncW / 2, yBase + fH - 0.12, cncZ, cncMat);
                addBox(houseGroup, cncW + 0.08, 0.06, 0.1, fLeftX + 0.18 + cncW / 2, yBase + 0.12, cncZ, cncMat);
              } else if (
                facadeShadingType === 'vertical-wood' &&
                activeFacadeStyle !== 'japanese-timber' &&
                activeFacadeStyle !== 'green-terrace'
              ) {
                const woodScreenMat = new THREE.MeshStandardMaterial({ color: '#A67C52', roughness: 0.62 });
                const swW = Math.min(1.5, fW * 0.28);
                const swCount = Math.max(5, Math.round(swW / 0.18));
                for (let wi = 0; wi < swCount; wi++) {
                  addBox(houseGroup, 0.055, fH - 0.2, 0.11, fRightX - 0.2 - (swW * wi) / Math.max(1, swCount - 1), yMid, fFrontZ + 0.2, woodScreenMat);
                }
              } else if (facadeShadingType === 'breeze-block' && activeFacadeStyle !== 'breeze-block') {
                const bbW2 = Math.min(1.6, fW * 0.32);
                const bbH2 = fH - 0.32;
                const bbMat2 = new THREE.MeshStandardMaterial({ color: '#EAE5DA', roughness: 0.82 });
                const bbZ2 = fFrontZ + (config.hasBalcony ? 1.14 : 0.2);
                for (let c = 0; c <= 4; c++) {
                  addBox(houseGroup, 0.05, bbH2, 0.12, fLeftX + 0.14 + (bbW2 * c) / 4, yBase + 0.16 + bbH2 / 2, bbZ2, bbMat2);
                }
                for (let r = 0; r <= 5; r++) {
                  addBox(houseGroup, bbW2, 0.05, 0.12, fLeftX + 0.14 + bbW2 / 2, yBase + 0.16 + (bbH2 * r) / 5, bbZ2, bbMat2);
                }
              }

              if (facadeCladding === 'stone' && activeFacadeStyle !== 'full-glass-luxury') {
                const stoneCladMat = new THREE.MeshStandardMaterial({ color: '#D3CEC4', roughness: 0.78 });
                const stripW = Math.min(0.65, fW * 0.12);
                addBox(houseGroup, stripW, fH - 0.08, 0.08, fLeftX + stripW / 2 + 0.04, yMid, fFrontZ + 0.05, stoneCladMat, 'accentWall');
              } else if (facadeCladding === 'dark-frame' && activeFacadeStyle !== 'cantilever-box') {
                const rimMat = new THREE.MeshStandardMaterial({ color: '#26292E', roughness: 0.4, metalness: 0.3 });
                addBox(houseGroup, fW + 0.08, 0.1, 0.18, fCx, yBase + fH - 0.05, fFrontZ + 0.08, rimMat);
              }

              if (facadeColumnStyle === 'classical' && activeFacadeStyle !== 'neoclassical-columns') {
                const pilMat = new THREE.MeshStandardMaterial({ color: '#EFEAE0', roughness: 0.55 });
                [fLeftX + 0.2, fRightX - 0.2].forEach((px) => {
                  addBox(houseGroup, 0.26, fH - 0.16, 0.16, px, yMid, fFrontZ + 0.09, pilMat, 'trim');
                });
              }
            }

            if (config.hasWoodSlats && activeFacadeStyle !== 'arch-classic' && activeFacadeStyle !== 'neoclassical-columns') {
              const slatStartX = fRightX - 1.18;
              for (let s = 0; s < 5; s++) {
                addBox(houseGroup, 0.06, fH - 0.24, 0.14, slatStartX + s * 0.19, yMid, fFrontZ + 0.22, woodMat);
              }
            }
          }

          // Always show the clickable glowing "Vào nhà" doorway hotspot in Exterior mode on Floor 1 (works for both normal doors AND indoor garage rolling doors!)
          if (f === 0 && cameraViewMode === 'exterior') {
            const firstFloorRoomId = buildingLayouts[0]?.rooms[0]?.id || 'f1-living';
            const hotspotX = floor1HasIndoorGarage ? fCx : mainDoorCenterX;
            const doorBtn = createDoorHotspotSprite('Vào nhà', 1.25);
            doorBtn.position.set(hotspotX, yBase + 1.12, frontZ + 1.15);
            doorBtn.userData.enterRoomId = firstFloorRoomId;
            houseGroup.add(doorBtn);

            const ringGeo = new THREE.RingGeometry(0.36, 0.54, 32);
            const ringMat = new THREE.MeshBasicMaterial({
              color: '#F59E0B',
              side: THREE.DoubleSide,
              transparent: true,
              opacity: 0.75,
            });
            const ring = new THREE.Mesh(ringGeo, ringMat);
            ring.rotation.x = -Math.PI / 2;
            ring.position.set(hotspotX, 0.17, frontZ + 1.25);
            ring.userData.enterRoomId = firstFloorRoomId;
            houseGroup.add(ring);
            pulseMeshesRef.current.push(ring);
          }

          // Extra flanking front facade windows when requested
          if (config.frontExtraWindows && fW >= 4.5) {
            const sideWinW = Math.min(0.85, fW * 0.15);
            const sideWinHFront = f === 0 ? 1.65 : 1.55;
            const flOffset = fW / 2 - sideWinW / 2 - 0.25;
            [fCx - flOffset, fCx + flOffset].forEach((fx, idx) => {
              addInteractiveWindow(
                `win-f${f + 1}-front-extra-${idx}`,
                fx,
                yBase + 1.65,
                fFrontZ - wallT / 2,
                sideWinW,
                sideWinHFront,
                0,
                fLeftX + sideWinW / 2 + 0.25,
                fRightX - sideWinW / 2 - 0.25
              );
            });
          }

          // ================= DUAL FRONT FACADE (2 MẶT TIỀN TRƯỚC – SAU ĐỐI XỨNG) =================
          if (config.dualFrontFacade && !isCutawayTop) {
            const isNeoRear =
              config.style === 'neoclassical' ||
              config.facadeStyle === 'neoclassical-columns' ||
              config.facadeStyle === 'arch-classic';
            const rearColMat = new THREE.MeshStandardMaterial({
              color: isNeoRear ? '#EFEAE0' : config.paint.trim.hex,
              roughness: 0.52,
            });
            const rearIronMat = new THREE.MeshStandardMaterial({
              color: '#1E242B',
              roughness: 0.35,
              metalness: 0.65,
            });

            // Horizontal cornice trim band along rear facade
            addBox(houseGroup, fW + 0.22, 0.16, 0.28, fCx, yBase + fH - 0.06, fBackZ - 0.06, trimMat, 'trim');

            if (f === 0) {
              // Ground-floor Rear Main Entrance (cửa chính mặt tiền sau + bậc tam cấp + cột trang trí)
              const rDoorW = Math.min(2.6, fW * 0.52);
              const rDoorH = Math.min(2.55, fH - 0.55);
              addBox(houseGroup, rDoorW + 0.28, rDoorH + 0.22, 0.18, fCx, yBase + (rDoorH + 0.22) / 2, fBackZ - 0.06, rearColMat, 'trim');
              addBox(houseGroup, rDoorW, rDoorH, 0.09, fCx, yBase + rDoorH / 2 + 0.06, fBackZ - 0.12, glassMat);
              addBox(houseGroup, 0.07, rDoorH, 0.12, fCx, yBase + rDoorH / 2 + 0.06, fBackZ - 0.13, frameMat);
              addBox(houseGroup, rDoorW + 0.6, 0.14, 0.42, fCx, yBase + 0.07, fBackZ - 0.26, concreteMat);
              if (isNeoRear) {
                const cOff = fW * 0.42;
                [fCx - cOff, fCx + cOff].forEach((cxC) => {
                  addBox(houseGroup, 0.42, 0.26, 0.42, cxC, yBase + 0.13, fBackZ - 0.16, rearColMat, 'trim');
                  addBox(houseGroup, 0.3, fH - 0.5, 0.3, cxC, yMid, fBackZ - 0.16, rearColMat, 'trim');
                  addBox(houseGroup, 0.44, 0.22, 0.44, cxC, yBase + fH - 0.12, fBackZ - 0.16, rearColMat, 'trim');
                });
              }
            } else {
              // Upper-floor Rear Architectural Balcony + French Balcony Door + Neoclassical Columns/Arch
              const rBalD = config.hasBalcony ? 0.95 : 0.35;
              const rBalZ = fBackZ - rBalD / 2;
              if (config.hasBalcony) {
                addBox(houseGroup, fW + 0.08, 0.16, rBalD, fCx, yBase + 0.06, rBalZ, trimMat, 'trim');
                // Rear balcony railing (wrought-iron for neoclassical, glass for modern)
                const railZ = fBackZ - rBalD + 0.05;
                if (isNeoRear) {
                  addBox(houseGroup, fW - 0.12, 0.05, 0.06, fCx, yBase + 1.06, railZ, rearIronMat);
                  addBox(houseGroup, fW - 0.12, 0.04, 0.05, fCx, yBase + 0.22, railZ, rearIronMat);
                  const picketCount = Math.max(8, Math.round(fW / 0.22));
                  for (let pi = 0; pi <= picketCount; pi++) {
                    const px = fLeftX + 0.1 + ((fW - 0.2) * pi) / picketCount;
                    addBox(houseGroup, 0.025, 0.84, 0.025, px, yBase + 0.64, railZ, rearIronMat);
                  }
                } else {
                  addBox(houseGroup, fW - 0.12, 0.92, 0.04, fCx, yBase + 0.58, railZ, glassMat);
                  addBox(houseGroup, fW - 0.08, 0.05, 0.06, fCx, yBase + 1.06, railZ, frameMat);
                }
              }
              // Rear French Balcony Door + Classical Arch/Trim Surround
              const bDoorW = Math.min(2.0, fW * 0.42);
              const bDoorH = Math.min(2.3, fH - 0.72);
              addBox(houseGroup, bDoorW + 0.24, bDoorH + 0.2, 0.14, fCx, yBase + bDoorH / 2 + 0.14, fBackZ - 0.06, rearColMat, 'trim');
              addBox(houseGroup, bDoorW, bDoorH, 0.07, fCx, yBase + bDoorH / 2 + 0.1, fBackZ - 0.11, glassMat);
              addBox(houseGroup, 0.05, bDoorH, 0.09, fCx, yBase + bDoorH / 2 + 0.1, fBackZ - 0.12, frameMat);
              if (isNeoRear) {
                // Flanking Neoclassical pilasters + decorative stepped crown on rear elevation
                const cOff = fW * 0.41;
                const colZ = fBackZ - (config.hasBalcony ? rBalD - 0.14 : 0.16);
                [fCx - cOff, fCx + cOff].forEach((cxC) => {
                  addBox(houseGroup, 0.42, 0.22, 0.42, cxC, yBase + 0.14, colZ, rearColMat, 'trim');
                  addBox(houseGroup, 0.3, fH - 0.46, 0.3, cxC, yMid, colZ, rearColMat, 'trim');
                  addBox(houseGroup, 0.44, 0.2, 0.44, cxC, yBase + fH - 0.12, colZ, rearColMat, 'trim');
                });
                // Arched transom medallion crown above rear balcony door
                addBox(houseGroup, bDoorW + 0.42, 0.14, 0.22, fCx, yBase + bDoorH + 0.28, fBackZ - 0.12, rearColMat, 'trim');
                addBox(houseGroup, fW + 0.32, 0.1, 0.44, fCx, yBase + fH + 0.04, colZ - 0.06, rearColMat, 'trim');
              }
            }
          }
        }

        // ================= DYNAMIC INTERIOR ROOMS, FURNITURE & 3D DIMENSION LABELS =================
        const innerW = houseW - wallT * 2;
        const innerD = houseD - wallT * 2;
        const partH = isCutawayTop ? fH * 0.65 : fH - 0.25;
        const partMid = yBase + 0.1 + partH / 2;

        // Smart Interior Electrical Lighting (responds live to lightsOn, bulbType 3000K/4000K/6500K/RGB & dimmer!)
        if (isLightsOn && (cameraViewMode !== 'exterior' || config.lighting === 'night')) {
          const baseInt = (cameraViewMode === 'inside' ? 2.2 : 1.35) * lightDimmer;
          const roomLight1 = new THREE.PointLight(bulbHex, baseInt, Math.max(innerW, innerD) * 1.35);
          roomLight1.position.set(fCx, yBase + fH - 0.55, fCz + fD * 0.22);
          scene.add(roomLight1);
          lights.dynamicLights.push(roomLight1);

          const roomLight2 = new THREE.PointLight(bulbHex, baseInt * 0.85, Math.max(innerW, innerD) * 1.25);
          roomLight2.position.set(fCx, yBase + fH - 0.55, fCz - fD * 0.24);
          scene.add(roomLight2);
          lights.dynamicLights.push(roomLight2);
        }

        // ================= REAL ARCHITECTURAL U-SHAPED 2-FLIGHT STAIRCASE INSIDE DEDICATED STAIRWELL =================
        const floorLayout = buildingLayouts[f];
        const sw = floorLayout?.stairwell;
        const floorCorr = floorLayout?.corridor;
        // Helper: detects if a local stair edge is flush against an exterior wall OR an enclosed room partition wall.
        // In real construction, wall-flushed sides of a staircase do NOT get a balustrade/glass railing!
        const isStairEdgeFlushWithWall = (
          groupX: number,
          groupZ: number,
          rotY: number,
          lx: number,
          lz: number,
          nx: number,
          nz: number,
          spanLen: number
        ): boolean => {
          const cosR = Math.cos(rotY);
          const sinR = Math.sin(rotY);
          const wx = groupX + lx * cosR + lz * sinR;
          const wz = groupZ - lx * sinR + lz * cosR;
          const wnx = nx * cosR + nz * sinR;
          const wnz = -nx * sinR + nz * cosR;
          const wallTol = 0.48;
          // 1. Exterior shell walls
          if (wnx < -0.5 && wx - fLeftX <= wallTol) return true;
          if (wnx > 0.5 && fRightX - wx <= wallTol) return true;
          if (wnz < -0.5 && wz - fBackZ <= wallTol) return true;
          if (wnz > 0.5 && fFrontZ - wz <= wallTol) return true;
          // 2. Enclosed room partition walls on the same floor
          const openTypes = new Set(['living', 'kitchen', 'hallway', 'balcony', 'skylight']);
          const roomsOnFloor = floorLayout?.rooms || [];
          const halfSpan = Math.max(0.25, spanLen / 2);
          for (const rm of roomsOnFloor) {
            if (openTypes.has(rm.type)) continue;
            const rMinX = rm.cx - rm.width / 2;
            const rMaxX = rm.cx + rm.width / 2;
            const rMinZ = rm.cz - rm.depth / 2;
            const rMaxZ = rm.cz + rm.depth / 2;
            if (wnx < -0.5 && wx >= rMaxX - 0.15 && wx - rMaxX <= wallTol) {
              const ov = Math.min(wz + halfSpan, rMaxZ) - Math.max(wz - halfSpan, rMinZ);
              if (ov >= Math.min(0.65, spanLen * 0.48)) return true;
            } else if (wnx > 0.5 && wx <= rMinX + 0.15 && rMinX - wx <= wallTol) {
              const ov = Math.min(wz + halfSpan, rMaxZ) - Math.max(wz - halfSpan, rMinZ);
              if (ov >= Math.min(0.65, spanLen * 0.48)) return true;
            } else if (wnz < -0.5 && wz >= rMaxZ - 0.15 && wz - rMaxZ <= wallTol) {
              const ov = Math.min(wx + halfSpan, rMaxX) - Math.max(wx - halfSpan, rMinX);
              if (ov >= Math.min(0.65, spanLen * 0.48)) return true;
            } else if (wnz > 0.5 && wz <= rMinZ + 0.15 && rMinZ - wz <= wallTol) {
              const ov = Math.min(wx + halfSpan, rMaxX) - Math.max(wx - halfSpan, rMinX);
              if (ov >= Math.min(0.65, spanLen * 0.48)) return true;
            }
          }
          return false;
        };
        if (floors > 1 && sw && f < floors - 1) {
          const stairGroup = new THREE.Group();
          // Determine entry direction so Flight 1 ALWAYS opens directly onto the corridor/hallway (never into a solid wall!)
          // A side corridor sits strictly to the LEFT or RIGHT of the stairwell (overlapping its Z span, e.g. narrow townhouse spine).
          // A wide horizontal central corridor running IN FRONT of the stairwell (+Z, e.g. 8m+ villa) keeps rotation.y = 0 (facing +Z straight into the corridor!)
          // so Floor 1 and Upper Floors ALWAYS face the exact same direction!
          const corrIsBesideStairX = Boolean(
            floorCorr &&
              floorCorr.depth >= floorCorr.width * 0.85 &&
              Math.abs(floorCorr.cz - sw.cz) <= (sw.depth + floorCorr.depth) * 0.52 &&
              (floorCorr.cx + floorCorr.width / 2 <= sw.cx - sw.width / 2 + 0.35 ||
                floorCorr.cx - floorCorr.width / 2 >= sw.cx + sw.width / 2 - 0.35)
          );
          const opensToLeftCorridor =
            corrIsBesideStairX && sw.orientation === 'right-strip' && floorCorr!.cx < sw.cx;
          const opensToRightCorridor =
            corrIsBesideStairX && sw.orientation === 'left-strip' && floorCorr!.cx > sw.cx;
          const isHorizontal =
            sw.orientation === 'center-band' || opensToLeftCorridor || opensToRightCorridor;

          // Keep staircase compact and STRICTLY inside its stairwell bounds (never protruding through outer wall!)
          const availW = isHorizontal ? sw.depth - 0.24 : sw.width - 0.2;
          const availD = isHorizontal ? sw.width - 0.24 : sw.depth - 0.2;
          const boxW = Math.min(2.35, Math.max(1.2, availW));
          const boxD = Math.min(3.1, Math.max(1.2, availD));

          // Offset staircase slightly away from corridor so there is a real landing strip at entry
          const entryInset = Math.max(0, (availD - boxD) / 2);
          const posX = opensToLeftCorridor
            ? sw.cx + entryInset
            : opensToRightCorridor
            ? sw.cx - entryInset
            : sw.cx;
          stairGroup.position.set(posX, yBase, sw.cz);

          if (opensToLeftCorridor) {
            stairGroup.rotation.y = -Math.PI / 2; // Local +Z entry points -X (straight to Hành lang chung!)
          } else if (opensToRightCorridor) {
            stairGroup.rotation.y = Math.PI / 2; // Local +Z entry points +X (straight to Hành lang chung!)
          } else if (sw.orientation === 'center-band') {
            stairGroup.rotation.y = sw.cx > fCx ? -Math.PI / 2 : Math.PI / 2;
          }

          const landingD = Math.min(0.95, boxD * 0.32);
          const flightRun = Math.max(0.72, boxD - landingD - 0.08);
          const gapW = 0.14;
          const flightW = Math.max(0.68, (boxW - gapW) / 2);
          const stepsPerFlight = 7;
          const stepRun = flightRun / stepsPerFlight;
          const halfRise = (fH - 0.16) / 2;
          const stepRise = halfRise / stepsPerFlight;

          const stairMatType = config.stairMaterial || 'concrete';
          const customTreadHex = interiorCfg.stairTreadColor;
          const treadColor =
            customTreadHex ||
            (stairMatType === 'concrete'
              ? '#3D4249'
              : stairMatType === 'glass'
              ? '#AEE0F5'
              : stairMatType === 'stone'
              ? '#EAE8E2'
              : stairMatType === 'steel'
              ? '#33383F'
              : '#C99B6B');

          const concreteBodyMat = new THREE.MeshStandardMaterial({
            color: '#ECE9E2',
            roughness: 0.88,
            metalness: 0.02,
          });
          const treadMat =
            stairMatType === 'glass'
              ? new THREE.MeshStandardMaterial({
                  color: treadColor,
                  transparent: true,
                  opacity: 0.65,
                  roughness: 0.1,
                  metalness: 0.35,
                })
              : stairMatType === 'stone' || stairMatType === 'concrete'
              ? new THREE.MeshStandardMaterial({ color: treadColor, roughness: 0.28, metalness: 0.12 })
              : stairMatType === 'steel'
              ? new THREE.MeshStandardMaterial({ color: treadColor, roughness: 0.38, metalness: 0.7 })
              : new THREE.MeshStandardMaterial({ color: treadColor, roughness: 0.68, metalness: 0.05 });

          const railingType = config.stairRailing || 'glass';
          const railColorHex =
            interiorCfg.stairRailingColor ||
            (railingType === 'wood' ? '#9C663B' : railingType === 'glass' ? '#A96E3C' : '#26292E');
          const handrailMat = new THREE.MeshStandardMaterial({
            color: railColorHex,
            roughness: railingType === 'metal' ? 0.34 : 0.56,
            metalness: railingType === 'metal' ? 0.65 : 0.08,
          });
          const inoxPostMat = new THREE.MeshStandardMaterial({
            color: '#CBD5E1',
            roughness: 0.22,
            metalness: 0.85,
          });
          const railPostMat = railingType === 'glass' ? inoxPostMat : handrailMat;
          const stairGlassMat = new THREE.MeshStandardMaterial({
            color: '#88C8E8',
            transparent: true,
            opacity: 0.44,
            roughness: 0.08,
            metalness: 0.28,
            side: THREE.DoubleSide,
          });

          const f1X = -flightW / 2 - gapW / 2;
          const f2X = flightW / 2 + gapW / 2;
          const frontStartZ = boxD / 2 - 0.06;
          const landingCenterZ = -boxD / 2 + landingD / 2;
          const slopeAngle = Math.atan2(halfRise, flightRun);
          const slopeLen = Math.hypot(flightRun, halfRise);

          const upperFloorRoomId = buildingLayouts[f + 1]?.rooms?.[0]?.id;
          // Clicking any staircase step/landing/railing opens the Staircase Customizer Menu!
          const tagStairSelect = (m: THREE.Object3D) => {
            m.userData.interiorObject = 'staircase';
          };

          // --- FLIGHT 1 (Front -> Mid-Landing, rising 0 -> halfRise) ---
          if (stairMatType === 'concrete') {
            // Solid Cast-in-Place Concrete Staircase (bê tông nguyên khối áp sát tường, cổ bậc kín + mặt bậc ốp đá!)
            const concreteUnderSlab1 = new THREE.Mesh(new THREE.BoxGeometry(flightW, 0.22, slopeLen), concreteBodyMat);
            concreteUnderSlab1.position.set(f1X, 0.12 + halfRise / 2 - 0.14, frontStartZ - flightRun / 2);
            concreteUnderSlab1.rotation.x = slopeAngle;
            tagStairSelect(concreteUnderSlab1);
            stairGroup.add(concreteUnderSlab1);
            // Solid enclosed concrete base under Flight 1 (tường gầm cầu thang bê tông)
            for (let st = 0; st < stepsPerFlight; st++) {
              const stepTopY = 0.12 + (st + 1) * stepRise;
              const sz = frontStartZ - (st + 0.5) * stepRun;
              const solidH = Math.max(0.14, stepTopY - 0.1);
              addBox(stairGroup, flightW, solidH, stepRun + 0.01, f1X, 0.1 + solidH / 2, sz, concreteBodyMat, undefined, 'staircase');
              // Granite / stone tread cap on top of concrete step
              addBox(stairGroup, flightW + 0.02, 0.045, stepRun + 0.035, f1X, stepTopY + 0.015, sz, treadMat, undefined, 'staircase');
            }
          } else {
            const spine1 = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.18, slopeLen), handrailMat);
            spine1.position.set(f1X, 0.12 + halfRise / 2 - 0.1, frontStartZ - flightRun / 2);
            spine1.rotation.x = slopeAngle;
            tagStairSelect(spine1);
            stairGroup.add(spine1);

            for (let st = 0; st < stepsPerFlight; st++) {
              const sy = 0.12 + (st + 1) * stepRise;
              const sz = frontStartZ - (st + 0.5) * stepRun;
              const tread = addBox(stairGroup, flightW, 0.07, stepRun + 0.03, f1X, sy, sz, treadMat, undefined, 'staircase');
              tagStairSelect(tread);
            }
          }

          // --- MID-LANDING PLATFORM (Chiếu nghỉ at halfRise) ---
          if (stairMatType === 'concrete') {
            addBox(stairGroup, boxW, 0.2, landingD, 0, 0.12 + halfRise - 0.08, landingCenterZ, concreteBodyMat, undefined, 'staircase');
            addBox(stairGroup, boxW + 0.02, 0.045, landingD + 0.02, 0, 0.12 + halfRise + 0.02, landingCenterZ, treadMat, undefined, 'staircase');
            // Solid concrete supporting wall flush against back stairwell wall
            addBox(stairGroup, boxW, halfRise, 0.16, 0, 0.12 + halfRise / 2, -boxD / 2 + 0.08, concreteBodyMat, undefined, 'staircase');
          } else {
            const landingMesh = addBox(stairGroup, boxW, 0.12, landingD, 0, 0.12 + halfRise - 0.02, landingCenterZ, treadMat, undefined, 'staircase');
            tagStairSelect(landingMesh);
            // Support columns under mid-landing
            addBox(stairGroup, 0.12, halfRise, 0.12, -boxW / 2 + 0.08, 0.12 + halfRise / 2, -boxD / 2 + 0.08, handrailMat, undefined, 'staircase');
            addBox(stairGroup, 0.12, halfRise, 0.12, boxW / 2 - 0.08, 0.12 + halfRise / 2, -boxD / 2 + 0.08, handrailMat, undefined, 'staircase');
          }

          // --- FLIGHT 2 (Mid-Landing -> Front Upper Floor, rising halfRise -> fH) ---
          if (stairMatType === 'concrete') {
            const concreteUnderSlab2 = new THREE.Mesh(new THREE.BoxGeometry(flightW, 0.22, slopeLen), concreteBodyMat);
            concreteUnderSlab2.position.set(f2X, 0.12 + halfRise + halfRise / 2 - 0.14, frontStartZ - flightRun / 2);
            concreteUnderSlab2.rotation.x = -slopeAngle;
            tagStairSelect(concreteUnderSlab2);
            stairGroup.add(concreteUnderSlab2);
            for (let st = 0; st < stepsPerFlight; st++) {
              const sy = 0.12 + halfRise + (st + 1) * stepRise;
              const sz = -boxD / 2 + landingD + (st + 0.5) * stepRun;
              addBox(stairGroup, flightW, stepRise + 0.08, stepRun + 0.01, f2X, sy - stepRise / 2, sz, concreteBodyMat, undefined, 'staircase');
              addBox(stairGroup, flightW + 0.02, 0.045, stepRun + 0.035, f2X, sy + 0.015, sz, treadMat, undefined, 'staircase');
            }
          } else {
            const spine2 = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.18, slopeLen), handrailMat);
            spine2.position.set(f2X, 0.12 + halfRise + halfRise / 2 - 0.1, frontStartZ - flightRun / 2);
            spine2.rotation.x = -slopeAngle;
            tagStairSelect(spine2);
            stairGroup.add(spine2);

            for (let st = 0; st < stepsPerFlight; st++) {
              const sy = 0.12 + halfRise + (st + 1) * stepRise;
              const sz = -boxD / 2 + landingD + (st + 0.5) * stepRun;
              const tread = addBox(stairGroup, flightW, 0.07, stepRun + 0.03, f2X, sy, sz, treadMat, undefined, 'staircase');
              tagStairSelect(tread);
            }
          }

          // --- REAL ARCHITECTURAL RAILINGS + HANDRAILS + NEWEL POSTS + BALUSTERS ON BOTH SIDES OF BOTH FLIGHTS + LANDING ---
          if (railingType !== 'none') {
            const railH = 0.9;
            const hrW = 0.075;
            const hrH = 0.065;
            const newelSize = railingType === 'wood' ? 0.1 : 0.068;

            const addNewelPost = (px: number, baseY: number, pz: number) => {
              addBox(stairGroup, newelSize, railH + 0.05, newelSize, px, baseY + (railH + 0.05) / 2, pz, railPostMat, undefined, 'staircase');
              // Decorative cap on top of newel post
              addBox(
                stairGroup,
                newelSize + 0.025,
                0.035,
                newelSize + 0.025,
                px,
                baseY + railH + 0.065,
                pz,
                handrailMat,
                undefined,
                'staircase'
              );
            };

            const addSlopedFlightRailing = (
              xPos: number,
              yStart: number,
              yEnd: number,
              zStart: number,
              zEnd: number
            ) => {
              const dz = zEnd - zStart;
              const dy = yEnd - yStart;
              const len = Math.hypot(dz, dy);
              // Rotation around X: positive slopeAngle tilts -Z upward when dz < 0, negative when dz > 0
              const pitch = Math.atan2(dy, Math.abs(dz)) * (dz < 0 ? 1 : -1);
              const midY = (yStart + yEnd) / 2;
              const midZ = (zStart + zEnd) / 2;

              // Substantial continuous sloped handrail bar ("tay vịn cầu thang")
              const hr = new THREE.Mesh(new THREE.BoxGeometry(hrW, hrH, len + 0.06), handrailMat);
              hr.position.set(xPos, midY + railH, midZ);
              hr.rotation.x = pitch;
              tagStairSelect(hr);
              stairGroup.add(hr);

              // Start, mid, and end newel / stanchion posts
              addNewelPost(xPos, yStart, zStart);
              addNewelPost(xPos, yEnd, zEnd);

              if (railingType === 'glass') {
                // Tempered glass balustrade panel + intermediate inox stanchion post
                const gp = new THREE.Mesh(new THREE.BoxGeometry(0.028, railH - 0.12, len - 0.04), stairGlassMat);
                gp.position.set(xPos, midY + railH / 2 + 0.02, midZ);
                gp.rotation.x = pitch;
                tagStairSelect(gp);
                stairGroup.add(gp);
                addBox(stairGroup, 0.045, railH, 0.045, xPos, midY + railH / 2, midZ, inoxPostMat, undefined, 'staircase');
              } else {
                // Vertical balusters ("con tiện gỗ / sắt") anchored cleanly on every step + bottom rail
                const balSize = railingType === 'wood' ? 0.042 : 0.026;
                const balCount = stepsPerFlight;
                for (let bi = 1; bi < balCount; bi++) {
                  const t = bi / balCount;
                  const by = yStart + dy * t;
                  const bz = zStart + dz * t;
                  addBox(stairGroup, balSize, railH, balSize, xPos, by + railH / 2, bz, railPostMat, undefined, 'staircase');
                }
                const bottomBar = new THREE.Mesh(new THREE.BoxGeometry(balSize + 0.015, 0.035, len), railPostMat);
                bottomBar.position.set(xPos, midY + 0.14, midZ);
                bottomBar.rotation.x = pitch;
                tagStairSelect(bottomBar);
                stairGroup.add(bottomBar);
                if (railingType === 'metal') {
                  const midBar = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.026, len), railPostMat);
                  midBar.position.set(xPos, midY + railH * 0.55, midZ);
                  midBar.rotation.x = pitch;
                  tagStairSelect(midBar);
                  stairGroup.add(midBar);
                }
              }
            };

            const f1ZStart = frontStartZ;
            const f1ZEnd = frontStartZ - flightRun;
            const f2ZStart = -boxD / 2 + landingD;
            const f2ZEnd = f2ZStart + flightRun;
            const stairRotY = stairGroup.rotation.y;

            // Detect which outer edges of the staircase sit flush against an exterior or room partition wall
            const f1OuterTouchesWall = isStairEdgeFlushWithWall(
              posX,
              sw.cz,
              stairRotY,
              f1X - flightW / 2,
              (f1ZStart + f1ZEnd) / 2,
              -1,
              0,
              flightRun
            );
            const f2OuterTouchesWall = isStairEdgeFlushWithWall(
              posX,
              sw.cz,
              stairRotY,
              f2X + flightW / 2,
              (f2ZStart + f2ZEnd) / 2,
              1,
              0,
              flightRun
            );
            const landBackTouchesWall = isStairEdgeFlushWithWall(
              posX,
              sw.cz,
              stairRotY,
              0,
              -boxD / 2,
              0,
              -1,
              boxW
            );
            const landLeftTouchesWall =
              f1OuterTouchesWall ||
              isStairEdgeFlushWithWall(posX, sw.cz, stairRotY, -boxW / 2, landingCenterZ, -1, 0, landingD);
            const landRightTouchesWall =
              f2OuterTouchesWall ||
              isStairEdgeFlushWithWall(posX, sw.cz, stairRotY, boxW / 2, landingCenterZ, 1, 0, landingD);

            // Flight 1: inner void edge ALWAYS has railing; outer edge ONLY when NOT flush against a wall
            addSlopedFlightRailing(f1X + flightW / 2 - 0.03, 0.12, 0.12 + halfRise, f1ZStart, f1ZEnd);
            if (!f1OuterTouchesWall) {
              addSlopedFlightRailing(f1X - flightW / 2 + 0.03, 0.12, 0.12 + halfRise, f1ZStart, f1ZEnd);
            }

            // Flight 2: inner void edge ALWAYS has railing; outer edge ONLY when NOT flush against a wall
            addSlopedFlightRailing(f2X - flightW / 2 + 0.03, 0.12 + halfRise, 0.12 + halfRise * 2, f2ZStart, f2ZEnd);
            if (!f2OuterTouchesWall) {
              addSlopedFlightRailing(f2X + flightW / 2 - 0.03, 0.12 + halfRise, 0.12 + halfRise * 2, f2ZStart, f2ZEnd);
            }

            // Mid-Landing handrail + posts + infill ONLY on edges NOT flush against a wall
            const landY = 0.12 + halfRise;
            const landBackZ = -boxD / 2 + 0.05;
            const landLeftX = -boxW / 2 + 0.05;
            const landRightX = boxW / 2 - 0.05;
            const balSize = railingType === 'wood' ? 0.042 : 0.026;

            if (!landBackTouchesWall) {
              addBox(stairGroup, boxW - 0.04, hrH, hrW, 0, landY + railH, landBackZ, handrailMat, undefined, 'staircase');
              if (railingType === 'glass') {
                addBox(stairGroup, boxW - 0.12, railH - 0.12, 0.028, 0, landY + railH / 2 + 0.02, landBackZ, stairGlassMat, undefined, 'staircase');
              } else {
                const backBals = Math.max(4, Math.round(boxW / 0.24));
                for (let bi = 1; bi < backBals; bi++) {
                  const bx = landLeftX + ((landRightX - landLeftX) * bi) / backBals;
                  addBox(stairGroup, balSize, railH, balSize, bx, landY + railH / 2, landBackZ, railPostMat, undefined, 'staircase');
                }
              }
            }
            if (!landLeftTouchesWall) {
              addBox(stairGroup, hrW, hrH, landingD, landLeftX, landY + railH, landingCenterZ, handrailMat, undefined, 'staircase');
              if (railingType === 'glass') {
                addBox(stairGroup, 0.028, railH - 0.12, landingD - 0.08, landLeftX, landY + railH / 2 + 0.02, landingCenterZ, stairGlassMat, undefined, 'staircase');
              } else {
                const sideBals = Math.max(2, Math.round(landingD / 0.24));
                for (let si = 1; si < sideBals; si++) {
                  const sz = landBackZ + ((landingD - 0.08) * si) / sideBals;
                  addBox(stairGroup, balSize, railH, balSize, landLeftX, landY + railH / 2, sz, railPostMat, undefined, 'staircase');
                }
              }
            }
            if (!landRightTouchesWall) {
              addBox(stairGroup, hrW, hrH, landingD, landRightX, landY + railH, landingCenterZ, handrailMat, undefined, 'staircase');
              if (railingType === 'glass') {
                addBox(stairGroup, 0.028, railH - 0.12, landingD - 0.08, landRightX, landY + railH / 2 + 0.02, landingCenterZ, stairGlassMat, undefined, 'staircase');
              } else {
                const sideBals = Math.max(2, Math.round(landingD / 0.24));
                for (let si = 1; si < sideBals; si++) {
                  const sz = landBackZ + ((landingD - 0.08) * si) / sideBals;
                  addBox(stairGroup, balSize, railH, balSize, landRightX, landY + railH / 2, sz, railPostMat, undefined, 'staircase');
                }
              }
            }
            if (!landBackTouchesWall || !landLeftTouchesWall) {
              addNewelPost(landLeftX, landY, landBackZ);
            }
            if (!landBackTouchesWall || !landRightTouchesWall) {
              addNewelPost(landRightX, landY, landBackZ);
            }
          }

          houseGroup.add(stairGroup);

          // Label for staircase in cutaway & inside modes (clicking label opens Staircase Customizer!)
          if ((cameraViewMode === 'cutaway' && isCutawayTop) || (cameraViewMode === 'inside' && activeRoomObj?.floor === f + 1)) {
            const matLabel =
              stairMatType === 'concrete'
                ? 'Bê tông'
                : stairMatType === 'glass'
                ? 'Kính'
                : stairMatType === 'stone'
                ? 'Đá'
                : stairMatType === 'steel'
                ? 'Sắt'
                : 'Gỗ';
            // Show staircase label ONLY in Cutaway (clamped cleanly inside floor bounds so it NEVER clips at screen edge!)
            if (cameraViewMode === 'cutaway') {
              const stairDisplayW = Math.round(boxW * 10) / 10;
              const stairLabel = createRoomLabelSprite(
                `Cầu thang (${matLabel})`,
                `Rộng ${stairDisplayW}m • Bấm để chỉnh`,
                0.54
              );
              const safeStairX = Math.max(fLeftX + 1.15, Math.min(fRightX - 1.15, posX));
              const safeStairZ = Math.max(fBackZ + 0.95, Math.min(fFrontZ - 0.95, sw.cz));
              stairLabel.position.set(safeStairX, yBase + wallDisplayH + 0.48, safeStairZ);
              stairLabel.userData.interiorObject = 'staircase';
              houseGroup.add(stairLabel);
            }
            void upperFloorRoomId;
          }
        } else if (floors > 1 && sw && f > 0) {
          // ================= TOP FLOOR STAIRWELL ARRIVAL LANDING (Lối lên cầu thang mở thẳng ra hành lang / sảnh — KHÔNG bao giờ bị tường chia đôi!) =================
          const arrivalGroup = new THREE.Group();
          const corrIsLeft = Boolean(floorCorr && floorCorr.cx < sw.cx - 0.25 && Math.abs(floorCorr.cz - sw.cz) < Math.max(sw.depth, floorCorr.depth) * 0.65);
          const corrIsRight = Boolean(floorCorr && floorCorr.cx > sw.cx + 0.25 && Math.abs(floorCorr.cz - sw.cz) < Math.max(sw.depth, floorCorr.depth) * 0.65);
          const corrIsFront = Boolean(floorCorr && floorCorr.cz > sw.cz + 0.25 && Math.abs(floorCorr.cx - sw.cx) < Math.max(sw.width, floorCorr.width) * 0.65);
          const corrIsBack = Boolean(floorCorr && floorCorr.cz < sw.cz - 0.25 && Math.abs(floorCorr.cx - sw.cx) < Math.max(sw.width, floorCorr.width) * 0.65);

          // Determine unobstructed exit direction (+Z local of arrivalGroup): prioritize real corridor, else open interior center of floor!
          let exitRotY = 0; // +Z (front)
          let isHorizontal = false;
          if (corrIsLeft) {
            exitRotY = -Math.PI / 2;
            isHorizontal = true;
          } else if (corrIsRight) {
            exitRotY = Math.PI / 2;
            isHorizontal = true;
          } else if (corrIsFront) {
            exitRotY = 0;
            isHorizontal = false;
          } else if (corrIsBack) {
            exitRotY = Math.PI;
            isHorizontal = false;
          } else if (sw.orientation === 'center-band') {
            exitRotY = sw.cx > fCx ? -Math.PI / 2 : Math.PI / 2;
            isHorizontal = true;
          } else if (sw.cx < fCx - 0.45) {
            exitRotY = Math.PI / 2; // Open toward floor interior (+X)
            isHorizontal = true;
          } else if (sw.cx > fCx + 0.45) {
            exitRotY = -Math.PI / 2; // Open toward floor interior (-X)
            isHorizontal = true;
          } else {
            exitRotY = sw.cz < fCz ? 0 : Math.PI;
            isHorizontal = false;
          }

          // Strictly clamp arrival stairwell box INSIDE sw bounds so it NEVER penetrates adjacent room partition walls!
          const availW = Math.max(1.05, (isHorizontal ? sw.depth : sw.width) - 0.24);
          const availD = Math.max(1.25, (isHorizontal ? sw.width : sw.depth) - 0.24);
          const boxW = Math.min(2.3, availW);
          const boxD = Math.min(3.1, availD);
          const entryInset = Math.max(0, (availD - boxD) / 2);
          const posX =
            exitRotY === -Math.PI / 2
              ? sw.cx + entryInset
              : exitRotY === Math.PI / 2
              ? sw.cx - entryInset
              : sw.cx;
          arrivalGroup.position.set(posX, yBase, sw.cz);
          arrivalGroup.rotation.y = exitRotY;

          const stairMatType = config.stairMaterial || 'wood';
          const treadColor =
            interiorCfg.stairTreadColor ||
            (stairMatType === 'glass'
              ? '#AEE0F5'
              : stairMatType === 'stone'
              ? '#EAE8E2'
              : stairMatType === 'steel'
              ? '#33383F'
              : '#C99B6B');
          const treadMat = new THREE.MeshStandardMaterial({ color: treadColor, roughness: 0.55, metalness: 0.12 });
          const railingType = config.stairRailing || 'glass';
          const railColorHex =
            interiorCfg.stairRailingColor ||
            (railingType === 'wood' ? '#9C663B' : railingType === 'glass' ? '#A96E3C' : '#26292E');
          const handrailMat = new THREE.MeshStandardMaterial({
            color: railColorHex,
            roughness: railingType === 'metal' ? 0.34 : 0.56,
            metalness: railingType === 'metal' ? 0.65 : 0.08,
          });
          const arrInoxMat = new THREE.MeshStandardMaterial({ color: '#CBD5E1', roughness: 0.22, metalness: 0.85 });
          const arrPostMat = railingType === 'glass' ? arrInoxMat : handrailMat;
          const stairGlassMat = new THREE.MeshStandardMaterial({
            color: '#88C8E8',
            transparent: true,
            opacity: 0.44,
            roughness: 0.08,
            side: THREE.DoubleSide,
          });

          // Dark recessed stairwell void opening on Floor f+1 floor slab
          const voidMat = new THREE.MeshStandardMaterial({ color: '#1F2937', roughness: 0.9 });
          addBox(arrivalGroup, boxW, 0.04, boxD, 0, 0.13, 0, voidMat, undefined, 'staircase');

          // Top 5 arriving steps visibly coming UP from Floor f into this Floor f+1 landing!
          const flightW = Math.max(0.68, (boxW - 0.14) / 2);
          const f2X = flightW / 2 + 0.07;
          for (let st = 0; st < 5; st++) {
            const stepY = 0.11 - st * 0.18;
            const stepZ = boxD / 2 - 0.22 - st * 0.28;
            addBox(arrivalGroup, flightW, 0.06, 0.26, f2X, stepY, stepZ, treadMat, undefined, 'staircase');
          }
          // Arrival threshold strip at the open front landing side (+Z)
          addBox(arrivalGroup, boxW + 0.1, 0.03, 0.28, 0, 0.14, boxD / 2 + 0.14, treadMat, undefined, 'staircase');

          // Safety railing ONLY on open drop sides around stairwell (skip edges flush against exterior or enclosed room walls; Front arrival stays OPEN!)
          if (railingType !== 'none') {
            const railH = 0.92;
            const hrW = 0.075;
            const hrH = 0.065;
            const postSz = railingType === 'wood' ? 0.1 : 0.068;
            const arrBackWall = isStairEdgeFlushWithWall(posX, sw.cz, exitRotY, 0, -boxD / 2, 0, -1, boxW);
            const arrLeftWall = isStairEdgeFlushWithWall(posX, sw.cz, exitRotY, -boxW / 2, 0, -1, 0, boxD);
            const arrRightWall = isStairEdgeFlushWithWall(posX, sw.cz, exitRotY, boxW / 2, 0, 1, 0, boxD);
            const balSz = railingType === 'wood' ? 0.042 : 0.026;

            if (!arrBackWall) {
              addBox(arrivalGroup, boxW + 0.04, hrH, hrW, 0, 0.14 + railH, -boxD / 2, handrailMat, undefined, 'staircase');
              if (railingType === 'glass') {
                addBox(arrivalGroup, boxW - 0.1, railH - 0.12, 0.028, 0, 0.14 + railH / 2 + 0.02, -boxD / 2, stairGlassMat, undefined, 'staircase');
              } else {
                const backCnt = Math.max(4, Math.round(boxW / 0.24));
                for (let bi = 1; bi < backCnt; bi++) {
                  const bx = -boxW / 2 + (boxW * bi) / backCnt;
                  addBox(arrivalGroup, balSz, railH, balSz, bx, 0.14 + railH / 2, -boxD / 2, arrPostMat, undefined, 'staircase');
                }
                if (railingType === 'metal') {
                  addBox(arrivalGroup, boxW, 0.026, 0.026, 0, 0.14 + railH * 0.55, -boxD / 2, arrPostMat, undefined, 'staircase');
                }
              }
            }
            if (!arrLeftWall) {
              addBox(arrivalGroup, hrW, hrH, boxD + 0.04, -boxW / 2, 0.14 + railH, 0, handrailMat, undefined, 'staircase');
              if (railingType === 'glass') {
                addBox(arrivalGroup, 0.028, railH - 0.12, boxD - 0.1, -boxW / 2, 0.14 + railH / 2 + 0.02, 0, stairGlassMat, undefined, 'staircase');
              } else {
                const sideCnt = Math.max(4, Math.round(boxD / 0.24));
                for (let si = 1; si < sideCnt; si++) {
                  const sz = -boxD / 2 + (boxD * si) / sideCnt;
                  addBox(arrivalGroup, balSz, railH, balSz, -boxW / 2, 0.14 + railH / 2, sz, arrPostMat, undefined, 'staircase');
                }
                if (railingType === 'metal') {
                  addBox(arrivalGroup, 0.026, 0.026, boxD, -boxW / 2, 0.14 + railH * 0.55, 0, arrPostMat, undefined, 'staircase');
                }
              }
            }
            if (!arrRightWall) {
              addBox(arrivalGroup, hrW, hrH, boxD + 0.04, boxW / 2, 0.14 + railH, 0, handrailMat, undefined, 'staircase');
              if (railingType === 'glass') {
                addBox(arrivalGroup, 0.028, railH - 0.12, boxD - 0.1, boxW / 2, 0.14 + railH / 2 + 0.02, 0, stairGlassMat, undefined, 'staircase');
              } else {
                const sideCnt = Math.max(4, Math.round(boxD / 0.24));
                for (let si = 1; si < sideCnt; si++) {
                  const sz = -boxD / 2 + (boxD * si) / sideCnt;
                  addBox(arrivalGroup, balSz, railH, balSz, boxW / 2, 0.14 + railH / 2, sz, arrPostMat, undefined, 'staircase');
                }
                if (railingType === 'metal') {
                  addBox(arrivalGroup, 0.026, 0.026, boxD, boxW / 2, 0.14 + railH * 0.55, 0, arrPostMat, undefined, 'staircase');
                }
              }
            }
            // Corner newel posts ONLY at corners connected to at least one drawn guard rail
            const arrCorners: Array<[number, number, boolean]> = [
              [-boxW / 2, -boxD / 2, !arrBackWall || !arrLeftWall],
              [boxW / 2, -boxD / 2, !arrBackWall || !arrRightWall],
              [-boxW / 2, boxD / 2, !arrLeftWall],
              [boxW / 2, boxD / 2, !arrRightWall],
            ];
            arrCorners.forEach(([px, pz, showPost]) => {
              if (!showPost) return;
              addBox(arrivalGroup, postSz, railH + 0.04, postSz, px, 0.14 + (railH + 0.04) / 2, pz, arrPostMat, undefined, 'staircase');
              addBox(arrivalGroup, postSz + 0.025, 0.035, postSz + 0.025, px, 0.14 + railH + 0.055, pz, handrailMat, undefined, 'staircase');
            });
          }
          houseGroup.add(arrivalGroup);

          if ((cameraViewMode === 'cutaway' && isCutawayTop) || (cameraViewMode === 'inside' && activeRoomObj?.floor === f + 1)) {
            const arrLabel = createRoomLabelSprite(
              `Lối lên Cầu thang (Từ Tầng ${f})`,
              `Bấm để tùy chỉnh • Rộng ${sw.width}m`,
              cameraViewMode === 'cutaway' ? 0.62 : 0.52
            );
            arrLabel.position.set(sw.cx, yBase + (cameraViewMode === 'cutaway' ? wallDisplayH + 0.45 : 2.1), sw.cz);
            arrLabel.userData.interiorObject = 'staircase';
            houseGroup.add(arrLabel);
          }
        }

        // ================= BUILT-IN FAMILY ELEVATOR SHAFT (THANG MÁY GIA ĐÌNH XUYÊN TẦNG) =================
        if (config.hasElevator && sw) {
          const elevW = 1.28;
          const elevD = 1.28;
          const elevH = isCutawayTop ? wallDisplayH : fH;
          // Collision-free elevator placement:
          // Prefer placing the elevator directly behind the staircase (same X shaft column, zero room intrusion!),
          // or test left/right of stairwell and pick the candidate with ZERO overlap against any enclosed room!
          const floorRooms = floorLayout?.rooms || [];
          const overlapsAnyRoom = (cx: number, cz: number): boolean => {
            const eMinX = cx - elevW / 2 + 0.08;
            const eMaxX = cx + elevW / 2 - 0.08;
            const eMinZ = cz - elevD / 2 + 0.08;
            const eMaxZ = cz + elevD / 2 - 0.08;
            return floorRooms.some((rm) => {
              if (rm.type === 'hallway' || rm.type === 'garage-room') return false;
              const rMinX = rm.cx - rm.width / 2;
              const rMaxX = rm.cx + rm.width / 2;
              const rMinZ = rm.cz - rm.depth / 2;
              const rMaxZ = rm.cz + rm.depth / 2;
              return eMinX < rMaxX && eMaxX > rMinX && eMinZ < rMaxZ && eMaxZ > rMinZ;
            });
          };
          const inFloorBounds = (cx: number, cz: number): boolean =>
            cx - elevW / 2 >= fLeftX + wallT + 0.04 &&
            cx + elevW / 2 <= fRightX - wallT - 0.04 &&
            cz - elevD / 2 >= fBackZ + wallT + 0.04 &&
            cz + elevD / 2 <= fFrontZ - wallT - 0.04;

          const candidates: Array<[number, number]> = [
            // 1. Directly behind stairwell along the exact same vertical shaft column (ideal for wide villas!)
            [sw.cx, sw.cz - sw.depth / 2 - elevD / 2 - 0.08],
            // 2. Directly in front of stairwell (when stairwell is tucked at rear wall, e.g. Floor 1 garage)
            [sw.cx, sw.cz + sw.depth / 2 + elevD / 2 + 0.08],
            // 3. Beside stairwell toward center
            [
              sw.cx < fCx
                ? Math.min(fRightX - elevW / 2 - 0.25, sw.cx + sw.width / 2 + elevW / 2 + 0.06)
                : Math.max(fLeftX + elevW / 2 + 0.25, sw.cx - sw.width / 2 - elevW / 2 - 0.06),
              sw.cz,
            ],
            // 4. Opposite side of stairwell
            [
              sw.cx < fCx
                ? Math.max(fLeftX + elevW / 2 + 0.25, sw.cx - sw.width / 2 - elevW / 2 - 0.06)
                : Math.min(fRightX - elevW / 2 - 0.25, sw.cx + sw.width / 2 + elevW / 2 + 0.06),
              sw.cz,
            ],
          ];
          const chosenPos =
            candidates.find(([cx, cz]) => inFloorBounds(cx, cz) && !overlapsAnyRoom(cx, cz)) ||
            candidates.find(([cx, cz]) => inFloorBounds(cx, cz)) ||
            candidates[2];
          const [elevX, elevZ] = chosenPos;
          const elevGroup = new THREE.Group();
          elevGroup.position.set(elevX, yBase, elevZ);

          const elevSteelMat = new THREE.MeshStandardMaterial({ color: '#D1D5DB', roughness: 0.22, metalness: 0.85 });
          const elevGlassMat = new THREE.MeshStandardMaterial({
            color: '#93C5FD',
            transparent: true,
            opacity: 0.34,
            roughness: 0.08,
            metalness: 0.3,
          });
          const ledIndicatorMat = new THREE.MeshStandardMaterial({
            color: '#FBBF24',
            emissive: '#F59E0B',
            emissiveIntensity: 1.6,
          });

          // 4 aluminum shaft corner posts
          [-elevW / 2 + 0.04, elevW / 2 - 0.04].forEach((px) => {
            [-elevD / 2 + 0.04, elevD / 2 - 0.04].forEach((pz) => {
              addBox(elevGroup, 0.08, elevH, 0.08, px, 0.1 + elevH / 2, pz, frameMat, undefined, 'staircase');
            });
          });
          // Panoramic glass side & back shaft panels
          addBox(elevGroup, elevW - 0.1, elevH, 0.03, 0, 0.1 + elevH / 2, -elevD / 2 + 0.02, elevGlassMat, undefined, 'staircase');
          addBox(elevGroup, 0.03, elevH, elevD - 0.1, -elevW / 2 + 0.02, 0.1 + elevH / 2, 0, elevGlassMat, undefined, 'staircase');
          addBox(elevGroup, 0.03, elevH, elevD - 0.1, elevW / 2 - 0.02, 0.1 + elevH / 2, 0, elevGlassMat, undefined, 'staircase');
          // Front stainless-steel 2-leaf elevator doors + header + glowing digital floor LED & call buttons
          const doorH = Math.min(elevH - 0.22, 2.15);
          addBox(elevGroup, elevW * 0.44, doorH, 0.05, -elevW * 0.225, 0.1 + doorH / 2, elevD / 2 - 0.02, elevSteelMat, undefined, 'staircase');
          addBox(elevGroup, elevW * 0.44, doorH, 0.05, elevW * 0.225, 0.1 + doorH / 2, elevD / 2 - 0.02, elevSteelMat, undefined, 'staircase');
          addBox(elevGroup, elevW, 0.22, 0.08, 0, 0.1 + doorH + 0.11, elevD / 2 - 0.02, frameMat, undefined, 'staircase');
          addBox(elevGroup, 0.24, 0.09, 0.03, 0, 0.1 + doorH + 0.11, elevD / 2 + 0.03, ledIndicatorMat, undefined, 'staircase');
          addBox(elevGroup, 0.08, 0.2, 0.03, elevW / 2 - 0.08, 1.15, elevD / 2 + 0.03, elevSteelMat, undefined, 'staircase');
          houseGroup.add(elevGroup);

          if ((cameraViewMode === 'cutaway' && isCutawayTop) || (cameraViewMode === 'inside' && activeRoomObj?.floor === f + 1)) {
            const elLabel = createRoomLabelSprite('Thang máy gia đình', `Tầng ${f + 1}/${floors} • Lồng kính Inox`, 0.52);
            elLabel.position.set(elevX, yBase + (cameraViewMode === 'cutaway' ? wallDisplayH + 0.45 : 2.2), elevZ);
            elLabel.userData.interiorObject = 'staircase';
            houseGroup.add(elLabel);
          }
        }

        // Render Central Corridor floor strip & label when present on upper floors!
        const corr = floorLayout?.corridor;
        if (corr) {
          const corrFloorMat = new THREE.MeshStandardMaterial({ color: '#EAE5DC', roughness: 0.72 });
          addBox(houseGroup, corr.width - 0.1, 0.015, corr.depth - 0.08, corr.cx, yBase + 0.125, corr.cz, corrFloorMat);
          if (cameraViewMode === 'cutaway' && isCutawayTop) {
            const corrWidthM = Math.round(Math.min(corr.width, corr.depth) * 10) / 10;
            const corrLabel = createRoomLabelSprite(
              'Hành lang chung',
              `Rộng ${corrWidthM}m • Kết nối mọi phòng`,
              0.55
            );
            corrLabel.position.set(corr.cx, yBase + wallDisplayH + 0.35, corr.cz);
            houseGroup.add(corrLabel);
          }
        }

        // Render EVERY room computed by computeBuildingLayout(config)
        const removedWallSet = new Set(interiorCfg.removedWalls || []);
        const punchedWallSet = new Set(interiorCfg.punchedWalls || []);
        const manualDoorsOnFloor = (interiorCfg.placedItems || []).filter(
          (it) => it.floor === f + 1 && (it.kind === 'door-single' || it.kind === 'door-double')
        );
        // Single-Wall Shared Boundary Deduplication:
        // Tracks every interior partition span already claimed on this floor (even when punched/removed/doored!)
        // so two adjacent rooms NEVER draw 2 overlapping walls on top of each other!
        const claimedPartitionSpans: Array<{ axis: 'x' | 'z'; fixed: number; start: number; end: number }> = [];

        // Helper to render ONE independently selectable/removable/punchable/resizable wall segment (supports tường lửng & lan can!)
        const addPartitionSegment = (
          segId: string,
          axis: 'x' | 'z',
          cx: number,
          cz: number,
          length: number,
          roomIdForResize: string
        ) => {
          if (length < 0.12) return;
          const rawStart = (axis === 'x' ? cx : cz) - length / 2;
          const rawEnd = (axis === 'x' ? cx : cz) + length / 2;
          const rawFixed = axis === 'x' ? cz : cx;

          // Subtract any co-linear span already claimed by an adjacent room's shared wall
          let remainingSpans: Array<[number, number]> = [[rawStart, rawEnd]];
          for (const prev of claimedPartitionSpans) {
            if (prev.axis !== axis || Math.abs(prev.fixed - rawFixed) > 0.18) continue;
            const nextRem: Array<[number, number]> = [];
            for (const [rs, re] of remainingSpans) {
              if (prev.end <= rs + 0.04 || prev.start >= re - 0.04) {
                nextRem.push([rs, re]);
              } else {
                if (prev.start - rs >= 0.12) nextRem.push([rs, prev.start]);
                if (re - prev.end >= 0.12) nextRem.push([prev.end, re]);
              }
            }
            remainingSpans = nextRem;
            if (remainingSpans.length === 0) break;
          }
          if (remainingSpans.length === 0) return;

          // If split into multiple non-overlapping sub-spans, render EVERY unclaimed sub-span cleanly (never drop a tail piece!)
          if (remainingSpans.length > 1) {
            for (let si = 0; si < remainingSpans.length; si++) {
              const [s, e] = remainingSpans[si];
              const subLen = e - s;
              const subMid = (s + e) / 2;
              addPartitionSegment(
                si === 0 ? segId : `${segId}-p${si}`,
                axis,
                axis === 'x' ? subMid : cx,
                axis === 'x' ? cz : subMid,
                subLen,
                roomIdForResize
              );
            }
            return;
          }

          // Claim this span immediately (even if removed/punched!) so an adjacent room never draws a duplicate wall behind it
          const [s0, e0] = remainingSpans[0];
          claimedPartitionSpans.push({ axis, fixed: rawFixed, start: s0, end: e0 });
          if (removedWallSet.has(segId)) return;

          length = e0 - s0;
          if (axis === 'x') cx = (s0 + e0) / 2;
          else cz = (s0 + e0) / 2;
          if (length < 0.12) return;
          const wCust = wallCustomsMap[segId];
          const effLen = Math.max(0.25, length * (wCust?.lengthScale ?? 1));
          const align = wCust?.align ?? 'start';
          const shiftAlongAxis =
            align === 'start' ? -(length - effLen) / 2 : align === 'end' ? (length - effLen) / 2 : 0;
          const effCx = axis === 'x' ? cx + shiftAlongAxis : cx;
          const effCz = axis === 'z' ? cz + shiftAlongAxis : cz;
          const effH = wCust?.height != null ? Math.max(0.15, Math.min(partH, wCust.height)) : partH;
          const effMid = yBase + 0.1 + effH / 2;
          const isPunched = punchedWallSet.has(segId) && effLen >= 1.5;

          const drawSolid = (scx: number, scz: number, sLen: number) => {
            const w = axis === 'x' ? sLen : 0.1;
            const d = axis === 'x' ? 0.1 : sLen;
            // Record solid interior partition obstacle with exact segment length (0.0m parallel pad) & crisp 0.14m perpendicular stop so open 0.70m+ WC/room doorways are effortlessly walkable!
            if (effH >= 0.7) {
              const halfX = axis === 'x' ? Math.max(0.04, sLen / 2 - 0.02) : 0.14;
              const halfZ = axis === 'x' ? 0.14 : Math.max(0.04, sLen / 2 - 0.02);
              builtInObstaclesRef.current.push({
                floor: f + 1,
                minX: scx - halfX,
                maxX: scx + halfX,
                minZ: scz - halfZ,
                maxZ: scz + halfZ,
                solid: true,
              });
            }
            const segMatType = wCust?.material || 'default';
            if (segMatType === 'glass') {
              const gMat = new THREE.MeshPhysicalMaterial({
                color: '#DFF2FA',
                transparent: true,
                opacity: 0.32,
                roughness: 0.04,
                metalness: 0.05,
                clearcoat: 1.0,
              });
              const mFrame = new THREE.MeshStandardMaterial({ color: '#2B3038', roughness: 0.35, metalness: 0.6 });
              const gw = axis === 'x' ? sLen : 0.035;
              const gd = axis === 'x' ? 0.035 : sLen;
              const gMesh = addBox(houseGroup, gw, effH - 0.08, gd, scx, effMid, scz, gMat, undefined, 'interiorWall');
              gMesh.userData.wallId = segId;
              gMesh.userData.wallRoomId = roomIdForResize;
              // Top & bottom aluminum rails + mullions
              const topR = addBox(houseGroup, axis === 'x' ? sLen : 0.06, 0.05, axis === 'x' ? 0.06 : sLen, scx, yBase + 0.1 + effH - 0.025, scz, mFrame, undefined, 'interiorWall');
              const botR = addBox(houseGroup, axis === 'x' ? sLen : 0.06, 0.06, axis === 'x' ? 0.06 : sLen, scx, yBase + 0.13, scz, mFrame, undefined, 'interiorWall');
              topR.userData.wallId = segId;
              botR.userData.wallId = segId;
              const panels = Math.max(2, Math.round(sLen / 0.95));
              for (let p = 0; p <= panels; p++) {
                const offset = -sLen / 2 + (p * sLen) / panels;
                const mx = axis === 'x' ? scx + offset : scx;
                const mz = axis === 'x' ? scz : scz + offset;
                const post = addBox(houseGroup, 0.045, effH, 0.045, mx, effMid, mz, mFrame, undefined, 'interiorWall');
                post.userData.wallId = segId;
              }
            } else if (segMatType === 'wood-slat') {
              const slatMat = new THREE.MeshStandardMaterial({ color: '#8B5A2B', roughness: 0.52, metalness: 0.06 });
              const topB = addBox(houseGroup, w, 0.07, d, scx, yBase + 0.1 + effH - 0.035, scz, slatMat, undefined, 'interiorWall');
              const botB = addBox(houseGroup, w, 0.07, d, scx, yBase + 0.135, scz, slatMat, undefined, 'interiorWall');
              topB.userData.wallId = segId;
              botB.userData.wallId = segId;
              const slats = Math.max(4, Math.round(sLen / 0.16));
              for (let s = 0; s < slats; s++) {
                const offset = -sLen / 2 + 0.08 + (s * Math.max(0.05, sLen - 0.16)) / Math.max(1, slats - 1);
                const sx = axis === 'x' ? scx + offset : scx;
                const sz = axis === 'x' ? scz : scz + offset;
                const sl = addBox(houseGroup, axis === 'x' ? 0.055 : 0.09, effH, axis === 'x' ? 0.09 : 0.055, sx, effMid, sz, slatMat, undefined, 'interiorWall');
                sl.userData.wallId = segId;
              }
            } else {
              const segBrickTexInfo =
                segMatType === 'brick'
                  ? resolveSurfaceTexture(['item-partition-brick', 'partition-brick'], 1.2)
                  : undefined;
              const segBrickTex = segBrickTexInfo
                ? loadRealPhotoTexture(segBrickTexInfo.url, sLen / segBrickTexInfo.repeatM, effH / segBrickTexInfo.repeatM)
                : null;
              let defaultSegMat: THREE.Material = interiorWallMat;
              if (segMatType === 'default' && (wCust?.color || wCust?.wallpaper)) {
                const segWp = wCust.wallpaper;
                if (segWp && segWp !== 'none') {
                  const segWpInfo = resolveSurfaceTexture([`wp-${segWp}`, segWp], 1.2);
                  const segWpTex = segWpInfo
                    ? loadRealPhotoTexture(segWpInfo.url, sLen / segWpInfo.repeatM, effH / segWpInfo.repeatM)
                    : createWallpaperTexture(segWp, wCust.color || config.interiorWallColor || '#F7F4EC');
                  defaultSegMat = new THREE.MeshStandardMaterial({
                    color: '#FFFFFF',
                    map: segWpTex || undefined,
                    bumpMap: segWpInfo ? segWpTex || undefined : undefined,
                    bumpScale: segWpInfo ? 0.02 : 0,
                    roughness: segWp === 'vertical-wood' ? 0.65 : 0.84,
                  });
                } else if (wCust.color) {
                  defaultSegMat = new THREE.MeshStandardMaterial({
                    color: wCust.color,
                    roughness: 0.88,
                    metalness: 0.0,
                  });
                }
              }
              const matToUse =
                segMatType === 'gypsum'
                  ? new THREE.MeshStandardMaterial({ color: wCust?.color || '#F8F7F4', roughness: 0.92, metalness: 0.0 })
                  : segMatType === 'brick'
                  ? new THREE.MeshStandardMaterial({
                      color: segBrickTex ? '#FFFFFF' : wCust?.color || '#B35B3F',
                      map: segBrickTex || undefined,
                      bumpMap: segBrickTex || undefined,
                      bumpScale: segBrickTex ? 0.045 : 0,
                      roughness: 0.86,
                      metalness: 0.02,
                    })
                  : defaultSegMat;
              const mesh = addBox(houseGroup, w, effH, d, scx, effMid, scz, matToUse, undefined, 'interiorWall');
              mesh.userData.wallId = segId;
              mesh.userData.wallRoomId = roomIdForResize;
              if (segMatType === 'brick' && !segBrickTex) {
                // Subtle mortar bands so brick wall reads clearly in 3D
                const mortarMat = new THREE.MeshStandardMaterial({ color: '#D6CEC3', roughness: 0.95 });
                const rows = Math.max(3, Math.floor(effH / 0.24));
                for (let r = 1; r < rows; r++) {
                  const ry = yBase + 0.1 + r * (effH / rows);
                  const band = addBox(houseGroup, axis === 'x' ? sLen : 0.108, 0.016, axis === 'x' ? 0.108 : sLen, scx, ry, scz, mortarMat, undefined, 'interiorWall');
                  band.userData.wallId = segId;
                }
              }
            }
            if (wCust?.railing && wCust.railing !== 'none' && effH < partH - 0.2) {
              const railTopH = effH <= 0.4 ? 0.9 : Math.max(0.42, Math.min(0.85, 1.35 - effH * 0.45));
              renderWallRailing(segId, axis, scx, scz, sLen, yBase + 0.1 + effH, railTopH, wCust.railing);
            }
          };

          // Collect ALL real openings on this wall: punchedWallSet, manual doors, AND automatic stairwell clearance (so NO partition wall can EVER grow between two stair flights!)
          const segStart = (axis === 'x' ? effCx : effCz) - effLen / 2;
          const segEnd = (axis === 'x' ? effCx : effCz) + effLen / 2;
          const segFixed = axis === 'x' ? effCz : effCx;
          const openings: Array<[number, number]> = [];

          if (sw && floors > 1) {
            const swFixedMin = (axis === 'x' ? sw.cz - sw.depth / 2 : sw.cx - sw.width / 2) + 0.08;
            const swFixedMax = (axis === 'x' ? sw.cz + sw.depth / 2 : sw.cx + sw.width / 2) - 0.08;
            const swAlongMin = (axis === 'x' ? sw.cx - sw.width / 2 : sw.cz - sw.depth / 2) - 0.06;
            const swAlongMax = (axis === 'x' ? sw.cx + sw.width / 2 : sw.cz + sw.depth / 2) + 0.06;
            // Carve out any wall slicing THROUGH the stairwell interior (between flights!) or blocking top-floor landing exit!
            if (segFixed > swFixedMin && segFixed < swFixedMax) {
              const oStart = Math.max(segStart, swAlongMin);
              const oEnd = Math.min(segEnd, swAlongMax);
              if (oEnd - oStart >= 0.2) {
                openings.push([oStart, oEnd]);
              }
            }
          }

          if (isPunched) {
            const gap = Math.min(1.2, effLen * 0.42);
            const mid = (segStart + segEnd) / 2;
            openings.push([mid - gap / 2, mid + gap / 2]);
          }

          for (const md of manualDoorsOnFloor) {
            const mdFixed = axis === 'x' ? md.z : md.x;
            const mdAlong = axis === 'x' ? md.x : md.z;
            if (Math.abs(mdFixed - segFixed) > 0.42) continue;
            const baseDoorW = md.kind === 'door-double' ? 1.55 : 0.95;
            const openW = Math.min(effLen - 0.12, baseDoorW * (md.scaleW || 1));
            const oStart = Math.max(segStart, mdAlong - openW / 2);
            const oEnd = Math.min(segEnd, mdAlong + openW / 2);
            if (oEnd - oStart >= 0.35) {
              openings.push([oStart, oEnd]);
            }
          }

          if (openings.length > 0) {
            openings.sort((a, b) => a[0] - b[0]);
            const merged: Array<[number, number]> = [];
            for (const op of openings) {
              if (merged.length === 0 || op[0] > merged[merged.length - 1][1]) {
                merged.push([op[0], op[1]]);
              } else {
                merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], op[1]);
              }
            }
            let cursor = segStart;
            for (const [oStart, oEnd] of merged) {
              const pieceLen = oStart - cursor;
              if (pieceLen >= 0.12) {
                const pieceMid = cursor + pieceLen / 2;
                if (axis === 'x') drawSolid(pieceMid, effCz, pieceLen);
                else drawSolid(effCx, pieceMid, pieceLen);
              }
              cursor = Math.max(cursor, oEnd);
            }
            const tailLen = segEnd - cursor;
            if (tailLen >= 0.12) {
              const tailMid = cursor + tailLen / 2;
              if (axis === 'x') drawSolid(tailMid, effCz, tailLen);
              else drawSolid(effCx, tailMid, tailLen);
            }
          } else {
            drawSolid(effCx, effCz, effLen);
          }
        };
        if (floorLayout && !isFullyOpenRooftop && !previewEmptyShowcase) {
          const placedCutawayLabels: Array<{ x: number; y: number; z: number }> = [];
          floorLayout.rooms.forEach((room) => {
            const rw = Math.max(1.2, room.width);
            const rd = Math.max(1.3, room.depth);
            const wallId = `wall-${room.id}`;
            const isWallRemoved = removedWallSet.has(wallId);

            // Smart Architectural Partition Walls:
            // - Public open-plan spaces (living, altar, kitchen) & Open-air laundry/terrace spaces: NO solid enclosing walls!
            // - Private rooms (bedroom, study, gym, closed storage): clean enclosure walls on interior edges with doorway gap!
            const isOpenAirRoom =
              room.type === 'balcony' ||
              room.type === 'skylight' ||
              /phơi|sân phơi|không gian mở|sân thượng|ban công|lô gia|logia/i.test(room.label);
            const isPrivateRoom =
              !isOpenAirRoom &&
              (room.type === 'bedroom' ||
                room.type === 'study' ||
                room.type === 'gym' ||
                room.type === 'storage' ||
                room.type === 'laundry' ||
                room.type === 'dressing' ||
                room.type === 'entertainment' ||
                room.type === 'kids');
            const floorRoomSpecs = getFloorRoomSpecs(config, f + 1);
            const curRoomSpec = floorRoomSpecs.find((sp) => sp.id === room.id);
            const curRoomWeight = curRoomSpec?.weight ?? 1.0;

              // Auto 1.1m safety railing along open exterior edges of Ban công sau / Sân phơi!
              if (isOpenAirRoom && room.type === 'balcony' && room.cz - rd / 2 <= fBackZ + 0.45) {
                const railStyle = interiorCfg.balconyRailingStyle || 'glass';
                const railColor = interiorCfg.balconyRailingColor || (railStyle === 'wood' ? '#8B5A2B' : '#26292E');
                const rH = 1.1;
                const railZ = room.cz - rd / 2 + 0.08;
                const railLen = Math.max(0.8, rw - 0.16);
                const postMat = new THREE.MeshStandardMaterial({
                  color: railColor,
                  roughness: railStyle === 'wood' ? 0.6 : 0.35,
                  metalness: railStyle === 'wood' ? 0.05 : 0.65,
                });
                // Top handrail, mid bar & bottom curb
                addBox(houseGroup, railLen, 0.06, 0.075, room.cx, yBase + 0.1 + rH, railZ, postMat);
                addBox(houseGroup, railLen, 0.065, 0.08, room.cx, yBase + 0.13, railZ, postMat);
                const posts = Math.max(2, Math.round(railLen / 1.05));
                for (let p = 0; p <= posts; p++) {
                  const px = room.cx - railLen / 2 + (p * railLen) / posts;
                  addBox(houseGroup, 0.055, rH, 0.055, px, yBase + 0.1 + rH / 2, railZ, postMat);
                }
                if (railStyle === 'glass') {
                  const rGlassMat = new THREE.MeshPhysicalMaterial({
                    color: '#93C5FD',
                    transparent: true,
                    opacity: 0.52,
                    roughness: 0.1,
                    metalness: 0.22,
                  });
                  addBox(houseGroup, railLen - 0.08, rH - 0.12, 0.032, room.cx, yBase + 0.1 + rH / 2, railZ, rGlassMat);
                  addBox(houseGroup, railLen - 0.06, 0.026, 0.045, room.cx, yBase + 0.1 + rH * 0.55, railZ, postMat);
                } else {
                  const pickets = Math.max(6, Math.round(railLen / 0.14));
                  for (let k = 1; k < pickets; k++) {
                    const kx = room.cx - railLen / 2 + (k * railLen) / pickets;
                    addBox(houseGroup, railStyle === 'wood' ? 0.04 : 0.022, rH - 0.1, 0.025, kx, yBase + 0.1 + rH / 2, railZ, postMat);
                  }
                }
              }

            // Legacy rectangular per-room interior partition walls are ONLY for regular rectangular plots!
            // When Solver V2.2 is active on irregular plots, getV2SharedInteriorWallsM already builds clean single-layer partitions stretching edge-to-edge to the outer slanted walls (zero double walls!).
            if (!v2Solve3D && !isWallRemoved && isPrivateRoom) {
              const doorGapW = Math.min(1.25, Math.max(0.9, (interiorCfg.doorWidth || 2.6) * 0.4));
              const isMidBandWc =
                room.type === 'bathroom' &&
                Boolean(corr) &&
                Math.abs(room.cz - (corr?.cz ?? 0)) < 0.45 &&
                (Math.abs((room.cx - rw / 2) - ((corr?.cx ?? 0) + (corr?.width ?? 0) / 2)) < 0.45 ||
                  Math.abs((room.cx + rw / 2) - ((corr?.cx ?? 0) - (corr?.width ?? 0) / 2)) < 0.45);
              // Does this room open directly onto a vertical Central Corridor (Hành lang chung) via its left or right wall?
              const roomLeftFacesCorr = Boolean(
                corr &&
                  Math.abs((room.cx - rw / 2) - (corr.cx + corr.width / 2)) < 0.45 &&
                  room.cz + rd / 2 > corr.cz - corr.depth / 2 + 0.3 &&
                  room.cz - rd / 2 < corr.cz + corr.depth / 2 - 0.3
              );
              const roomRightFacesCorr = Boolean(
                corr &&
                  Math.abs((room.cx + rw / 2) - (corr.cx - corr.width / 2)) < 0.45 &&
                  room.cz + rd / 2 > corr.cz - corr.depth / 2 + 0.3 &&
                  room.cz - rd / 2 < corr.cz + corr.depth / 2 - 0.3
              );
              const entersFromSideCorridor = roomLeftFacesCorr || roomRightFacesCorr;
              // Front-facing partition wall (separates Back-Row bedroom from Front Hall / Living Room)
              if (!isMidBandWc && room.cz + rd / 2 < fFrontZ - 0.45) {
                const partZ = room.cz + rd / 2;
                const roomDoorId = `door-${room.id}`;
                const isRoomDoorRemoved = removedDoorSet.has(roomDoorId);

                if (isCutawayTop && onUpdateFloorOverrideRef.current) {
                  const splitHandleY = yBase + partH + 0.16;
                  const sh = addBox(houseGroup, Math.min(1.6, rw * 0.42), 0.13, 0.22, room.cx, splitHandleY, partZ, wallHandleMat);
                  sh.userData.wallHandle = {
                    kind: 'split',
                    floor: f + 1,
                    axis: 'z',
                    sign: -1,
                    startVal: activeFloorOv.splitShift,
                    planeY: splitHandleY,
                  };
                }

                // If room enters from Hành lang chung on its side wall, keep horizontal wall between neighboring bedrooms SOLID!
                if (isRoomDoorRemoved || entersFromSideCorridor) {
                  addPartitionSegment(`${wallId}-front`, 'x', room.cx, partZ, rw, room.id);
                } else {
                  const availWall = Math.max(0.2, rw - doorGapW);
                  const roomDoorSt = getDoorState(roomDoorId);
                  // If this room's front wall borders the Central Stair Landing / Corridor, align the doorway DIRECTLY with the corridor!
                  const frontFacesCorr = Boolean(corr && Math.abs(partZ - (corr.cz - corr.depth / 2)) < 0.45);
                  let leftSegW: number;
                  if (roomDoorSt.slideOffset !== undefined) {
                    leftSegW = availWall * (0.5 + roomDoorSt.slideOffset * 0.44);
                  } else if (frontFacesCorr && corr) {
                    const desiredDoorCenter = Math.max(
                      room.cx - rw / 2 + doorGapW / 2 + 0.12,
                      Math.min(room.cx + rw / 2 - doorGapW / 2 - 0.12, corr.cx)
                    );
                    leftSegW = desiredDoorCenter - doorGapW / 2 - (room.cx - rw / 2);
                  } else {
                    const doorPosMode = interiorCfg.interiorDoorOffsetX ?? 1;
                    leftSegW =
                      doorPosMode < -0.3 ? 0.18 : doorPosMode > 0.3 ? availWall - 0.18 : availWall / 2;
                  }
                  const clampedLeftSeg = Math.max(0, Math.min(availWall, leftSegW));
                  const rightSegW = Math.max(0, availWall - clampedLeftSeg);

                  if (clampedLeftSeg > 0.12) {
                    addPartitionSegment(
                      `${wallId}-front-L`,
                      'x',
                      room.cx - rw / 2 + clampedLeftSeg / 2,
                      partZ,
                      clampedLeftSeg,
                      room.id
                    );
                  }
                  if (rightSegW > 0.12) {
                    addPartitionSegment(
                      `${wallId}-front-R`,
                      'x',
                      room.cx + rw / 2 - rightSegW / 2,
                      partZ,
                      rightSegW,
                      room.id
                    );
                  }

                  // Interior Room Door Leaf placed right inside the movable doorway gap
                  const intDoorH = Math.min(partH - 0.08, Math.max(1.9, interiorCfg.doorHeight - 0.3));
                  const intPivot = new THREE.Group();
                  const hingeX = room.cx - rw / 2 + clampedLeftSeg;
                  const slideX =
                    roomDoorSt.mechanism === 'sliding' && roomDoorSt.open ? -doorGapW * 0.85 : 0;
                  intPivot.position.set(hingeX + slideX, yBase + 0.1 + intDoorH / 2, partZ);
                  if (roomDoorSt.mechanism === 'swing' && roomDoorSt.open) {
                    intPivot.rotation.y = -1.35;
                  }
                  populateInteriorDoorLeaf(intPivot, 'x', doorGapW, intDoorH, roomDoorId, roomDoorSt);
                  houseGroup.add(intPivot);
                }
              }
              // Back-facing partition wall (separates Front-Row bedroom from Central Corridor or Stairwell/Back-Row rooms!)
              if (!isMidBandWc && room.cz - rd / 2 > fBackZ + 0.45) {
                const backZ = room.cz - rd / 2;
                const facesCorridor = Boolean(corr && Math.abs(backZ - (corr.cz + corr.depth / 2)) < 0.45);
                const backDoorId = `door-${room.id}-back`;
                const isBackDoorRemoved = removedDoorSet.has(backDoorId);

                // Golden 3D drag handle on Back Partition Wall so user can ALWAYS drag it forward/backward to resize the room!
                if (isCutawayTop && onResizeRoomWeightRef.current && !removedWallSet.has(`${wallId}-back-0`) && !removedWallSet.has(`${wallId}-back-L`)) {
                  const backHandleY = yBase + partH + 0.16;
                  const bh = addBox(
                    houseGroup,
                    Math.min(1.5, rw * 0.42),
                    0.13,
                    0.22,
                    room.cx,
                    backHandleY,
                    backZ,
                    wallHandleMat
                  );
                  bh.userData.wallHandle = {
                    kind: 'room-weight',
                    floor: f + 1,
                    roomId: room.id,
                    axis: 'z',
                    sign: -1,
                    startVal: curRoomWeight,
                    planeY: backHandleY,
                  };
                }

                if (facesCorridor && !isBackDoorRemoved) {
                  // Front-Row room bordering the Central Corridor -> ALWAYS gets a real doorway + door leaf aligned with the Stair Landing!
                  const availWall = Math.max(0.2, rw - doorGapW);
                  const backDoorSt = getDoorState(backDoorId);
                  const desiredDoorCenter = corr
                    ? Math.max(
                        room.cx - rw / 2 + doorGapW / 2 + 0.12,
                        Math.min(room.cx + rw / 2 - doorGapW / 2 - 0.12, corr.cx)
                      )
                    : room.cx;
                  const rawLeftW =
                    backDoorSt.slideOffset !== undefined
                      ? availWall * (0.5 + backDoorSt.slideOffset * 0.44)
                      : desiredDoorCenter - doorGapW / 2 - (room.cx - rw / 2);
                  const leftW = Math.max(0, Math.min(availWall, rawLeftW));
                  const rightW = Math.max(0, availWall - leftW);
                  if (leftW > 0.12) {
                    addPartitionSegment(`${wallId}-back-L`, 'x', room.cx - rw / 2 + leftW / 2, backZ, leftW, room.id);
                  }
                  if (rightW > 0.12) {
                    addPartitionSegment(`${wallId}-back-R`, 'x', room.cx + rw / 2 - rightW / 2, backZ, rightW, room.id);
                  }
                  const intDoorH = Math.min(partH - 0.08, Math.max(1.9, interiorCfg.doorHeight - 0.3));
                  const intPivot = new THREE.Group();
                  const hingeX = room.cx - rw / 2 + leftW;
                  const slideX =
                    backDoorSt.mechanism === 'sliding' && backDoorSt.open ? -doorGapW * 0.85 : 0;
                  intPivot.position.set(hingeX + slideX, yBase + 0.1 + intDoorH / 2, backZ);
                  if (backDoorSt.mechanism === 'swing' && backDoorSt.open) {
                    intPivot.rotation.y = 1.35;
                  }
                  populateInteriorDoorLeaf(intPivot, 'x', doorGapW, intDoorH, backDoorId, backDoorSt);
                  houseGroup.add(intPivot);
                } else {
                  const segStart = room.cx - rw / 2;
                  // When room enters via vertical Hành lang chung, NEVER leave a gap on the back wall between bedrooms!
                  const segEnd = entersFromSideCorridor ? room.cx + rw / 2 : room.cx + rw / 2 - doorGapW;
                  // Collect X cut points where intersecting room walls or stairwell edges meet this horizontal wall
                  const cutXs: number[] = [segStart];
                  if (sw) {
                    const swL = sw.cx - sw.width / 2;
                    const swR = sw.cx + sw.width / 2;
                    if (swL > segStart + 0.35 && swL < segEnd - 0.35) cutXs.push(swL);
                    if (swR > segStart + 0.35 && swR < segEnd - 0.35) cutXs.push(swR);
                  }
                  floorLayout.rooms.forEach((other) => {
                    if (other.id === room.id) return;
                    const oxL = other.cx - other.width / 2;
                    const oxR = other.cx + other.width / 2;
                    if (oxL > segStart + 0.35 && oxL < segEnd - 0.35) cutXs.push(oxL);
                    if (oxR > segStart + 0.35 && oxR < segEnd - 0.35) cutXs.push(oxR);
                  });
                  cutXs.push(segEnd);
                  const sortedCuts = Array.from(new Set(cutXs.map((v) => Math.round(v * 20) / 20))).sort((a, b) => a - b);
                  for (let ci = 0; ci < sortedCuts.length - 1; ci++) {
                    const x1 = sortedCuts[ci];
                    const x2 = sortedCuts[ci + 1];
                    const segLen = x2 - x1;
                    if (segLen < 0.2) continue;
                    const segMidX = (x1 + x2) / 2;
                    // Automatically leave stairwell landing arrival open on upper floors so stairs are NEVER walled off!
                    if (!corr && f > 0 && sw && segMidX >= sw.cx - sw.width / 2 - 0.1 && segMidX <= sw.cx + sw.width / 2 + 0.1) {
                      continue;
                    }
                    addPartitionSegment(`${wallId}-back-${ci}`, 'x', segMidX, backZ, segLen, room.id);
                  }
                }
              }
              // Left-facing side partition wall when ANY room (Bedroom, Altar, Study, WC...) sits on the RIGHT side of Hành lang chung!
              if (roomLeftFacesCorr && corr) {
                const wallLeftX = room.cx - rw / 2;
                const sideDoorW = room.type === 'bathroom' ? Math.min(0.82, Math.max(0.68, rd * 0.42)) : Math.min(0.92, Math.max(0.78, rd * 0.32));
                const sideDoorId = `door-${room.id}-side`;
                const isSideDoorRemoved = removedDoorSet.has(sideDoorId);
                if (isSideDoorRemoved) {
                  addPartitionSegment(`${wallId}-left`, 'z', wallLeftX, room.cz, rd, room.id);
                } else {
                  const availD = Math.max(0.15, rd - sideDoorW);
                  const sideDoorStL = getDoorState(sideDoorId);
                  const backSegD = Math.max(0.08, Math.min(availD - 0.08, availD * (0.5 + (sideDoorStL.slideOffset ?? 0) * 0.44)));
                  const frontSegD = availD - backSegD;
                  if (backSegD > 0.1) {
                    addPartitionSegment(`${wallId}-left-B`, 'z', wallLeftX, room.cz - rd / 2 + backSegD / 2, backSegD, room.id);
                  }
                  if (frontSegD > 0.1) {
                    addPartitionSegment(`${wallId}-left-F`, 'z', wallLeftX, room.cz + rd / 2 - frontSegD / 2, frontSegD, room.id);
                  }
                  const intDoorH = Math.min(partH - 0.08, Math.max(1.9, interiorCfg.doorHeight - 0.3));
                  const intPivot = new THREE.Group();
                  intPivot.position.set(wallLeftX, yBase + 0.1 + intDoorH / 2, room.cz - rd / 2 + backSegD);
                  if (sideDoorStL.mechanism === 'swing' && sideDoorStL.open) {
                    intPivot.rotation.y = 1.3;
                  }
                  populateInteriorDoorLeaf(intPivot, 'z', sideDoorW, intDoorH, sideDoorId, sideDoorStL);
                  houseGroup.add(intPivot);
                }
              }

              // Right-facing side partition wall (opens onto Hành lang chung for left-wing rooms, or solid wall between side-by-side rooms!)
              if (room.cx + rw / 2 < fRightX - 0.45) {
                const wallRightX = room.cx + rw / 2;
                const adjBath = floorLayout.rooms.find(
                  (r2) => r2.type === 'bathroom' && Math.abs((r2.cx - r2.width / 2) - wallRightX) < 0.45
                );
                if (roomRightFacesCorr) {
                  const sideDoorW = room.type === 'bathroom' ? Math.min(0.82, Math.max(0.68, rd * 0.42)) : Math.min(0.92, Math.max(0.78, rd * 0.32));
                  const sideDoorId = `door-${room.id}-side`;
                  const isSideDoorRemoved = removedDoorSet.has(sideDoorId);
                  if (isSideDoorRemoved) {
                    addPartitionSegment(`${wallId}-right`, 'z', wallRightX, room.cz, rd, room.id);
                  } else {
                    const availD = Math.max(0.15, rd - sideDoorW);
                    const sideDoorStR = getDoorState(sideDoorId);
                    const backSegD = Math.max(0.08, Math.min(availD - 0.08, availD * (0.5 + (sideDoorStR.slideOffset ?? 0) * 0.44)));
                    const frontSegD = availD - backSegD;
                    if (backSegD > 0.1) {
                      addPartitionSegment(`${wallId}-right-B`, 'z', wallRightX, room.cz - rd / 2 + backSegD / 2, backSegD, room.id);
                    }
                    if (frontSegD > 0.1) {
                      addPartitionSegment(`${wallId}-right-F`, 'z', wallRightX, room.cz + rd / 2 - frontSegD / 2, frontSegD, room.id);
                    }
                    const intDoorH = Math.min(partH - 0.08, Math.max(1.9, interiorCfg.doorHeight - 0.3));
                    const intPivot = new THREE.Group();
                    intPivot.position.set(wallRightX, yBase + 0.1 + intDoorH / 2, room.cz - rd / 2 + backSegD);
                    if (sideDoorStR.mechanism === 'swing' && sideDoorStR.open) {
                      intPivot.rotation.y = -1.3;
                    }
                    populateInteriorDoorLeaf(intPivot, 'z', sideDoorW, intDoorH, sideDoorId, sideDoorStR);
                    houseGroup.add(intPivot);
                  }
                } else {
                  const isOwnEnsuiteOnRight = Boolean(adjBath && adjBath.ensuiteParentId === room.id);
                  if (!isOwnEnsuiteOnRight) {
                    addPartitionSegment(`${wallId}-right`, 'z', wallRightX, room.cz, rd, adjBath ? adjBath.id : room.id);
                  }
                }
                if (isCutawayTop && onResizeRoomWeightRef.current && !removedWallSet.has(`${wallId}-right`)) {
                  const hY = yBase + partH + 0.16;
                  const rh = addBox(houseGroup, 0.22, 0.13, Math.min(1.5, rd * 0.42), wallRightX, hY, room.cz, wallHandleMat);
                  if (adjBath) {
                    const bathWeight = floorRoomSpecs.find((sp) => sp.id === adjBath.id)?.weight ?? 1.0;
                    // Dragging this shared wall LEFT grows WC (sign = -1); dragging RIGHT shrinks WC & grows Bedroom!
                    rh.userData.wallHandle = {
                      kind: 'room-weight',
                      floor: f + 1,
                      roomId: adjBath.id,
                      axis: 'x',
                      sign: -1,
                      startVal: bathWeight,
                      planeY: hY,
                    };
                  } else {
                    rh.userData.wallHandle = {
                      kind: 'room-weight',
                      floor: f + 1,
                      roomId: room.id,
                      axis: 'x',
                      sign: 1,
                      startVal: curRoomWeight,
                      planeY: hY,
                    };
                  }
                }
              }
              if (!roomLeftFacesCorr && room.cx - rw / 2 > fLeftX + 0.45) {
                const ownEnsuiteOnLeft = floorLayout.rooms.find(
                  (r2) =>
                    r2.type === 'bathroom' &&
                    r2.ensuiteParentId === room.id &&
                    Math.abs(r2.cx + r2.width / 2 - (room.cx - rw / 2)) < 0.35
                );
                if (!ownEnsuiteOnLeft) {
                  addPartitionSegment(`${wallId}-left`, 'z', room.cx - rw / 2, room.cz, rd, room.id);
                }
                if (isCutawayTop && onResizeRoomWeightRef.current && !removedWallSet.has(`${wallId}-left`)) {
                  const hY = yBase + partH + 0.16;
                  const lh = addBox(houseGroup, 0.22, 0.13, Math.min(1.5, rd * 0.42), room.cx - rw / 2, hY, room.cz, wallHandleMat);
                  lh.userData.wallHandle = {
                    kind: 'room-weight',
                    floor: f + 1,
                    roomId: room.id,
                    axis: 'x',
                    sign: -1,
                    startVal: curRoomWeight,
                    planeY: hY,
                  };
                }
              }
            } else if (!v2Solve3D && !isWallRemoved && room.type === 'living' && config.openPlanLiving === false) {
              // Only add a divider behind Living Room if user explicitly turned OFF open-plan!
              if (room.cz - rd / 2 > fBackZ + 0.45) {
                const archW = Math.min(2.4, rw * 0.4);
                const segW = Math.max(0.5, (rw - archW) / 2);
                const w1 = addBox(houseGroup, segW, partH, 0.1, room.cx - rw / 2 + segW / 2, partMid, room.cz - rd / 2, interiorWallMat, undefined, 'interiorWall');
                const w2 = addBox(houseGroup, segW, partH, 0.1, room.cx + rw / 2 - segW / 2, partMid, room.cz - rd / 2, interiorWallMat, undefined, 'interiorWall');
                w1.userData.wallId = wallId;
                w2.userData.wallId = wallId;
              }
            } else if (!v2Solve3D && !isWallRemoved && f > 0 && sw && (room.type === 'altar' || room.type === 'tea-room' || room.type === 'living' || room.type === 'kitchen')) {
              // When an open-plan room (e.g. Phòng thờ) sits right beside the upper-floor stairwell shaft,
              // enclose the shared stairwell edge so the room never drops straight into the open staircase void!
              const swL = sw.cx - sw.width / 2;
              const swR = sw.cx + sw.width / 2;
              const swMinZ = sw.cz - sw.depth / 2;
              const swMaxZ = sw.cz + sw.depth / 2;
              const ovZ1 = Math.max(room.cz - rd / 2, swMinZ);
              const ovZ2 = Math.min(room.cz + rd / 2, swMaxZ);
              if (ovZ2 - ovZ1 > 0.4) {
                if (Math.abs(room.cx + rw / 2 - swL) < 0.38) {
                  addPartitionSegment(`${wallId}-sw-right`, 'z', room.cx + rw / 2, (ovZ1 + ovZ2) / 2, ovZ2 - ovZ1, room.id);
                } else if (Math.abs(room.cx - rw / 2 - swR) < 0.38) {
                  addPartitionSegment(`${wallId}-sw-left`, 'z', room.cx - rw / 2, (ovZ1 + ovZ2) / 2, ovZ2 - ovZ1, room.id);
                }
              }
            }
            // Partition walls for bathroom (regular plots only — V2.2 renders exact polygonal WC partitions via getV2SharedInteriorWallsM!)
            if (!v2Solve3D && room.type === 'bathroom' && room.ensuiteParentId) {
              // En-suite WC carved inside/beside its parent bedroom: enclose all interior edges and place door directly into parent bedroom!
              const parentBed = floorLayout.rooms.find((p) => p.id === room.ensuiteParentId);
              const wcLeftX = room.cx - rw / 2;
              const wcRightX = room.cx + rw / 2;
              const wcBackZ = room.cz - rd / 2;
              const wcFrontZ = room.cz + rd / 2;
              const esDoorW = Math.min(0.8, Math.max(0.68, Math.min(rw, rd) * 0.42));
              const esDoorId = `door-${room.id}-ensuite`;
              const esDoorSt = getDoorState(esDoorId);
              const intDoorH = Math.min(partH - 0.08, Math.max(1.9, interiorCfg.doorHeight - 0.3));
              const touchesParentLeft = Boolean(parentBed && Math.abs(wcLeftX - (parentBed.cx + parentBed.width / 2)) < 0.35);
              const touchesParentRight = Boolean(parentBed && Math.abs(wcRightX - (parentBed.cx - parentBed.width / 2)) < 0.35);
              const touchesParentBack = Boolean(parentBed && Math.abs(wcBackZ - (parentBed.cz + parentBed.depth / 2)) < 0.35);
              const touchesParentFront = Boolean(parentBed && Math.abs(wcFrontZ - (parentBed.cz - parentBed.depth / 2)) < 0.35);

              const drawEnsuiteWall = (
                segKey: string,
                axis: 'x' | 'z',
                fixedPos: number,
                centerAlong: number,
                spanLen: number,
                hasDoor: boolean,
                swingSign: 1 | -1
              ) => {
                if (hasDoor && !removedDoorSet.has(esDoorId) && spanLen > esDoorW + 0.16) {
                  const avail = spanLen - esDoorW;
                  const seg1 = Math.max(0.08, Math.min(avail - 0.08, avail * (0.5 + (esDoorSt.slideOffset ?? 0) * 0.44)));
                  const seg2 = avail - seg1;
                  if (seg1 > 0.1) {
                    addPartitionSegment(
                      `${segKey}-A`,
                      axis,
                      axis === 'x' ? centerAlong - spanLen / 2 + seg1 / 2 : fixedPos,
                      axis === 'x' ? fixedPos : centerAlong - spanLen / 2 + seg1 / 2,
                      seg1,
                      room.id
                    );
                  }
                  if (seg2 > 0.1) {
                    addPartitionSegment(
                      `${segKey}-B`,
                      axis,
                      axis === 'x' ? centerAlong + spanLen / 2 - seg2 / 2 : fixedPos,
                      axis === 'x' ? fixedPos : centerAlong + spanLen / 2 - seg2 / 2,
                      seg2,
                      room.id
                    );
                  }
                  const intPivot = new THREE.Group();
                  const hingePos = centerAlong - spanLen / 2 + seg1;
                  intPivot.position.set(
                    axis === 'x' ? hingePos : fixedPos,
                    yBase + 0.1 + intDoorH / 2,
                    axis === 'x' ? fixedPos : hingePos
                  );
                  if (esDoorSt.mechanism === 'swing' && esDoorSt.open) {
                    intPivot.rotation.y = swingSign * 1.3;
                  }
                  populateInteriorDoorLeaf(intPivot, axis, esDoorW, intDoorH, esDoorId, esDoorSt);
                  houseGroup.add(intPivot);
                } else {
                  addPartitionSegment(segKey, axis, axis === 'x' ? centerAlong : fixedPos, axis === 'x' ? fixedPos : centerAlong, spanLen, room.id);
                }
              };

              if (wcLeftX > fLeftX + 0.35) drawEnsuiteWall(`${wallId}-left`, 'z', wcLeftX, room.cz, rd, touchesParentLeft, 1);
              if (wcRightX < fRightX - 0.35) drawEnsuiteWall(`${wallId}-right`, 'z', wcRightX, room.cz, rd, touchesParentRight, -1);
              if (wcBackZ > fBackZ + 0.35) drawEnsuiteWall(`${wallId}-back`, 'x', wcBackZ, room.cx, rw, touchesParentBack, 1);
              if (wcFrontZ < fFrontZ - 0.35) drawEnsuiteWall(`${wallId}-front`, 'x', wcFrontZ, room.cx, rw, touchesParentFront, -1);
            } else if (!v2Solve3D && room.type === 'bathroom') {
              const wcLeftX = room.cx - rw / 2;
              const wcRightX = room.cx + rw / 2;
              const wcLeftFacesCorr = Boolean(
                corr &&
                  Math.abs(wcLeftX - (corr.cx + corr.width / 2)) < 0.45 &&
                  Math.abs(room.cz - corr.cz) < corr.depth / 2 + rd / 2
              );
              const wcRightFacesCorr = Boolean(
                corr &&
                  Math.abs(wcRightX - (corr.cx - corr.width / 2)) < 0.45 &&
                  Math.abs(room.cz - corr.cz) < corr.depth / 2 + rd / 2
              );
              const isMidBandWc = wcLeftFacesCorr || wcRightFacesCorr;
              const wcDoorW = Math.min(0.82, Math.max(0.7, rd * 0.34));
              const wcSideDoorId = `door-${room.id}-side`;
              const isWcSideDoorRemoved = removedDoorSet.has(wcSideDoorId);

              if (wcLeftFacesCorr && !isWcSideDoorRemoved) {
                const availD = Math.max(0.16, rd - wcDoorW);
                const wcDoorSt = getDoorState(wcSideDoorId);
                const backSegD = Math.max(0.08, Math.min(availD - 0.08, availD * (0.5 + (wcDoorSt.slideOffset ?? 0) * 0.44)));
                const frontSegD = availD - backSegD;
                if (backSegD > 0.1) {
                  addPartitionSegment(`${wallId}-left-B`, 'z', wcLeftX, room.cz - rd / 2 + backSegD / 2, backSegD, room.id);
                }
                if (frontSegD > 0.1) {
                  addPartitionSegment(`${wallId}-left-F`, 'z', wcLeftX, room.cz + rd / 2 - frontSegD / 2, frontSegD, room.id);
                }
                const intDoorH = Math.min(partH - 0.08, Math.max(1.9, interiorCfg.doorHeight - 0.3));
                const intPivot = new THREE.Group();
                intPivot.position.set(wcLeftX, yBase + 0.1 + intDoorH / 2, room.cz - rd / 2 + backSegD);
                if (wcDoorSt.mechanism === 'swing' && wcDoorSt.open) {
                  intPivot.rotation.y = 1.3;
                }
                populateInteriorDoorLeaf(intPivot, 'z', wcDoorW, intDoorH, wcSideDoorId, wcDoorSt);
                houseGroup.add(intPivot);
              } else if (wcLeftX > fLeftX + 0.45) {
                addPartitionSegment(`${wallId}-left`, 'z', wcLeftX, room.cz, rd, room.id);
              }

              if (wcRightFacesCorr && !isWcSideDoorRemoved) {
                const availD = Math.max(0.16, rd - wcDoorW);
                const wcDoorSt = getDoorState(wcSideDoorId);
                const backSegD = Math.max(0.08, Math.min(availD - 0.08, availD * (0.5 + (wcDoorSt.slideOffset ?? 0) * 0.44)));
                const frontSegD = availD - backSegD;
                if (backSegD > 0.1) {
                  addPartitionSegment(`${wallId}-right-B`, 'z', wcRightX, room.cz - rd / 2 + backSegD / 2, backSegD, room.id);
                }
                if (frontSegD > 0.1) {
                  addPartitionSegment(`${wallId}-right-F`, 'z', wcRightX, room.cz + rd / 2 - frontSegD / 2, frontSegD, room.id);
                }
                const intDoorH = Math.min(partH - 0.08, Math.max(1.9, interiorCfg.doorHeight - 0.3));
                const intPivot = new THREE.Group();
                intPivot.position.set(wcRightX, yBase + 0.1 + intDoorH / 2, room.cz - rd / 2 + backSegD);
                if (wcDoorSt.mechanism === 'swing' && wcDoorSt.open) {
                  intPivot.rotation.y = -1.3;
                }
                populateInteriorDoorLeaf(intPivot, 'z', wcDoorW, intDoorH, wcSideDoorId, wcDoorSt);
                houseGroup.add(intPivot);
              }

              // Enclose ALL interior non-corridor edges of a standard WC cleanly (fixes missing right wall when WC sits on back-left next to open-plan Phòng thờ/Living!)
              if (!isWallRemoved) {
                if (isMidBandWc && room.cz + rd / 2 < fFrontZ - 0.35) {
                  addPartitionSegment(`${wallId}-front`, 'x', room.cx, room.cz + rd / 2, rw, room.id);
                }
                if (room.cz - rd / 2 > fBackZ + 0.35) {
                  addPartitionSegment(`${wallId}-back`, 'x', room.cx, room.cz - rd / 2, rw, room.id);
                }
                if (!wcRightFacesCorr && wcRightX < fRightX - 0.35) {
                  addPartitionSegment(`${wallId}-right`, 'z', wcRightX, room.cz, rd, room.id);
                }
              }

              if (!isMidBandWc && !isWallRemoved && room.cz + rd / 2 < frontZ - 0.35) {
                const bathWallW = Math.max(0.3, rw - 0.8);
                addPartitionSegment(
                  `${wallId}-front`,
                  'x',
                  room.cx + rw / 2 - bathWallW / 2,
                  room.cz + rd / 2,
                  bathWallW,
                  room.id
                );
                if (isCutawayTop && onUpdateFloorOverrideRef.current) {
                  const hY = yBase + partH + 0.16;
                  const bh = addBox(
                    houseGroup,
                    Math.min(1.4, bathWallW * 0.55),
                    0.13,
                    0.22,
                    room.cx + rw / 2 - bathWallW / 2,
                    hY,
                    room.cz + rd / 2,
                    wallHandleMat
                  );
                  bh.userData.wallHandle = {
                    kind: 'bath-depth',
                    floor: f + 1,
                    axis: 'z',
                    sign: 1,
                    startVal: activeFloorOv.bathDepthDelta ?? 0,
                    planeY: hY,
                  };
                }
              }
            }

            // Helper for movable & removable furniture groups
            const hiddenSet = new Set(interiorCfg.hiddenObjects || []);
            const offsets = interiorCfg.objectOffsets || {};
            const makeDraggableGroup = (
              key: InteriorObjectType,
              baseX: number,
              baseZ: number,
              baseRotY = 0,
              padX = 0.45,
              padZ = 0.45
            ) => {
              const g = new THREE.Group();
              const off = offsets[key] || { dx: 0, dz: 0, rotY: 0 };
              const minGX = room.cx - Math.max(0.1, rw / 2 - padX);
              const maxGX = room.cx + Math.max(0.1, rw / 2 - padX);
              const minGZ = room.cz - Math.max(0.1, rd / 2 - padZ);
              const maxGZ = room.cz + Math.max(0.1, rd / 2 - padZ);
              const gx = Math.max(minGX, Math.min(maxGX, baseX + off.dx));
              const gz = Math.max(minGZ, Math.min(maxGZ, baseZ + off.dz));
              g.position.set(gx, yBase, gz);
              g.rotation.y = baseRotY + (off.rotY || 0);
              g.userData.draggableKey = key;
              g.userData.floorY = yBase + 0.1;
              houseGroup.add(g);

              // Record built-in furniture as SOFT avoidable obstacles (compact 0.14m margin) so A* walks cleanly AROUND tables/sofas/beds without ever trapping the user!
              const halfSizes: Partial<Record<InteriorObjectType, [number, number]>> = {
                tv: [0.32, 0.82],
                sofa: [0.48, 0.98],
                bed: [0.85, 0.95],
                dining: [0.72, 0.48],
                kitchen: [0.38, 0.95],
                wardrobe: [0.36, 0.75],
                altar: [0.4, 0.68],
              };
              const hs = halfSizes[key];
              if (hs) {
                const pad = 0.14;
                builtInObstaclesRef.current.push({
                  floor: f + 1,
                  minX: gx - hs[0] - pad,
                  maxX: gx + hs[0] + pad,
                  minZ: gz - hs[1] - pad,
                  maxZ: gz + hs[1] + pad,
                  solid: false,
                });
              }
              return g;
            };

            // Deduplication helper: if user or AI placed a custom Catalog item of the same type inside this room,
            // suppress the built-in default furniture so the room NEVER shows double dining tables, double altars, double sofas, double beds, or double pools!
            const hasCatalogKindInRoom = (kinds: string[]): boolean =>
              (interiorCfg.placedItems || []).some(
                (it) =>
                  it.floor === f + 1 &&
                  kinds.some((k) => (k.endsWith('*') ? it.kind.startsWith(k.slice(0, -1)) : it.kind === k)) &&
                  Math.abs(it.x - room.cx) <= rw / 2 + 0.55 &&
                  Math.abs(it.z - room.cz) <= rd / 2 + 0.55
              );

            // Room-specific interactive furniture cleanly anchored against walls (clickable, draggable & removable!)
            if (room.type === 'living') {
              const rugW = Math.min(2.25, rw * 0.48);
              const rugD = Math.min(1.85, rd * 0.48);
              addRoundedBox(houseGroup, rugW, 0.024, rugD, room.cx - rw * 0.02, yBase + 0.115, room.cz, wovenRugMat, 0.01, 2);

              // Movable & Removable Plush ArchViz Sofa Group (RoundedBoxGeometry cushions + wood plinth + tapered legs + sculpted coffee table & vase!)
              if (!hiddenSet.has('sofa') && !hasCatalogKindInRoom(['sofa-set'])) {
                const sofaLen = Math.min(2.2, rd * 0.58);
                const sofaX = room.cx - rw / 2 + 0.52;
                const sofaGroup = makeDraggableGroup('sofa', sofaX, room.cz);
                const seatH = interiorCfg.sofaStyle === 'minimal' ? 0.34 : 0.42;
                const baseWoodMat = new THREE.MeshStandardMaterial({ color: '#9C5E31', roughness: 0.55, metalness: 0.06 });
                const darkLegMat = new THREE.MeshStandardMaterial({ color: '#5E361B', roughness: 0.6 });

                // 4 tapered wooden legs
                [-0.3, 0.3].forEach((lx) => {
                  [-sofaLen / 2 + 0.1, sofaLen / 2 - 0.1].forEach((lz) => {
                    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.018, 0.11, 10), darkLegMat);
                    leg.position.set(lx, 0.155, lz);
                    leg.castShadow = true;
                    leg.userData.interiorObject = 'sofa';
                    sofaGroup.add(leg);
                  });
                });

                // Rounded walnut wood plinth base
                addRoundedBox(sofaGroup, 0.82, 0.08, sofaLen, 0, 0.23, 0, baseWoodMat, 0.03, 3, 'sofa');
                // Soft rounded outer back frame + 2 rounded armrests
                addRoundedBox(sofaGroup, 0.18, seatH + 0.36, sofaLen, -0.32, 0.25 + (seatH + 0.36) / 2, 0, sofaFabricMat, 0.065, 4, 'sofa');
                const armH = seatH + 0.14;
                addRoundedBox(sofaGroup, 0.8, armH, 0.15, 0, 0.25 + armH / 2, -sofaLen / 2 + 0.075, sofaFabricMat, 0.055, 4, 'sofa');
                addRoundedBox(sofaGroup, 0.8, armH, 0.15, 0, 0.25 + armH / 2, sofaLen / 2 - 0.075, sofaFabricMat, 0.055, 4, 'sofa');

                // 3 separate plush seat cushions + 3 separate plush back cushions with natural seams!
                const innerLen = sofaLen - 0.32;
                const cushCount = 3;
                const cushLen = (innerLen - 0.04) / cushCount;
                for (let ci = 0; ci < cushCount; ci++) {
                  const cz = -innerLen / 2 + cushLen / 2 + ci * (cushLen + 0.02);
                  addRoundedBox(sofaGroup, 0.66, 0.16, cushLen, 0.06, 0.26 + seatH * 0.45, cz, sofaFabricMat, 0.065, 4, 'sofa');
                  addRoundedBox(sofaGroup, 0.16, 0.34, cushLen * 0.96, -0.18, 0.26 + seatH + 0.14, cz, sofaFabricMat, 0.06, 4, 'sofa');
                }

                // L-shape chaise extension with rounded cushion
                if (interiorCfg.sofaStyle === 'l-shape') {
                  addRoundedBox(sofaGroup, 1.38, 0.08, 0.72, 0.32, 0.23, -sofaLen / 2 + 0.36, baseWoodMat, 0.03, 3, 'sofa');
                  addRoundedBox(sofaGroup, 1.32, 0.16, 0.68, 0.34, 0.26 + seatH * 0.45, -sofaLen / 2 + 0.36, sofaFabricMat, 0.065, 4, 'sofa');
                }

                // 3 naturally angled accent throw pillows (terracotta orange, warm cream, deep teal)
                const pTerra = new THREE.MeshStandardMaterial({ color: '#B4562A', roughness: 0.88 });
                const pCream = new THREE.MeshStandardMaterial({ color: '#EAE2D6', roughness: 0.9 });
                const pDark = new THREE.MeshStandardMaterial({ color: '#163D3E', roughness: 0.88 });
                const pil1 = addRoundedBox(sofaGroup, 0.13, 0.28, 0.28, -0.04, 0.26 + seatH + 0.11, -sofaLen * 0.31, pTerra, 0.055, 4, 'sofa');
                pil1.rotation.set(0.18, 0.28, -0.18);
                const pil2 = addRoundedBox(sofaGroup, 0.13, 0.29, 0.29, -0.05, 0.26 + seatH + 0.12, sofaLen * 0.3, pCream, 0.055, 4, 'sofa');
                pil2.rotation.set(-0.22, -0.24, -0.15);
                const pil3 = addRoundedBox(sofaGroup, 0.11, 0.2, 0.26, 0.04, 0.26 + seatH + 0.07, sofaLen * 0.16, pDark, 0.05, 4, 'sofa');
                pil3.rotation.set(-0.1, -0.35, -0.2);

                // Sculptural ArchViz Coffee Table (rounded matte stone top + wood pedestal + stacked art books + ceramic vase!)
                const ctW = 0.68;
                const ctD = Math.min(1.08, rd * 0.32);
                const ctX = 0.96;
                const stoneTopMat = new THREE.MeshStandardMaterial({ color: '#ECE8E1', roughness: 0.45, metalness: 0.05 });
                addRoundedBox(sofaGroup, ctW, 0.055, ctD, ctX, 0.42, 0, stoneTopMat, 0.022, 3, 'sofa');
                const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.2, 0.29, 20), baseWoodMat);
                ped.position.set(ctX, 0.25, 0);
                ped.castShadow = true;
                ped.userData.interiorObject = 'sofa';
                sofaGroup.add(ped);
                // Stacked hardcover art books + sculpted terracotta vase on coffee table
                addRoundedBox(sofaGroup, 0.22, 0.028, 0.28, ctX - 0.08, 0.46, -ctD * 0.2, pDark, 0.006, 2, 'sofa');
                addRoundedBox(sofaGroup, 0.19, 0.024, 0.24, ctX - 0.07, 0.486, -ctD * 0.2, pCream, 0.006, 2, 'sofa');
                addCeramicVase(sofaGroup, ctX + 0.1, 0.448, ctD * 0.16, 1.0, '#A4532D', 'sofa');
              }

              // Architectural Living Room Wall Art: ONLY mount when a real left exterior wall exists (never float in mid-air!)
              if (room.cx - rw / 2 <= fLeftX + 0.45) {
                const artMat = new THREE.MeshStandardMaterial({ color: '#D4A373', roughness: 0.7 });
                addBox(houseGroup, 0.04, 0.85, 1.3, room.cx - rw / 2 + 0.12, yBase + 1.75, room.cz, frameMat);
                addBox(houseGroup, 0.05, 0.75, 1.2, room.cx - rw / 2 + 0.13, yBase + 1.75, room.cz, artMat);
              }

              // Designer Standing Floor Lamp (Round stone base + brass collar + walnut wood pole + pleated linen shade!)
              const lampX = room.cx - rw / 2 + 0.48;
              const lampZ = room.cz + rd / 2 - 0.48;
              const lampBaseMat = new THREE.MeshStandardMaterial({ color: '#D6D1C8', roughness: 0.55 });
              const lampWoodMat = new THREE.MeshStandardMaterial({ color: '#7D3E1C', roughness: 0.5 });
              const lampBrassMat = new THREE.MeshStandardMaterial({ color: '#C8A252', roughness: 0.25, metalness: 0.85 });
              const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.18, 0.07, 24), lampBaseMat);
              lampBase.position.set(lampX, yBase + 0.135, lampZ);
              lampBase.castShadow = true;
              lampBase.userData.interiorObject = 'lighting';
              houseGroup.add(lampBase);
              const lampCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.055, 0.04, 16), lampBrassMat);
              lampCollar.position.set(lampX, yBase + 0.185, lampZ);
              lampCollar.userData.interiorObject = 'lighting';
              houseGroup.add(lampCollar);
              const lampStem = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.024, 1.38, 12), lampWoodMat);
              lampStem.position.set(lampX, yBase + 0.89, lampZ);
              lampStem.castShadow = true;
              lampStem.userData.interiorObject = 'lighting';
              houseGroup.add(lampStem);
              // Pleated linen lampshade texture
              const pleatCanvas = document.createElement('canvas');
              pleatCanvas.width = 256;
              pleatCanvas.height = 128;
              const pctx = pleatCanvas.getContext('2d');
              if (pctx) {
                pctx.fillStyle = '#EFE7D6';
                pctx.fillRect(0, 0, 256, 128);
                for (let px = 0; px < 256; px += 12) {
                  pctx.fillStyle = 'rgba(130, 108, 82, 0.26)';
                  pctx.fillRect(px, 0, 3, 128);
                }
                pctx.fillStyle = '#9C7A42';
                pctx.fillRect(0, 0, 256, 5);
                pctx.fillRect(0, 123, 256, 5);
              }
              const pleatTex = new THREE.CanvasTexture(pleatCanvas);
              pleatTex.needsUpdate = true;
              const lampShadeMat = new THREE.MeshStandardMaterial({
                map: pleatTex,
                emissive: isLightsOn ? '#FFE6B0' : '#000000',
                emissiveIntensity: isLightsOn ? 0.42 : 0,
                roughness: 0.82,
                side: THREE.DoubleSide,
              });
              const lampShade = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.215, 0.34, 24, 1, true), lampShadeMat);
              lampShade.position.set(lampX, yBase + 1.62, lampZ);
              lampShade.castShadow = true;
              lampShade.userData.interiorObject = 'lighting';
              houseGroup.add(lampShade);

              // Selectable, Draggable, Resizable & Removable Indoor Potted Plant (canopy clamped inside room corner so it NEVER clips walls!)
              if (!hiddenSet.has('plant')) {
                const pScale = Math.max(0.5, Math.min(1.4, interiorCfg.plantScale ?? 1.0));
                const canopyR = Math.min(0.28, rw * 0.11, rd * 0.11) * pScale;
                const potX = room.cx + rw / 2 - canopyR - 0.18;
                const potZ = room.cz - rd / 2 + canopyR + 0.2;
                const plantGroup = makeDraggableGroup('plant', potX, potZ);
                const pot = new THREE.Mesh(
                  new THREE.CylinderGeometry(0.15 * pScale, 0.12 * pScale, 0.32 * pScale, 16),
                  whiteCeramicMat
                );
                pot.position.set(0, 0.1 + 0.16 * pScale, 0);
                pot.userData.interiorObject = 'plant';
                plantGroup.add(pot);
                const leaves = new THREE.Mesh(
                  new THREE.DodecahedronGeometry(canopyR, 1),
                  new THREE.MeshStandardMaterial({ color: '#3F7D44', roughness: 0.85 })
                );
                leaves.position.set(0, 0.1 + 0.32 * pScale + canopyR * 0.82, 0);
                leaves.userData.interiorObject = 'plant';
                plantGroup.add(leaves);
              }

              // Movable & Removable ArchViz Smart TV + Beveled Walnut Credenza (brass handles + V-legs + recessed soundbar!)
              if (!hiddenSet.has('tv') && !hasCatalogKindInRoom(['tv-set', 'tv-wall', 'tv-rolling'])) {
                const tvX = room.cx + rw / 2 - 0.28;
                const tvZ = room.cz + rd * 0.06;
                const tvGroup = makeDraggableGroup('tv', tvX, tvZ);
                const inchToMeters: Record<TVSizeInch, number> = {
                  55: 1.25,
                  65: 1.48,
                  75: 1.72,
                  85: 1.96,
                  100: 2.28,
                };
                const targetTvW = inchToMeters[interiorCfg.tvSizeInch || 75] || 1.72;
                const tvW = Math.min(targetTvW, rd * 0.68);
                const tvH = tvW * (9 / 16);
                const consoleW = Math.min(Math.max(tvW + 0.38, 1.85), rd * 0.78);
                const isStand = interiorCfg.tvMount === 'stand';
                const consoleH = isStand ? 0.5 : 0.42;
                const tvCenterY = isStand
                  ? 0.1 + consoleH + 0.14 + tvH / 2
                  : Math.max(1.38, 0.95 + tvH / 2);

                const credenzaWoodMat = new THREE.MeshStandardMaterial({ color: '#9E531A', roughness: 0.46, metalness: 0.06 });
                const credenzaDarkMat = new THREE.MeshStandardMaterial({ color: '#5D2C0C', roughness: 0.55 });
                const brassHandleMat = new THREE.MeshStandardMaterial({ color: '#D4B062', roughness: 0.22, metalness: 0.88 });
                const darkTvBezelMat = new THREE.MeshStandardMaterial({ color: '#11161D', roughness: 0.25, metalness: 0.6 });
                const tvOffGlassMat = new THREE.MeshPhysicalMaterial({
                  color: '#0C1B2E',
                  roughness: 0.08,
                  metalness: 0.35,
                  clearcoat: 1.0,
                });

                // Recessed dark plinth + beveled walnut body
                addRoundedBox(tvGroup, 0.34, 0.07, consoleW - 0.14, 0, 0.135, 0, credenzaDarkMat, 0.015, 2, 'tv');
                addRoundedBox(tvGroup, 0.42, consoleH - 0.07, consoleW, -0.02, 0.17 + (consoleH - 0.07) / 2, 0, credenzaWoodMat, 0.028, 3, 'tv');
                // 2 flanking rounded cabinet doors with ultra-slim brushed gold handles + dark center media bay & soundbar
                const sideDoorW = consoleW * 0.3;
                [-consoleW * 0.33, consoleW * 0.33].forEach((dz) => {
                  addRoundedBox(tvGroup, 0.025, consoleH - 0.14, sideDoorW, -0.23, 0.17 + (consoleH - 0.07) / 2, dz, credenzaWoodMat, 0.01, 2, 'tv');
                  addBox(tvGroup, 0.018, 0.014, sideDoorW * 0.42, -0.245, 0.17 + (consoleH - 0.07) * 0.72, dz, brassHandleMat, undefined, 'tv');
                });
                addRoundedBox(tvGroup, 0.03, consoleH - 0.16, consoleW * 0.32, -0.225, 0.17 + (consoleH - 0.07) / 2, 0, credenzaDarkMat, 0.01, 2, 'tv');
                addRoundedBox(tvGroup, 0.045, 0.045, consoleW * 0.24, -0.24, 0.17 + (consoleH - 0.07) * 0.56, 0, darkTvBezelMat, 0.01, 2, 'tv');

                // Slim angled V-shaped metal TV legs (or wall mount bracket)
                if (isStand) {
                  [-tvW * 0.3, tvW * 0.3].forEach((lz) => {
                    const leg1 = addBox(tvGroup, 0.022, 0.16, 0.022, -0.02, 0.1 + consoleH + 0.075, lz, darkTvBezelMat, undefined, 'tv');
                    leg1.rotation.x = lz < 0 ? 0.25 : -0.25;
                    addBox(tvGroup, 0.22, 0.018, 0.035, -0.02, 0.1 + consoleH + 0.01, lz, darkTvBezelMat, undefined, 'tv');
                  });
                } else {
                  addBox(tvGroup, 0.06, 0.24, 0.42, 0.14, tvCenterY, 0, darkTvBezelMat, undefined, 'tv');
                }

                const localTvX = isStand ? -0.02 : 0.1;
                addRoundedBox(tvGroup, 0.038, tvH + 0.05, tvW + 0.05, localTvX, tvCenterY, 0, darkTvBezelMat, 0.014, 3, 'tv');
                addBox(
                  tvGroup,
                  0.015,
                  tvH,
                  tvW,
                  localTvX - 0.022,
                  tvCenterY,
                  0,
                  interiorCfg.tvOn ? tvScreenMat : tvOffGlassMat,
                  undefined,
                  'tv'
                );

                if (interiorCfg.tvOn && cameraViewMode === 'inside') {
                  const tvGlow = new THREE.PointLight('#bae6fd', 1.0, 5.0);
                  tvGlow.position.set(tvGroup.position.x - 0.4, yBase + tvCenterY, tvGroup.position.z);
                  scene.add(tvGlow);
                  lights.dynamicLights.push(tvGlow);
                }
              }
            } else if (room.type === 'kitchen') {
              if (!hiddenSet.has('kitchen')) {
                const counterW = Math.min(rw * 0.62, 2.6);
                const backEdge = room.cz - rd / 2 + 0.38;
                const counterX = room.cx - rw / 2 + counterW / 2 + 0.15;
                const kitGroup = makeDraggableGroup('kitchen', counterX, backEdge);
                addBox(kitGroup, counterW, 0.85, 0.58, 0, 0.52, 0, cabinetMat, undefined, 'kitchen');
                addBox(kitGroup, counterW + 0.04, 0.06, 0.62, 0, 0.97, 0, kitchenCounterMat, undefined, 'kitchen');
                addBox(kitGroup, counterW * 0.85, 0.62, 0.36, 0, 2.02, -0.08, cabinetMat, undefined, 'kitchen');
                const fridgeLocalX = Math.min(rw / 2 - 0.45, counterW / 2 + 0.42);
                addBox(
                  kitGroup,
                  0.62,
                  1.78,
                  0.62,
                  fridgeLocalX,
                  0.99,
                  0,
                  new THREE.MeshStandardMaterial({ color: '#BFC4C9', roughness: 0.35, metalness: 0.45 }),
                  undefined,
                  'kitchen'
                );
              }
              // Interactive, Movable & Removable Dining Table + Chairs Group!
              if (!hiddenSet.has('dining') && !hasCatalogKindInRoom(['dining-set'])) {
                const diningStyle = interiorCfg.diningStyle || 'rect-4';
                const diningMat = new THREE.MeshStandardMaterial({
                  color: interiorCfg.diningColor || '#9C663B',
                  roughness: 0.65,
                  metalness: 0.05,
                });
                const isSix = diningStyle === 'rect-6';
                const dtW = isSix ? Math.min(1.75, rw * 0.56) : Math.min(1.28, rw * 0.44);
                const dtD = Math.min(0.82, Math.max(0.58, rd * 0.28));
                // Keep dining table + pulled-out chairs strictly inside kitchen/dining room bounds (never outside doorway!)
                const chairClearZ = dtD / 2 + 0.48;
                const chairClearX = dtW / 2 + 0.28;
                const dtZ = room.cz + Math.min(rd * 0.16, Math.max(0, rd / 2 - chairClearZ));
                const dtX = room.cx - Math.min(rw * 0.05, Math.max(0, rw / 2 - chairClearX));
                const diningGroup = makeDraggableGroup('dining', dtX, dtZ, 0, chairClearX, chairClearZ);

                const addDiningChair = (cx: number, cz: number, faceRotY: number) => {
                  const chGroup = new THREE.Group();
                  chGroup.position.set(cx, 0.1, cz);
                  chGroup.rotation.y = faceRotY;
                  // 4 slim tapered legs
                  [-0.17, 0.17].forEach((lx) => {
                    [-0.17, 0.17].forEach((lz) => {
                      const lg = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.012, 0.42, 8), diningMat);
                      lg.position.set(lx, 0.21, lz);
                      lg.castShadow = true;
                      lg.userData.interiorObject = 'dining';
                      chGroup.add(lg);
                    });
                  });
                  // Rounded upholstered seat cushion + softly tilted curved backrest
                  addRoundedBox(chGroup, 0.42, 0.065, 0.42, 0, 0.44, 0, lightWoodMat, 0.025, 3, 'dining');
                  const back = addRoundedBox(chGroup, 0.4, 0.34, 0.055, 0, 0.68, -0.18, lightWoodMat, 0.025, 3, 'dining');
                  back.rotation.x = -0.12;
                  diningGroup.add(chGroup);
                };

                if (diningStyle === 'round-4') {
                  const rad = Math.min(0.68, rw * 0.24);
                  const top = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad, 0.06, 32), diningMat);
                  top.position.set(0, 0.78, 0);
                  top.castShadow = true;
                  top.userData.interiorObject = 'dining';
                  diningGroup.add(top);
                  const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.22, 0.68, 20), diningMat);
                  ped.position.set(0, 0.44, 0);
                  ped.userData.interiorObject = 'dining';
                  diningGroup.add(ped);
                  addCeramicVase(diningGroup, 0, 0.81, 0, 0.9, '#C47B50', 'dining');
                  [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2].forEach((ang) => {
                    addDiningChair(Math.cos(ang) * (rad + 0.28), Math.sin(ang) * (rad + 0.28), -ang - Math.PI / 2);
                  });
                } else {
                  addRoundedBox(diningGroup, dtW, 0.06, dtD, 0, 0.78, 0, diningMat, 0.022, 3, 'dining');
                  [-dtW * 0.4, dtW * 0.4].forEach((lx) => {
                    [-dtD * 0.35, dtD * 0.35].forEach((lz) => {
                      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.02, 0.67, 10), diningMat);
                      leg.position.set(lx, 0.43, lz);
                      leg.castShadow = true;
                      leg.userData.interiorObject = 'dining';
                      diningGroup.add(leg);
                    });
                  });
                  addCeramicVase(diningGroup, 0, 0.81, 0, 0.95, '#C47B50', 'dining');
                  const chairXs = isSix ? [-dtW * 0.34, 0, dtW * 0.34] : [-dtW * 0.26, dtW * 0.26];
                  chairXs.forEach((cx) => {
                    addDiningChair(cx, -dtD / 2 - 0.24, 0);
                    addDiningChair(cx, dtD / 2 + 0.24, Math.PI);
                  });
                }
                // Warm pendant lamps above dining table (when ceiling visible)
                if (!isCutawayTop) {
                  [-0.35, 0.35].forEach((cx) => {
                    addBox(houseGroup, 0.02, 0.85, 0.02, dtX + cx, yBase + fH - 0.55, dtZ, frameMat);
                    const pend = new THREE.Mesh(
                      new THREE.SphereGeometry(0.11, 12, 12),
                      bulbEmissiveMat
                    );
                    pend.position.set(dtX + cx, yBase + fH - 1.0, dtZ);
                    houseGroup.add(pend);
                  });
                }
              }
            } else if (room.type === 'bedroom') {
              if (!hiddenSet.has('bed') && !hasCatalogKindInRoom(['double-bed', 'bunk-bed'])) {
                const bedW = Math.min(1.65, rw * 0.48);
                const bedD = Math.min(1.92, rd * 0.52);
                // If this is a Front-row bedroom whose doorway opens on its BACK wall into the Central Corridor,
                // anchor the bed headboard flush against the SOLID RIGHT WALL so it NEVER blocks the doorway!
                const backWallHasDoor = Boolean(
                  corr && Math.abs((room.cz - rd / 2) - (corr.cz + corr.depth / 2)) < 0.45
                );
                const bedX = backWallHasDoor ? room.cx + rw / 2 - bedD / 2 - 0.26 : room.cx - rw * 0.08;
                const bedZ = backWallHasDoor ? room.cz + 0.14 : room.cz - rd / 2 + bedD / 2 + 0.22;
                const bedBaseRotY = backWallHasDoor ? -Math.PI / 2 : 0;
                const bedGroup = makeDraggableGroup('bed', bedX, bedZ, bedBaseRotY);
                if (interiorCfg.bedStyle === 'bunk') {
                  // 2-Tier Bunk Bed (Giường tầng) with 4 corner posts, upper safety guardrails & ladder!
                  const bW = Math.min(1.25, bedW);
                  const bD = Math.min(1.92, bedD);
                  const postH = 1.88;
                  const upperY = 1.18;
                  // 4 wooden corner posts
                  [-bW / 2 + 0.04, bW / 2 - 0.04].forEach((px) => {
                    [-bD / 2 + 0.04, bD / 2 - 0.04].forEach((pz) => {
                      addBox(bedGroup, 0.07, postH, 0.07, px, 0.11 + postH / 2, pz, woodMat, undefined, 'bed');
                    });
                  });
                  // Lower bunk
                  addBox(bedGroup, bW, 0.14, bD, 0, 0.34, 0, woodMat, undefined, 'bed');
                  addBox(bedGroup, bW - 0.08, 0.16, bD - 0.08, 0, 0.48, 0, mattressMat, undefined, 'bed');
                  addBox(bedGroup, bW - 0.06, 0.07, bD * 0.56, 0, 0.57, bD * 0.16, blanketMat, undefined, 'bed');
                  addBox(bedGroup, bW * 0.52, 0.12, 0.28, 0, 0.61, -bD * 0.34, whiteCeramicMat, undefined, 'bed');
                  // Upper bunk
                  addBox(bedGroup, bW, 0.14, bD, 0, upperY, 0, woodMat, undefined, 'bed');
                  addBox(bedGroup, bW - 0.08, 0.16, bD - 0.08, 0, upperY + 0.14, 0, mattressMat, undefined, 'bed');
                  addBox(bedGroup, bW - 0.06, 0.07, bD * 0.56, 0, upperY + 0.23, bD * 0.16, blanketMat, undefined, 'bed');
                  addBox(bedGroup, bW * 0.52, 0.12, 0.28, 0, upperY + 0.27, -bD * 0.34, whiteCeramicMat, undefined, 'bed');
                  // Upper safety guardrails (back, left, right with ladder gap)
                  addBox(bedGroup, bW, 0.28, 0.04, 0, upperY + 0.34, -bD / 2 + 0.03, lightWoodMat, undefined, 'bed');
                  addBox(bedGroup, 0.04, 0.28, bD, -bW / 2 + 0.03, upperY + 0.34, 0, lightWoodMat, undefined, 'bed');
                  addBox(bedGroup, 0.04, 0.28, bD * 0.66, bW / 2 - 0.03, upperY + 0.34, -bD * 0.15, lightWoodMat, undefined, 'bed');
                  // Side ladder (2 rails + 5 rungs)
                  const ladX = bW / 2 + 0.05;
                  addBox(bedGroup, 0.04, 1.48, 0.04, ladX, 0.85, bD * 0.24, lightWoodMat, undefined, 'bed');
                  addBox(bedGroup, 0.04, 1.48, 0.04, ladX, 0.85, bD * 0.44, lightWoodMat, undefined, 'bed');
                  for (let r = 0; r < 5; r++) {
                    addBox(bedGroup, 0.04, 0.035, bD * 0.22, ladX, 0.32 + r * 0.28, bD * 0.34, lightWoodMat, undefined, 'bed');
                  }
                } else {
                  const frameH = interiorCfg.bedStyle === 'minimal' ? 0.16 : 0.26;
                  const headH = interiorCfg.bedStyle === 'luxury' ? 1.28 : interiorCfg.bedStyle === 'minimal' ? 0.78 : 1.02;

                  // Rounded wooden bed plinth + plush rounded mattress + soft draped duvet + 2 plush pillows + bolster!
                  addRoundedBox(bedGroup, bedW, frameH, bedD, 0, 0.13 + frameH / 2, 0, woodMat, 0.04, 3, 'bed');
                  addRoundedBox(bedGroup, bedW - 0.06, 0.22, bedD - 0.06, 0, 0.13 + frameH + 0.1, 0, mattressMat, 0.065, 4, 'bed');
                  addRoundedBox(bedGroup, bedW - 0.02, 0.11, bedD * 0.56, 0, 0.13 + frameH + 0.21, bedD * 0.17, blanketMat, 0.05, 4, 'bed');
                  addRoundedBox(
                    bedGroup,
                    bedW + (interiorCfg.bedStyle === 'luxury' ? 0.35 : 0.08),
                    headH,
                    0.14,
                    0,
                    0.13 + headH / 2,
                    -bedD / 2,
                    interiorCfg.bedStyle === 'luxury' ? blanketMat : woodMat,
                    0.055,
                    4,
                    'bed'
                  );
                  const pl1 = addRoundedBox(bedGroup, bedW * 0.36, 0.14, 0.34, -bedW * 0.22, 0.13 + frameH + 0.25, -bedD * 0.34, whiteCeramicMat, 0.06, 4, 'bed');
                  pl1.rotation.x = 0.2;
                  const pl2 = addRoundedBox(bedGroup, bedW * 0.36, 0.14, 0.34, bedW * 0.22, 0.13 + frameH + 0.25, -bedD * 0.34, whiteCeramicMat, 0.06, 4, 'bed');
                  pl2.rotation.x = 0.2;
                  // Cozy bedside nightstands + warm lamps
                  if (rw >= 2.8) {
                    const lampGlow = new THREE.MeshStandardMaterial({ color: '#FEF3C7', emissive: '#F59E0B', emissiveIntensity: 0.6 });
                    [-bedW / 2 - 0.26, bedW / 2 + 0.26].forEach((nx) => {
                      addBox(bedGroup, 0.38, 0.44, 0.36, nx, 0.33, -bedD / 2 + 0.22, lightWoodMat, undefined, 'bed');
                      addBox(bedGroup, 0.16, 0.2, 0.16, nx, 0.65, -bedD / 2 + 0.22, lampGlow, undefined, 'bed');
                    });
                  }
                  // Soft rug under bed
                  addBox(bedGroup, bedW + 0.6, 0.02, bedD * 0.72, 0, 0.12, 0.25, rugMat, undefined, 'bed');
                }
              }
              // Selectable, Draggable & Removable Built-in Bedroom Wardrobe (Anti-Collision: never blocks corridor doorway or exterior windows!)
              if (rw >= 2.6 && !hiddenSet.has('wardrobe') && !hasCatalogKindInRoom(['wardrobe', 'wardrobe-glass'])) {
                const leftIsInterior = room.cx - rw / 2 > fLeftX + 0.45;
                const rightIsInterior = room.cx + rw / 2 < fRightX - 0.45;
                const placeOnRight = !leftIsInterior && rightIsInterior;
                const wrBaseX = placeOnRight ? room.cx + rw / 2 - 0.34 : room.cx - rw / 2 + 0.34;
                // If corridor doorway sits at room.cz on that interior wall, tuck wardrobe neatly into the front corner away from the doorway!
                const bedRightFacesCorr = Boolean(
                  corr && Math.abs((room.cx + rw / 2) - (corr.cx - corr.width / 2)) < 0.45
                );
                const bedLeftFacesCorr = Boolean(
                  corr && Math.abs((room.cx - rw / 2) - (corr.cx + corr.width / 2)) < 0.45
                );
                const doorOnWardrobeWall =
                  (placeOnRight && bedRightFacesCorr) || (!placeOnRight && bedLeftFacesCorr);
                const wrD = doorOnWardrobeWall
                  ? Math.min(1.05, Math.max(0.7, (rd - 1.15) / 2))
                  : Math.min(1.4, rd * 0.42);
                const wrBaseZ = doorOnWardrobeWall
                  ? room.cz + rd / 2 - wrD / 2 - 0.16
                  : room.cz + rd * 0.12;
                const wrGroup = makeDraggableGroup('wardrobe', wrBaseX, wrBaseZ);
                if (placeOnRight && !offsets['wardrobe']?.rotY) {
                  wrGroup.rotation.y = Math.PI;
                }
                const wrMat = new THREE.MeshStandardMaterial({
                  color: interiorCfg.wardrobeColor || '#F5F5F4',
                  roughness: 0.55,
                  metalness: 0.05,
                });
                addBox(wrGroup, 0.54, 2.05, wrD, 0, 1.12, 0, wrMat, undefined, 'wardrobe');
                // Center 2-door seam + sleek vertical handles on the +X face facing the room
                addBox(wrGroup, 0.02, 1.94, 0.02, 0.275, 1.12, 0, frameMat, undefined, 'wardrobe');
                addBox(wrGroup, 0.04, 0.34, 0.03, 0.285, 1.14, -0.08, doorHandleMat, undefined, 'wardrobe');
                addBox(wrGroup, 0.04, 0.34, 0.03, 0.285, 1.14, 0.08, doorHandleMat, undefined, 'wardrobe');
              }
            } else if (room.type === 'bathroom') {
              // Selectable, Draggable & Removable Built-in Bathroom Fixtures (Lavabo + Faucet + Mirror + Shower Glass + Rainfall Shower + Toilet)
              if (!hiddenSet.has('bathroom')) {
                const bathGroup = makeDraggableGroup('bathroom', room.cx, room.cz);
                const defChromeMat = new THREE.MeshStandardMaterial({ color: '#E2E8F0', roughness: 0.15, metalness: 0.92 });
                const vanW = Math.min(0.84, rw * 0.48);
                const glossyPorcelain = new THREE.MeshPhysicalMaterial({ color: '#FAFAFA', roughness: 0.1, clearcoat: 0.9 });
                const mirrorPhysical = new THREE.MeshPhysicalMaterial({
                  color: '#E6F4FA',
                  emissive: '#BAE6FD',
                  emissiveIntensity: 0.22,
                  roughness: 0.03,
                  metalness: 0.94,
                  clearcoat: 1.0,
                });
                const goldRimMat = new THREE.MeshStandardMaterial({ color: '#D4B062', roughness: 0.25, metalness: 0.85 });
                // Rounded Lavabo vanity + ceramic oval vessel basin + chrome gooseneck faucet + capsule LED mirror
                addRoundedBox(bathGroup, vanW, 0.5, 0.44, 0, 0.43, -rd / 2 + 0.32, lightWoodMat, 0.025, 3, 'bathroom');
                addRoundedBox(bathGroup, vanW + 0.04, 0.05, 0.46, 0, 0.7, -rd / 2 + 0.32, glossyPorcelain, 0.018, 3, 'bathroom');
                const basinCyl = new THREE.Mesh(new THREE.CylinderGeometry(vanW * 0.28, vanW * 0.22, 0.13, 24), glossyPorcelain);
                basinCyl.position.set(0, 0.78, -rd / 2 + 0.34);
                basinCyl.scale.set(1.2, 1, 0.85);
                basinCyl.userData.interiorObject = 'bathroom';
                bathGroup.add(basinCyl);
                addBox(bathGroup, 0.026, 0.17, 0.026, 0, 0.84, -rd / 2 + 0.2, defChromeMat, undefined, 'bathroom');
                addBox(bathGroup, 0.026, 0.026, 0.12, 0, 0.91, -rd / 2 + 0.25, defChromeMat, undefined, 'bathroom');
                // Capsule-rounded backlit mirror with gold rim
                addRoundedBox(bathGroup, vanW * 0.86, 0.78, 0.035, 0, 1.42, -rd / 2 + 0.14, goldRimMat, vanW * 0.2, 4, 'bathroom');
                addRoundedBox(bathGroup, vanW * 0.8, 0.72, 0.04, 0, 1.42, -rd / 2 + 0.145, mirrorPhysical, vanW * 0.18, 4, 'bathroom');
                // Frameless physical-glass shower screen + Built-in Chrome Rainfall Showerhead
                // Keep left side clear when WC doorway is on the left wall!
                const wcHasLeftDoor = Boolean(
                  corr && Math.abs((room.cx - rw / 2) - (corr.cx + corr.width / 2)) < 0.45
                );
                const shX = wcHasLeftDoor ? rw / 2 - 0.18 : -rw / 2 + 0.16;
                const shDir = wcHasLeftDoor ? -1 : 1;
                const shZ = rd * 0.28;
                addBox(bathGroup, 0.025, 1.98, rd * 0.36, wcHasLeftDoor ? rw * 0.08 : -rw * 0.12, 1.09, shZ, glassMat, undefined, 'bathroom');
                addBox(bathGroup, 0.03, 1.25, 0.03, shX, 1.5, shZ, defChromeMat, undefined, 'bathroom');
                addRoundedBox(bathGroup, 0.07, 0.055, 0.22, shX + 0.03 * shDir, 1.05, shZ, defChromeMat, 0.015, 2, 'bathroom');
                addBox(bathGroup, 0.28, 0.025, 0.025, shX + 0.14 * shDir, 2.1, shZ, defChromeMat, undefined, 'bathroom');
                const defHead = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.022, 20), defChromeMat);
                defHead.position.set(shX + 0.26 * shDir, 2.06, shZ);
                defHead.userData.interiorObject = 'bathroom';
                bathGroup.add(defHead);
                // Sculpted one-piece ceramic toilet (LatheGeometry curved bowl + rounded tank + chrome flush button)
                const tx = wcHasLeftDoor ? rw * 0.22 : rw * 0.22;
                const tz = wcHasLeftDoor ? -rd * 0.02 : rd * 0.16;
                const bowlPts = [
                  new THREE.Vector2(0.01, 0),
                  new THREE.Vector2(0.14, 0),
                  new THREE.Vector2(0.15, 0.16),
                  new THREE.Vector2(0.21, 0.34),
                  new THREE.Vector2(0.2, 0.38),
                ];
                const tBowl = new THREE.Mesh(new THREE.LatheGeometry(bowlPts, 24), glossyPorcelain);
                tBowl.position.set(tx, 0.1, tz + 0.06);
                tBowl.scale.set(0.92, 1, 1.22);
                tBowl.castShadow = true;
                tBowl.userData.interiorObject = 'bathroom';
                bathGroup.add(tBowl);
                const tLid = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.032, 24), glossyPorcelain);
                tLid.position.set(tx, 0.495, tz + 0.06);
                tLid.scale.set(0.94, 1, 1.22);
                tLid.userData.interiorObject = 'bathroom';
                bathGroup.add(tLid);
                addRoundedBox(bathGroup, 0.38, 0.54, 0.19, tx, 0.48, tz - 0.2, glossyPorcelain, 0.055, 4, 'bathroom');
                addRoundedBox(bathGroup, 0.075, 0.025, 0.045, tx, 0.76, tz - 0.2, defChromeMat, 0.01, 2, 'bathroom');
              }
            } else if (room.type === 'altar') {
              // Interactive, Movable & Removable Altar Cabinet + Grounded CNC Backdrop!
              if (!hiddenSet.has('altar') && !hasCatalogKindInRoom(['altar-cabinet'])) {
                const altarStyle = interiorCfg.altarStyle || 'traditional';
                const altarWoodMat = new THREE.MeshStandardMaterial({
                  color: interiorCfg.altarColor || '#6B3E26',
                  roughness: 0.58,
                  metalness: 0.06,
                });
                const altarGroup = makeDraggableGroup('altar', room.cx, room.cz - rd * 0.22);
                const aW = Math.min(1.55, rw * 0.48);

                // Main altar table / cabinet resting solidly on floor
                addBox(altarGroup, aW, 1.18, 0.62, 0, 0.69, 0, altarWoodMat, undefined, 'altar');
                addBox(altarGroup, aW + 0.1, 0.08, 0.68, 0, 1.3, 0, altarWoodMat, undefined, 'altar');
                // Brass incense burner + twin ceremonial vases
                const burner = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.09, 0.16, 14), brassFixtureMat);
                burner.position.set(0, 1.42, 0.06);
                burner.userData.interiorObject = 'altar';
                altarGroup.add(burner);
                [-aW * 0.34, aW * 0.34].forEach((vx) => {
                  const vase = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 0.26, 12), brassFixtureMat);
                  vase.position.set(vx, 1.47, -0.05);
                  vase.userData.interiorObject = 'altar';
                  altarGroup.add(vase);
                });

                if (altarStyle === 'traditional') {
                  // Lower offering table (bàn cơm) tucked neatly in front
                  addBox(altarGroup, aW * 0.72, 0.62, 0.44, 0, 0.41, 0.46, altarWoodMat, undefined, 'altar');
                } else if (altarStyle === 'modern-slat') {
                  // Grounded decorative wooden slat backdrop panel standing solidly on the floor behind the altar
                  const backH = isCutawayTop ? Math.min(partH, 2.25) : 2.55;
                  addBox(altarGroup, aW + 0.5, backH, 0.06, 0, 0.1 + backH / 2, -0.36, lightWoodMat, undefined, 'altar');
                  for (let s = -3; s <= 3; s++) {
                    addBox(altarGroup, 0.05, backH, 0.09, s * ((aW + 0.4) / 7), 0.1 + backH / 2, -0.34, altarWoodMat, undefined, 'altar');
                  }
                }
                // Ceremonial floor rug in front of altar
                addBox(altarGroup, Math.min(1.65, rw * 0.5), 0.025, 1.15, 0, 0.115, 0.85, rugMat, undefined, 'altar');
              }
            } else if (room.type === 'study') {
              // Home Office / Reading Room: Wide Desk + Monitor + Office Chair + Tall Bookshelf!
              const deskW = Math.min(1.5, rw * 0.48);
              addBox(houseGroup, deskW, 0.06, 0.65, room.cx, yBase + 0.78, room.cz - rd * 0.22, lightWoodMat);
              addBox(houseGroup, 0.08, 0.72, 0.58, room.cx - deskW / 2 + 0.08, yBase + 0.44, room.cz - rd * 0.22, frameMat);
              addBox(houseGroup, 0.08, 0.72, 0.58, room.cx + deskW / 2 - 0.08, yBase + 0.44, room.cz - rd * 0.22, frameMat);
              // Monitor on desk
              addBox(houseGroup, 0.58, 0.34, 0.04, room.cx, yBase + 1.08, room.cz - rd * 0.28, frameMat);
              // Office chair
              addBox(houseGroup, 0.48, 0.48, 0.48, room.cx, yBase + 0.35, room.cz + rd * 0.06, sofaFabricMat);
              // Tall Bookshelf against left wall
              addBox(houseGroup, 0.38, 2.05, Math.min(1.5, rd * 0.48), room.cx - rw / 2 + 0.26, yBase + 1.12, room.cz, woodMat);
            } else if (room.type === 'gym') {
              // Home Gym: Treadmill + Yoga Mat + Dumbbell Rack!
              const yogaMat = new THREE.MeshStandardMaterial({ color: '#0EA5E9', roughness: 0.9 });
              addBox(houseGroup, 0.75, 0.03, Math.min(1.75, rd * 0.52), room.cx + rw * 0.18, yBase + 0.12, room.cz, yogaMat);
              // Treadmill base + console
              const tmX = room.cx - rw * 0.16;
              addBox(houseGroup, 0.78, 0.14, Math.min(1.65, rd * 0.48), tmX, yBase + 0.18, room.cz, frameMat);
              addBox(houseGroup, 0.74, 1.15, 0.12, tmX, yBase + 0.72, room.cz - Math.min(0.75, rd * 0.22), frameMat);
              // Dumbbell rack
              addBox(houseGroup, 0.95, 0.58, 0.35, room.cx, yBase + 0.39, room.cz - rd / 2 + 0.32, frameMat);
            } else if (room.type === 'storage') {
              // Organized Storage Room: Independently selectable, draggable, rotatable & removable shelving unit + storage cabinet!
              if (!hiddenSet.has('storageShelf')) {
                const shelfW = Math.min(1.6, rw * 0.55);
                const shelfGrp = makeDraggableGroup('storageShelf', room.cx, room.cz - rd / 2 + 0.34);
                addBox(shelfGrp, shelfW, 1.95, 0.48, 0, 1.08, 0, lightWoodMat, undefined, 'storageShelf');
                // Horizontal rack shelf ledges so it reads cleanly as a real multi-tier storage rack
                [0.45, 0.95, 1.45, 1.95].forEach((sy) => {
                  addBox(shelfGrp, shelfW + 0.03, 0.04, 0.5, 0, sy, 0.01, woodMat, undefined, 'storageShelf');
                });
              }
              if (!hiddenSet.has('storageCabinet')) {
                const cabD = Math.min(1.4, rd * 0.48);
                const cabGrp = makeDraggableGroup('storageCabinet', room.cx - rw / 2 + 0.32, room.cz + rd * 0.1);
                addBox(cabGrp, 0.48, 1.85, cabD, 0, 1.02, 0, cabinetMat, undefined, 'storageCabinet');
                addBox(cabGrp, 0.02, 1.76, 0.02, 0.245, 1.02, 0, frameMat, undefined, 'storageCabinet');
                addBox(cabGrp, 0.035, 0.26, 0.03, 0.255, 1.05, -0.07, doorHandleMat, undefined, 'storageCabinet');
                addBox(cabGrp, 0.035, 0.26, 0.03, 0.255, 1.05, 0.07, doorHandleMat, undefined, 'storageCabinet');
              }
            } else if (room.type === 'laundry') {
              // Laundry / Drying Room: Front-load washing machine + folding counter + stainless drying rack
              const wMachMat = new THREE.MeshStandardMaterial({ color: '#F8FAFC', roughness: 0.3, metalness: 0.15 });
              const inoxM = new THREE.MeshStandardMaterial({ color: '#E2E8F0', roughness: 0.2, metalness: 0.9 });
              addBox(houseGroup, 0.65, 0.85, 0.62, room.cx - rw * 0.22, yBase + 0.52, room.cz - rd / 2 + 0.4, wMachMat);
              const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.04, 18), frameMat);
              drum.rotation.x = Math.PI / 2;
              drum.position.set(room.cx - rw * 0.22, yBase + 0.5, room.cz - rd / 2 + 0.72);
              houseGroup.add(drum);
              addBox(houseGroup, Math.min(1.2, rw * 0.35), 0.85, 0.55, room.cx + rw * 0.18, yBase + 0.52, room.cz - rd / 2 + 0.38, cabinetMat);
              // Drying rack
              const rW = Math.min(1.8, rw * 0.55);
              addBox(houseGroup, 0.035, 1.45, 0.035, room.cx - rW / 2, yBase + 0.82, room.cz + rd * 0.15, inoxM);
              addBox(houseGroup, 0.035, 1.45, 0.035, room.cx + rW / 2, yBase + 0.82, room.cz + rd * 0.15, inoxM);
              addBox(houseGroup, rW + 0.1, 0.03, 0.03, room.cx, yBase + 1.52, room.cz + rd * 0.15, inoxM);
            } else if (room.type === 'balcony') {
              // Outdoor Chill Balcony / Terrace: Round tea table + 2 patio chairs + greenery
              addBox(houseGroup, 0.68, 0.58, 0.68, room.cx, yBase + 0.39, room.cz, lightWoodMat);
              addBox(houseGroup, 0.48, 0.45, 0.48, room.cx - 0.65, yBase + 0.32, room.cz, sofaFabricMat);
              addBox(houseGroup, 0.48, 0.45, 0.48, room.cx + 0.65, yBase + 0.32, room.cz, sofaFabricMat);
              const bush = new THREE.Mesh(new THREE.DodecahedronGeometry(0.32, 1), new THREE.MeshStandardMaterial({ color: '#3F7D44', roughness: 0.85 }));
              bush.position.set(room.cx + rw * 0.32, yBase + 0.55, room.cz - rd * 0.25);
              houseGroup.add(bush);
            } else if (room.type === 'dressing') {
              // Walk-in Closet (Phòng thay đồ): Dual wardrobes + center accessory island
              addBox(houseGroup, 0.52, 2.05, Math.min(2.2, rd * 0.68), room.cx - rw / 2 + 0.34, yBase + 1.12, room.cz, cabinetMat);
              addBox(houseGroup, 0.52, 2.05, Math.min(2.2, rd * 0.68), room.cx + rw / 2 - 0.34, yBase + 1.12, room.cz, cabinetMat);
              addBox(houseGroup, Math.min(0.95, rw * 0.32), 0.88, Math.min(1.2, rd * 0.38), room.cx, yBase + 0.54, room.cz, lightWoodMat);
            } else if (room.type === 'entertainment') {
              // Home Cinema / Karaoke Room: Giant 100" Screen + Twin Speakers + Lounge Sofa
              addBox(houseGroup, Math.min(2.4, rw * 0.65), 1.35, 0.08, room.cx, yBase + 1.45, room.cz - rd / 2 + 0.16, frameMat);
              addBox(houseGroup, Math.min(2.3, rw * 0.62), 1.25, 0.03, room.cx, yBase + 1.45, room.cz - rd / 2 + 0.21, tvScreenMat);
              addBox(houseGroup, 0.32, 1.15, 0.32, room.cx - Math.min(1.4, rw * 0.38), yBase + 0.68, room.cz - rd / 2 + 0.3, frameMat);
              addBox(houseGroup, 0.32, 1.15, 0.32, room.cx + Math.min(1.4, rw * 0.38), yBase + 0.68, room.cz - rd / 2 + 0.3, frameMat);
              addBox(houseGroup, Math.min(2.4, rw * 0.68), 0.45, 0.85, room.cx, yBase + 0.32, room.cz + rd * 0.22, sofaFabricMat);
            } else if (room.type === 'kids') {
              // Kids Bedroom: Colorful 2-tier bunk bed + study desk
              const kidBlanket = new THREE.MeshStandardMaterial({ color: '#38BDF8', roughness: 0.85 });
              addBox(houseGroup, 1.1, 0.2, 1.85, room.cx - rw * 0.18, yBase + 0.32, room.cz, woodMat);
              addBox(houseGroup, 1.05, 0.18, 1.78, room.cx - rw * 0.18, yBase + 0.5, room.cz, kidBlanket);
              addBox(houseGroup, 1.1, 0.2, 1.85, room.cx - rw * 0.18, yBase + 1.25, room.cz, woodMat);
              addBox(houseGroup, 1.05, 0.18, 1.78, room.cx - rw * 0.18, yBase + 1.43, room.cz, kidBlanket);
              addBox(houseGroup, 1.05, 0.72, 0.55, room.cx + rw * 0.25, yBase + 0.46, room.cz - rd * 0.2, lightWoodMat);
            } else if (room.type === 'garage-room') {
              // Indoor Full-Lot Ground-Floor Garage: Epoxy floor + parking bay stripes + detailed 3D SUV(s) + wall storage rack!
              const epoxyMat = new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.52, metalness: 0.08 });
              const stripeMat = new THREE.MeshStandardMaterial({ color: '#FACC15', roughness: 0.6 });
              const carBodyMat = new THREE.MeshStandardMaterial({ color: '#F1F5F9', roughness: 0.22, metalness: 0.55 });
              const carBodyMat2 = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.25, metalness: 0.6 });
              const carGlassMat = new THREE.MeshStandardMaterial({ color: '#0F172A', roughness: 0.1, metalness: 0.72 });
              const tireMatG = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.88 });
              const rimMatG = new THREE.MeshStandardMaterial({ color: '#CBD5E1', roughness: 0.22, metalness: 0.82 });
              const headMatG = new THREE.MeshStandardMaterial({ color: '#FEF08A', emissive: '#FDE047', emissiveIntensity: 0.5 });
              const tailMatG = new THREE.MeshStandardMaterial({ color: '#DC2626', emissive: '#EF4444', emissiveIntensity: 0.45 });

              // Epoxy floor pad
              addBox(houseGroup, rw - 0.12, 0.025, rd - 0.12, room.cx, yBase + 0.115, room.cz, epoxyMat);
              // Parking bay yellow guide stripes
              const carCount = rw >= 6.4 ? 2 : 1;
              const carOffsetsX = carCount === 2 ? [-rw * 0.23, rw * 0.23] : [0];
              carOffsetsX.forEach((ox, cIdx) => {
                const bayW = Math.min(2.35, rw / carCount - 0.45);
                const bayD = Math.min(4.6, rd - 0.65);
                const cxC = room.cx + ox;
                const czC = room.cz + Math.min(0.4, (rd - bayD) * 0.15);
                addBox(houseGroup, 0.07, 0.01, bayD, cxC - bayW / 2, yBase + 0.132, czC, stripeMat);
                addBox(houseGroup, 0.07, 0.01, bayD, cxC + bayW / 2, yBase + 0.132, czC, stripeMat);
                addBox(houseGroup, bayW, 0.01, 0.07, cxC, yBase + 0.132, czC - bayD / 2, stripeMat);

                // Detailed 3D SUV parked inside indoor garage
                const cLen = Math.min(4.0, bayD - 0.35);
                const cWid = Math.min(1.78, bayW - 0.3);
                const bMat = cIdx === 0 ? carBodyMat : carBodyMat2;
                addBox(houseGroup, cWid, 0.56, cLen, cxC, yBase + 0.56, czC, bMat);
                addBox(houseGroup, cWid * 0.86, 0.48, cLen * 0.56, cxC, yBase + 1.04, czC - cLen * 0.04, bMat);
                addBox(houseGroup, cWid * 0.89, 0.36, cLen * 0.5, cxC, yBase + 1.02, czC - cLen * 0.04, carGlassMat);
                // Headlights (+Z facing street) & taillights (-Z)
                addBox(houseGroup, 0.3, 0.13, 0.06, cxC - cWid * 0.34, yBase + 0.64, czC + cLen / 2 + 0.01, headMatG);
                addBox(houseGroup, 0.3, 0.13, 0.06, cxC + cWid * 0.34, yBase + 0.64, czC + cLen / 2 + 0.01, headMatG);
                addBox(houseGroup, 0.32, 0.13, 0.06, cxC - cWid * 0.34, yBase + 0.66, czC - cLen / 2 - 0.01, tailMatG);
                addBox(houseGroup, 0.32, 0.13, 0.06, cxC + cWid * 0.34, yBase + 0.66, czC - cLen / 2 - 0.01, tailMatG);
                // 4 Wheels
                const wOffX = cWid * 0.48;
                const wOffZ = cLen * 0.31;
                [
                  [-wOffX, wOffZ],
                  [wOffX, wOffZ],
                  [-wOffX, -wOffZ],
                  [wOffX, -wOffZ],
                ].forEach(([wx, wz]) => {
                  const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.22, 16), tireMatG);
                  wh.rotation.z = Math.PI / 2;
                  wh.position.set(cxC + wx, yBase + 0.38, czC + wz);
                  wh.castShadow = true;
                  houseGroup.add(wh);
                  const rm = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.24, 12), rimMatG);
                  rm.rotation.z = Math.PI / 2;
                  rm.position.set(cxC + wx, yBase + 0.38, czC + wz);
                  houseGroup.add(rm);
                });
              });
            } else if (room.type === 'skylight') {
              // Indoor Zen Skylight Atrium (Giếng trời thông tầng + tiểu cảnh cây xanh!)
              addBox(houseGroup, rw * 0.78, 0.08, rd * 0.78, room.cx, yBase + 0.15, room.cz, concreteMat);
              if (!hiddenSet.has('plant')) {
                const skyMaxR = Math.max(0.16, Math.min(0.34, rw * 0.34, rd * 0.34));
                const skyScale = Math.max(0.5, Math.min(1.3, interiorCfg.plantScale ?? 1.0));
                const rFinal = Math.min(skyMaxR, skyMaxR * skyScale);
                const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 1.25, 10), woodMat);
                trunk.position.set(room.cx, yBase + 0.75, room.cz);
                trunk.userData.interiorObject = 'plant';
                houseGroup.add(trunk);
                const canopy = new THREE.Mesh(
                  new THREE.DodecahedronGeometry(rFinal, 1),
                  new THREE.MeshStandardMaterial({ color: '#3F7D44', roughness: 0.82 })
                );
                canopy.position.set(room.cx, yBase + 1.45, room.cz);
                canopy.userData.interiorObject = 'plant';
                houseGroup.add(canopy);
              }
            } else if (room.type === 'tea-room') {
              // Vietnamese / Japanese Tea Room (Phòng trà / SHC)
              addBox(houseGroup, Math.min(1.25, rw * 0.4), 0.34, Math.min(0.85, rd * 0.32), room.cx, yBase + 0.28, room.cz, woodMat);
              addBox(houseGroup, Math.min(2.1, rw * 0.65), 0.03, Math.min(1.8, rd * 0.55), room.cx, yBase + 0.12, room.cz, rugMat);
              [-0.65, 0.65].forEach((ox) => {
                addBox(houseGroup, 0.42, 0.1, 0.42, room.cx + ox, yBase + 0.18, room.cz, sofaFabricMat);
              });
            } else if (room.type === 'pool') {
              // Indoor / Upper-Floor Swimming Pool Room (Khu bể bơi trên tầng / trong nhà)
              // If user/AI already placed a custom catalog pool item (`pool-*`) inside this room, render waterproof deck only (no double pool!)
              const hasCustomPoolItem = (interiorCfg.placedItems || []).some(
                (it) =>
                  it.floor === f + 1 &&
                  it.kind.startsWith('pool-') &&
                  Math.abs(it.x - room.cx) <= rw / 2 + 0.5 &&
                  Math.abs(it.z - room.cz) <= rd / 2 + 0.5
              );
              const poolW = Math.max(1.4, rw * 0.72);
              const poolD = Math.max(1.8, rd * 0.72);
              const copingMat = new THREE.MeshStandardMaterial({ color: '#E2E8F0', roughness: 0.62 });
              if (!hasCustomPoolItem) {
                const mosaicMat = new THREE.MeshStandardMaterial({ color: '#0284C7', roughness: 0.32, metalness: 0.12 });
                const waterMat = new THREE.MeshStandardMaterial({
                  color: '#38BDF8',
                  roughness: 0.08,
                  metalness: 0.24,
                  transparent: true,
                  opacity: 0.82,
                });
                const inoxMat = new THREE.MeshStandardMaterial({ color: '#E2E8F0', roughness: 0.18, metalness: 0.92 });
                // Raised waterproof perimeter coping deck
                addBox(houseGroup, poolW + 0.32, 0.46, poolD + 0.32, room.cx, yBase + 0.33, room.cz, copingMat);
                // Sunken mosaic basin + glowing turquoise water surface
                addBox(houseGroup, poolW, 0.4, poolD, room.cx, yBase + 0.34, room.cz, mosaicMat);
                addBox(houseGroup, poolW - 0.06, 0.05, poolD - 0.06, room.cx, yBase + 0.54, room.cz, waterMat);
                // Ceramic corner entry steps + stainless handrail
                addBox(houseGroup, Math.min(0.85, poolW * 0.32), 0.34, 0.32, room.cx - poolW * 0.28, yBase + 0.38, room.cz + poolD / 2 - 0.2, copingMat);
                addBox(houseGroup, 0.035, 0.65, 0.035, room.cx - poolW * 0.28, yBase + 0.68, room.cz + poolD / 2 + 0.05, inoxMat);
                addBox(houseGroup, 0.035, 0.65, 0.035, room.cx - poolW * 0.28 + 0.38, yBase + 0.68, room.cz + poolD / 2 + 0.05, inoxMat);
                addBox(houseGroup, 0.42, 0.035, 0.035, room.cx - poolW * 0.28 + 0.19, yBase + 0.98, room.cz + poolD / 2 + 0.05, inoxMat);
              }
            } else if (room.type === 'wooden-pavilion') {
              // Traditional Vietnamese Wooden Stilt House / Pavilion Room (Nhà sàn bằng gỗ)
              if (!hasCatalogKindInRoom(['wooden-pavilion-unit'])) {
              const stiltW = Math.max(1.8, rw * 0.82);
              const stiltD = Math.max(1.8, rd * 0.82);
              const limWoodMat = new THREE.MeshStandardMaterial({ color: '#6B3E20', roughness: 0.6, metalness: 0.04 });
              const warmPlankMat = new THREE.MeshStandardMaterial({ color: '#A36A3A', roughness: 0.68 });
              const cushionMat = new THREE.MeshStandardMaterial({ color: '#B91C1C', roughness: 0.85 });
              const deckY = yBase + 0.46;
              // Raised timber floor platform + 2 wooden entry steps
              addBox(houseGroup, stiltW, 0.12, stiltD, room.cx, deckY, room.cz, warmPlankMat);
              addBox(houseGroup, Math.min(1.0, stiltW * 0.4), 0.14, 0.24, room.cx, yBase + 0.17, room.cz + stiltD / 2 + 0.12, limWoodMat);
              addBox(houseGroup, Math.min(1.0, stiltW * 0.4), 0.14, 0.24, room.cx, yBase + 0.31, room.cz + stiltD / 2 - 0.02, limWoodMat);
              // 4 Round lim-wood stilt columns + upper tie-beams
              const colH = isCutawayTop ? Math.min(1.9, partH - 0.15) : fH - 0.35;
              [-stiltW / 2 + 0.18, stiltW / 2 - 0.18].forEach((ox) => {
                [-stiltD / 2 + 0.18, stiltD / 2 - 0.18].forEach((oz) => {
                  const col = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, colH, 14), limWoodMat);
                  col.position.set(room.cx + ox, yBase + 0.1 + colH / 2, room.cz + oz);
                  col.castShadow = true;
                  houseGroup.add(col);
                });
              });
              // Wooden baluster railings on left & right edges
              [-stiltW / 2 + 0.12, stiltW / 2 - 0.12].forEach((ox) => {
                addBox(houseGroup, 0.06, 0.06, stiltD - 0.2, room.cx + ox, deckY + 0.68, room.cz, limWoodMat);
                const bCount = Math.max(3, Math.floor(stiltD / 0.38));
                for (let bi = 1; bi < bCount; bi++) {
                  const bz = room.cz - stiltD / 2 + (stiltD * bi) / bCount;
                  addBox(houseGroup, 0.04, 0.62, 0.04, room.cx + ox, deckY + 0.36, bz, limWoodMat);
                }
              });
              // Low sập gỗ tea table + silk cushions in the center of the stilt deck
              addBox(houseGroup, Math.min(1.25, stiltW * 0.42), 0.3, Math.min(0.85, stiltD * 0.34), room.cx, deckY + 0.21, room.cz, limWoodMat);
              [-0.45, 0.45].forEach((cxOff) => {
                addBox(houseGroup, 0.38, 0.08, 0.38, room.cx + cxOff, deckY + 0.1, room.cz + Math.min(0.55, stiltD * 0.25), cushionMat);
              });
              }
            }

            // ================= SMART CEILING DECORATIVE FIXTURES & WALL SWITCHES =================
            // Wall-mounted electrical switch plate flush on a REAL solid wall (never floating in mid-air or in open/outdoor spaces!)
            const skipSwitchRoom =
              room.type === 'bathroom' ||
              room.type === 'balcony' ||
              room.type === 'skylight' ||
              room.type === 'pool' ||
              room.type === 'wooden-pavilion' ||
              room.type === 'hallway';
            if (!skipSwitchRoom) {
              const swZDefault = Math.max(room.cz - rd / 2 + 0.45, Math.min(room.cz + rd / 2 - 0.45, room.cz + rd / 2 - 0.65));
              const swXDefault = Math.max(room.cx - rw / 2 + 0.45, Math.min(room.cx + rw / 2 - 0.45, room.cx - rw / 2 + 0.65));
              const touchesLeftExt = Math.abs(room.cx - rw / 2 - (fLeftX + wallT)) < 0.28;
              const touchesRightExt = Math.abs(room.cx + rw / 2 - (fRightX - wallT)) < 0.28;
              const touchesBackExt = Math.abs(room.cz - rd / 2 - (fBackZ + wallT)) < 0.28;

              // Check if a solid interior partition wall actually exists at (px, pz) on this floor
              const hasSolidPartitionAt = (px: number, pz: number) =>
                builtInObstaclesRef.current.some(
                  (o) => o.floor === f + 1 && o.solid && px >= o.minX - 0.08 && px <= o.maxX + 0.08 && pz >= o.minZ - 0.08 && pz <= o.maxZ + 0.08
                );

              // Exterior wall inner linerMesh visible face sits at (fLeftX + wallT + 0.021) / (fRightX - wallT - 0.021) / (fBackZ + wallT + 0.021);
              // interior partition wall (0.10m thick) visible face sits at (wallCenter ± 0.050).
              let swMount: { x: number; z: number; axis: 'x' | 'z'; faceSign: 1 | -1 } | null = null;
              if (touchesLeftExt) {
                swMount = { x: fLeftX + wallT + 0.022, z: swZDefault, axis: 'z', faceSign: 1 };
              } else if (touchesRightExt) {
                swMount = { x: fRightX - wallT - 0.022, z: swZDefault, axis: 'z', faceSign: -1 };
              } else if (touchesBackExt) {
                swMount = { x: swXDefault, z: fBackZ + wallT + 0.022, axis: 'x', faceSign: 1 };
              } else if (hasSolidPartitionAt(room.cx - rw / 2, swZDefault)) {
                swMount = { x: room.cx - rw / 2 + 0.051, z: swZDefault, axis: 'z', faceSign: 1 };
              } else if (hasSolidPartitionAt(room.cx + rw / 2, swZDefault)) {
                swMount = { x: room.cx + rw / 2 - 0.051, z: swZDefault, axis: 'z', faceSign: -1 };
              } else if (hasSolidPartitionAt(swXDefault, room.cz - rd / 2)) {
                swMount = { x: swXDefault, z: room.cz - rd / 2 + 0.051, axis: 'x', faceSign: 1 };
              }

              if (swMount) {
                // Premium Smart Glass Touch Switch mounted FLUSH on top of the visible inner wall face
                const swGrp = new THREE.Group();
                swGrp.position.set(swMount.x, yBase + 1.24, swMount.z);
                swGrp.rotation.y =
                  swMount.axis === 'z' ? (swMount.faceSign === 1 ? Math.PI / 2 : -Math.PI / 2) : 0;

                const swBezelMat = new THREE.MeshStandardMaterial({
                  color: '#D4B06A',
                  roughness: 0.28,
                  metalness: 0.78,
                });
                const swGlassMat = new THREE.MeshPhysicalMaterial({
                  color: '#19202B',
                  roughness: 0.1,
                  metalness: 0.25,
                  clearcoat: 1.0,
                  clearcoatRoughness: 0.06,
                });
                const swLedMat = new THREE.MeshStandardMaterial({
                  color: isLightsOn ? '#FDE68A' : '#7DD3FC',
                  emissive: isLightsOn ? '#F59E0B' : '#0EA5E9',
                  emissiveIntensity: isLightsOn ? 2.4 : 0.9,
                  roughness: 0.2,
                });

                // Champagne gold outer frame + dark glass touch panel
                addBox(swGrp, 0.118, 0.168, 0.014, 0, 0, 0.007, swBezelMat, undefined, 'lighting');
                addBox(swGrp, 0.104, 0.154, 0.008, 0, 0, 0.015, swGlassMat, undefined, 'lighting');

                // Two glowing smart touch button rings (top & bottom)
                ([0.032, -0.028] as const).forEach((by) => {
                  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.014, 0.0028, 8, 24), swLedMat);
                  ring.position.set(0, by, 0.02);
                  ring.userData.interiorObject = 'lighting';
                  swGrp.add(ring);

                  const dot = new THREE.Mesh(new THREE.CircleGeometry(0.0038, 12), swLedMat);
                  dot.position.set(0, by, 0.0205);
                  dot.userData.interiorObject = 'lighting';
                  swGrp.add(dot);
                });

                // Slim LED status bar along bottom edge
                addBox(swGrp, 0.046, 0.0038, 0.003, 0, -0.062, 0.02, swLedMat, undefined, 'lighting');
                houseGroup.add(swGrp);
              }
            }

            // Ceiling light fixtures mounted cleanly at the ACTUAL underside of the interior ceiling liner (yBase + fH - 0.182)!
            if (!isCutawayTop && room.type !== 'skylight' && room.type !== 'balcony' && room.type !== 'wooden-pavilion') {
              const ceilUndersideY = yBase + fH - 0.182;
              const fixtureStyle = interiorCfg.lightFixtureStyle || 'modern-ring';
              const darkFixtureMat = new THREE.MeshStandardMaterial({
                color: '#1E242D',
                roughness: 0.34,
                metalness: 0.72,
              });
              const champagneMetalMat = new THREE.MeshStandardMaterial({
                color: '#D4AF6A',
                roughness: 0.24,
                metalness: 0.85,
              });
              const smokedShadeMat = new THREE.MeshPhysicalMaterial({
                color: '#FFF6E8',
                transparent: true,
                opacity: 0.34,
                roughness: 0.08,
                metalness: 0.05,
                clearcoat: 1.0,
              });

              const addArchitecturalDownlight = (parent: THREE.Object3D, lx: number, ly: number, lz: number, scale = 1) => {
                // Outer matte-champagne bezel ring + deep dark anti-glare baffle + bright glowing LED lens
                const bezel = new THREE.Mesh(
                  new THREE.CylinderGeometry(0.105 * scale, 0.108 * scale, 0.012, 22),
                  champagneMetalMat
                );
                bezel.position.set(lx, ly - 0.006, lz);
                bezel.userData.interiorObject = 'lighting';
                parent.add(bezel);

                const baffle = new THREE.Mesh(
                  new THREE.CylinderGeometry(0.084 * scale, 0.088 * scale, 0.014, 22),
                  darkFixtureMat
                );
                baffle.position.set(lx, ly - 0.009, lz);
                baffle.userData.interiorObject = 'lighting';
                parent.add(baffle);

                const lens = new THREE.Mesh(
                  new THREE.CylinderGeometry(0.068 * scale, 0.068 * scale, 0.012, 20),
                  bulbEmissiveMat
                );
                lens.position.set(lx, ly - 0.012, lz);
                lens.userData.interiorObject = 'lighting';
                parent.add(lens);
              };

              if (room.type === 'living') {
                const fixGroup = new THREE.Group();
                fixGroup.position.set(room.cx, ceilUndersideY, room.cz);

                if (fixtureStyle === 'chandelier') {
                  // Luxury Neoclassical 2-Tier Brushed-Brass & Opal-Glass 8-Arm Chandelier
                  const canopy = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.16, 0.032, 24), champagneMetalMat);
                  canopy.position.y = -0.016;
                  canopy.userData.interiorObject = 'lighting';
                  fixGroup.add(canopy);

                  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.44, 12), champagneMetalMat);
                  stem.position.y = -0.24;
                  stem.userData.interiorObject = 'lighting';
                  fixGroup.add(stem);

                  const finial = new THREE.Mesh(new THREE.SphereGeometry(0.045, 16, 16), champagneMetalMat);
                  finial.position.y = -0.47;
                  finial.userData.interiorObject = 'lighting';
                  fixGroup.add(finial);

                  const outerRing = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.016, 12, 40), champagneMetalMat);
                  outerRing.rotation.x = Math.PI / 2;
                  outerRing.position.y = -0.4;
                  outerRing.userData.interiorObject = 'lighting';
                  fixGroup.add(outerRing);

                  const innerRing = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.012, 10, 32), champagneMetalMat);
                  innerRing.rotation.x = Math.PI / 2;
                  innerRing.position.y = -0.46;
                  innerRing.userData.interiorObject = 'lighting';
                  fixGroup.add(innerRing);

                  for (let b = 0; b < 8; b++) {
                    const ang = (b * Math.PI * 2) / 8;
                    const bx = Math.cos(ang) * 0.46;
                    const bz = Math.sin(ang) * 0.46;
                    // Radial brass arm
                    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.46, 8), champagneMetalMat);
                    arm.rotation.z = Math.PI / 2;
                    arm.rotation.y = -ang;
                    arm.position.set(bx * 0.5, -0.4, bz * 0.5);
                    arm.userData.interiorObject = 'lighting';
                    fixGroup.add(arm);

                    // Brass candle cup + glowing opal glass shade
                    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.02, 0.03, 12), champagneMetalMat);
                    cup.position.set(bx, -0.375, bz);
                    cup.userData.interiorObject = 'lighting';
                    fixGroup.add(cup);

                    const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.038, 0.11, 16), bulbEmissiveMat);
                    shade.position.set(bx, -0.31, bz);
                    shade.userData.interiorObject = 'lighting';
                    fixGroup.add(shade);

                    // Crystal drop prism beneath each arm
                    const drop = new THREE.Mesh(new THREE.OctahedronGeometry(0.024, 0), smokedShadeMat);
                    drop.scale.set(0.75, 1.5, 0.75);
                    drop.position.set(bx * 0.92, -0.46, bz * 0.92);
                    drop.userData.interiorObject = 'lighting';
                    fixGroup.add(drop);
                  }
                } else if (fixtureStyle === 'modern-ring') {
                  // Sleek Contemporary Dual-Tier Floating Architectural LED Halo Chandelier
                  const canopy = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.17, 0.028, 28), darkFixtureMat);
                  canopy.position.y = -0.014;
                  canopy.userData.interiorObject = 'lighting';
                  fixGroup.add(canopy);

                  const tiers: Array<{ r: number; y: number; tiltX: number; tiltZ: number }> = [
                    { r: 0.52, y: -0.32, tiltX: 0.04, tiltZ: -0.03 },
                    { r: 0.31, y: -0.48, tiltX: -0.09, tiltZ: 0.07 },
                  ];
                  tiers.forEach((tier) => {
                    const ringGrp = new THREE.Group();
                    ringGrp.position.y = tier.y;
                    ringGrp.rotation.set(tier.tiltX, 0, tier.tiltZ);

                    // Sleek champagne-gold aluminum outer band
                    const housing = new THREE.Mesh(new THREE.TorusGeometry(tier.r, 0.022, 12, 48), champagneMetalMat);
                    housing.rotation.x = Math.PI / 2;
                    housing.position.y = 0.008;
                    housing.userData.interiorObject = 'lighting';
                    ringGrp.add(housing);

                    // Glowing luminous LED acrylic diffuser band underneath
                    const diffuser = new THREE.Mesh(new THREE.TorusGeometry(tier.r, 0.018, 12, 48), bulbEmissiveMat);
                    diffuser.rotation.x = Math.PI / 2;
                    diffuser.position.y = -0.006;
                    diffuser.userData.interiorObject = 'lighting';
                    ringGrp.add(diffuser);
                    fixGroup.add(ringGrp);

                    // 3 hair-thin suspension cables up to the canopy
                    for (let c = 0; c < 3; c++) {
                      const a = (c * Math.PI * 2) / 3 + (tier.r < 0.4 ? Math.PI / 3 : 0);
                      const wire = new THREE.Mesh(
                        new THREE.CylinderGeometry(0.003, 0.003, Math.abs(tier.y), 6),
                        darkFixtureMat
                      );
                      wire.position.set(Math.cos(a) * tier.r * 0.92, tier.y / 2, Math.sin(a) * tier.r * 0.92);
                      wire.userData.interiorObject = 'lighting';
                      fixGroup.add(wire);
                    }
                  });
                } else if (fixtureStyle === 'pendant') {
                  // Designer Staggered Triple Glass-Dome & Brushed-Brass Pendant Bar
                  const bar = addBox(fixGroup, 1.12, 0.028, 0.1, 0, -0.014, 0, darkFixtureMat, undefined, 'lighting');
                  bar.userData.interiorObject = 'lighting';

                  ([-0.42, 0, 0.42] as const).forEach((ox, idx) => {
                    const drop = idx === 1 ? 0.5 : idx === 0 ? 0.36 : 0.42;
                    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, drop, 8), darkFixtureMat);
                    cord.position.set(ox, -drop / 2, 0);
                    cord.userData.interiorObject = 'lighting';
                    fixGroup.add(cord);

                    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.032, 0.055, 16), champagneMetalMat);
                    collar.position.set(ox, -drop - 0.02, 0);
                    collar.userData.interiorObject = 'lighting';
                    fixGroup.add(collar);

                    // Outer translucent glass dome + inner glowing warm opal core
                    const outerDome = new THREE.Mesh(new THREE.SphereGeometry(0.13, 20, 16), smokedShadeMat);
                    outerDome.position.set(ox, -drop - 0.13, 0);
                    outerDome.userData.interiorObject = 'lighting';
                    fixGroup.add(outerDome);

                    const innerCore = new THREE.Mesh(new THREE.SphereGeometry(0.072, 16, 14), bulbEmissiveMat);
                    innerCore.position.set(ox, -drop - 0.12, 0);
                    innerCore.userData.interiorObject = 'lighting';
                    fixGroup.add(innerCore);
                  });
                } else {
                  // Recessed Architectural LED Downlight Grid (6 downlights in wide living rooms, 4 in compact ones — flush on ceiling underside!)
                  const xOffs = rw >= 4.2 ? [-rw * 0.28, 0, rw * 0.28] : [-rw * 0.23, rw * 0.23];
                  const zOffs = [-rd * 0.23, rd * 0.23];
                  xOffs.forEach((dx) => {
                    zOffs.forEach((dz) => {
                      addArchitecturalDownlight(fixGroup, dx, 0, dz, 1.05);
                    });
                  });
                }

                houseGroup.add(fixGroup);
              } else {
                // Architectural recessed LED downlights in Bedrooms, Kitchen, Study, Gym, WC (2-4 spots depending on room size)
                const roomFixGrp = new THREE.Group();
                roomFixGrp.position.set(room.cx, ceilUndersideY, room.cz);
                if (room.areaM2 >= 12) {
                  [-rw * 0.22, rw * 0.22].forEach((dx) => {
                    [-rd * 0.22, rd * 0.22].forEach((dz) => {
                      addArchitecturalDownlight(roomFixGrp, dx, 0, dz, 0.9);
                    });
                  });
                } else if (room.areaM2 >= 6) {
                  const spreadX = rw >= rd ? rw * 0.22 : 0;
                  const spreadZ = rd > rw ? rd * 0.22 : 0;
                  addArchitecturalDownlight(roomFixGrp, -spreadX, 0, -spreadZ, 0.88);
                  addArchitecturalDownlight(roomFixGrp, spreadX, 0, spreadZ, 0.88);
                } else {
                  addArchitecturalDownlight(roomFixGrp, 0, 0, 0, 0.85);
                }
                houseGroup.add(roomFixGrp);
              }
            }

            // 3D Floating Dimension Label: show ONLY in Cutaway (suppress Floor 1 labels when viewing Tầng lửng cutaway = 1.5!)
            const showLabel = cameraViewMode === 'cutaway' && isCutawayTop && !(f === 0 && cutawayFloor === 1.5);

            if (showLabel) {
              const isTinySpace = room.type === 'skylight' || room.areaM2 < 2.2 || Math.min(room.width, room.depth) < 1.1;
              const labelScale = isTinySpace ? 0.48 : room.areaM2 < 5.5 ? 0.64 : 0.82;
              const dimStr = isTinySpace
                ? `${room.width}×${room.depth}m`
                : `${room.width}m × ${room.depth}m • ${room.areaM2} m²`;
              const labelSprite = createRoomLabelSprite(room.label, dimStr, labelScale);

              let lx = room.cx;
              let ly = yBase + wallDisplayH + (isTinySpace ? 0.88 : 0.52);
              let lz = room.cz;
              // De-overlap against already-placed labels on this floor so WC & Giếng kỹ thuật NEVER collide!
              for (const prev of placedCutawayLabels) {
                const distXZ = Math.hypot(lx - prev.x, lz - prev.z);
                if (distXZ < 1.65 && Math.abs(ly - prev.y) < 0.45) {
                  ly += 0.48;
                  lz += lz >= prev.z ? 0.35 : -0.35;
                }
              }
              placedCutawayLabels.push({ x: lx, y: ly, z: lz });

              labelSprite.position.set(lx, ly, lz);
              labelSprite.userData.enterRoomId = room.id;
              houseGroup.add(labelSprite);
            }

            // Glowing floor walk-target ring: show in BOTH Cutaway (to enter room) AND Inside mode on the active floor (including Rooftop Terrace!)
            const showFloorRing =
              showLabel || (cameraViewMode === 'inside' && f + 1 === (activeRoomObj?.floor ?? 1));
            if (showFloorRing && room.type !== 'skylight') {
              const isOpenSpace = room.type === 'balcony' || room.type === 'laundry';
              const doorX = isOpenSpace
                ? room.cx
                : room.type === 'bathroom'
                ? room.cx - rw / 2 + 0.35
                : room.cx + rw / 2 - 0.55;
              const doorZ = isOpenSpace
                ? room.cz
                : room.type === 'bathroom'
                ? room.cz + rd / 2
                : room.cz + rd / 2 - 0.22;

              const ringGeo = new THREE.RingGeometry(0.22, 0.34, 28);
              const ringMat = new THREE.MeshBasicMaterial({
                color: '#F59E0B',
                side: THREE.DoubleSide,
                transparent: true,
                opacity: 0.72,
              });
              const ring = new THREE.Mesh(ringGeo, ringMat);
              ring.rotation.x = -Math.PI / 2;
              ring.position.set(doorX, yBase + 0.145, doorZ);
              ring.userData.enterRoomId = room.id;
              ring.userData.walkableFloor = true;
              houseGroup.add(ring);
              pulseMeshesRef.current.push(ring);
            }
          });
        }

        // ================= USER-PLACED CATALOG ITEMS (Only render inside/cutaway; f === 0 also renders Tầng lửng floor = 1.5 items EXCEPT when viewing Mặt cắt Tầng 1!) =================
        const includeMezItems =
          f === 0 &&
          config.hasMezzanine &&
          !(cameraViewMode === 'cutaway' && cutawayFloor === 1);
        const floorCatalogItems =
          cameraViewMode === 'exterior'
            ? []
            : (interiorCfg.placedItems || []).filter(
                (it) => it.floor === f + 1 || (includeMezItems && it.floor === 1.5)
              );
        floorCatalogItems.forEach((item) => {
          const isMezItem = item.floor === 1.5;
          const mezDeckTopY = yBase + fH * 0.64 + 0.07;
          const mezDeckMaxZ = fBackZ + wallT + fD * 0.54 - 0.15;
          const catGroup = new THREE.Group();
          const safeX = Math.max(fLeftX + wallT + 0.15, Math.min(fRightX - wallT - 0.15, item.x));
          const safeZ = Math.max(
            fBackZ + wallT + 0.15,
            Math.min(isMezItem ? mezDeckMaxZ : fFrontZ - wallT - 0.15, item.z)
          );
          catGroup.position.set(safeX, isMezItem ? mezDeckTopY - 0.1 : yBase, safeZ);
          catGroup.rotation.y = item.rotY || 0;
          catGroup.userData.draggableCatalogId = item.id;
          catGroup.userData.floorY = isMezItem ? mezDeckTopY : yBase + 0.1;

          const itemColorMat = new THREE.MeshStandardMaterial({
            color: item.color || '#6E7B85',
            roughness: 0.72,
            metalness: 0.06,
          });
          const addCatBox = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material) => {
            const m = addBox(catGroup, w, h, d, x, y, z, mat, undefined, 'catalogItem');
            m.userData.catalogItemId = item.id;
            return m;
          };

          // Check if Admin uploaded a real .GLB / .GLTF 3D model for this catalog item
          const liveAssetMeta = liveCatalogAssets.find(
            (a) => a.slug === item.kind || a.slug === `item-${item.kind}` || a.slug === `furniture-${item.kind}`
          );
          const customGlbUrl =
            typeof liveAssetMeta?.metadata_json?.model_url === 'string' && liveAssetMeta.metadata_json.model_url.trim()
              ? liveAssetMeta.metadata_json.model_url.trim()
              : null;

          if (customGlbUrl) {
            const baseTargetW =
              typeof liveAssetMeta?.metadata_json?.target_width_m === 'number' &&
              liveAssetMeta.metadata_json.target_width_m > 0.1
                ? liveAssetMeta.metadata_json.target_width_m
                : DEFAULT_GLB_TARGET_WIDTH[item.kind] || 1.2;
            const desiredW = Math.max(0.25, baseTargetW * (item.scaleW || 1));

            // Lightweight loading placeholder (replaced seamlessly as soon as GLB resolves)
            const placeholderMat = new THREE.MeshStandardMaterial({
              color: '#D6D3CD',
              transparent: true,
              opacity: 0.45,
              roughness: 0.8,
            });
            const placeholder = addCatBox(desiredW * 0.7, 0.5, desiredW * 0.5, 0, 0.36, 0, placeholderMat);

            loadGlbModelCached(customGlbUrl)
              .then((glbClone) => {
                if (!catGroup.parent) return;
                const bbox = new THREE.Box3().setFromObject(glbClone);
                const size = new THREE.Vector3();
                const center = new THREE.Vector3();
                bbox.getSize(size);
                bbox.getCenter(center);
                const maxHoriz = Math.max(size.x, size.z, 0.01);
                const scaleFactor = desiredW / maxHoriz;
                glbClone.scale.setScalar(scaleFactor);
                glbClone.position.set(
                  -center.x * scaleFactor,
                  0.105 - bbox.min.y * scaleFactor,
                  -center.z * scaleFactor
                );
                const slotInfo = _glbSlotInfoCache.get(customGlbUrl) || inspectGlbColorSlots(glbClone);
                if (!_glbSlotInfoCache.has(customGlbUrl)) {
                  _glbSlotInfoCache.set(customGlbUrl, slotInfo);
                  setGlbSlotMap((prev) => (prev[customGlbUrl] ? prev : { ...prev, [customGlbUrl]: slotInfo }));
                }
                const allowRecolor = liveAssetMeta?.metadata_json?.allow_recolor !== false;
                const tintHex =
                  allowRecolor && item.color && /^#[0-9a-fA-F]{3,8}$/.test(item.color.trim())
                    ? item.color.trim()
                    : null;
                const tintHex2 =
                  allowRecolor && item.color2 && /^#[0-9a-fA-F]{3,8}$/.test(item.color2.trim())
                    ? item.color2.trim()
                    : null;
                glbClone.traverse((child) => {
                  const mesh = child as THREE.Mesh;
                  if (mesh.isMesh) {
                    mesh.castShadow = true;
                    mesh.receiveShadow = true;
                    mesh.userData.catalogItemId = item.id;
                    mesh.userData.interiorObject = 'catalogItem';
                    if (mesh.material) {
                      // Preserve original GLB roughness/metalness; apply RoomEnvironment IBL intensity + selective _MAIN/_MAIN2 tint
                      const enhanceGlbMat = (m: THREE.Material): THREE.Material => {
                        const role = getGlbMaterialRole(m?.name);
                        let targetHex: string | null = null;
                        if (slotInfo.hasNamedSlots) {
                          if (role === 'main' && tintHex) targetHex = tintHex;
                          else if (role === 'main2' && tintHex2) targetHex = tintHex2;
                        } else if (tintHex) {
                          targetHex = tintHex;
                        }
                        const cloned = m.clone() as THREE.MeshStandardMaterial;
                        if ('envMapIntensity' in cloned && typeof cloned.envMapIntensity === 'number') {
                          cloned.envMapIntensity = 0.62;
                        }
                        if (targetHex && cloned.color && typeof cloned.color.set === 'function') {
                          cloned.color.set(targetHex);
                        }
                        cloned.needsUpdate = true;
                        return cloned;
                      };
                      mesh.material = Array.isArray(mesh.material)
                        ? mesh.material.map(enhanceGlbMat)
                        : enhanceGlbMat(mesh.material);
                    }
                  }
                });
                catGroup.remove(placeholder);
                // Grounded soft contact shadow under the GLB footprint so furniture sits naturally on the floor
                addFloorContactShadow(catGroup, size.x * scaleFactor, size.z * scaleFactor, 0.106);
                catGroup.add(glbClone);
              })
              .catch((err) => {
                console.warn('[House3DViewer] Failed to load GLB model:', customGlbUrl, err);
              });

            houseGroup.add(catGroup);
            return;
          }

          if (item.kind === 'bunk-bed') {
            const bW = 1.2;
            const bD = 1.95;
            const postH = 1.88;
            const upperY = 1.18;
            [-bW / 2 + 0.04, bW / 2 - 0.04].forEach((px) => {
              [-bD / 2 + 0.04, bD / 2 - 0.04].forEach((pz) => {
                addCatBox(0.07, postH, 0.07, px, 0.11 + postH / 2, pz, woodMat);
              });
            });
            // Lower bunk
            addCatBox(bW, 0.14, bD, 0, 0.34, 0, woodMat);
            addCatBox(bW - 0.08, 0.16, bD - 0.08, 0, 0.48, 0, mattressMat);
            addCatBox(bW - 0.06, 0.07, bD * 0.56, 0, 0.57, bD * 0.16, itemColorMat);
            addCatBox(bW * 0.52, 0.12, 0.28, 0, 0.61, -bD * 0.34, whiteCeramicMat);
            // Upper bunk
            addCatBox(bW, 0.14, bD, 0, upperY, 0, woodMat);
            addCatBox(bW - 0.08, 0.16, bD - 0.08, 0, upperY + 0.14, 0, mattressMat);
            addCatBox(bW - 0.06, 0.07, bD * 0.56, 0, upperY + 0.23, bD * 0.16, itemColorMat);
            addCatBox(bW * 0.52, 0.12, 0.28, 0, upperY + 0.27, -bD * 0.34, whiteCeramicMat);
            // Guardrails & Ladder
            addCatBox(bW, 0.28, 0.04, 0, upperY + 0.34, -bD / 2 + 0.03, lightWoodMat);
            addCatBox(0.04, 0.28, bD, -bW / 2 + 0.03, upperY + 0.34, 0, lightWoodMat);
            addCatBox(0.04, 0.28, bD * 0.65, bW / 2 - 0.03, upperY + 0.34, -bD * 0.15, lightWoodMat);
            const ladX = bW / 2 + 0.05;
            addCatBox(0.04, 1.48, 0.04, ladX, 0.85, bD * 0.24, lightWoodMat);
            addCatBox(0.04, 1.48, 0.04, ladX, 0.85, bD * 0.44, lightWoodMat);
            for (let r = 0; r < 5; r++) {
              addCatBox(0.04, 0.035, bD * 0.22, ladX, 0.32 + r * 0.28, bD * 0.34, lightWoodMat);
            }
          } else if (item.kind === 'double-bed') {
            addRoundedBox(catGroup, 1.66, 0.24, 2.0, 0, 0.24, 0, woodMat, 0.04, 3, 'catalogItem', item.id);
            addRoundedBox(catGroup, 1.58, 0.22, 1.92, 0, 0.45, 0, mattressMat, 0.065, 4, 'catalogItem', item.id);
            addRoundedBox(catGroup, 1.6, 0.1, 1.12, 0, 0.57, 0.32, itemColorMat, 0.05, 4, 'catalogItem', item.id);
            addRoundedBox(catGroup, 1.74, 1.04, 0.13, 0, 0.64, -0.98, woodMat, 0.055, 4, 'catalogItem', item.id);
            const pL = addRoundedBox(catGroup, 0.56, 0.14, 0.34, -0.38, 0.61, -0.68, whiteCeramicMat, 0.06, 4, 'catalogItem', item.id);
            pL.rotation.x = 0.2;
            const pR = addRoundedBox(catGroup, 0.56, 0.14, 0.34, 0.38, 0.61, -0.68, whiteCeramicMat, 0.06, 4, 'catalogItem', item.id);
            pR.rotation.x = 0.2;
          } else if (item.kind === 'ac-unit') {
            const acY = isCutawayTop ? wallDisplayH - 0.32 : 2.42;
            const acBodyMat = new THREE.MeshStandardMaterial({ color: '#F8FAFC', roughness: 0.28, metalness: 0.12 });
            const acVentMat = new THREE.MeshStandardMaterial({ color: '#1E293B', roughness: 0.6 });
            const isAcOn = item.powerOn !== false;
            const acLedMat = new THREE.MeshStandardMaterial({
              color: isAcOn ? '#38BDF8' : '#64748B',
              emissive: isAcOn ? '#0EA5E9' : '#000000',
              emissiveIntensity: isAcOn ? 1.8 : 0,
            });
            addCatBox(0.98, 0.29, 0.22, 0, acY, 0, acBodyMat);
            addCatBox(0.86, 0.055, 0.04, 0, acY - 0.09, 0.11, acVentMat);
            // Louver flap (tilts open when ON)
            const flap = addCatBox(0.84, 0.035, 0.05, 0, acY - (isAcOn ? 0.12 : 0.095), 0.125, acBodyMat);
            if (isAcOn) flap.rotation.x = 0.55;
            // Digital LED display pill
            addCatBox(0.14, 0.045, 0.02, 0.32, acY + 0.02, 0.112, acLedMat);
            // Cool airflow mist bars when ON
            if (isAcOn) {
              const breezeMat = new THREE.MeshBasicMaterial({ color: '#7DD3FC', transparent: true, opacity: 0.35 });
              [-0.25, 0, 0.25].forEach((bx) => {
                const br = addCatBox(0.03, 0.36, 0.02, bx, acY - 0.32, 0.24, breezeMat);
                br.rotation.x = -0.45;
              });
            }
          } else if (item.kind === 'tv-set') {
            const isOn = item.powerOn !== false;
            const sc = item.scaleW || 1;
            // Subtle floor rug/grab-pad under TV console so clicking & dragging the TV is effortless!
            const padMat = new THREE.MeshStandardMaterial({ color: '#D6CFC2', transparent: true, opacity: 0.45, roughness: 0.95 });
            addCatBox(2.05 * sc, 0.02, 0.85, 0, 0.11, 0.05, padMat);
            addCatBox(1.85 * sc, 0.45, 0.48, 0, 0.34, 0, itemColorMat);
            addCatBox(1.56 * sc, 0.92 * sc, 0.08, 0, 0.65 + 0.52 * sc, -0.05, frameMat);
            const screenMat = isOn
              ? tvScreenMat
              : new THREE.MeshStandardMaterial({ color: '#14171A', roughness: 0.15, metalness: 0.55 });
            addCatBox(1.48 * sc, 0.84 * sc, 0.025, 0, 0.65 + 0.52 * sc, -0.005, screenMat);
          } else if (item.kind === 'tv-wall') {
            // Ultra-slim Wall-Mounted Smart TV that snaps flush onto any wall!
            const isOn = item.powerOn !== false;
            const sc = item.scaleW || 1;
            const tvW = 1.68 * sc;
            const tvH = tvW * (9 / 16);
            const tvY = isCutawayTop ? Math.min(wallDisplayH - tvH / 2 - 0.12, 1.42) : 1.48;
            const zWall = wallT / 2 + 0.06;
            // Steel wall bracket
            addCatBox(0.45, 0.24, 0.06, 0, tvY, zWall - 0.02, frameMat);
            // Slim bezel + screen facing INTO the room (+Z local)
            addCatBox(tvW + 0.07, tvH + 0.07, 0.045, 0, tvY, zWall + 0.02, itemColorMat);
            const screenMat = isOn
              ? tvScreenMat
              : new THREE.MeshStandardMaterial({ color: '#14171A', roughness: 0.15, metalness: 0.55 });
            addCatBox(tvW, tvH, 0.02, 0, tvY, zWall + 0.045, screenMat);
          } else if (item.kind === 'tv-rolling') {
            // Modern Mobile Rolling TV Stand with 4 caster wheels + shelf (push & move anywhere!)
            const isOn = item.powerOn !== false;
            const sc = item.scaleW || 1;
            const tvW = 1.48 * sc;
            const tvH = tvW * (9 / 16);
            const wheelMat = new THREE.MeshStandardMaterial({ color: '#18181B', roughness: 0.7 });
            // H-shaped wheeled steel base
            addCatBox(0.95, 0.05, 0.08, 0, 0.2, 0, frameMat);
            addCatBox(0.08, 0.05, 0.68, -0.45, 0.2, 0, frameMat);
            addCatBox(0.08, 0.05, 0.68, 0.45, 0.2, 0, frameMat);
            // 4 Caster wheels
            [-0.45, 0.45].forEach((wx) => {
              [-0.3, 0.3].forEach((wz) => {
                const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.035, 12), wheelMat);
                wh.rotation.z = Math.PI / 2;
                wh.position.set(wx, 0.15, wz);
                wh.userData.interiorObject = 'catalogItem';
                wh.userData.catalogItemId = item.id;
                catGroup.add(wh);
              });
            });
            // Dual vertical support columns + floating accessory shelf
            addCatBox(0.055, 1.38, 0.055, -0.22, 0.88, -0.04, frameMat);
            addCatBox(0.055, 1.38, 0.055, 0.22, 0.88, -0.04, frameMat);
            addCatBox(0.68, 0.035, 0.3, 0, 0.72, 0.08, itemColorMat);
            // Smart TV mounted on top of the mobile stand
            addCatBox(tvW + 0.07, tvH + 0.07, 0.055, 0, 1.48, 0.02, frameMat);
            const screenMat = isOn
              ? tvScreenMat
              : new THREE.MeshStandardMaterial({ color: '#14171A', roughness: 0.15, metalness: 0.55 });
            addCatBox(tvW, tvH, 0.02, 0, 1.48, 0.052, screenMat);
          } else if (item.kind === 'sofa-set') {
            const baseWood = new THREE.MeshStandardMaterial({ color: '#9C5E31', roughness: 0.55 });
            const stoneTop = new THREE.MeshStandardMaterial({ color: '#ECE8E1', roughness: 0.45 });
            addRoundedBox(catGroup, 2.08, 0.08, 0.84, 0, 0.22, 0, baseWood, 0.03, 3, 'catalogItem', item.id);
            addRoundedBox(catGroup, 2.08, 0.72, 0.18, 0, 0.56, -0.33, itemColorMat, 0.065, 4, 'catalogItem', item.id);
            addRoundedBox(catGroup, 0.15, 0.54, 0.8, -0.96, 0.48, 0, itemColorMat, 0.055, 4, 'catalogItem', item.id);
            addRoundedBox(catGroup, 0.15, 0.54, 0.8, 0.96, 0.48, 0, itemColorMat, 0.055, 4, 'catalogItem', item.id);
            [-0.58, 0, 0.58].forEach((sx) => {
              addRoundedBox(catGroup, 0.56, 0.17, 0.68, sx, 0.34, 0.06, itemColorMat, 0.065, 4, 'catalogItem', item.id);
              addRoundedBox(catGroup, 0.54, 0.32, 0.16, sx, 0.56, -0.18, itemColorMat, 0.06, 4, 'catalogItem', item.id);
            });
            const cp1 = addRoundedBox(catGroup, 0.26, 0.26, 0.12, -0.66, 0.54, -0.06, new THREE.MeshStandardMaterial({ color: '#B4562A', roughness: 0.88 }), 0.055, 4, 'catalogItem', item.id);
            cp1.rotation.set(-0.2, 0.25, 0.15);
            const cp2 = addRoundedBox(catGroup, 0.26, 0.26, 0.12, 0.66, 0.54, -0.06, new THREE.MeshStandardMaterial({ color: '#EAE2D6', roughness: 0.9 }), 0.055, 4, 'catalogItem', item.id);
            cp2.rotation.set(-0.2, -0.25, -0.15);
            // Coffee table with ceramic vase
            addRoundedBox(catGroup, 0.96, 0.055, 0.58, 0.15, 0.42, 0.92, stoneTop, 0.022, 3, 'catalogItem', item.id);
            const cPed = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.19, 0.29, 18), baseWood);
            cPed.position.set(0.15, 0.25, 0.92);
            cPed.userData.interiorObject = 'catalogItem';
            cPed.userData.catalogItemId = item.id;
            catGroup.add(cPed);
            addCeramicVase(catGroup, 0.32, 0.448, 0.92, 0.95, '#A4532D', 'catalogItem', item.id);
          } else if (item.kind === 'study-desk') {
            addCatBox(1.35, 0.06, 0.65, 0, 0.78, 0, itemColorMat);
            addCatBox(0.07, 0.68, 0.58, -0.6, 0.44, 0, frameMat);
            addCatBox(0.07, 0.68, 0.58, 0.6, 0.44, 0, frameMat);
            addCatBox(0.58, 0.34, 0.04, 0, 1.06, -0.15, frameMat);
            addCatBox(0.46, 0.46, 0.46, 0, 0.34, 0.45, sofaFabricMat);
          } else if (item.kind === 'wardrobe') {
            addCatBox(1.4, 2.1, 0.56, 0, 1.16, 0, itemColorMat);
            addCatBox(0.02, 1.98, 0.02, 0, 1.16, 0.285, frameMat);
            addCatBox(0.03, 0.32, 0.04, -0.08, 1.18, 0.295, doorHandleMat);
            addCatBox(0.03, 0.32, 0.04, 0.08, 1.18, 0.295, doorHandleMat);
          } else if (item.kind === 'wardrobe-glass') {
            // Luxury 3-Door Tinted Glass Wardrobe with internal warm LED strip!
            const wW = 1.85 * (item.scaleW || 1);
            const isLedOn = item.powerOn !== false;
            const ledMat = new THREE.MeshStandardMaterial({
              color: isLedOn ? '#FDE68A' : '#52525B',
              emissive: isLedOn ? '#F59E0B' : '#000000',
              emissiveIntensity: isLedOn ? 1.2 : 0,
            });
            const smokeGlass = new THREE.MeshStandardMaterial({
              color: '#334155',
              transparent: true,
              opacity: 0.48,
              roughness: 0.12,
              metalness: 0.5,
            });
            // Carcass (back, sides, top, bottom, shelves)
            addCatBox(wW, 2.2, 0.05, 0, 1.2, -0.26, itemColorMat);
            addCatBox(0.05, 2.2, 0.56, -wW / 2 + 0.025, 1.2, 0, itemColorMat);
            addCatBox(0.05, 2.2, 0.56, wW / 2 - 0.025, 1.2, 0, itemColorMat);
            addCatBox(wW, 0.05, 0.56, 0, 2.28, 0, itemColorMat);
            addCatBox(wW, 0.06, 0.56, 0, 0.13, 0, itemColorMat);
            addCatBox(wW - 0.1, 0.04, 0.48, 0, 0.72, -0.02, lightWoodMat);
            addCatBox(wW - 0.1, 0.04, 0.48, 0, 1.78, -0.02, lightWoodMat);
            // Internal hanging rail + vertical LED strips
            addCatBox(wW - 0.12, 0.03, 0.03, 0, 1.66, 0, doorHandleMat);
            addCatBox(0.025, 2.08, 0.025, -wW / 2 + 0.07, 1.2, 0.22, ledMat);
            addCatBox(0.025, 2.08, 0.025, wW / 2 - 0.07, 1.2, 0.22, ledMat);
            // Tinted glass front doors + aluminum frame stiles
            addCatBox(wW - 0.06, 2.12, 0.025, 0, 1.2, 0.275, smokeGlass);
            addCatBox(0.035, 2.12, 0.04, -wW / 6, 1.2, 0.28, frameMat);
            addCatBox(0.035, 2.12, 0.04, wW / 6, 1.2, 0.28, frameMat);
          } else if (item.kind === 'vanity-desk') {
            // Bedroom Makeup Vanity Desk + Round LED Mirror + Upholstered Stool!
            const isLedOn = item.powerOn !== false;
            const mirrorLedMat = new THREE.MeshStandardMaterial({
              color: isLedOn ? '#FFFBEB' : '#94A3B8',
              emissive: isLedOn ? '#FDE68A' : '#000000',
              emissiveIntensity: isLedOn ? 1.5 : 0,
            });
            const mirrorFaceMat = new THREE.MeshStandardMaterial({ color: '#E0F2FE', roughness: 0.08, metalness: 0.85 });
            // Desk tabletop & drawers + slender gold legs
            addCatBox(1.1, 0.16, 0.48, 0, 0.76, 0, itemColorMat);
            addCatBox(0.04, 0.62, 0.04, -0.5, 0.41, -0.18, doorHandleMat);
            addCatBox(0.04, 0.62, 0.04, 0.5, 0.41, -0.18, doorHandleMat);
            addCatBox(0.04, 0.62, 0.04, -0.5, 0.41, 0.18, doorHandleMat);
            addCatBox(0.04, 0.62, 0.04, 0.5, 0.41, 0.18, doorHandleMat);
            // Round LED vanity mirror
            const mRim = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.022, 12, 28), mirrorLedMat);
            mRim.position.set(0, 1.24, -0.16);
            mRim.userData.interiorObject = 'catalogItem';
            mRim.userData.catalogItemId = item.id;
            catGroup.add(mRim);
            const mGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.025, 24), mirrorFaceMat);
            mGlass.rotation.x = Math.PI / 2;
            mGlass.position.set(0, 1.24, -0.165);
            mGlass.userData.interiorObject = 'catalogItem';
            mGlass.userData.catalogItemId = item.id;
            catGroup.add(mGlass);
            // Upholstered vanity stool
            const stool = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.2, 0.42, 16), sofaFabricMat);
            stool.position.set(0, 0.31, 0.48);
            stool.userData.interiorObject = 'catalogItem';
            stool.userData.catalogItemId = item.id;
            catGroup.add(stool);
          } else if (item.kind === 'fridge') {
            // Modern 2-Door / Mini Fridge (scaleW 0.6 = Bedroom Mini Fridge, 1.0+ = Full 2-Door Fridge!)
            const sc = item.scaleW || 1;
            const fW = 0.78 * sc;
            const fH = Math.max(0.82, 1.82 * sc);
            const fD = 0.66 * Math.min(1.1, sc);
            const metalMat = new THREE.MeshStandardMaterial({
              color: item.color || '#CBD5E1',
              roughness: 0.28,
              metalness: 0.55,
            });
            addCatBox(fW, fH, fD, 0, 0.1 + fH / 2, 0, metalMat);
            // Center door split & digital LED panel
            addCatBox(0.018, fH - 0.06, 0.02, 0, 0.1 + fH / 2, fD / 2 + 0.005, frameMat);
            addCatBox(0.14, 0.2, 0.02, fW * 0.22, 0.1 + fH * 0.65, fD / 2 + 0.01, frameMat);
            addCatBox(0.08, 0.03, 0.025, fW * 0.22, 0.1 + fH * 0.68, fD / 2 + 0.012, new THREE.MeshStandardMaterial({ color: '#38BDF8', emissive: '#0EA5E9', emissiveIntensity: 1.4 }));
          } else if (item.kind === 'toilet') {
            // Sculpted Modern One-Piece Porcelain Toilet (LatheGeometry bowl + rounded cistern + chrome dual-flush button!)
            const sc = (item.scaleW || 1) * 1.2;
            const cerMat = new THREE.MeshPhysicalMaterial({ color: item.color || '#FAFAFA', roughness: 0.1, clearcoat: 0.92 });
            const chromeMat = new THREE.MeshStandardMaterial({ color: '#E2E8F0', roughness: 0.15, metalness: 0.92 });
            const tPts = [
              new THREE.Vector2(0.01, 0),
              new THREE.Vector2(0.14 * sc, 0),
              new THREE.Vector2(0.155 * sc, 0.18 * sc),
              new THREE.Vector2(0.22 * sc, 0.36 * sc),
              new THREE.Vector2(0.21 * sc, 0.41 * sc),
            ];
            const bowl = new THREE.Mesh(new THREE.LatheGeometry(tPts, 24), cerMat);
            bowl.position.set(0, 0.1, 0.1 * sc);
            bowl.scale.set(0.92, 1, 1.25);
            bowl.castShadow = true;
            bowl.userData.interiorObject = 'catalogItem';
            bowl.userData.catalogItemId = item.id;
            catGroup.add(bowl);
            const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.2 * sc, 0.2 * sc, 0.036 * sc, 24), cerMat);
            lid.position.set(0, 0.1 + 0.42 * sc, 0.1 * sc);
            lid.scale.set(0.94, 1, 1.24);
            lid.castShadow = true;
            lid.userData.interiorObject = 'catalogItem';
            lid.userData.catalogItemId = item.id;
            catGroup.add(lid);
            addRoundedBox(catGroup, 0.42 * sc, 0.56 * sc, 0.21 * sc, 0, 0.1 + 0.47 * sc, -0.21 * sc, cerMat, 0.06 * sc, 4, 'catalogItem', item.id);
            addRoundedBox(catGroup, 0.085 * sc, 0.028 * sc, 0.05 * sc, 0, 0.1 + 0.76 * sc, -0.21 * sc, chromeMat, 0.01 * sc, 2, 'catalogItem', item.id);
          } else if (item.kind === 'sink-vanity') {
            // Rounded Bathroom Vanity + Oval Porcelain Basin + Chrome Faucet + Capsule Backlit LED Mirror!
            const sc = item.scaleW || 1;
            const isLedOn = item.powerOn !== false;
            const chromeMat = new THREE.MeshStandardMaterial({ color: '#E2E8F0', roughness: 0.15, metalness: 0.92 });
            const porcMat = new THREE.MeshPhysicalMaterial({ color: '#FAFAFA', roughness: 0.1, clearcoat: 0.9 });
            const mirrorMat = new THREE.MeshPhysicalMaterial({
              color: '#E6F4FA',
              emissive: isLedOn ? '#BAE6FD' : '#000000',
              emissiveIntensity: isLedOn ? 0.35 : 0,
              roughness: 0.03,
              metalness: 0.95,
              clearcoat: 1.0,
            });
            addRoundedBox(catGroup, 0.95 * sc, 0.5, 0.48, 0, 0.52, 0, itemColorMat, 0.03, 3, 'catalogItem', item.id);
            addRoundedBox(catGroup, 1.0 * sc, 0.055, 0.52, 0, 0.79, 0, porcMat, 0.02, 3, 'catalogItem', item.id);
            const vBasin = new THREE.Mesh(new THREE.CylinderGeometry(0.26 * sc, 0.2 * sc, 0.13, 24), porcMat);
            vBasin.position.set(0, 0.87, 0.02);
            vBasin.scale.set(1.2, 1, 0.85);
            vBasin.userData.interiorObject = 'catalogItem';
            vBasin.userData.catalogItemId = item.id;
            catGroup.add(vBasin);
            addBox(catGroup, 0.03, 0.18, 0.03, 0, 0.94, -0.17, chromeMat, undefined, 'catalogItem');
            addBox(catGroup, 0.028, 0.028, 0.15, 0, 1.02, -0.1, chromeMat, undefined, 'catalogItem');
            addRoundedBox(catGroup, 0.82 * sc, 0.86, 0.04, 0, 1.56, -0.21, mirrorMat, 0.24 * sc, 4, 'catalogItem', item.id);
          } else if (item.kind === 'sink-only') {
            // Sculpted Porcelain Pedestal Washbasin Sink + Chrome Faucet
            const sc = item.scaleW || 1;
            const cerMat = new THREE.MeshPhysicalMaterial({ color: item.color || '#FAFAFA', roughness: 0.1, clearcoat: 0.9 });
            const chromeMat = new THREE.MeshStandardMaterial({ color: '#E2E8F0', roughness: 0.15, metalness: 0.92 });
            const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.11 * sc, 0.14 * sc, 0.68, 20), cerMat);
            ped.position.set(0, 0.44, -0.04);
            ped.userData.interiorObject = 'catalogItem';
            ped.userData.catalogItemId = item.id;
            catGroup.add(ped);
            addRoundedBox(catGroup, 0.72 * sc, 0.17, 0.48 * sc, 0, 0.86, 0, cerMat, 0.075, 4, 'catalogItem', item.id);
            addBox(catGroup, 0.03, 0.18, 0.03, 0, 1.03, -0.16 * sc, chromeMat, undefined, 'catalogItem');
            addBox(catGroup, 0.028, 0.028, 0.15, 0, 1.11, -0.1 * sc, chromeMat, undefined, 'catalogItem');
          } else if (item.kind === 'wall-mirror') {
            // Capsule-Rounded High-Reflectivity Backlit LED Wall Mirror with Brushed Gold Rim!
            const sc = item.scaleW || 1;
            const mW = 0.88 * sc;
            const mH = 1.08 * Math.min(1.4, 0.75 + sc * 0.25);
            const mY = isCutawayTop ? Math.min(wallDisplayH - mH / 2 - 0.1, 1.48) : 1.55;
            const zW = wallT / 2 + 0.05;
            const isLedOn = item.powerOn !== false;
            const rimMat = new THREE.MeshStandardMaterial({
              color: item.color || '#D4AF37',
              roughness: 0.22,
              metalness: 0.86,
            });
            const ledHaloMat = new THREE.MeshStandardMaterial({
              color: isLedOn ? '#FFFBEB' : '#94A3B8',
              emissive: isLedOn ? '#FDE68A' : '#000000',
              emissiveIntensity: isLedOn ? 1.5 : 0,
            });
            const glassFaceMat = new THREE.MeshPhysicalMaterial({
              color: '#E6F4FA',
              emissive: isLedOn ? '#BAE6FD' : '#000000',
              emissiveIntensity: isLedOn ? 0.22 : 0,
              roughness: 0.03,
              metalness: 0.96,
              clearcoat: 1.0,
            });
            const pillR = Math.min(mW * 0.42, 0.36);
            addRoundedBox(catGroup, mW + 0.07, mH + 0.07, 0.018, 0, mY, zW - 0.01, ledHaloMat, pillR, 5, 'catalogItem', item.id);
            addRoundedBox(catGroup, mW + 0.04, mH + 0.04, 0.035, 0, mY, zW + 0.008, rimMat, pillR, 5, 'catalogItem', item.id);
            addRoundedBox(catGroup, mW - 0.04, mH - 0.04, 0.02, 0, mY, zW + 0.028, glassFaceMat, pillR * 0.9, 5, 'catalogItem', item.id);
          } else if (item.kind === 'shower-head') {
            // Standalone Wall-Mounted Rainfall Showerhead + Handheld Wand + Mixer Valve (Vòi hoa sen đứng!)
            const zW = wallT / 2 + 0.06;
            const metalFinish = new THREE.MeshStandardMaterial({
              color: item.color || '#E2E8F0',
              roughness: 0.18,
              metalness: 0.88,
            });
            // Vertical riser pipe & wall brackets
            addCatBox(0.035, 1.25, 0.035, 0, 1.5, zW, metalFinish);
            addCatBox(0.06, 0.06, 0.06, 0, 1.95, zW - 0.02, metalFinish);
            // Hot/cold mixer faucet bar + control knobs
            addCatBox(0.28, 0.065, 0.085, 0, 1.02, zW + 0.03, metalFinish);
            addCatBox(0.04, 0.04, 0.14, 0, 0.96, zW + 0.08, metalFinish);
            // Overhead rainfall arm + large round showerhead
            addCatBox(0.035, 0.035, 0.36, 0, 2.1, zW + 0.17, metalFinish);
            const rainHead = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.025, 20), metalFinish);
            rainHead.position.set(0, 2.06, zW + 0.33);
            rainHead.userData.interiorObject = 'catalogItem';
            rainHead.userData.catalogItemId = item.id;
            catGroup.add(rainHead);
            // Handheld shower wand mounted on side bracket
            addCatBox(0.025, 0.22, 0.03, 0.16, 1.42, zW + 0.05, metalFinish);
            const wandHead = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.04, 0.025, 14), metalFinish);
            wandHead.rotation.x = Math.PI / 3;
            wandHead.position.set(0.16, 1.54, zW + 0.07);
            wandHead.userData.interiorObject = 'catalogItem';
            wandHead.userData.catalogItemId = item.id;
            catGroup.add(wandHead);
            // Animated flowing water spray when powerOn !== false!
            if (item.powerOn !== false) {
              const waterMat = new THREE.MeshBasicMaterial({ color: '#7DD3FC', transparent: true, opacity: 0.48 });
              [-0.08, -0.03, 0.03, 0.08].forEach((wx) => {
                addCatBox(0.014, 1.88, 0.014, wx, 1.1, zW + 0.33, waterMat);
              });
            }
          } else if (item.kind === 'shower-glass') {
            // Glass Shower Partition Screen + Standing Rainfall Shower Column (Vách kính + Vòi sen)!
            const sW = 1.25 * (item.scaleW || 1);
            const sH = isCutawayTop ? Math.min(wallDisplayH - 0.12, 2.05) : 2.1;
            const chromeMat = new THREE.MeshStandardMaterial({ color: '#E2E8F0', roughness: 0.15, metalness: 0.92 });
            const showerGlassMat = new THREE.MeshPhysicalMaterial({
              color: '#E2F2FA',
              transparent: true,
              opacity: 0.24,
              roughness: 0.04,
              metalness: 0.08,
              reflectivity: 0.92,
              clearcoat: 1.0,
            });
            // Tempered glass panel + frame stiles
            addCatBox(sW, sH, 0.03, 0, 0.1 + sH / 2, 0.35, showerGlassMat);
            addCatBox(0.04, sH, 0.05, -sW / 2, 0.1 + sH / 2, 0.35, itemColorMat);
            addCatBox(0.04, sH, 0.05, sW / 2, 0.1 + sH / 2, 0.35, itemColorMat);
            addCatBox(sW, 0.04, 0.05, 0, 0.1 + sH, 0.35, itemColorMat);
            // Standing rainfall shower column (vòi sen đứng) + mixer faucet
            addCatBox(0.035, 1.25, 0.035, 0, 1.5, -0.32, chromeMat);
            addCatBox(0.24, 0.06, 0.08, 0, 1.05, -0.28, chromeMat); // Mixer valve
            addCatBox(0.035, 0.035, 0.32, 0, 2.1, -0.18, chromeMat); // Overhead arm
            const head = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.025, 18), chromeMat);
            head.position.set(0, 2.06, -0.02);
            head.userData.interiorObject = 'catalogItem';
            head.userData.catalogItemId = item.id;
            catGroup.add(head);
            // Flowing water spray streams when powerOn === true!
            if (item.powerOn) {
              const waterMat = new THREE.MeshBasicMaterial({ color: '#7DD3FC', transparent: true, opacity: 0.45 });
              [-0.06, 0, 0.06].forEach((wx) => {
                addCatBox(0.015, 1.85, 0.015, wx, 1.12, -0.02, waterMat);
              });
            }
          } else if (item.kind === 'bathtub') {
            // Sculpted Freestanding Oval/Pill Acrylic Soaking Bathtub + Curved Gooseneck Floor Filler Faucet!
            const sc = item.scaleW || 1;
            const tubL = 1.85 * sc;
            const tubW = 0.88 * Math.min(1.45, 0.75 + sc * 0.25);
            const tubH = 0.58;
            const tubMat = new THREE.MeshPhysicalMaterial({ color: item.color || '#FAFAFA', roughness: 0.12, clearcoat: 0.92 });
            const chromeMat = new THREE.MeshStandardMaterial({ color: '#E2E8F0', roughness: 0.14, metalness: 0.94 });
            const waterMat = new THREE.MeshPhysicalMaterial({
              color: '#93D5F5',
              transparent: true,
              opacity: 0.58,
              roughness: 0.05,
              clearcoat: 1.0,
            });
            // Smooth pill/stadium outer acrylic shell
            addRoundedBox(catGroup, tubL, tubH, tubW, 0, 0.1 + tubH / 2, 0, tubMat, Math.min(tubW * 0.44, 0.36), 5, 'catalogItem', item.id);
            // Glossy recessed water basin
            addRoundedBox(catGroup, tubL - 0.2, 0.06, tubW - 0.2, 0, 0.1 + tubH - 0.015, 0, waterMat, Math.min((tubW - 0.2) * 0.44, 0.28), 5, 'catalogItem', item.id);
            // Soft rounded waterproof bath headrest pillow
            addRoundedBox(catGroup, 0.18, 0.11, tubW * 0.48, tubL / 2 - 0.14, 0.1 + tubH + 0.02, 0, sofaFabricMat, 0.05, 4, 'catalogItem', item.id);
            // Sleek cylindrical floor-standing gooseneck filler faucet
            const fPole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.026, 0.84, 14), chromeMat);
            fPole.position.set(-tubL / 2 - 0.08, 0.52, 0);
            fPole.userData.interiorObject = 'catalogItem';
            fPole.userData.catalogItemId = item.id;
            catGroup.add(fPole);
            const fSpout = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.24, 12), chromeMat);
            fSpout.rotation.z = Math.PI / 2;
            fSpout.position.set(-tubL / 2 + 0.04, 0.92, 0);
            fSpout.userData.interiorObject = 'catalogItem';
            fSpout.userData.catalogItemId = item.id;
            catGroup.add(fSpout);
          } else if (item.kind === 'altar-cabinet') {
            // Standalone Traditional/Modern Altar Cabinet (Tủ thờ gia tiên + bàn cơm + lư hương + đèn thờ bật/tắt!)
            const aW = 1.48 * (item.scaleW || 1);
            const isLampOn = item.powerOn !== false;
            const brassMat = new THREE.MeshStandardMaterial({ color: '#D4AF37', roughness: 0.25, metalness: 0.85 });
            const altarLampMat = new THREE.MeshStandardMaterial({
              color: isLampOn ? '#FDE68A' : '#78716C',
              emissive: isLampOn ? '#F59E0B' : '#000000',
              emissiveIntensity: isLampOn ? 1.8 : 0,
            });
            // Main beveled wooden altar cabinet + wider overhanging altar tabletop
            addRoundedBox(catGroup, aW, 1.14, 0.58, 0, 0.68, 0, itemColorMat, 0.025, 3, 'catalogItem', item.id);
            addRoundedBox(catGroup, aW + 0.12, 0.08, 0.66, 0, 1.28, 0, itemColorMat, 0.02, 3, 'catalogItem', item.id);
            // Lower offering table (bàn cơm) tucked neatly in front
            addRoundedBox(catGroup, aW * 0.72, 0.62, 0.42, 0, 0.42, 0.46, itemColorMat, 0.02, 3, 'catalogItem', item.id);
            // Brass incense burner + twin sculpted ceramic/brass vases + twin glowing altar lamps
            const burner = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.085, 0.15, 16), brassMat);
            burner.position.set(0, 1.39, 0.06);
            burner.userData.interiorObject = 'catalogItem';
            burner.userData.catalogItemId = item.id;
            catGroup.add(burner);
            addCeramicVase(catGroup, -aW * 0.34, 1.32, -0.06, 1.2, '#C8A252', 'catalogItem', item.id);
            addCeramicVase(catGroup, aW * 0.34, 1.32, -0.06, 1.2, '#C8A252', 'catalogItem', item.id);
            [-aW * 0.2, aW * 0.2].forEach((lx) => {
              const lBase = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.12, 12), brassMat);
              lBase.position.set(lx, 1.38, -0.08);
              lBase.userData.interiorObject = 'catalogItem';
              lBase.userData.catalogItemId = item.id;
              catGroup.add(lBase);
              const lBulb = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 12), altarLampMat);
              lBulb.position.set(lx, 1.48, -0.08);
              lBulb.userData.interiorObject = 'catalogItem';
              lBulb.userData.catalogItemId = item.id;
              catGroup.add(lBulb);
            });
          } else if (item.kind === 'wine-cabinet') {
            // Luxury Glass-Door Wine Display Cabinet with warm internal LED strips + wine bottles + wine glasses!
            const wW = 1.38 * (item.scaleW || 1);
            const wH = 2.18;
            const wD = 0.46;
            const isLedOn = item.powerOn !== false;
            const cabLedMat = new THREE.MeshStandardMaterial({
              color: isLedOn ? '#FEF08A' : '#52525B',
              emissive: isLedOn ? '#F59E0B' : '#000000',
              emissiveIntensity: isLedOn ? 1.5 : 0,
            });
            const smokeDoorMat = new THREE.MeshPhysicalMaterial({
              color: '#2B3540',
              transparent: true,
              opacity: 0.28,
              roughness: 0.05,
              metalness: 0.15,
              clearcoat: 1.0,
            });
            const bottleGreenMat = new THREE.MeshPhysicalMaterial({ color: '#1B4332', roughness: 0.12, clearcoat: 0.9 });
            const bottleBurgundyMat = new THREE.MeshPhysicalMaterial({ color: '#591C21', roughness: 0.12, clearcoat: 0.9 });
            const goldNeckMat = new THREE.MeshStandardMaterial({ color: '#D4AF37', roughness: 0.25, metalness: 0.85 });

            // Carcass (back, sides, top, bottom plinth)
            addRoundedBox(catGroup, wW, wH, 0.04, 0, 0.1 + wH / 2, -wD / 2 + 0.02, itemColorMat, 0.015, 2, 'catalogItem', item.id);
            addRoundedBox(catGroup, 0.045, wH, wD, -wW / 2 + 0.022, 0.1 + wH / 2, 0, itemColorMat, 0.015, 2, 'catalogItem', item.id);
            addRoundedBox(catGroup, 0.045, wH, wD, wW / 2 - 0.022, 0.1 + wH / 2, 0, itemColorMat, 0.015, 2, 'catalogItem', item.id);
            addRoundedBox(catGroup, wW, 0.05, wD, 0, 0.1 + wH - 0.025, 0, itemColorMat, 0.015, 2, 'catalogItem', item.id);
            // Lower closed storage cabinet section
            addRoundedBox(catGroup, wW - 0.04, 0.58, wD - 0.02, 0, 0.1 + 0.29, 0, itemColorMat, 0.02, 3, 'catalogItem', item.id);
            // Warm LED vertical side strips inside display section
            addBox(catGroup, 0.018, wH - 0.72, 0.018, -wW / 2 + 0.06, 0.1 + 0.6 + (wH - 0.72) / 2, -wD / 2 + 0.06, cabLedMat, undefined, 'catalogItem');
            addBox(catGroup, 0.018, wH - 0.72, 0.018, wW / 2 - 0.06, 0.1 + 0.6 + (wH - 0.72) / 2, -wD / 2 + 0.06, cabLedMat, undefined, 'catalogItem');

            // 4 interior display shelves populated with sculpted wine bottles!
            const shelfYs = [0.76, 1.12, 1.48, 1.84];
            const bottleCount = Math.max(4, Math.min(8, Math.round(wW * 4)));
            shelfYs.forEach((sy, sIdx) => {
              addRoundedBox(catGroup, wW - 0.09, 0.028, wD - 0.08, 0, sy, -0.02, itemColorMat, 0.008, 2, 'catalogItem', item.id);
              for (let bi = 0; bi < bottleCount; bi++) {
                const bx = -(wW - 0.26) / 2 + ((wW - 0.26) * bi) / Math.max(1, bottleCount - 1);
                const bMat = (bi + sIdx) % 2 === 0 ? bottleGreenMat : bottleBurgundyMat;
                const body = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.034, 0.18, 10), bMat);
                body.position.set(bx, sy + 0.105, -0.02);
                body.userData.interiorObject = 'catalogItem';
                body.userData.catalogItemId = item.id;
                catGroup.add(body);
                const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.022, 0.08, 8), goldNeckMat);
                neck.position.set(bx, sy + 0.23, -0.02);
                neck.userData.interiorObject = 'catalogItem';
                neck.userData.catalogItemId = item.id;
                catGroup.add(neck);
              }
            });

            // Twin slim-framed smoked glass doors + brushed gold handles
            const doorH = wH - 0.64;
            const doorY = 0.1 + 0.6 + doorH / 2;
            addBox(catGroup, wW - 0.08, doorH, 0.02, 0, doorY, wD / 2 - 0.015, smokeDoorMat, undefined, 'catalogItem');
            addBox(catGroup, 0.024, doorH, 0.032, 0, doorY, wD / 2 - 0.01, frameMat, undefined, 'catalogItem');
            addBox(catGroup, 0.016, 0.24, 0.022, -0.055, doorY - 0.12, wD / 2 + 0.01, goldNeckMat, undefined, 'catalogItem');
            addBox(catGroup, 0.016, 0.24, 0.022, 0.055, doorY - 0.12, wD / 2 + 0.01, goldNeckMat, undefined, 'catalogItem');
          } else if (item.kind === 'dining-set') {
            addCatBox(1.4, 0.07, 0.82, 0, 0.78, 0, itemColorMat);
            addCatBox(0.08, 0.68, 0.08, -0.58, 0.44, -0.32, woodMat);
            addCatBox(0.08, 0.68, 0.08, 0.58, 0.44, -0.32, woodMat);
            addCatBox(0.08, 0.68, 0.08, -0.58, 0.44, 0.32, woodMat);
            addCatBox(0.08, 0.68, 0.08, 0.58, 0.44, 0.32, woodMat);
            [-0.36, 0.36].forEach((cx) => {
              addCatBox(0.38, 0.44, 0.38, cx, 0.32, -0.62, lightWoodMat);
              addCatBox(0.38, 0.44, 0.38, cx, 0.32, 0.62, lightWoodMat);
            });
          } else if (item.kind === 'washing-machine') {
            // Front-load Washing Machine (Máy giặt cửa trước — placeable inside Tum / laundry / rooftop!)
            const sc = Math.max(0.7, Math.min(1.5, item.scaleW || 1));
            const wmW = 0.62 * sc;
            const wmH = 0.86 * sc;
            const wmD = 0.6 * sc;
            addCatBox(wmW, wmH, wmD, 0, 0.1 + wmH / 2, 0, itemColorMat);
            // Dark control strip + glass drum door
            addCatBox(wmW - 0.04, 0.12 * sc, 0.02, 0, 0.1 + wmH - 0.09 * sc, wmD / 2 + 0.01, frameMat);
            const drumRing = new THREE.Mesh(new THREE.CylinderGeometry(0.21 * sc, 0.21 * sc, 0.05, 20), frameMat);
            drumRing.rotation.x = Math.PI / 2;
            drumRing.position.set(0, 0.1 + wmH * 0.44, wmD / 2 + 0.02);
            drumRing.userData.interiorObject = 'catalogItem';
            drumRing.userData.catalogItemId = item.id;
            catGroup.add(drumRing);
            const drumGlass = new THREE.Mesh(
              new THREE.CylinderGeometry(0.16 * sc, 0.16 * sc, 0.06, 20),
              new THREE.MeshStandardMaterial({
                color: item.powerOn !== false ? '#38BDF8' : '#1E293B',
                roughness: 0.12,
                metalness: 0.3,
              })
            );
            drumGlass.rotation.x = Math.PI / 2;
            drumGlass.position.set(0, 0.1 + wmH * 0.44, wmD / 2 + 0.025);
            drumGlass.userData.interiorObject = 'catalogItem';
            drumGlass.userData.catalogItemId = item.id;
            catGroup.add(drumGlass);
          } else if (item.kind === 'water-tank') {
            // Rooftop Stainless Water Tank / Reserve Tank (Bồn nước / Bể nước đặt sân thượng)
            const sc = Math.max(0.65, Math.min(1.8, item.scaleW || 1));
            const inoxMat = new THREE.MeshStandardMaterial({
              color: item.color || '#CBD5E1',
              roughness: 0.22,
              metalness: 0.82,
            });
            // Steel cradle legs
            addCatBox(1.15 * sc, 0.34 * sc, 0.65 * sc, 0, 0.1 + 0.17 * sc, 0, frameMat);
            // Horizontal cylindrical stainless tank
            const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.42 * sc, 0.42 * sc, 1.35 * sc, 20), inoxMat);
            cyl.rotation.z = Math.PI / 2;
            cyl.position.set(0, 0.1 + 0.34 * sc + 0.4 * sc, 0);
            cyl.castShadow = true;
            cyl.userData.interiorObject = 'catalogItem';
            cyl.userData.catalogItemId = item.id;
            catGroup.add(cyl);
          } else if (item.kind === 'drying-rack') {
            // Stainless Laundry Drying Rack (Giàn phơi quần áo 2 thanh inox)
            const sc = Math.max(0.6, Math.min(2.2, item.scaleW || 1));
            const rW = 1.6 * sc;
            const rH = 1.48;
            const rD = 0.56;
            const inoxMat = new THREE.MeshStandardMaterial({
              color: item.color || '#E2E8F0',
              roughness: 0.2,
              metalness: 0.88,
            });
            [-rW / 2 + 0.04, rW / 2 - 0.04].forEach((px) => {
              addCatBox(0.035, rH, 0.035, px, 0.1 + rH / 2, -rD / 2 + 0.05, inoxMat);
              addCatBox(0.035, rH - 0.18, 0.035, px, 0.1 + (rH - 0.18) / 2, rD / 2 - 0.05, inoxMat);
              addCatBox(0.04, 0.04, rD, px, 0.14, 0, inoxMat);
            });
            addCatBox(rW, 0.03, 0.03, 0, 0.1 + rH, -rD / 2 + 0.05, inoxMat);
            addCatBox(rW, 0.03, 0.03, 0, 0.1 + rH - 0.18, rD / 2 - 0.05, inoxMat);
          } else if (item.kind === 'terrace-table-set') {
            // Outdoor Rooftop Patio Table + 2 Teak & Black Steel Café Chairs
            const sc = Math.max(0.65, Math.min(1.8, item.scaleW || 1));
            const woodMatPatio = new THREE.MeshStandardMaterial({
              color: item.color || '#92400E',
              roughness: 0.62,
              metalness: 0.05,
            });
            const steelMatPatio = new THREE.MeshStandardMaterial({
              color: '#1E293B',
              roughness: 0.4,
              metalness: 0.65,
            });
            // Round tabletop + pedestal
            const tblTop = new THREE.Mesh(new THREE.CylinderGeometry(0.42 * sc, 0.42 * sc, 0.045, 22), woodMatPatio);
            tblTop.position.set(0, 0.1 + 0.72, 0);
            tblTop.castShadow = true;
            tblTop.userData.interiorObject = 'catalogItem';
            tblTop.userData.catalogItemId = item.id;
            catGroup.add(tblTop);
            const tblLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.7, 12), steelMatPatio);
            tblLeg.position.set(0, 0.1 + 0.35, 0);
            tblLeg.userData.interiorObject = 'catalogItem';
            tblLeg.userData.catalogItemId = item.id;
            catGroup.add(tblLeg);
            const tblBase = new THREE.Mesh(new THREE.CylinderGeometry(0.24 * sc, 0.26 * sc, 0.03, 16), steelMatPatio);
            tblBase.position.set(0, 0.115, 0);
            tblBase.userData.interiorObject = 'catalogItem';
            tblBase.userData.catalogItemId = item.id;
            catGroup.add(tblBase);
            // 2 Outdoor chairs (left & right)
            [-0.64 * sc, 0.64 * sc].forEach((cxOff) => {
              const dir = cxOff < 0 ? -1 : 1;
              addCatBox(0.42 * sc, 0.04, 0.42 * sc, cxOff, 0.1 + 0.44, 0, woodMatPatio);
              addCatBox(0.04, 0.38, 0.42 * sc, cxOff + dir * 0.19 * sc, 0.1 + 0.64, 0, woodMatPatio);
              [-0.17 * sc, 0.17 * sc].forEach((lx) => {
                [-0.17 * sc, 0.17 * sc].forEach((lz) => {
                  addCatBox(0.03, 0.44, 0.03, cxOff + lx, 0.1 + 0.22, lz, steelMatPatio);
                });
              });
            });
          } else if (item.kind === 'pool-indoor-lap' || item.kind === 'pool-glass-infinity' || item.kind === 'pool-jacuzzi-spa' || item.kind === 'pool-garden-mini') {
            // Catalog Pool & Spa Variants (placed on any floor or terrace!)
            const sc = Math.max(0.55, Math.min(2.2, item.scaleW || 1));
            const isGlass = item.kind === 'pool-glass-infinity';
            const isJacuzzi = item.kind === 'pool-jacuzzi-spa';
            const isGarden = item.kind === 'pool-garden-mini';
            const pW = (isJacuzzi ? 1.85 : isGarden ? 2.4 : 3.0) * sc;
            const pD = (isJacuzzi ? 1.85 : isGarden ? 1.8 : 2.0) * sc;
            const pH = isJacuzzi ? 0.72 : 0.62;
            const rimColor = isJacuzzi ? '#8B5A2B' : isGarden ? '#A8A29E' : '#E2E8F0';
            const rimMat = new THREE.MeshStandardMaterial({ color: rimColor, roughness: 0.65 });
            const waterColor = item.color || (isGlass ? '#06B6D4' : isJacuzzi ? '#38BDF8' : isGarden ? '#14B8A6' : '#0EA5E9');
            const basinMat = new THREE.MeshStandardMaterial({ color: '#0369A1', roughness: 0.35 });
            const waterMatCat = new THREE.MeshStandardMaterial({
              color: waterColor,
              roughness: 0.08,
              metalness: 0.22,
              transparent: true,
              opacity: 0.8,
            });
            const clearGlassPoolMat = new THREE.MeshStandardMaterial({
              color: '#BAE6FD',
              roughness: 0.05,
              metalness: 0.15,
              transparent: true,
              opacity: 0.36,
            });
            // Basin floor + 3 solid sides + front side (tempered glass for infinity!)
            addCatBox(pW, 0.1, pD, 0, 0.15, 0, basinMat);
            addCatBox(pW + 0.16, pH, 0.16, 0, 0.1 + pH / 2, -pD / 2 - 0.04, rimMat);
            addCatBox(0.16, pH, pD + 0.16, -pW / 2 - 0.04, 0.1 + pH / 2, 0, rimMat);
            addCatBox(0.16, pH, pD + 0.16, pW / 2 + 0.04, 0.1 + pH / 2, 0, rimMat);
            if (isGlass) {
              addCatBox(pW, pH - 0.04, 0.06, 0, 0.1 + pH / 2, pD / 2 + 0.02, clearGlassPoolMat);
              addCatBox(pW + 0.16, 0.06, 0.1, 0, 0.1 + pH, pD / 2 + 0.02, frameMat);
            } else {
              addCatBox(pW + 0.16, pH, 0.16, 0, 0.1 + pH / 2, pD / 2 + 0.04, rimMat);
            }
            // Water volume
            addCatBox(pW - 0.06, pH - 0.14, pD - 0.06, 0, 0.14 + (pH - 0.14) / 2, 0, waterMatCat);
            if (isJacuzzi) {
              // Wooden entry step + bubble ring
              addCatBox(0.9 * sc, 0.24, 0.32, 0, 0.22, pD / 2 + 0.24, rimMat);
            } else if (isGarden) {
              // Corner tropical accent shrubs
              const bushMat = new THREE.MeshStandardMaterial({ color: '#3F7D44', roughness: 0.85 });
              [-pW / 2 - 0.18, pW / 2 + 0.18].forEach((bx) => {
                const b = new THREE.Mesh(new THREE.DodecahedronGeometry(0.24 * sc, 1), bushMat);
                b.position.set(bx, 0.38, -pD / 2 - 0.1);
                b.userData.interiorObject = 'catalogItem';
                b.userData.catalogItemId = item.id;
                catGroup.add(b);
              });
            } else {
              // Stainless pool ladder handrail
              const inoxLadder = new THREE.MeshStandardMaterial({ color: '#E2E8F0', roughness: 0.2, metalness: 0.9 });
              addCatBox(0.035, 0.55, 0.035, -pW / 2 + 0.25, 0.1 + pH + 0.15, pD / 2 + 0.04, inoxLadder);
              addCatBox(0.035, 0.55, 0.035, -pW / 2 + 0.62, 0.1 + pH + 0.15, pD / 2 + 0.04, inoxLadder);
              addCatBox(0.4, 0.035, 0.035, -pW / 2 + 0.435, 0.1 + pH + 0.42, pD / 2 + 0.04, inoxLadder);
            }
          } else if (item.kind === 'wooden-pavilion-unit') {
            // Standalone Wooden Stilt Pavilion Catalog Item (Nhà sàn gỗ đặt lên sân thượng / tầng 5!)
            const sc = Math.max(0.55, Math.min(2.0, item.scaleW || 1));
            const wP = 2.8 * sc;
            const dP = 2.4 * sc;
            const deckH = 0.42;
            const limMatCat = new THREE.MeshStandardMaterial({ color: item.color || '#7C4A27', roughness: 0.6 });
            const plankMatCat = new THREE.MeshStandardMaterial({ color: '#A36A3A', roughness: 0.68 });
            const roofTileCat = new THREE.MeshStandardMaterial({ color: '#8B3A2B', roughness: 0.58 });
            // Raised timber deck + entry stairs
            addCatBox(wP, 0.1, dP, 0, 0.1 + deckH, 0, plankMatCat);
            addCatBox(0.85 * sc, 0.14, 0.24, 0, 0.18, dP / 2 + 0.12, limMatCat);
            addCatBox(0.85 * sc, 0.14, 0.24, 0, 0.32, dP / 2 - 0.02, limMatCat);
            // 4 corner round columns
            [-wP / 2 + 0.16, wP / 2 - 0.16].forEach((cxP) => {
              [-dP / 2 + 0.16, dP / 2 - 0.16].forEach((czP) => {
                const col = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, deckH + 2.1, 14), limMatCat);
                col.position.set(cxP, 0.1 + (deckH + 2.1) / 2, czP);
                col.userData.interiorObject = 'catalogItem';
                col.userData.catalogItemId = item.id;
                catGroup.add(col);
              });
            });
            // Side railings + central low tea table
            addCatBox(0.05, 0.06, dP - 0.2, -wP / 2 + 0.12, 0.1 + deckH + 0.65, 0, limMatCat);
            addCatBox(0.05, 0.06, dP - 0.2, wP / 2 - 0.12, 0.1 + deckH + 0.65, 0, limMatCat);
            addCatBox(wP - 0.2, 0.06, 0.05, 0, 0.1 + deckH + 0.65, -dP / 2 + 0.12, limMatCat);
            addCatBox(0.95 * sc, 0.28, 0.65 * sc, 0, 0.1 + deckH + 0.19, 0, limMatCat);
            // Traditional 4-slope tiled roof canopy
            const rMesh = new THREE.Mesh(new THREE.ConeGeometry(Math.hypot(wP + 0.6, dP + 0.6) * 0.52, 0.8, 4), roofTileCat);
            rMesh.rotation.y = Math.PI / 4;
            rMesh.scale.set((wP + 0.6) / Math.max(wP + 0.6, dP + 0.6), 1, (dP + 0.6) / Math.max(wP + 0.6, dP + 0.6));
            rMesh.position.set(0, 0.1 + deckH + 2.1 + 0.4, 0);
            rMesh.userData.interiorObject = 'catalogItem';
            rMesh.userData.catalogItemId = item.id;
            catGroup.add(rMesh);
          } else if (item.kind === 'plant-pot') {
            // Refined proportional indoor/terrace potted plant (compact ceramic pot + natural layered canopy)
            const pSc = Math.max(0.45, Math.min(1.5, item.scaleW || 1));
            const pot = new THREE.Mesh(
              new THREE.CylinderGeometry(0.14 * pSc, 0.1 * pSc, 0.28 * pSc, 14),
              whiteCeramicMat
            );
            pot.position.set(0, 0.1 + 0.14 * pSc, 0);
            pot.userData.interiorObject = 'catalogItem';
            pot.userData.catalogItemId = item.id;
            catGroup.add(pot);
            const stem = new THREE.Mesh(
              new THREE.CylinderGeometry(0.02 * pSc, 0.028 * pSc, 0.24 * pSc, 8),
              new THREE.MeshStandardMaterial({ color: '#5C4033', roughness: 0.9 })
            );
            stem.position.set(0, 0.1 + 0.28 * pSc + 0.1 * pSc, 0);
            stem.userData.interiorObject = 'catalogItem';
            stem.userData.catalogItemId = item.id;
            catGroup.add(stem);
            const foliage = new THREE.Mesh(new THREE.DodecahedronGeometry(0.21 * pSc, 1), itemColorMat);
            foliage.position.set(0, 0.1 + 0.28 * pSc + 0.26 * pSc, 0);
            foliage.userData.interiorObject = 'catalogItem';
            foliage.userData.catalogItemId = item.id;
            catGroup.add(foliage);
            const foliageTop = new THREE.Mesh(new THREE.DodecahedronGeometry(0.14 * pSc, 1), itemColorMat);
            foliageTop.position.set(0.05 * pSc, 0.1 + 0.28 * pSc + 0.42 * pSc, -0.03 * pSc);
            foliageTop.userData.interiorObject = 'catalogItem';
            foliageTop.userData.catalogItemId = item.id;
            catGroup.add(foliageTop);
          } else if (item.kind === 'door-single' || item.kind === 'door-double') {
            const isDouble = item.kind === 'door-double';
            const dW = (isDouble ? 1.85 : 0.95) * (item.scaleW || 1);
            const dH = isCutawayTop ? Math.min(wallDisplayH - 0.14, 2.2) : 2.25;
            const isOpen = readOnly
              ? item.id in tourDoorOverrides
                ? tourDoorOverrides[item.id]
                : tourAllDoorsOpen !== null
                ? tourAllDoorsOpen
                : Boolean(item.powerOn)
              : Boolean(item.powerOn);
            const mech = item.doorMechanism || 'swing';
            const dMatType = item.doorMaterial;
            // Sleek architectural door casing matched to actual wall thickness (interior partition = 10cm, exterior wall = wallT)
            const isOnExteriorWall =
              Math.abs(safeX - fLeftX) <= wallT + 0.25 ||
              Math.abs(safeX - fRightX) <= wallT + 0.25 ||
              Math.abs(safeZ - fBackZ) <= wallT + 0.25 ||
              Math.abs(safeZ - fFrontZ) <= wallT + 0.25;
            const frameDepth = isOnExteriorWall ? wallT + 0.02 : 0.116;
            const jambW = 0.032;
            const leafT = 0.042;
            const leafZ = frameDepth / 2 - 0.008;
            const defaultMatHex =
              dMatType === 'wood-oak'
                ? '#C4915E'
                : dMatType === 'wood-walnut'
                ? '#5A3A28'
                : dMatType === 'steel-black'
                ? '#272A2E'
                : dMatType === 'glass-alu'
                ? '#1E242B'
                : '#9C663B';
            const effDoorColor = item.color || defaultMatHex;
            const customAluFrameMat =
              dMatType === 'glass-alu'
                ? new THREE.MeshStandardMaterial({ color: effDoorColor, roughness: 0.32, metalness: 0.65 })
                : xingfaAluMat;
            const placedDoorLeafMat =
              dMatType === 'glass-alu'
                ? doorGlassMat
                : dMatType === 'wood-oak'
                ? new THREE.MeshStandardMaterial({ color: effDoorColor, roughness: 0.65, metalness: 0.05 })
                : dMatType === 'wood-walnut'
                ? new THREE.MeshStandardMaterial({ color: effDoorColor, roughness: 0.58, metalness: 0.08 })
                : dMatType === 'steel-black'
                ? new THREE.MeshStandardMaterial({ color: effDoorColor, roughness: 0.38, metalness: 0.72 })
                : itemColorMat;
            const casingMat =
              dMatType === 'glass-alu'
                ? customAluFrameMat
                : new THREE.MeshStandardMaterial({
                    color: effDoorColor,
                    roughness: dMatType === 'steel-black' ? 0.38 : 0.6,
                    metalness: dMatType === 'steel-black' ? 0.72 : 0.08,
                  });

            // Slim outer casing (3.2cm jambs & lintel, flush with 10cm interior wall) — NO opaque backing panel so opening the door reveals the real 3D cutout!
            addCatBox(jambW, dH + jambW, frameDepth, -dW / 2 - jambW / 2, 0.1 + dH / 2, 0, casingMat);
            addCatBox(jambW, dH + jambW, frameDepth, dW / 2 + jambW / 2, 0.1 + dH / 2, 0, casingMat);
            addCatBox(dW + jambW * 2, jambW, frameDepth, 0, 0.1 + dH + jambW / 2, 0, casingMat);

            if (mech === 'sliding') {
              addCatBox(dW * 1.85, 0.036, 0.045, 0, 0.1 + dH + 0.055, leafZ + 0.016, dMatType === 'glass-alu' ? customAluFrameMat : frameMat);
            }

            if (isDouble) {
              const leafW = dW / 2 - 0.02;
              ([-1, 1] as const).forEach((side) => {
                const pivot = new THREE.Group();
                const hingeX = side * (dW / 2);
                const slideShift = mech === 'sliding' && isOpen ? side * (leafW * 0.85) : 0;
                pivot.position.set(hingeX + slideShift, 0.1 + dH / 2, mech === 'sliding' ? leafZ : 0);
                if (mech === 'swing' && isOpen) pivot.rotation.y = side * 1.3;
                const localX = -side * (leafW / 2);
                const leaf = addBox(pivot, leafW, dH - 0.03, leafT, localX, 0, 0, placedDoorLeafMat, undefined, 'catalogItem');
                leaf.userData.catalogItemId = item.id;
                if (dMatType === 'glass-alu') {
                  const s1 = addBox(pivot, 0.042, dH - 0.03, leafT + 0.014, localX - leafW / 2 + 0.022, 0, 0, customAluFrameMat, undefined, 'catalogItem');
                  const s2 = addBox(pivot, 0.042, dH - 0.03, leafT + 0.014, localX + leafW / 2 - 0.022, 0, 0, customAluFrameMat, undefined, 'catalogItem');
                  const s3 = addBox(pivot, leafW, 0.042, leafT + 0.014, localX, dH / 2 - 0.035, 0, customAluFrameMat, undefined, 'catalogItem');
                  const s4 = addBox(pivot, leafW, 0.042, leafT + 0.014, localX, -dH / 2 + 0.035, 0, customAluFrameMat, undefined, 'catalogItem');
                  const sMid = addBox(pivot, leafW - 0.04, 0.026, leafT + 0.01, localX, -0.18, 0, customAluFrameMat, undefined, 'catalogItem');
                  [s1, s2, s3, s4, sMid].forEach((m) => (m.userData.catalogItemId = item.id));
                }
                const handle = addBox(pivot, 0.026, 0.28, 0.095, localX - side * (leafW * 0.36), -0.08, 0, doorHandleMat, undefined, 'catalogItem');
                handle.userData.catalogItemId = item.id;
                catGroup.add(pivot);
              });
            } else {
              const pivot = new THREE.Group();
              const slideShift = mech === 'sliding' && isOpen ? -dW * 0.85 : 0;
              pivot.position.set(-dW / 2 + slideShift, 0.1 + dH / 2, mech === 'sliding' ? leafZ : 0);
              if (mech === 'swing' && isOpen) pivot.rotation.y = -1.3;
              const leaf = addBox(pivot, dW - 0.03, dH - 0.03, leafT, dW / 2, 0, 0, placedDoorLeafMat, undefined, 'catalogItem');
              leaf.userData.catalogItemId = item.id;
              if (dMatType === 'glass-alu') {
                const s1 = addBox(pivot, 0.042, dH - 0.03, leafT + 0.014, 0.035, 0, 0, customAluFrameMat, undefined, 'catalogItem');
                const s2 = addBox(pivot, 0.042, dH - 0.03, leafT + 0.014, dW - 0.035, 0, 0, customAluFrameMat, undefined, 'catalogItem');
                const s3 = addBox(pivot, dW - 0.03, 0.042, leafT + 0.014, dW / 2, dH / 2 - 0.035, 0, customAluFrameMat, undefined, 'catalogItem');
                const s4 = addBox(pivot, dW - 0.03, 0.042, leafT + 0.014, dW / 2, -dH / 2 + 0.035, 0, customAluFrameMat, undefined, 'catalogItem');
                const sMid = addBox(pivot, dW - 0.08, 0.026, leafT + 0.01, dW / 2, -0.18, 0, customAluFrameMat, undefined, 'catalogItem');
                [s1, s2, s3, s4, sMid].forEach((m) => (m.userData.catalogItemId = item.id));
              }
              const handle = addBox(pivot, 0.026, 0.24, 0.095, dW - 0.13, -0.08, 0, doorHandleMat, undefined, 'catalogItem');
              handle.userData.catalogItemId = item.id;
              catGroup.add(pivot);
            }
          } else if (item.kind === 'window-custom') {
            // Skip orphaned saved `window-custom` items floating on open Tum terraces where no solid enclosure wall exists!
            const isOrphanedTumWin =
              isTumTopFloor &&
              (isFullyOpenRooftop ||
                tumClosedRects.length === 0 ||
                !tumClosedRects.some(
                  (r) =>
                    item.x >= r.minX - 0.45 &&
                    item.x <= r.maxX + 0.45 &&
                    item.z >= r.minZ - 0.45 &&
                    item.z <= r.maxZ + 0.45
                ));
            if (isOrphanedTumWin) return;
            // Custom Added 3D Window (slim architectural frame matched to interior vs exterior wall thickness!)
            const wW = 1.45 * (item.scaleW || 1);
            const wH = isCutawayTop ? Math.min(wallDisplayH - 0.75, 1.35) : 1.45;
            const wY = isCutawayTop ? Math.min(wallDisplayH * 0.52, 1.35) : 1.62;
            const isWinExterior =
              Math.abs(safeX - fLeftX) <= wallT + 0.25 ||
              Math.abs(safeX - fRightX) <= wallT + 0.25 ||
              Math.abs(safeZ - fBackZ) <= wallT + 0.25 ||
              Math.abs(safeZ - fFrontZ) <= wallT + 0.25;
            const frameDepth = isWinExterior ? wallT + 0.03 : 0.12;
            const wTrim = 0.042;
            const isOpen = readOnly
              ? item.id in tourDoorOverrides
                ? tourDoorOverrides[item.id]
                : tourAllDoorsOpen !== null
                ? tourAllDoorsOpen
                : Boolean(item.powerOn)
              : Boolean(item.powerOn);

            addCatBox(wW + wTrim * 2, wTrim, frameDepth, 0, wY + wH / 2, 0, itemColorMat);
            addCatBox(wW + wTrim * 2, wTrim, frameDepth, 0, wY - wH / 2, 0, itemColorMat);
            addCatBox(wTrim, wH, frameDepth, -wW / 2, wY, 0, itemColorMat);
            addCatBox(wTrim, wH, frameDepth, wW / 2, wY, 0, itemColorMat);
            const skyBgHex = config.lighting === 'night' ? '#1E293B' : config.lighting === 'sunset' ? '#FFD59E' : '#D6F0FF';
            const openBackingMat = new THREE.MeshStandardMaterial({
              color: isOpen ? skyBgHex : '#334155',
              emissive: isOpen ? skyBgHex : '#1E293B',
              emissiveIntensity: isOpen ? 0.8 : 0.1,
            });
            addCatBox(wW - 0.08, wH - 0.08, 0.015, 0, wY, 0, openBackingMat);
            const sashW = wW / 2 - 0.04;
            ([-1, 1] as const).forEach((side) => {
              const pivot = new THREE.Group();
              pivot.position.set(side * (wW / 2 - 0.03), wY, frameDepth / 2 - 0.01);
              if (isOpen) pivot.rotation.y = side * 1.1;
              const localX = -side * (sashW / 2);
              const g = addBox(pivot, sashW, wH - 0.08, 0.025, localX, 0, 0, windowGlassMat, undefined, 'catalogItem');
              g.userData.catalogItemId = item.id;
              const fBar = addBox(pivot, 0.04, wH - 0.06, 0.045, localX - side * (sashW / 2 - 0.02), 0, 0, itemColorMat, undefined, 'catalogItem');
              fBar.userData.catalogItemId = item.id;
              catGroup.add(pivot);
            });
          } else if (item.kind === 'curtain-fabric') {
            // 2-Layer Pleated Fabric Curtain (Voile inner sheer + Heavy pleated drapes) with Open/Close animation!
            const cW = 2.0 * (item.scaleW || 1);
            const cTopY = isCutawayTop ? Math.min(wallDisplayH - 0.08, 2.42) : 2.72;
            const cH = Math.max(1.5, cTopY - 0.16);
            const isOpen = readOnly
              ? item.id in tourDoorOverrides
                ? tourDoorOverrides[item.id]
                : tourAllDoorsOpen !== null
                ? tourAllDoorsOpen
                : Boolean(item.powerOn)
              : Boolean(item.powerOn);
            const zOffset = wallT / 2 + 0.09; // sits cleanly on the interior face of the wall/window

            // Curtain rod + decorative finials
            addCatBox(cW + 0.24, 0.045, 0.045, 0, cTopY, zOffset, frameMat);
            addCatBox(0.06, 0.075, 0.075, -cW / 2 - 0.12, cTopY, zOffset, doorHandleMat);
            addCatBox(0.06, 0.075, 0.075, cW / 2 + 0.12, cTopY, zOffset, doorHandleMat);

            // Inner white sheer voile layer
            const voileMat = new THREE.MeshStandardMaterial({
              color: '#FFFFFF',
              transparent: true,
              opacity: 0.44,
              roughness: 0.92,
            });
            addCatBox(cW * 0.96, cH - 0.06, 0.02, 0, cTopY - cH / 2, zOffset - 0.03, voileMat);

            // Left & Right pleated drape panels (bunch neatly at the sides when Open, span full width when Closed!)
            const panelW = isOpen ? cW * 0.22 : cW * 0.49;
            const pleats = 4;
            const pleatW = panelW / pleats;
            const fabricMat = new THREE.MeshStandardMaterial({
              color: item.color || '#D6CFC2',
              roughness: 0.92,
              metalness: 0.02,
            });

            ([-1, 1] as const).forEach((side) => {
              const outerEdge = side * (cW / 2);
              for (let p = 0; p < pleats; p++) {
                const px = outerEdge - side * (pleatW * (p + 0.5));
                const waveZ = zOffset + (p % 2 === 0 ? 0.025 : -0.01);
                addCatBox(pleatW * 0.92, cH, 0.055, px, cTopY - cH / 2, waveZ, fabricMat);
              }
            });
          } else if (item.kind === 'curtain-blind') {
            // Modern Korean Zebra / Roller Blind (Rèm cầu vồng cuốn lên/xuống!)
            const bW = 1.65 * (item.scaleW || 1);
            const bTopY = isCutawayTop ? Math.min(wallDisplayH - 0.12, 2.32) : 2.52;
            const isRolledUp = Boolean(item.powerOn);
            const dropH = isRolledUp ? 0.42 : Math.min(1.95, bTopY - 0.45);
            const zOffset = wallT / 2 + 0.08;

            // Top aluminum cassette box
            addCatBox(bW + 0.08, 0.09, 0.09, 0, bTopY, zOffset, whiteCeramicMat);
            // Zebra alternating fabric & sheer stripes
            const stripeCount = Math.max(3, Math.round(dropH / 0.14));
            const stripeH = dropH / stripeCount;
            const fabricMat = new THREE.MeshStandardMaterial({ color: item.color || '#E5DDD0', roughness: 0.85 });
            const sheerStripeMat = new THREE.MeshStandardMaterial({
              color: '#FFFFFF',
              transparent: true,
              opacity: 0.35,
              roughness: 0.9,
            });
            for (let s = 0; s < stripeCount; s++) {
              const sy = bTopY - 0.05 - stripeH * (s + 0.5);
              addCatBox(bW, stripeH * 0.94, 0.022, 0, sy, zOffset, s % 2 === 0 ? fabricMat : sheerStripeMat);
            }
            // Bottom weighted aluminum rail
            addCatBox(bW + 0.02, 0.04, 0.045, 0, bTopY - 0.05 - dropH, zOffset, frameMat);
          } else if (item.kind === 'wall-custom') {
            // Custom Added Interior Partition Wall (adjustable width, paintable, rotatable 90°, punchable doorway via powerOn OR snapped catalog door!)
            const wLen = 2.0 * (item.scaleW || 1);
            const wH = partH;
            const customWallMat = new THREE.MeshStandardMaterial({
              color: item.color || config.interiorWallColor || '#F7F4EC',
              roughness: 0.86,
            });
            const snappedDoorOnCustom = manualDoorsOnFloor.find((md) => {
              const cosR = Math.cos(-(item.rotY || 0));
              const sinR = Math.sin(-(item.rotY || 0));
              const dx = md.x - item.x;
              const dz = md.z - item.z;
              const localX = dx * cosR - dz * sinR;
              const localZ = dx * sinR + dz * cosR;
              return Math.abs(localZ) < 0.42 && Math.abs(localX) <= wLen / 2 - 0.15;
            });
            const isPunched = (Boolean(item.powerOn) || Boolean(snappedDoorOnCustom)) && wLen >= 1.25;
            if (isPunched) {
              const gap = snappedDoorOnCustom
                ? Math.min(wLen - 0.24, (snappedDoorOnCustom.kind === 'door-double' ? 1.55 : 0.95) * (snappedDoorOnCustom.scaleW || 1))
                : Math.min(1.15, wLen * 0.45);
              const pierW = Math.max(0.14, (wLen - gap) / 2);
              addCatBox(pierW, wH, 0.12, -wLen / 2 + pierW / 2, 0.1 + wH / 2, 0, customWallMat);
              addCatBox(pierW, wH, 0.12, wLen / 2 - pierW / 2, 0.1 + wH / 2, 0, customWallMat);
              if (wH > 2.2) {
                const lintelH = wH - 2.15;
                addCatBox(gap, lintelH, 0.12, 0, 0.1 + 2.15 + lintelH / 2, 0, customWallMat);
              }
            } else {
              addCatBox(wLen, wH, 0.12, 0, 0.1 + wH / 2, 0, customWallMat);
            }
          } else if (item.kind === 'bookshelf') {
            // 5-Tier Wooden Bookshelf with colorful books & decor!
            const bW = 1.2 * (item.scaleW || 1);
            const bH = 2.0;
            const bD = 0.36;
            // Side panels, back panel, top & bottom
            addCatBox(0.045, bH, bD, -bW / 2 + 0.022, 0.1 + bH / 2, 0, itemColorMat);
            addCatBox(0.045, bH, bD, bW / 2 - 0.022, 0.1 + bH / 2, 0, itemColorMat);
            addCatBox(bW, bH, 0.025, 0, 0.1 + bH / 2, -bD / 2 + 0.015, itemColorMat);
            const bookPalette = ['#DC2626', '#2563EB', '#059669', '#D97706', '#7C3AED', '#475569'];
            for (let sh = 0; sh <= 5; sh++) {
              const sy = 0.14 + (sh * (bH - 0.08)) / 5;
              addCatBox(bW - 0.05, 0.035, bD - 0.02, 0, sy, 0.01, itemColorMat);
              // Populate shelves 1..4 with neat rows of colorful books
              if (sh >= 1 && sh <= 4) {
                const bookCount = Math.max(4, Math.min(9, Math.round(bW * 5)));
                for (let bk = 0; bk < bookCount; bk++) {
                  const bx = -bW / 2 + 0.12 + (bk * (bW - 0.24)) / Math.max(1, bookCount - 1);
                  const bh = 0.2 + ((sh * 3 + bk) % 3) * 0.045;
                  const bMat = new THREE.MeshStandardMaterial({
                    color: bookPalette[(sh + bk) % bookPalette.length],
                    roughness: 0.78,
                  });
                  addCatBox(0.048, bh, 0.2, bx, sy + 0.02 + bh / 2, 0.02, bMat);
                }
              }
            }
          } else if (item.kind === 'partition-slat') {
            // Grounded Architectural Wood Slat / CNC Room Divider standing solidly on the floor!
            const pW = 1.6 * (item.scaleW || 1);
            const pH = isCutawayTop ? Math.min(wallDisplayH - 0.1, 2.25) : 2.65;
            // Solid floor base & top cap rail
            addCatBox(pW, 0.08, 0.14, 0, 0.14, 0, itemColorMat);
            addCatBox(pW, 0.08, 0.14, 0, 0.1 + pH, 0, itemColorMat);
            const slats = Math.max(4, Math.round(pW / 0.16));
            for (let s = 0; s < slats; s++) {
              const sx = -pW / 2 + 0.08 + (s * (pW - 0.16)) / Math.max(1, slats - 1);
              addCatBox(0.055, pH, 0.11, sx, 0.1 + pH / 2, 0, itemColorMat);
            }
          } else if (item.kind === 'partition-glass') {
            // Tempered Glass Partition Wall with sleek aluminum frame & vertical mullions
            const pW = Math.max(0.8, 1.8 * (item.scaleW || 1));
            const pH = isCutawayTop ? Math.min(wallDisplayH - 0.05, 2.35) : 2.6;
            const pGlassMat = new THREE.MeshPhysicalMaterial({
              color: '#DFF2FA',
              transparent: true,
              opacity: 0.3,
              roughness: 0.04,
              metalness: 0.05,
              clearcoat: 1.0,
            });
            addCatBox(pW, 0.06, 0.08, 0, 0.13, 0, itemColorMat);
            addCatBox(pW, 0.06, 0.08, 0, 0.1 + pH - 0.03, 0, itemColorMat);
            addCatBox(pW - 0.04, pH - 0.1, 0.03, 0, 0.1 + pH / 2, 0, pGlassMat);
            const panels = Math.max(2, Math.round(pW / 0.85));
            for (let p = 0; p <= panels; p++) {
              const px = -pW / 2 + (p * pW) / panels;
              addCatBox(0.045, pH, 0.06, px, 0.1 + pH / 2, 0, itemColorMat);
            }
          } else if (item.kind === 'partition-gypsum') {
            // Smooth Matte Gypsum / Drywall Partition with baseboard & top shadow-gap trim
            const pW = Math.max(0.8, 1.8 * (item.scaleW || 1));
            const pH = isCutawayTop ? Math.min(wallDisplayH - 0.05, 2.35) : 2.6;
            const gypMat = new THREE.MeshStandardMaterial({ color: item.color || '#F5F3EE', roughness: 0.92, metalness: 0.0 });
            const baseMat = new THREE.MeshStandardMaterial({ color: '#D6D3CD', roughness: 0.75 });
            addCatBox(pW, pH, 0.11, 0, 0.1 + pH / 2, 0, gypMat);
            addCatBox(pW + 0.01, 0.1, 0.125, 0, 0.15, 0, baseMat);
            addCatBox(pW + 0.01, 0.035, 0.12, 0, 0.1 + pH - 0.018, 0, baseMat);
          } else if (item.kind === 'partition-brick') {
            // Exposed Brick Partition Wall: repeat = wall meters / texture_repeat_m so bricks stay true physical size!
            const pW = Math.max(0.8, 1.8 * (item.scaleW || 1));
            const pH = isCutawayTop ? Math.min(wallDisplayH - 0.05, 2.35) : 2.6;
            const brickTexInfo = resolveSurfaceTexture(['item-partition-brick', 'partition-brick'], 1.2);
            const hasRealBrickPhoto = Boolean(brickTexInfo);
            const brickTex =
              brickTexInfo
                ? loadRealPhotoTexture(brickTexInfo.url, pW / brickTexInfo.repeatM, pH / brickTexInfo.repeatM)
                : null;
            const brickMat = new THREE.MeshStandardMaterial({
              color: hasRealBrickPhoto ? '#FFFFFF' : item.color || '#B35B3F',
              map: brickTex || undefined,
              bumpMap: brickTex || undefined,
              bumpScale: brickTex ? 0.045 : 0,
              roughness: hasRealBrickPhoto ? 0.85 : 0.88,
              metalness: 0.02,
            });
            const mortarMat = new THREE.MeshStandardMaterial({ color: '#D9D1C5', roughness: 0.95 });
            addCatBox(pW, pH, 0.13, 0, 0.1 + pH / 2, 0, brickMat);
            if (!hasRealBrickPhoto) {
              const rows = Math.max(4, Math.floor(pH / 0.22));
              for (let r = 1; r < rows; r++) {
                addCatBox(pW + 0.008, 0.018, 0.138, 0, 0.1 + r * (pH / rows), 0, mortarMat);
              }
            }
            addCatBox(pW + 0.03, 0.05, 0.16, 0, 0.1 + pH + 0.025, 0, mortarMat);
          } else if (item.kind === 'railing-glass' || item.kind === 'railing-iron' || item.kind === 'railing-wood') {
            // Standalone 1.1m Safety Railing (Glass / Iron / Wood) — placeable, rotatable, resizable & colorable!
            const rW = Math.max(0.8, 1.8 * (item.scaleW || 1));
            const rH = 1.1;
            const isWoodRail = item.kind === 'railing-wood';
            const isGlassRail = item.kind === 'railing-glass';
            const postMat = new THREE.MeshStandardMaterial({
              color: item.color || (isWoodRail ? '#8B5A2B' : '#26292E'),
              roughness: isWoodRail ? 0.58 : 0.35,
              metalness: isWoodRail ? 0.05 : 0.65,
            });
            addCatBox(rW, 0.055, 0.07, 0, 0.1 + rH, 0, postMat);
            addCatBox(rW, 0.06, 0.075, 0, 0.13, 0, postMat);
            const posts = Math.max(2, Math.round(rW / 1.0));
            for (let p = 0; p <= posts; p++) {
              const px = -rW / 2 + (p * rW) / posts;
              addCatBox(0.048, rH, 0.048, px, 0.1 + rH / 2, 0, postMat);
            }
            if (isGlassRail) {
              const gRailMat = new THREE.MeshPhysicalMaterial({
                color: '#D8EEF8',
                transparent: true,
                opacity: 0.4,
                roughness: 0.06,
                metalness: 0.08,
              });
              addCatBox(rW - 0.08, rH - 0.12, 0.024, 0, 0.1 + rH / 2, 0, gRailMat);
            } else {
              const pickets = Math.max(6, Math.round(rW / 0.14));
              for (let k = 1; k < pickets; k++) {
                const kx = -rW / 2 + (k * rW) / pickets;
                addCatBox(isWoodRail ? 0.042 : 0.022, rH - 0.1, 0.026, kx, 0.1 + rH / 2, 0, postMat);
              }
            }
          } else if (item.kind === 'elevator') {
            // Standalone Draggable Home Elevator Cabin (Lồng kính + Cửa inox đóng/mở được!)
            const sc = item.scaleW || 1;
            const eW = 1.3 * sc;
            const eD = 1.3 * sc;
            const eH = isCutawayTop ? Math.min(wallDisplayH - 0.05, 2.45) : 2.65;
            const isOpen = readOnly
              ? item.id in tourDoorOverrides
                ? tourDoorOverrides[item.id]
                : tourAllDoorsOpen !== null
                ? tourAllDoorsOpen
                : Boolean(item.powerOn)
              : Boolean(item.powerOn);
            const steelMat = new THREE.MeshStandardMaterial({ color: '#D1D5DB', roughness: 0.22, metalness: 0.85 });
            const shaftGlass = new THREE.MeshStandardMaterial({ color: '#93C5FD', transparent: true, opacity: 0.35, roughness: 0.08 });
            const ledMat = new THREE.MeshStandardMaterial({ color: '#FBBF24', emissive: '#F59E0B', emissiveIntensity: 1.5 });
            // 4 corner columns + glass shaft walls
            [-eW / 2 + 0.04, eW / 2 - 0.04].forEach((px) => {
              [-eD / 2 + 0.04, eD / 2 - 0.04].forEach((pz) => {
                addCatBox(0.08, eH, 0.08, px, 0.1 + eH / 2, pz, itemColorMat);
              });
            });
            addCatBox(eW - 0.1, eH, 0.03, 0, 0.1 + eH / 2, -eD / 2 + 0.02, shaftGlass);
            addCatBox(0.03, eH, eD - 0.1, -eW / 2 + 0.02, 0.1 + eH / 2, 0, shaftGlass);
            addCatBox(0.03, eH, eD - 0.1, eW / 2 - 0.02, 0.1 + eH / 2, 0, shaftGlass);
            // Sliding stainless-steel 2-leaf doors
            const dH = Math.min(eH - 0.22, 2.1);
            const slideOff = isOpen ? eW * 0.22 : 0;
            addCatBox(eW * 0.42, dH, 0.05, -eW * 0.22 - slideOff, 0.1 + dH / 2, eD / 2 - 0.02, steelMat);
            addCatBox(eW * 0.42, dH, 0.05, eW * 0.22 + slideOff, 0.1 + dH / 2, eD / 2 - 0.02, steelMat);
            addCatBox(eW, 0.22, 0.08, 0, 0.1 + dH + 0.11, eD / 2 - 0.02, itemColorMat);
            addCatBox(0.24, 0.09, 0.03, 0, 0.1 + dH + 0.11, eD / 2 + 0.03, ledMat);
          } else if (item.kind === 'stair-compact') {
            // Compact 8-step trial staircase with full wood handrails, newel posts & glass balustrades on BOTH sides
            const steps = 8;
            for (let s = 0; s < steps; s++) {
              addCatBox(1.05, 0.08, 0.28, 0, 0.22 + s * 0.28, 0.98 - s * 0.28, itemColorMat);
            }
            const railGlass = new THREE.MeshStandardMaterial({
              color: '#93C5FD',
              transparent: true,
              opacity: 0.42,
              roughness: 0.1,
            });
            const compactRailMat = new THREE.MeshStandardMaterial({ color: '#A96E3C', roughness: 0.55 });
            const compactPostMat = new THREE.MeshStandardMaterial({ color: '#CBD5E1', roughness: 0.25, metalness: 0.8 });
            const slope = Math.atan2(steps * 0.28, steps * 0.28);
            const runLen = Math.hypot(steps * 0.28, steps * 0.28);
            [-0.5, 0.5].forEach((sx) => {
              const gPanel = addCatBox(0.028, 0.82, runLen, sx, 1.55, 0, railGlass);
              gPanel.rotation.x = slope;
              const hrBar = addCatBox(0.07, 0.06, runLen + 0.06, sx, 2.0, 0, compactRailMat);
              hrBar.rotation.x = slope;
              addCatBox(0.065, 0.92, 0.065, sx, 0.68, 0.98, compactPostMat);
              addCatBox(0.065, 0.92, 0.065, sx, 0.68 + (steps - 1) * 0.28, 0.98 - (steps - 1) * 0.28, compactPostMat);
            });
          }

          houseGroup.add(catGroup);
        });

        // Floor overall dimensions badge in Cutaway mode (Single Source of Truth!)
        if (cameraViewMode === 'cutaway' && isCutawayTop && !previewEmptyShowcase) {
          const unifiedFlArea = buildingLayouts[f]
            ? shouldUseSolverV2ForConfig(config)
              ? buildingLayouts[f].totalAreaM2
              : getUnifiedFloorAreaM2(buildingLayouts[f], irregularShell3D)
            : Math.round(fW * fD * 10) / 10;
          const widthBadge = createRoomLabelSprite(
            `Tầng ${f + 1}: lõi ${fW}m × ${fD.toFixed(1)}m`,
            `Sàn xây dựng: ${unifiedFlArea} m²`,
            0.85
          );
          widthBadge.position.set(fCx, yBase + wallDisplayH + 0.4, fFrontZ + 1.35);
          houseGroup.add(widthBadge);
        }

        // Exterior night warm wall lights
        if (config.lighting === 'night' && cameraViewMode === 'exterior') {
          const pLight = new THREE.PointLight('#ffbe6b', 3.2, 9);
          pLight.position.set(fCx, yBase + 2.2, fFrontZ + 1.2);
          scene.add(pLight);
          lights.dynamicLights.push(pLight);
        }
      }

      // ================= ROOF (fits top floor's exact bounds including cantilevers/setbacks!) =================
      if (cameraViewMode !== 'cutaway') {
        const topB = buildingLayouts[floors - 1]?.bounds;
        const topW = topB ? topB.width : houseW;
        const topD = topB ? topB.depth : houseD;
        const topCx = topB ? (topB.minX + topB.maxX) / 2 : 0;
        const topCz = topB ? (topB.minZ + topB.maxZ) / 2 : houseCenterZ;
        const topFrontZ = topB ? topB.maxZ : frontZ;
        const topBackZ = topB ? topB.minZ : backZ;

        const roofBaseY = 0.4 + totalH;
        if (config.roofType === 'flat') {
          const parapetH = 0.35;
          const totalRailH = 1.1;
          const railStyle = interiorCfg.balconyRailingStyle || 'glass';
          const railCol = interiorCfg.balconyRailingColor || (railStyle === 'wood' ? '#8B5A2B' : '#26292E');
          const rPostMat = new THREE.MeshStandardMaterial({
            color: railCol,
            roughness: railStyle === 'wood' ? 0.6 : 0.35,
            metalness: railStyle === 'wood' ? 0.05 : 0.65,
          });
          const rGlassMat = new THREE.MeshPhysicalMaterial({
            color: '#D8EEF8',
            transparent: true,
            opacity: 0.38,
            roughness: 0.06,
            metalness: 0.08,
          });
          // Solid clickable flat roof deck slab + perimeter curb (clicking anywhere on flat roof opens Roof & Tum picker!)
          addBox(houseGroup, topW, 0.08, topD, topCx, roofBaseY + 0.04, topCz, roofMat, 'roof', 'roof');
          addBox(houseGroup, topW + 0.3, parapetH, 0.22, topCx, roofBaseY + parapetH / 2, topFrontZ + 0.04, roofMat, 'roof', 'roof');
          addBox(houseGroup, topW + 0.3, parapetH, 0.22, topCx, roofBaseY + parapetH / 2, topBackZ, roofMat, 'roof', 'roof');
          addBox(houseGroup, 0.22, parapetH, topD + 0.2, topCx - topW / 2 - 0.02, roofBaseY + parapetH / 2, topCz, roofMat, 'roof', 'roof');
          addBox(houseGroup, 0.22, parapetH, topD + 0.2, topCx + topW / 2 + 0.02, roofBaseY + parapetH / 2, topCz, roofMat, 'roof', 'roof');

          const upperRailH = totalRailH - parapetH;
          const upperMidY = roofBaseY + parapetH + upperRailH / 2;
          const topBarY = roofBaseY + totalRailH;
          // Front & Back 1.1m safety railings (clickable -> Roof & Tum picker)
          [topFrontZ + 0.04, topBackZ].forEach((rz) => {
            addBox(houseGroup, topW, 0.05, 0.06, topCx, topBarY, rz, rPostMat, undefined, 'roof');
            if (railStyle === 'glass') {
              addBox(houseGroup, topW - 0.1, upperRailH - 0.05, 0.025, topCx, upperMidY, rz, rGlassMat, undefined, 'roof');
            } else {
              const pickets = Math.max(6, Math.round(topW / 0.18));
              for (let k = 1; k < pickets; k++) {
                const kx = topCx - topW / 2 + (k * topW) / pickets;
                addBox(houseGroup, railStyle === 'wood' ? 0.04 : 0.022, upperRailH, 0.025, kx, upperMidY, rz, rPostMat, undefined, 'roof');
              }
            }
          });
          // Left & Right 1.1m safety railings
          [topCx - topW / 2 - 0.02, topCx + topW / 2 + 0.02].forEach((rx) => {
            addBox(houseGroup, 0.06, 0.05, topD, rx, topBarY, topCz, rPostMat, undefined, 'roof');
            if (railStyle === 'glass') {
              addBox(houseGroup, 0.025, upperRailH - 0.05, topD - 0.1, rx, upperMidY, topCz, rGlassMat, undefined, 'roof');
            }
          });

          for (let b = 0; b < 5; b++) {
            addBox(houseGroup, topW * 0.88, 0.14, 0.18, topCx, roofBaseY + totalRailH + 0.12, topFrontZ - 0.6 - b * 0.65, woodMat, undefined, 'roof');
          }

          if (config.hasRooftopGarden) {
            const bushMat = new THREE.MeshStandardMaterial({ color: '#4B8245', roughness: 0.9 });
            addBox(houseGroup, topW * 0.8, 0.45, 0.6, topCx, roofBaseY + 0.35, topFrontZ - 0.55, bushMat);
            addBox(houseGroup, 0.9, 0.72, 0.9, topCx, roofBaseY + 0.4, topCz, lightWoodMat);
          }
        } else if (config.roofType === 'tum-terrace') {
          // For 2+ floors, the top floor itself IS the Tum + Wide Open Terrace — do NOT fall through to Thai roof!
          if (config.floors < 2) {
            const tumW = topW * 0.78;
          const tumD = topD * 0.42;
          const tumH = 2.75;
          const tumCz = topCz - topD * 0.04;
          // Tum enclosed penthouse box + glass sliding door + flat overhang canopy (clickable to switch Tum/Roof style!)
          addBox(houseGroup, tumW, tumH, tumD, topCx, roofBaseY + tumH / 2, tumCz, mainWallMat, 'mainWall', 'roof');
          addBox(houseGroup, tumW + 0.4, 0.22, tumD + 0.5, topCx, roofBaseY + tumH + 0.11, tumCz + 0.15, roofMat, 'roof', 'roof');
          addBox(houseGroup, tumW * 0.55, 2.05, 0.08, topCx, roofBaseY + 1.05, tumCz + tumD / 2 + 0.02, glassMat, undefined, 'roof');
          // Full perimeter rooftop terrace safety parapet + glass railing
          const pH = 0.95;
          const rGlass = new THREE.MeshStandardMaterial({ color: '#A7CCE0', transparent: true, opacity: 0.42, roughness: 0.1 });
          addBox(houseGroup, topW, 0.35, 0.16, topCx, roofBaseY + 0.18, topFrontZ - 0.08, mainWallMat, 'mainWall');
          addBox(houseGroup, topW - 0.1, pH - 0.35, 0.04, topCx, roofBaseY + 0.35 + (pH - 0.35) / 2, topFrontZ - 0.08, rGlass);
          addBox(houseGroup, topW, 0.05, 0.07, topCx, roofBaseY + pH, topFrontZ - 0.08, frameMat);
          addBox(houseGroup, topW, 0.35, 0.16, topCx, roofBaseY + 0.18, topBackZ + 0.08, mainWallMat, 'mainWall');
          addBox(houseGroup, topW - 0.1, pH - 0.35, 0.04, topCx, roofBaseY + 0.35 + (pH - 0.35) / 2, topBackZ + 0.08, rGlass);
          addBox(houseGroup, topW, 0.05, 0.07, topCx, roofBaseY + pH, topBackZ + 0.08, frameMat);
          // Front terrace pergola wood beams + greenery
          for (let b = 0; b < 4; b++) {
            addBox(houseGroup, topW * 0.82, 0.12, 0.14, topCx, roofBaseY + tumH - 0.15, topFrontZ - 0.55 - b * 0.58, woodMat);
          }
          // Back terrace stainless laundry drying rack
          const inoxMat = new THREE.MeshStandardMaterial({ color: '#E2E8F0', roughness: 0.2, metalness: 0.9 });
          const rackZ = topBackZ + Math.max(0.9, (topD - tumD) * 0.25);
          const rackW = Math.min(2.4, topW * 0.45);
          addBox(houseGroup, 0.04, 1.5, 0.04, topCx - rackW / 2, roofBaseY + 0.78, rackZ, inoxMat);
          addBox(houseGroup, 0.04, 1.5, 0.04, topCx + rackW / 2, roofBaseY + 0.78, rackZ, inoxMat);
          addBox(houseGroup, rackW + 0.1, 0.035, 0.035, topCx, roofBaseY + 1.5, rackZ, inoxMat);
          }
        } else if (config.roofType === 'half-terrace') {
          // Half-Terrace Roof (Mái lửng: Nửa trước mái dốc Nhật sang trọng + Nửa sau sân phơi thoáng gió có lan can & giàn phơi!)
          const frontRoofD = topD * 0.56;
          const backTerraceD = topD - frontRoofD;
          const frontRoofCz = topFrontZ - frontRoofD / 2;
          const backTerraceCz = topBackZ + backTerraceD / 2;

          // Front 56%: Pitched Japanese hip roof
          const roofH = Math.min(2.2, Math.max(1.4, topW * 0.25));
          const overhang = 0.65;
          const radius = Math.max(topW + overhang * 2, frontRoofD + overhang) * 0.72;
          const coneGeo = new THREE.ConeGeometry(radius, roofH, 4);
          coneGeo.rotateY(Math.PI / 4);
          const sx = (topW + overhang * 2) / (radius * Math.SQRT2);
          const sz = (frontRoofD + overhang) / (radius * Math.SQRT2);
          coneGeo.scale(sx, 1, sz);
          const roofMesh = new THREE.Mesh(coneGeo, roofMat);
          roofMesh.position.set(topCx, roofBaseY + roofH / 2, frontRoofCz + 0.15);
          roofMesh.castShadow = true;
          roofMesh.receiveShadow = true;
          roofMesh.userData.paintZone = 'roof';
          roofMesh.userData.interiorObject = 'roof';
          houseGroup.add(roofMesh);
          addBox(houseGroup, topW + overhang * 2, 0.14, frontRoofD + overhang, topCx, roofBaseY + 0.04, frontRoofCz + 0.15, trimMat, 'trim');

          // Back 44%: Open-air rooftop laundry terrace (tiled floor + 0.95m safety parapet & glass rail + 3D drying rack!)
          const terraceFloorMat = new THREE.MeshStandardMaterial({ color: '#D6D1C7', roughness: 0.85 });
          addBox(houseGroup, topW - 0.1, 0.06, backTerraceD - 0.1, topCx, roofBaseY + 0.03, backTerraceCz, terraceFloorMat);
          const paraH = 0.92;
          const railGlass = new THREE.MeshStandardMaterial({ color: '#A7CCE0', transparent: true, opacity: 0.42, roughness: 0.1 });
          // Back & side safety railings around the open-air terrace
          addBox(houseGroup, topW, 0.35, 0.16, topCx, roofBaseY + 0.18, topBackZ + 0.08, mainWallMat, 'mainWall');
          addBox(houseGroup, topW - 0.1, paraH - 0.35, 0.04, topCx, roofBaseY + 0.35 + (paraH - 0.35) / 2, topBackZ + 0.08, railGlass);
          addBox(houseGroup, topW, 0.05, 0.07, topCx, roofBaseY + paraH, topBackZ + 0.08, frameMat);
          ([-1, 1] as const).forEach((s) => {
            const rx = topCx + s * (topW / 2 - 0.08);
            addBox(houseGroup, 0.16, 0.35, backTerraceD, rx, roofBaseY + 0.18, backTerraceCz, mainWallMat, 'mainWall');
            addBox(houseGroup, 0.04, paraH - 0.35, backTerraceD - 0.1, rx, roofBaseY + 0.35 + (paraH - 0.35) / 2, backTerraceCz, railGlass);
            addBox(houseGroup, 0.07, 0.05, backTerraceD, rx, roofBaseY + paraH, backTerraceCz, frameMat);
          });
          // 3D Stainless steel laundry drying rack (giàn phơi quần áo) on the open terrace!
          const inoxMat = new THREE.MeshStandardMaterial({ color: '#E2E8F0', roughness: 0.2, metalness: 0.9 });
          const rackW = Math.min(2.6, topW * 0.45);
          addBox(houseGroup, 0.04, 1.55, 0.04, topCx - rackW / 2, roofBaseY + 0.8, backTerraceCz, inoxMat);
          addBox(houseGroup, 0.04, 1.55, 0.04, topCx + rackW / 2, roofBaseY + 0.8, backTerraceCz, inoxMat);
          addBox(houseGroup, rackW + 0.1, 0.035, 0.035, topCx, roofBaseY + 1.55, backTerraceCz, inoxMat);
          addBox(houseGroup, rackW + 0.1, 0.03, 0.03, topCx, roofBaseY + 1.32, backTerraceCz + 0.25, inoxMat);
        } else if (config.roofType === 'japanese') {
          const roofH = Math.min(2.6, Math.max(1.7, topW * 0.3));
          const overhang = 0.85;
          const radius = Math.max(topW + overhang * 2, topD + overhang * 2) * 0.72;
          const coneGeo = new THREE.ConeGeometry(radius, roofH, 4);
          coneGeo.rotateY(Math.PI / 4);
          const sx = (topW + overhang * 2) / (radius * Math.SQRT2);
          const sz = (topD + overhang * 2) / (radius * Math.SQRT2);
          coneGeo.scale(sx, 1, sz);

          const roofMesh = new THREE.Mesh(coneGeo, roofMat);
          roofMesh.position.set(topCx, roofBaseY + roofH / 2, topCz);
          roofMesh.castShadow = true;
          roofMesh.receiveShadow = true;
          roofMesh.userData.paintZone = 'roof';
          roofMesh.userData.interiorObject = 'roof';
          houseGroup.add(roofMesh);

          addBox(houseGroup, topW + overhang * 2, 0.16, topD + overhang * 2, topCx, roofBaseY + 0.04, topCz, trimMat, 'trim');
        } else {
          const roofH = Math.min(3.4, Math.max(2.2, topW * 0.45));
          const overhang = 0.65;
          const halfW = topW / 2 + overhang;
          const shape = new THREE.Shape();
          shape.moveTo(-halfW, 0);
          shape.lineTo(0, roofH);
          shape.lineTo(halfW, 0);
          shape.closePath();

          const extrudeGeo = new THREE.ExtrudeGeometry(shape, {
            depth: topD + overhang * 2,
            bevelEnabled: false,
          });
          extrudeGeo.translate(0, 0, -(topD + overhang * 2) / 2);

          const roofMesh = new THREE.Mesh(extrudeGeo, roofMat);
          roofMesh.position.set(topCx, roofBaseY, topCz);
          roofMesh.castShadow = true;
          roofMesh.receiveShadow = true;
          roofMesh.userData.paintZone = 'roof';
          roofMesh.userData.interiorObject = 'roof';
          houseGroup.add(roofMesh);

          addBox(houseGroup, topW + overhang * 2, 0.18, 0.25, topCx, roofBaseY + 0.06, topFrontZ + overhang, trimMat, 'trim');
        }

        // ================= ROOFTOP SOLAR PANEL ARRAY (HỆ THỐNG PIN NĂNG LƯỢNG MẶT TRỜI) =================
        if (config.hasSolarPanels) {
          const solarCanvas = document.createElement('canvas');
          solarCanvas.width = 256;
          solarCanvas.height = 256;
          const sctx = solarCanvas.getContext('2d');
          if (sctx) {
            sctx.fillStyle = '#0F2547';
            sctx.fillRect(0, 0, 256, 256);
            // Monocrystalline cell grid lines
            sctx.strokeStyle = 'rgba(186, 230, 253, 0.45)';
            sctx.lineWidth = 2;
            for (let gx = 0; gx <= 256; gx += 32) {
              sctx.beginPath();
              sctx.moveTo(gx, 0);
              sctx.lineTo(gx, 256);
              sctx.stroke();
            }
            for (let gy = 0; gy <= 256; gy += 64) {
              sctx.beginPath();
              sctx.moveTo(0, gy);
              sctx.lineTo(256, gy);
              sctx.stroke();
            }
            // Subtle glossy sheen
            const grad = sctx.createLinearGradient(0, 0, 256, 256);
            grad.addColorStop(0, 'rgba(255,255,255,0.16)');
            grad.addColorStop(0.5, 'rgba(56,189,248,0.06)');
            grad.addColorStop(1, 'rgba(255,255,255,0.12)');
            sctx.fillStyle = grad;
            sctx.fillRect(0, 0, 256, 256);
          }
          const solarTex = new THREE.CanvasTexture(solarCanvas);
          solarTex.needsUpdate = true;
          const solarCellMat = new THREE.MeshStandardMaterial({
            map: solarTex,
            roughness: 0.18,
            metalness: 0.55,
          });
          const solarFrameMat = new THREE.MeshStandardMaterial({
            color: '#CBD5E1',
            roughness: 0.3,
            metalness: 0.85,
          });

          const addSolarPanel = (
            px: number,
            py: number,
            pz: number,
            pw: number,
            pd: number,
            rotX: number,
            rotZ = 0,
            withLegs = false
          ) => {
            const pGroup = new THREE.Group();
            pGroup.position.set(px, py, pz);
            pGroup.rotation.set(rotX, 0, rotZ);

            // Silver aluminum frame + monocrystalline cell surface
            const frame = new THREE.Mesh(new THREE.BoxGeometry(pw, 0.055, pd), solarFrameMat);
            frame.castShadow = true;
            frame.receiveShadow = true;
            frame.userData.interiorObject = 'roof';
            pGroup.add(frame);

            const cells = new THREE.Mesh(new THREE.BoxGeometry(pw - 0.08, 0.062, pd - 0.08), solarCellMat);
            cells.castShadow = true;
            cells.userData.interiorObject = 'roof';
            pGroup.add(cells);

            houseGroup.add(pGroup);

            if (withLegs) {
              // Slim aluminum support struts for flat roof mounting
              [-pw * 0.36, pw * 0.36].forEach((lx) => {
                const backLeg = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.44, 0.05), solarFrameMat);
                backLeg.position.set(px + lx, py - 0.14, pz - pd * 0.34);
                houseGroup.add(backLeg);
                const frontLeg = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, 0.05), solarFrameMat);
                frontLeg.position.set(px + lx, py - 0.24, pz + pd * 0.34);
                houseGroup.add(frontLeg);
              });
            }
          };

          if (config.roofType === 'flat') {
            const cols = Math.max(2, Math.min(4, Math.floor((topW - 1.0) / 1.45)));
            const rows = Math.max(2, Math.min(3, Math.floor((topD - 2.0) / 2.2)));
            const panelW = Math.min(1.55, (topW - 1.2 - (cols - 1) * 0.16) / cols);
            const panelD = 1.25;
            const totalW = cols * panelW + (cols - 1) * 0.16;
            const totalD = rows * 1.95;
            for (let r = 0; r < rows; r++) {
              for (let c = 0; c < cols; c++) {
                const px = topCx - totalW / 2 + panelW / 2 + c * (panelW + 0.16);
                const pz = topCz - totalD / 2 + 0.9 + r * 1.95;
                addSolarPanel(px, roofBaseY + 0.42, pz, panelW, panelD, 0.28, 0, true);
              }
            }
          } else if (config.roofType === 'tum-terrace') {
            if (tumSolarAnchor) {
              // Floors >= 2: mount FLUSH directly on the real Tum roof slab / pitched Tum slope!
              const a = tumSolarAnchor;
              const cols = Math.max(2, Math.min(3, Math.floor((a.w - 0.35) / 1.15)));
              const panelW = Math.min(1.45, Math.max(0.75, (a.w - 0.45 - (cols - 1) * 0.12) / cols));
              const panelD = Math.min(1.35, Math.max(0.85, a.d * (a.isPitched ? 0.72 : 0.62)));
              const totalW = cols * panelW + (cols - 1) * 0.12;
              const panelY = a.isPitched ? a.topY : a.topY + 0.34;
              for (let c = 0; c < cols; c++) {
                const px = a.cx - totalW / 2 + panelW / 2 + c * (panelW + 0.12);
                addSolarPanel(px, panelY, a.cz, panelW, panelD, a.slopeAngle, 0, !a.isPitched);
              }
            } else if (config.floors < 2) {
              // 1-story house with Tum penthouse box (top of Tum slab = roofBaseY + 2.75 + 0.22)
              const tumW = topW * 0.78;
              const tumD = topD * 0.42;
              const tumCz = topCz - topD * 0.04;
              const cols = Math.max(2, Math.min(3, Math.floor((tumW - 0.4) / 1.15)));
              const panelW = Math.min(1.45, (tumW - 0.5 - (cols - 1) * 0.12) / cols);
              const panelD = Math.min(1.35, tumD * 0.66);
              const totalW = cols * panelW + (cols - 1) * 0.12;
              for (let c = 0; c < cols; c++) {
                const px = topCx - totalW / 2 + panelW / 2 + c * (panelW + 0.12);
                addSolarPanel(px, roofBaseY + 2.75 + 0.22 + 0.34, tumCz, panelW, panelD, 0.22, 0, true);
              }
            } else {
              // 100% open rooftop (no Tum slab): mount cleanly on the rear terrace floor slab
              const deckY = 0.4 + (config.floors - 1) * fH + 0.12;
              const cols = Math.max(2, Math.min(3, Math.floor((topW - 1.2) / 1.35)));
              const panelW = Math.min(1.35, (topW - 1.4 - (cols - 1) * 0.14) / cols);
              const totalW = cols * panelW + (cols - 1) * 0.14;
              for (let c = 0; c < cols; c++) {
                const px = topCx - totalW / 2 + panelW / 2 + c * (panelW + 0.14);
                addSolarPanel(px, deckY + 0.34, topBackZ + 1.45, panelW, 1.15, 0.22, 0, true);
              }
            }
          } else if (config.roofType === 'half-terrace') {
            const frontRoofD = topD * 0.56;
            const frontRoofCz = topFrontZ - frontRoofD / 2;
            const roofH = Math.min(2.2, Math.max(1.4, topW * 0.25));
            const slopeAngle = Math.atan2(roofH, (frontRoofD + 0.65) / 2);
            const cols = Math.max(2, Math.min(3, Math.floor((topW - 1.0) / 1.35)));
            const panelW = Math.min(1.35, (topW - 1.2) / cols);
            const totalW = cols * panelW + (cols - 1) * 0.12;
            for (let c = 0; c < cols; c++) {
              const px = topCx - totalW / 2 + panelW / 2 + c * (panelW + 0.12);
              addSolarPanel(px, roofBaseY + roofH * 0.55 + 0.08, frontRoofCz + frontRoofD * 0.26, panelW, 1.15, slopeAngle, 0, false);
            }
          } else if (config.roofType === 'japanese') {
            const roofH = Math.min(2.6, Math.max(1.7, topW * 0.3));
            const slopeAngle = Math.atan2(roofH, (topD + 1.7) / 2);
            const cols = Math.max(2, Math.min(4, Math.floor((topW - 1.2) / 1.35)));
            const panelW = Math.min(1.35, (topW - 1.4) / cols);
            const totalW = cols * panelW + (cols - 1) * 0.14;
            for (let c = 0; c < cols; c++) {
              const px = topCx - totalW / 2 + panelW / 2 + c * (panelW + 0.14);
              addSolarPanel(px, roofBaseY + roofH * 0.52 + 0.08, topCz + topD * 0.25, panelW, 1.35, slopeAngle, 0, false);
            }
          } else {
            // Thai A-frame gable roof: mount flush along the right pitched slope
            const roofH = Math.min(3.4, Math.max(2.2, topW * 0.45));
            const halfW = topW / 2 + 0.65;
            const slopeAngle = Math.atan2(roofH, halfW);
            const rows = Math.max(2, Math.min(4, Math.floor((topD - 1.5) / 1.75)));
            const panelD = 1.45;
            const panelW = Math.min(1.55, Math.hypot(halfW, roofH) * 0.42);
            const totalD = rows * panelD + (rows - 1) * 0.18;
            for (let r = 0; r < rows; r++) {
              const pz = topCz - totalD / 2 + panelD / 2 + r * (panelD + 0.18);
              addSolarPanel(topCx + halfW * 0.48, roofBaseY + roofH * 0.52 + 0.1, pz, panelW, panelD, 0, -slopeAngle, false);
            }
          }
        }
      }

      // ================= L-SHAPED PROTRUDING FRONT-LEFT WING (NHÀ CHỮ L CÓ SÂN GÓC) =================
      if (config.houseShape === 'l-shape') {
        const lWingW = Math.min(houseW * 0.45, 4.4);
        const lWingD = Math.min(Math.max(1.8, setback - 0.85), 3.3);
        const lWingCx = -houseW / 2 + lWingW / 2;
        const lWingCz = frontZ + lWingD / 2;

        // Granite foundation plinth under L-wing
        addBox(houseGroup, lWingW + 0.16, 0.38, lWingD + 0.16, lWingCx, 0.21, lWingCz, graniteMat);

        for (let f = 0; f < visibleFloors; f++) {
          const yBase = 0.4 + f * fH;
          const isCutTop = cameraViewMode === 'cutaway' && f === visibleFloors - 1;
          const wH = isCutTop ? fH * 0.72 : fH;
          const wMid = yBase + wH / 2;
          // L-wing interior floor slab
          addBox(houseGroup, lWingW - 0.16, 0.14, lWingD - 0.1, lWingCx, yBase + 0.05, lWingCz, tileFloorMat);
          // 3 exterior walls of the protruding L-wing (Left, Right inner courtyard face, Front face)
          addBox(houseGroup, wallT, wH, lWingD, -houseW / 2 + wallT / 2, wMid, lWingCz, mainWallMat, 'mainWall');
          addBox(houseGroup, wallT, wH, lWingD, -houseW / 2 + lWingW - wallT / 2, wMid, lWingCz, mainWallMat, 'mainWall');
          addBox(houseGroup, lWingW, wH, wallT, lWingCx, wMid, frontZ + lWingD - wallT / 2, mainWallMat, 'mainWall');
          if (!isCutTop) {
            // Trim band + large architectural front glass window on the L-wing
            addBox(houseGroup, lWingW + 0.18, 0.2, lWingD + 0.18, lWingCx, yBase + fH - 0.04, lWingCz, trimMat, 'trim');
            addBox(houseGroup, lWingW * 0.64, Math.min(1.85, fH - 1.1), 0.12, lWingCx, yBase + fH * 0.52, frontZ + lWingD, windowGlassMat, undefined, 'window');
            addBox(houseGroup, lWingW * 0.68, 0.08, 0.16, lWingCx, yBase + fH * 0.52 + Math.min(1.85, fH - 1.1) / 2, frontZ + lWingD, windowFrameMat, undefined, 'window');
            addBox(houseGroup, lWingW * 0.68, 0.08, 0.16, lWingCx, yBase + fH * 0.52 - Math.min(1.85, fH - 1.1) / 2, frontZ + lWingD, windowFrameMat, undefined, 'window');
          }
        }

        // Matching Roof on top of the L-wing
        if (cameraViewMode !== 'cutaway') {
          const rY = 0.4 + totalH;
          if (config.roofType === 'flat') {
            addBox(houseGroup, lWingW + 0.24, 0.72, lWingD + 0.24, lWingCx, rY + 0.36, lWingCz, roofMat, 'roof');
          } else {
            const wRoofH = config.roofType === 'thai' ? 1.85 : 1.35;
            const cGeo = new THREE.ConeGeometry(Math.max(lWingW, lWingD) * 0.78, wRoofH, 4);
            cGeo.rotateY(Math.PI / 4);
            const sx = (lWingW + 1.0) / (Math.max(lWingW, lWingD) * 0.78 * Math.SQRT2);
            const sz = (lWingD + 1.0) / (Math.max(lWingW, lWingD) * 0.78 * Math.SQRT2);
            cGeo.scale(sx, 1, sz);
            const wRoof = new THREE.Mesh(cGeo, roofMat);
            wRoof.position.set(lWingCx, rY + wRoofH / 2, lWingCz);
            wRoof.castShadow = true;
            wRoof.userData.paintZone = 'roof';
            wRoof.userData.interiorObject = 'roof';
            houseGroup.add(wRoof);
          }
        }
      }

      // ================= GARAGE / CARPORT SHELTER =================
      // Park car cleanly on the side OPPOSITE the main entrance door so it NEVER blocks the doorway!
      const f1MainDoor = buildingLayouts[0]?.doors?.find((d) => d.kind === 'main');
      const mainDoorX = f1MainDoor ? f1MainDoor.x : 0;
      const carSideSign = mainDoorX <= 0.1 ? 1 : -1;
      const carZoneX =
        houseW >= 6.5
          ? carSideSign * Math.max(1.6, houseW / 2 - 1.55)
          : carSideSign * Math.max(0.85, houseW / 2 - 1.15);
      const carZoneZ = frontZ + Math.min(setback * 0.52, 2.35);

      if (config.hasGarage && setback >= 1.8) {
        const carportW = Math.min(houseW * 0.55, 3.3);
        const carportD = Math.min(setback - 0.35, 4.4);
        const carportH = 2.75;
        const cpZ = frontZ + carportD / 2 + 0.08;

        // 2 Front steel pillars
        addBox(houseGroup, 0.16, carportH, 0.16, carZoneX - carportW / 2 + 0.1, carportH / 2, frontZ + carportD, frameMat);
        addBox(houseGroup, 0.16, carportH, 0.16, carZoneX + carportW / 2 - 0.1, carportH / 2, frontZ + carportD, frameMat);
        // Perimeter roof frame
        addBox(houseGroup, carportW, 0.14, 0.16, carZoneX, carportH, frontZ + carportD, frameMat);
        addBox(houseGroup, 0.14, 0.14, carportD, carZoneX - carportW / 2 + 0.1, carportH, cpZ, frameMat);
        addBox(houseGroup, 0.14, 0.14, carportD, carZoneX + carportW / 2 - 0.1, carportH, cpZ, frameMat);
        // Translucent modern glass canopy
        const canopyMat = new THREE.MeshStandardMaterial({
          color: '#A9CBE0',
          transparent: true,
          opacity: 0.48,
          roughness: 0.15,
          metalness: 0.3,
        });
        addBox(houseGroup, carportW - 0.2, 0.06, carportD - 0.1, carZoneX, carportH + 0.05, cpZ, canopyMat);
      }

      // ================= 3D CAR (SUV) =================
      if (config.hasCar && setback >= 2.2) {
        const carGroup = new THREE.Group();
        const bodyMat = new THREE.MeshStandardMaterial({ color: '#F1F3F5', roughness: 0.22, metalness: 0.55 });
        const cabinGlassMat = new THREE.MeshStandardMaterial({ color: '#1F2933', roughness: 0.1, metalness: 0.7 });
        const tireMat = new THREE.MeshStandardMaterial({ color: '#1C1E21', roughness: 0.85 });
        const rimMat = new THREE.MeshStandardMaterial({ color: '#D1D5DB', roughness: 0.25, metalness: 0.8 });
        const headlightMat = new THREE.MeshStandardMaterial({
          color: '#FFF9DB',
          emissive: '#FFE066',
          emissiveIntensity: config.lighting === 'night' ? 1.8 : 0.35,
        });
        const taillightMat = new THREE.MeshStandardMaterial({
          color: '#DC2626',
          emissive: '#EF4444',
          emissiveIntensity: config.lighting === 'night' ? 1.2 : 0.25,
        });

        // Lower chassis
        addBox(carGroup, 1.78, 0.58, 3.9, 0, 0.56, 0, bodyMat);
        // Upper cabin
        addBox(carGroup, 1.54, 0.52, 2.15, 0, 1.06, -0.18, bodyMat);
        // Windshield & side windows
        addBox(carGroup, 1.58, 0.4, 1.95, 0, 1.04, -0.18, cabinGlassMat);
        // Front grille
        addBox(carGroup, 1.15, 0.24, 0.08, 0, 0.52, 1.95, frameMat);
        // Headlights & taillights
        addBox(carGroup, 0.34, 0.14, 0.08, -0.62, 0.64, 1.94, headlightMat);
        addBox(carGroup, 0.34, 0.14, 0.08, 0.62, 0.64, 1.94, headlightMat);
        addBox(carGroup, 0.36, 0.14, 0.08, -0.62, 0.66, -1.94, taillightMat);
        addBox(carGroup, 0.36, 0.14, 0.08, 0.62, 0.66, -1.94, taillightMat);

        // 4 Wheels
        const wheelPositions: Array<[number, number]> = [
          [-0.86, 1.22],
          [0.86, 1.22],
          [-0.86, -1.22],
          [0.86, -1.22],
        ];
        wheelPositions.forEach(([wx, wz]) => {
          const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.24, 18), tireMat);
          wheel.rotation.z = Math.PI / 2;
          wheel.position.set(wx, 0.34, wz);
          wheel.castShadow = true;
          carGroup.add(wheel);

          const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.26, 12), rimMat);
          rim.rotation.z = Math.PI / 2;
          rim.position.set(wx, 0.34, wz);
          carGroup.add(rim);
        });

        // Scale car slightly if setback is tight
        const fitScale = setback < 4.2 ? 0.78 : 0.92;
        carGroup.scale.setScalar(fitScale);
        carGroup.position.set(carZoneX, 0.14, Math.min(carZoneZ, D / 2 - 2.1 * fitScale));
        houseGroup.add(carGroup);
      }

      // ================= MINI POOL =================
      if (config.hasPool && setback >= 1.8) {
        const poolW = Math.min(2.4, houseW * 0.36);
        const poolD = Math.min(setback - 0.8, 3.2);
        const poolX =
          config.hasCar || config.hasGarage
            ? -carSideSign * Math.max(1.4, houseW / 2 - poolW / 2 - 0.45)
            : 0;
        const poolZ = frontZ + setback * 0.5;
        addBox(envGroup, poolW + 0.35, 0.22, poolD + 0.35, poolX, 0.14, poolZ, concreteMat);
        addBox(
          envGroup,
          poolW,
          0.24,
          poolD,
          poolX,
          0.16,
          poolZ,
          new THREE.MeshStandardMaterial({
            color: '#2BB3C0',
            roughness: 0.12,
            metalness: 0.25,
            transparent: true,
            opacity: 0.85,
          })
        );
      }

      // ================= ARCHITECTURAL FRONT GATE & SLIM PICKET FENCE (STRICTLY ON USER'S REAL FRONT BOUNDARY!) =================
      if (config.hasGate && setback >= 0.8) {
        // Compute exact front road boundary segment from landPolygon (so gate NEVER floats onto neighbor's lot on slanted plots!)
        let gateMidX = 0;
        let gateMidZ = D / 2 - 0.12;
        let gateSpan = houseW;
        let gateAngleY = 0;
        if (config.landPolygon && config.landPolygon.length >= 3) {
          const poly = config.landPolygon;
          const maxLandZ = Math.max(...poly.map((p) => p.z));
          // Pick the longest boundary edge near the front road (both endpoints within 0.85m of maxLandZ, or highest-avg-Z edge!)
          let bestA = poly[0];
          let bestB = poly[1];
          let bestScore = -Infinity;
          for (let i = 0; i < poly.length; i++) {
            const a = poly[i];
            const b = poly[(i + 1) % poly.length];
            const len = Math.hypot(b.x - a.x, b.z - a.z);
            if (len < 1.2) continue;
            const avgZ = (a.z + b.z) / 2;
            const bothFront = maxLandZ - a.z <= 0.6 && maxLandZ - b.z <= 0.6;
            const score = avgZ * 10 + (bothFront ? 100 : 0) + Math.min(len, 10) * 0.5;
            if (score > bestScore) {
              bestScore = score;
              bestA = a;
              bestB = b;
            }
          }
          // Order left-to-right (smaller X first) so gate always faces outward toward road (+Z)
          const leftPt = bestA.x <= bestB.x ? bestA : bestB;
          const rightPt = bestA.x <= bestB.x ? bestB : bestA;
          gateMidX = (leftPt.x + rightPt.x) / 2;
          gateMidZ = (leftPt.z + rightPt.z) / 2 - 0.1;
          gateSpan = Math.max(2.0, Math.hypot(rightPt.x - leftPt.x, rightPt.z - leftPt.z));
          gateAngleY = -Math.atan2(rightPt.z - leftPt.z, rightPt.x - leftPt.x);
        }

        const gateGroup = new THREE.Group();
        gateGroup.position.set(gateMidX, 0, gateMidZ);
        gateGroup.rotation.y = gateAngleY;
        houseGroup.add(gateGroup);

        const fenceWallMat = mainWallMat;
        const picketMat = new THREE.MeshStandardMaterial({ color: '#383431', roughness: 0.5, metalness: 0.5 });
        const pillarH = 2.15;
        const pillarW = gateSpan < 3.6 ? 0.24 : 0.3;
        const leftPillarX = -gateSpan / 2 + pillarW / 2 + 0.04;
        const rightPillarX = gateSpan / 2 - pillarW / 2 - 0.04;
        const innerSpan = Math.max(1.2, rightPillarX - leftPillarX - pillarW);

        if (gateSpan < 3.5) {
          // Compact narrow frontage (< 3.5m): Clean 2-pillar wide double gate fitting 100% inside frontage!
          [leftPillarX, rightPillarX].forEach((px) => {
            addBox(gateGroup, pillarW, pillarH, pillarW, px, pillarH / 2, 0, fenceWallMat, 'accentWall');
            addBox(gateGroup, pillarW + 0.06, 0.07, pillarW + 0.06, px, pillarH + 0.035, 0, trimMat, 'trim');
          });
          const gW = Math.max(1.0, innerSpan - 0.08);
          addBox(gateGroup, gW, 1.82, 0.06, 0, 0.96, 0, gateMat, 'gate');
          for (let sl = 0; sl < 7; sl++) {
            addBox(gateGroup, gW - 0.1, 0.03, 0.08, 0, 0.35 + sl * 0.23, 0, picketMat, 'gate');
          }
        } else {
          const pedGateW = Math.min(1.05, Math.max(0.75, innerSpan * 0.24));
          const midPillarX = leftPillarX + pillarW / 2 + pedGateW + pillarW / 2 + 0.04;
          const availCarSpan = Math.max(1.1, rightPillarX - midPillarX - pillarW - 0.08);
          const carGateW = Math.min(availCarSpan, 2.95);

          // Left, center-divider & right architectural pillars
          [leftPillarX, midPillarX, rightPillarX].forEach((px) => {
            addBox(gateGroup, pillarW, pillarH, pillarW, px, pillarH / 2, 0, fenceWallMat, 'accentWall');
            addBox(gateGroup, pillarW + 0.06, 0.07, pillarW + 0.06, px, pillarH + 0.035, 0, trimMat, 'trim');
          });

          // 1. Pedestrian Gate on the left with slim vertical metal pickets
          const pedCx = (leftPillarX + midPillarX) / 2;
          addBox(gateGroup, pedGateW, 0.04, 0.04, pedCx, 1.9, 0, picketMat, 'gate');
          addBox(gateGroup, pedGateW, 0.04, 0.04, pedCx, 0.18, 0, picketMat, 'gate');
          const pedBars = 6;
          for (let b = 0; b <= pedBars; b++) {
            const bx = pedCx - pedGateW / 2 + 0.04 + ((pedGateW - 0.08) * b) / pedBars;
            addBox(gateGroup, 0.024, 1.72, 0.024, bx, 1.04, 0, picketMat, 'gate');
          }

          // 2. Slim Slatted Car Gate (center-right) — slides partially open if car is parked
          const carGateStartX = midPillarX + pillarW / 2 + 0.04;
          const carGateCx = carGateStartX + carGateW / 2;
          const carShiftX = config.hasCar ? Math.min(carGateW * 0.42, availCarSpan - carGateW + 0.25) : 0;
          const carZ = config.hasCar ? -0.16 : 0;
          addBox(gateGroup, carGateW, 1.82, 0.06, carGateCx + carShiftX, 0.96, carZ, gateMat, 'gate');
          for (let sl = 0; sl < 7; sl++) {
            addBox(gateGroup, carGateW - 0.12, 0.03, 0.08, carGateCx + carShiftX, 0.35 + sl * 0.23, carZ, picketMat, 'gate');
          }

          // 3. Remaining right-side low perimeter curb + slim vertical pickets
          const remStart = carGateStartX + carGateW + 0.06;
          const remW = rightPillarX - pillarW / 2 - 0.04 - remStart;
          if (remW > 0.28) {
            const remCx = remStart + remW / 2;
            addBox(gateGroup, remW, 0.62, 0.2, remCx, 0.33, 0, fenceWallMat, 'mainWall');
            addBox(gateGroup, remW, 0.035, 0.035, remCx, 1.82, 0, picketMat);
            const pCount = Math.max(3, Math.round(remW / 0.16));
            for (let i = 0; i <= pCount; i++) {
              const px = remStart + 0.05 + ((remW - 0.1) * i) / pCount;
              addBox(gateGroup, 0.022, 1.2, 0.022, px, 1.22, 0, picketMat);
            }
          }
        }
      }

      // ================= TREES / GARDEN (Selectable, Draggable, Resizable, Removable & STRICTLY clamped inside lot polygon!) =================
      const hiddenYardSet = new Set(interiorCfg.hiddenObjects || []);
      if (config.hasGarden && !hiddenYardSet.has('gardenTree')) {
        const trunkMat = new THREE.MeshStandardMaterial({ color: '#6E4F3A', roughness: 0.9 });
        const foliageMat = new THREE.MeshStandardMaterial({ color: '#4F8248', roughness: 0.85 });
        const gScale = Math.max(0.5, Math.min(1.4, interiorCfg.gardenTreeScale ?? 1.0));
        const gOff = interiorCfg.objectOffsets?.gardenTree || { dx: 0, dz: 0, rotY: 0 };

        // Helper: exact horizontal span [minX, maxX] inside custom landPolygon at given Z (prevents yard trees from floating on neighbor's lot!)
        const getLandSpanAtZ = (zVal: number): [number, number] => {
          if (!config.landPolygon || config.landPolygon.length < 3) return [-W / 2, W / 2];
          const xs: number[] = [];
          const poly = config.landPolygon;
          for (let i = 0; i < poly.length; i++) {
            const a = poly[i];
            const b = poly[(i + 1) % poly.length];
            if ((a.z <= zVal && b.z > zVal) || (b.z <= zVal && a.z > zVal)) {
              const t = (zVal - a.z) / (b.z - a.z);
              xs.push(a.x + t * (b.x - a.x));
            }
          }
          if (xs.length < 2) return [entranceCx - entranceW / 2, entranceCx + entranceW / 2];
          xs.sort((u, v) => u - v);
          return [xs[0], xs[xs.length - 1]];
        };

        // Base canopy radius strictly inside fence (fenceZ = D/2 - 0.15) & clear of parked car/garage!
        const fenceInnerZ = D / 2 - 0.22;
        const availYardD = Math.max(0.6, fenceInnerZ - entranceFrontZ - 0.25);
        const hasParkedCar = Boolean(config.hasCar || config.hasGarage);
        const maxFrontR = Math.max(0.24, Math.min(hasParkedCar ? 0.42 : 0.56, availYardD * 0.28));
        const crownR = maxFrontR * gScale;
        const treeGroup = new THREE.Group();
        const clampedDx = Math.max(-W / 2 + crownR + 0.35, Math.min(W / 2 - crownR - 0.35, gOff.dx));
        const clampedDz = Math.max(-availYardD * 0.25, Math.min(availYardD * 0.25, gOff.dz));
        treeGroup.position.set(clampedDx, 0, clampedDz);
        treeGroup.rotation.y = gOff.rotY || 0;
        treeGroup.userData.draggableKey = 'gardenTree';
        treeGroup.userData.floorY = 0.05;

        // Compute parked car side so trees NEVER touch car roof!
        const f1MainDoorForTree = buildingLayouts[0]?.doors?.find((d) => d.kind === 'main');
        const mainDoorXForTree = f1MainDoorForTree ? f1MainDoorForTree.x : entranceCx;
        const carSideSignForTree = mainDoorXForTree <= entranceCx + 0.1 ? 1 : -1;

        const addYardTree = (rawTx: number, rawTz: number, localScale = 1) => {
          const r = Math.min(0.62, crownR * localScale);
          const tz = Math.max(entranceFrontZ + r + 0.22, Math.min(fenceInnerZ - r - 0.18, rawTz));
          const [spanMinX, spanMaxX] = getLandSpanAtZ(tz);
          if (spanMaxX - spanMinX < r * 2 + 0.3) return;
          const tx = Math.max(spanMinX + r + 0.22, Math.min(spanMaxX - r - 0.22, rawTx));
          const trunkH = 1.05 * localScale * gScale;
          const trunk = new THREE.Mesh(
            new THREE.CylinderGeometry(0.075 * localScale * gScale, 0.1 * localScale * gScale, trunkH, 8),
            trunkMat
          );
          trunk.position.set(tx, trunkH / 2, tz);
          trunk.castShadow = true;
          trunk.userData.interiorObject = 'gardenTree';
          treeGroup.add(trunk);

          const crown = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 1), foliageMat);
          crown.position.set(tx, trunkH + r * 0.65, tz);
          crown.castShadow = true;
          crown.userData.interiorObject = 'gardenTree';
          treeGroup.add(crown);
        };

        // Place front yard trees strictly inside the front setback & behind fence, on the side clear of any parked car!
        if (setback >= 1.6 && !config.hasPool) {
          const safeFrontZ = Math.min(fenceInnerZ - crownR - 0.22, frontZ + Math.max(crownR + 0.28, availYardD * 0.48));
          if (hasParkedCar) {
            // Only place 1 compact tree on the opposite side of the car so canopy NEVER touches the car roof!
            const freeSideX = -carSideSignForTree * (W / 2 - crownR - 0.26);
            addYardTree(freeSideX, safeFrontZ, 0.88);
          } else {
            addYardTree(-W / 2 + crownR + 0.26, safeFrontZ, 0.92);
            if (W >= 4.8) {
              addYardTree(W / 2 - crownR - 0.26, safeFrontZ, 0.82);
            }
          }
        }
        // Only place a side-yard tree when there is real side setback inside the lot!
        const sideGap = (W - houseW) / 2;
        if (sideGap >= crownR * 2 + 0.32) {
          const r = Math.min(0.58, crownR * 0.85);
          const stx = Math.min(W / 2 - r - 0.18, houseW / 2 + sideGap / 2);
          const stz = Math.max(-D / 2 + r + 0.2, Math.min(frontZ - r - 0.35, frontZ - 1.2));
          const trunkH = 1.05 * gScale;
          const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.07 * gScale, 0.095 * gScale, trunkH, 8), trunkMat);
          trunk.position.set(stx, trunkH / 2, stz);
          trunk.castShadow = true;
          trunk.userData.interiorObject = 'gardenTree';
          treeGroup.add(trunk);
          const crown = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 1), foliageMat);
          crown.position.set(stx, trunkH + r * 0.65, stz);
          crown.castShadow = true;
          crown.userData.interiorObject = 'gardenTree';
          treeGroup.add(crown);
        }
        if (treeGroup.children.length > 0) {
          houseGroup.add(treeGroup);
        }
      }
      // Respect current room-label visibility toggle immediately after scene rebuild
      houseGroup.traverse((obj) => {
        if (obj.userData?.isRoomLabel) {
          obj.visible = showRoomLabelsRef.current;
        }
      });
    }, [config, cameraViewMode, cutawayFloor, activeRoomObj?.floor, buildingLayouts, showCutawayFrontWall, liveCatalogAssets, liveCatalogThumbs, readOnly, previewEmptyShowcase, tourDoorOverrides, tourAllDoorsOpen]);

    // Instant 0ms toggle for 3D room/stair/corridor labels without rebuilding the WebGL scene
    useEffect(() => {
      const grp = houseGroupRef.current;
      if (!grp) return;
      grp.traverse((obj) => {
        if (obj.userData?.isRoomLabel) {
          obj.visible = showRoomLabels;
        }
      });
    }, [showRoomLabels]);

    // Add a catalog item via 1-click OR HTML5 drag-and-drop directly onto the 3D floor!
    const addCatalogItem = (
      kind: CatalogItemKind,
      clientX?: number,
      clientY?: number,
      explicitDbAsset?: PublicCatalogAssetRow
    ) => {
      const staticMeta = CATALOG_ITEMS.find((c) => c.kind === kind);
      const dbMeta =
        explicitDbAsset ||
        liveCatalogAssets.find(
          (a) => a.asset_type === 'furniture' && (a.kind === kind || a.slug === kind || a.slug === `item-${kind}`)
        );
      const meta = staticMeta || (dbMeta
        ? {
            kind: dbMeta.kind as CatalogItemKind,
            category: (['living', 'bedroom', 'bathroom', 'door'].includes(dbMeta.category)
              ? dbMeta.category
              : 'living') as 'living' | 'bedroom' | 'bathroom' | 'door',
            label: dbMeta.name,
            emoji: dbMeta.icon || '📦',
            defaultColor: dbMeta.default_color || '#CBD5E1',
            desc: dbMeta.description || '',
            isDoor: false,
            isWindow: false,
            isCurtain: false,
            isWallMounted: false,
            hasPower: false,
          }
        : null);
      if (!meta) return;

      const accessTier = getAssetAccessTier(dbMeta);
      if (!checkAssetAccess(accessTier, dbMeta?.name || meta.label)) return;
      const isMezTarget =
        Boolean(config.hasMezzanine) &&
        ((cameraViewMode === 'inside' && activeRoomObj?.floor === 1.5) ||
          (cameraViewMode === 'cutaway' && cutawayFloor === 1.5));
      const targetFloor = isMezTarget
        ? 1.5
        : cameraViewMode === 'inside'
        ? activeRoomObj?.floor || 1
        : Math.min(config.floors, Math.max(1, cutawayFloor));
      const fH = config.floorHeight || 3.4;
      const floorY = isMezTarget ? 0.4 + fH * 0.64 + 0.07 : 0.4 + (targetFloor - 1) * fH + 0.1;
      const flBounds = buildingLayouts[isMezTarget ? 0 : Math.max(0, Math.floor(targetFloor) - 1)]?.bounds;

      let posX =
        activeRoomObj?.floor === targetFloor
          ? activeRoomObj.cx
          : flBounds
          ? (flBounds.minX + flBounds.maxX) / 2
          : 0;
      let posZ =
        activeRoomObj?.floor === targetFloor
          ? activeRoomObj.cz
          : flBounds
          ? isMezTarget
            ? flBounds.minZ + 0.18 + flBounds.depth * 0.25
            : (flBounds.minZ + flBounds.maxZ) / 2
          : 0;
      let rotY = 0;

      if (clientX != null && clientY != null && rendererRef.current && cameraRef.current) {
        const rect = rendererRef.current.domElement.getBoundingClientRect();
        const ndc = new THREE.Vector2(
          ((clientX - rect.left) / rect.width) * 2 - 1,
          -((clientY - rect.top) / rect.height) * 2 + 1
        );
        const rc = new THREE.Raycaster();
        rc.setFromCamera(ndc, cameraRef.current);
        const hitPt = new THREE.Vector3();
        if (rc.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -floorY), hitPt)) {
          posX = hitPt.x;
          posZ = hitPt.z;
        }
      } else if (cameraViewMode === 'inside' && cameraRef.current && !meta.isWallMounted) {
        // Spawn directly 2.0m IN FRONT of where the user's camera is looking so it NEVER appears behind their back!
        const camDir = new THREE.Vector3();
        cameraRef.current.getWorldDirection(camDir);
        camDir.y = 0;
        if (camDir.lengthSq() > 0.001) {
          camDir.normalize();
          posX = cameraRef.current.position.x + camDir.x * 2.0;
          posZ = cameraRef.current.position.z + camDir.z * 2.0;
          // Face the object smoothly toward the user!
          rotY = Math.atan2(-camDir.x, -camDir.z);
        }
      } else {
        // Gentle offset in cutaway mode so multiple clicked items don't stack identically
        const existingCount = (config.interior?.placedItems || []).filter((i) => i.floor === targetFloor).length;
        posX += ((existingCount % 3) - 1) * 0.55;
        posZ += (Math.floor(existingCount / 3) % 2) * 0.55;
      }

      if (meta.isWallMounted) {
        // Snap doors & curtains flush onto the exact window/wall the user clicked (or nearest wall of current room / drop spot)!
        let seedX = posX;
        let seedZ = posZ;
        if (clientX == null && lastClickedWallRef.current && lastClickedWallRef.current.floor === targetFloor) {
          seedX = lastClickedWallRef.current.x + (meta.isDoor && selectedObject === 'door' ? 1.55 : 0);
          seedZ = lastClickedWallRef.current.z;
        } else if (clientX == null && activeRoomObj && activeRoomObj.floor === targetFloor) {
          // Default to the front/side wall of the active room rather than floating in the center!
          seedX = meta.isCurtain ? activeRoomObj.cx - activeRoomObj.width / 2 : activeRoomObj.cx;
          seedZ = meta.isCurtain ? activeRoomObj.cz : activeRoomObj.cz + activeRoomObj.depth / 2;
        }
        const snapped = snapDoorToNearestWall(targetFloor, seedX, seedZ, Boolean(meta.isDoor && clientX == null));
        if (meta.isDoor && clientX == null && !snapped.found) {
          setPlacementNotice(
            'Không tìm thấy đoạn tường trống phù hợp trên tầng này — hãy kéo thả cửa trực tiếp lên bức tường muốn đục hoặc thêm 1 bức tường ngăn mới.'
          );
          setTimeout(() => setPlacementNotice(null), 5000);
          return;
        }
        posX = snapped.x;
        posZ = snapped.z;
        rotY = snapped.rotY;
      } else if (flBounds) {
        posX = Math.max(flBounds.minX + 0.65, Math.min(flBounds.maxX - 0.65, posX));
        const maxZClamp = isMezTarget
          ? Math.max(flBounds.minZ + 0.85, flBounds.minZ + 0.18 + flBounds.depth * 0.5)
          : flBounds.maxZ - 0.65;
        posZ = Math.max(flBounds.minZ + 0.55, Math.min(maxZClamp, posZ));
      }

      const hasCustomGlb = Boolean(
        typeof dbMeta?.metadata_json?.model_url === 'string' && dbMeta.metadata_json.model_url.trim()
      );
      const newItem: PlacedCatalogItem = {
        id: `cat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        kind,
        label: dbMeta?.name || meta.label,
        floor: targetFloor,
        x: Math.round(posX * 20) / 20,
        z: Math.round(posZ * 20) / 20,
        rotY,
        // Keep original GLB material colors intact on first drop; user can tint in Inspector anytime
        color: hasCustomGlb ? undefined : meta.defaultColor,
        powerOn: meta.isDoor || kind === 'wall-custom' ? false : true,
        doorMechanism: kind === 'door-double' ? 'sliding' : 'swing',
        scaleW: 1,
        catalogAssetId: dbMeta?.id,
        pricingMaterialId: dbMeta?.pricing_material_id || undefined,
      };
      onUpdateInterior?.({
        placedItems: [...(config.interior?.placedItems || []), newItem],
      });
      setSelectedObject('catalogItem');
      setSelectedCatalogItemId(newItem.id);
      setDragModeActive(true);
    };

    const selectedPlacedItem = useMemo(
      () => (config.interior?.placedItems || []).find((it) => it.id === selectedCatalogItemId) || null,
      [config.interior?.placedItems, selectedCatalogItemId]
    );
    const selectedPlacedMeta = useMemo(() => {
      if (!selectedPlacedItem) return null;
      const staticM = CATALOG_ITEMS.find((c) => c.kind === selectedPlacedItem.kind);
      const dbM = liveCatalogAssets.find(
        (a) =>
          a.kind === selectedPlacedItem.kind ||
          a.slug === selectedPlacedItem.kind ||
          a.slug === `item-${selectedPlacedItem.kind}`
      );
      const glbUrl =
        typeof dbM?.metadata_json?.model_url === 'string' && dbM.metadata_json.model_url.trim()
          ? dbM.metadata_json.model_url.trim()
          : null;
      const hasGlb = Boolean(glbUrl);
      const glbSlots = glbUrl ? glbSlotMap[glbUrl] || _glbSlotInfoCache.get(glbUrl) || null : null;
      const glbTargetWidth =
        typeof dbM?.metadata_json?.target_width_m === 'number' && dbM.metadata_json.target_width_m > 0.1
          ? dbM.metadata_json.target_width_m
          : DEFAULT_GLB_TARGET_WIDTH[selectedPlacedItem.kind] || 1.2;
      const glbMinScale =
        typeof dbM?.metadata_json?.min_scale === 'number' && dbM.metadata_json.min_scale >= 0.2
          ? dbM.metadata_json.min_scale
          : 0.5;
      const glbMaxScale =
        typeof dbM?.metadata_json?.max_scale === 'number' && dbM.metadata_json.max_scale > glbMinScale
          ? dbM.metadata_json.max_scale
          : 2.2;
      const allowResize = dbM?.metadata_json?.allow_resize !== false;
      const allowRecolor = dbM?.metadata_json?.allow_recolor !== false;
      const rawPresets = dbM?.metadata_json?.color_presets;
      const colorPresets = Array.isArray(rawPresets)
        ? rawPresets.filter((s): s is string => typeof s === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(s))
        : typeof rawPresets === 'string'
        ? rawPresets
            .split(',')
            .map((s) => s.trim())
            .filter((s) => /^#[0-9a-fA-F]{3,8}$/.test(s))
        : [];

      if (staticM) {
        return {
          ...staticM,
          label: dbM?.name || staticM.label,
          colorable: hasGlb ? allowRecolor : staticM.colorable,
          hasGlb,
          glbSlots,
          glbTargetWidth,
          glbMinScale,
          glbMaxScale,
          allowResize,
          colorPresets,
        };
      }
      if (!dbM) return null;
      return {
        kind: dbM.kind as CatalogItemKind,
        category: 'living' as const,
        label: dbM.name,
        emoji: dbM.icon || '📦',
        defaultColor: dbM.default_color || '#E5DDD0',
        desc: dbM.description || '',
        colorable: allowRecolor,
        isDoor: false,
        isWindow: false,
        isCurtain: false,
        isTV: false,
        hasPower: false,
        hasGlb,
        glbSlots,
        glbTargetWidth,
        glbMinScale,
        glbMaxScale,
        allowResize,
        colorPresets,
      };
    }, [selectedPlacedItem, liveCatalogAssets, glbSlotMap]);

    const updateSelectedPlacedItem = (patch: Partial<PlacedCatalogItem>) => {
      if (!selectedPlacedItem) return;
      const next = (config.interior?.placedItems || []).map((it) =>
        it.id === selectedPlacedItem.id ? { ...it, ...patch } : it
      );
      onUpdateInterior?.({ placedItems: next });
    };

    return (
      <div
        className={`relative w-full h-full select-none ${className}`}
        onDragOver={(e) => {
          if (!readOnly && cameraViewMode !== 'exterior') {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
          }
        }}
        onDrop={(e) => {
          if (readOnly) return;
          const kind = e.dataTransfer.getData('text/catalog-kind') as CatalogItemKind;
          const assetId = e.dataTransfer.getData('text/catalog-asset-id');
          if (kind && cameraViewMode !== 'exterior') {
            e.preventDefault();
            const explicitAsset = assetId ? liveCatalogAssets.find((a) => a.id === assetId) : undefined;
            addCatalogItem(kind, e.clientX, e.clientY, explicitAsset);
          }
        }}
      >
        <div ref={containerRef} className="w-full h-full cursor-grab active:cursor-grabbing" />
        {activePaintZone && cameraViewMode === 'exterior' && (
          <div className="pointer-events-none absolute top-3 left-3 bg-white/90 backdrop-blur-sm border border-stone-200 px-3 py-1.5 rounded-full text-xs font-medium text-stone-700 shadow-sm">
            Mẹo: Nhấp trực tiếp lên tường, mái hoặc cổng 3D để chọn vùng sơn / đổi loại mái
          </div>
        )}
        {!readOnly && cameraViewMode === 'exterior' && onUpdateRoofConfig && (
          <button
            type="button"
            onClick={() => setSelectedObject((prev) => (prev === 'roof' ? null : 'roof'))}
            className={`absolute top-3 right-3 z-20 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold shadow-md border transition-colors cursor-pointer ${
              selectedObject === 'roof'
                ? 'bg-amber-500 text-stone-950 border-amber-600'
                : 'bg-stone-900/90 hover:bg-stone-800 text-amber-300 border-amber-400/40'
            }`}
          >
            🏠 Đổi loại Mái &amp; Tum
          </button>
        )}
        {cameraViewMode === 'inside' && activeRoomObj && (
          <>
            <div className={`absolute top-2 left-2 sm:top-3 sm:left-3 ${readOnly ? 'right-2 sm:right-3' : 'right-28 sm:right-48'} z-20 flex flex-wrap items-start gap-1.5 sm:gap-2 pointer-events-none`}>
              {showInsideRoomBanner ? (
                <div className="pointer-events-auto flex items-start gap-2 bg-stone-900/85 backdrop-blur-sm text-white px-2.5 py-1.5 sm:px-3.5 sm:py-2 rounded-xl text-[11px] sm:text-xs shadow-md border border-amber-400/40 max-w-full">
                  <div className="min-w-0">
                    <div className="font-bold text-amber-300 truncate">
                      {activeRoomObj.floor === 1.5 ? 'Tầng lửng' : `T${activeRoomObj.floor}`} • {activeRoomObj.label} ({activeRoomObj.areaM2}m²)
                    </div>
                    <div className="hidden sm:block text-[10px] text-stone-300 mt-0.5">
                      {readOnly
                        ? 'Chế độ tham quan 3D • Nhấp vào đồ vật để xem thông số • Nhấp lên sàn để bước tới'
                        : 'Nhấp vào TV / Sofa / Giường / Tường để đổi màu & bật tắt • Nhấp lên sàn để bước tới'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowInsideRoomBanner(false)}
                    title="Ẩn thông tin phòng cho thoáng"
                    className="p-0.5 -mr-0.5 rounded-md text-stone-300 hover:text-white hover:bg-white/15 cursor-pointer shrink-0"
                  >
                    ✕
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowInsideRoomBanner(true)}
                  title="Hiện lại thông tin phòng"
                  className="pointer-events-auto px-2 py-1 rounded-xl bg-stone-900/80 hover:bg-stone-900 text-amber-300 text-[10px] font-bold border border-amber-400/35 shadow-sm cursor-pointer"
                >
                  ℹ️ {activeRoomObj.floor === 1.5 ? 'Lửng' : `T${activeRoomObj.floor}`}
                </button>
              )}

              {/* Quick Object Selector Toggle + Collapsible Menu (collapsed by default on mobile so 3D room is 100% clear!) */}
              {!readOnly && (
                <div className="pointer-events-auto flex flex-col items-start gap-1.5 max-w-full">
                  <button
                    type="button"
                    onClick={() => setShowInsideQuickMenu((v) => !v)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[10px] sm:text-[11px] font-bold border shadow-md transition-colors cursor-pointer whitespace-nowrap ${
                      showInsideQuickMenu
                        ? 'bg-amber-500 text-stone-950 border-amber-300'
                        : 'bg-stone-900/85 hover:bg-stone-800 text-stone-100 border-white/20'
                    }`}
                  >
                    <span>{showInsideQuickMenu ? '✕ Ẩn chọn đồ' : '🎛️ Chọn đồ'}</span>
                  </button>

                  {showInsideQuickMenu && (
                    <div className="flex flex-wrap items-center gap-1 bg-stone-900/88 backdrop-blur-md p-1.5 rounded-xl border border-white/15 shadow-lg max-w-[calc(100vw-2rem)] sm:max-w-none">
                      {(
                        [
                          ['door', 'Cửa'],
                          ['window', 'Cửa sổ'],
                          ['staircase', 'Cầu thang'],
                          ['lighting', 'Đèn & Điện'],
                          ['ceiling', 'Trần nhà'],
                          ['floor', 'Nền đá hoa'],
                          ['interiorWall', 'Sơn tường'],
                          ['tv', 'TV'],
                          ['sofa', 'Sofa'],
                          ['bed', 'Giường'],
                          ['wardrobe', 'Tủ quần áo'],
                          ['kitchen', 'Tủ bếp'],
                          ['dining', 'Bàn ăn'],
                          ['altar', 'Tủ thờ'],
                        ] as Array<[InteriorObjectType, string]>
                      ).map(([obj, label]) => (
                        <button
                          key={obj}
                          onClick={() => {
                            setSelectedObject((prev) => (prev === obj ? null : obj));
                            if (typeof window !== 'undefined' && window.innerWidth < 768) {
                              setShowInsideQuickMenu(false);
                            }
                          }}
                          className={`px-2 py-1 rounded-lg text-[10px] font-semibold transition-colors cursor-pointer ${
                            selectedObject === obj
                              ? 'bg-amber-500 text-white'
                              : 'text-stone-200 hover:bg-white/15'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                      {(config.interior?.hiddenObjects?.length ?? 0) > 0 && (
                        <button
                          onClick={() => onUpdateInterior?.({ hiddenObjects: [] })}
                          title="Khôi phục tất cả đồ nội thất đã xóa"
                          className="px-2 py-1 rounded-lg text-[10px] font-semibold bg-emerald-500/80 hover:bg-emerald-500 text-white cursor-pointer"
                        >
                          + Khôi phục ({config.interior.hiddenObjects?.length})
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </>
        )}

        {/* Read-Only Tour Mode Info Card: shows item/material specs cleanly without allowing edits or dragging */}
        {readOnly && selectedObject && config.interior && (
          <div className="absolute bottom-14 left-3 z-30 w-72 max-h-[calc(100%-8.75rem)] overflow-y-auto bg-stone-900/94 backdrop-blur-md text-white rounded-2xl border border-white/15 shadow-xl">
            <div className="flex items-center justify-between border-b border-white/10 px-3.5 py-2.5">
              <span className="text-xs font-bold text-amber-300 truncate pr-2">
                {selectedObject === 'catalogItem' && selectedPlacedMeta
                  ? `${selectedPlacedMeta.emoji} ${selectedPlacedMeta.label}`
                  : selectedObject === 'door'
                  ? '🚪 Cửa đi'
                  : selectedObject === 'window'
                  ? '🪟 Cửa sổ'
                  : selectedObject === 'interiorWall'
                  ? '🧱 Tường nội thất'
                  : selectedObject === 'floor'
                  ? '🪨 Sàn nhà'
                  : selectedObject === 'ceiling'
                  ? '✨ Trần nhà'
                  : selectedObject === 'staircase'
                  ? '🪜 Cầu thang'
                  : selectedObject === 'sofa'
                  ? '🛋️ Bộ Sofa phòng khách'
                  : selectedObject === 'bed'
                  ? '🛏️ Giường ngủ'
                  : selectedObject === 'tv'
                  ? '📺 Smart TV'
                  : selectedObject === 'kitchen'
                  ? '🍳 Hệ tủ bếp'
                  : selectedObject === 'dining'
                  ? '🍽️ Bộ bàn ăn'
                  : selectedObject === 'altar'
                  ? '🏮 Bàn thờ gia tiên'
                  : selectedObject === 'bathroom'
                  ? '🚿 Thiết bị nhà vệ sinh'
                  : selectedObject === 'wardrobe'
                  ? '🚪 Tủ quần áo'
                  : selectedObject === 'plant'
                  ? '🪴 Cây xanh trong nhà'
                  : selectedObject === 'gardenTree'
                  ? '🌳 Cây xanh sân vườn'
                  : selectedObject === 'storageShelf'
                  ? '📦 Kệ gỗ chứa đồ (Kho)'
                  : selectedObject === 'storageCabinet'
                  ? '🗄️ Tủ chứa đồ (Kho)'
                  : 'ℹ️ Thông tin chi tiết'}
              </span>
              <button
                type="button"
                onClick={() => setSelectedObject(null)}
                className="p-1 rounded-lg hover:bg-white/15 text-stone-300 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="p-3.5 space-y-2 text-[11px] text-stone-200">
              {(() => {
                const sc = selectedPlacedItem?.scaleW || 1;
                const fmtDim = (w: number, d: number, h: number) =>
                  `${(w * sc).toFixed(2)}m × ${(d * sc).toFixed(2)}m × ${h.toFixed(2)}m`;
                let dimText: string | null = null;
                let matText: string | null = null;

                if (selectedObject === 'catalogItem' && selectedPlacedItem) {
                  const k = selectedPlacedItem.kind;
                  const baseDims: Record<string, [number, number, number]> = {
                    'door-single': [0.95, 0.18, 2.2],
                    'door-double': [1.85, 0.18, 2.2],
                    'window-custom': [1.45, 0.18, 1.4],
                    'wall-custom': [2.0, 0.12, 2.8],
                    'railing-glass': [2.0, 0.06, 1.1],
                    'railing-iron': [2.0, 0.05, 1.1],
                    'railing-wood': [2.0, 0.06, 1.1],
                    'sofa-set': [2.2, 0.9, 0.85],
                    'bed-double': [1.8, 2.0, 1.05],
                    'bed-bunk': [1.25, 2.0, 1.88],
                    'wardrobe-tall': [1.6, 0.6, 2.2],
                    'dining-set': [1.6, 0.9, 0.76],
                    'bathtub': [1.65, 0.78, 0.58],
                    'tv-wall': [1.5, 0.08, 0.9],
                    'desk-office': [1.3, 0.65, 0.75],
                    'bookshelf': [1.2, 0.36, 2.0],
                    'plant-pot': [0.55, 0.55, 1.2],
                    'washing-machine': [0.62, 0.6, 0.86],
                    'water-tank': [1.35, 0.84, 1.16],
                    'drying-rack': [1.6, 0.56, 1.48],
                    'terrace-table-set': [1.65, 0.9, 0.78],
                    'pool-indoor-lap': [3.0, 2.0, 0.62],
                    'pool-glass-infinity': [3.0, 2.0, 0.62],
                    'pool-jacuzzi-spa': [1.85, 1.85, 0.72],
                    'pool-garden-mini': [2.4, 1.8, 0.62],
                    'wooden-pavilion-unit': [2.8, 2.4, 3.3],
                  };
                  const bd = baseDims[k] || [1.0, 0.6, 0.85];
                  dimText = fmtDim(bd[0], bd[1], bd[2]);
                  matText = selectedPlacedItem.doorMaterial
                    ? selectedPlacedItem.doorMaterial === 'wood-oak'
                      ? 'Gỗ sồi sáng'
                      : selectedPlacedItem.doorMaterial === 'wood-walnut'
                      ? 'Gỗ óc chó trầm'
                      : selectedPlacedItem.doorMaterial === 'steel-black'
                      ? 'Thép đen'
                      : 'Nhôm kính'
                    : k.includes('glass')
                    ? 'Kính cường lực'
                    : k.includes('wood') || k.includes('wardrobe') || k.includes('dining') || k.includes('bookshelf')
                    ? 'Gỗ tự nhiên / công nghiệp'
                    : k.includes('iron')
                    ? 'Sắt sơn tĩnh điện'
                    : null;
                } else if (selectedObject === 'sofa') {
                  dimText = config.interior.sofaStyle === 'l-shape' ? '2.40m × 1.65m × 0.85m' : '2.10m × 0.90m × 0.85m';
                  matText = 'Vải nỉ / Da cao cấp';
                } else if (selectedObject === 'bed') {
                  dimText = config.interior.bedStyle === 'bunk' ? '1.25m × 1.95m × 1.88m' : '1.80m × 2.00m × 1.05m';
                  matText = 'Khung gỗ + Đệm bọc vải';
                } else if (selectedObject === 'tv') {
                  const inch = config.interior.tvSizeInch || 75;
                  const tvW = Number((inch * 0.0221).toFixed(2));
                  const tvH = Number((tvW * 0.56).toFixed(2));
                  dimText = `${tvW}m × 0.08m × ${tvH}m (${inch}")`;
                  matText = 'Màn hình kính + Viền kim loại';
                } else if (selectedObject === 'kitchen') {
                  dimText = '2.80m × 0.62m × 2.20m';
                  matText = 'Tủ gỗ chống ẩm + Mặt đá';
                } else if (selectedObject === 'dining') {
                  dimText = '1.60m × 0.90m × 0.76m';
                  matText = 'Gỗ sồi / Óc chó';
                } else if (selectedObject === 'altar') {
                  dimText = '1.53m × 0.69m × 1.27m';
                  matText = 'Gỗ tự nhiên sơn PU';
                } else if (selectedObject === 'wardrobe') {
                  dimText = '1.60m × 0.60m × 2.20m';
                  matText = 'Gỗ MDF chống ẩm';
                } else if (selectedObject === 'storageShelf') {
                  dimText = '1.60m × 0.48m × 1.95m';
                  matText = 'Kệ gỗ nhiều tầng chịu lực';
                } else if (selectedObject === 'storageCabinet') {
                  dimText = '1.40m × 0.48m × 1.85m';
                  matText = 'Tủ gỗ MDF 2 cánh phòng kho';
                } else if (selectedObject === 'bathroom') {
                  dimText = '0.75m × 0.50m × 0.85m';
                  matText = 'Sứ tráng men + Inox 304';
                } else if (selectedObject === 'door') {
                  dimText = `${(config.interior.doorWidth || 2.6).toFixed(2)}m × 0.18m × ${(config.interior.doorHeight || 2.55).toFixed(2)}m`;
                } else if (selectedObject === 'plant') {
                  const ps = Math.max(0.5, Math.min(1.4, config.interior.plantScale ?? 1.0));
                  dimText = `${(0.56 * ps).toFixed(2)}m × ${(0.56 * ps).toFixed(2)}m × ${(0.95 * ps).toFixed(2)}m`;
                  matText = 'Chậu gốm sứ + Cây xanh nội thất';
                } else if (selectedObject === 'gardenTree') {
                  const gs = Math.max(0.5, Math.min(1.4, config.interior.gardenTreeScale ?? 1.0));
                  dimText = `${(1.1 * gs).toFixed(2)}m × ${(1.1 * gs).toFixed(2)}m × ${(2.05 * gs).toFixed(2)}m`;
                  matText = 'Cây xanh sân vườn (gọn trong lô đất)';
                }

                return (
                  <>
                    {dimText && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-stone-400">Kích thước (R×S×C):</span>
                        <span className="font-mono font-semibold text-white">{dimText}</span>
                      </div>
                    )}
                    {matText && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-stone-400">Vật liệu:</span>
                        <span className="font-semibold text-white">{matText}</span>
                      </div>
                    )}
                  </>
                );
              })()}
              {selectedObject === 'catalogItem' && selectedPlacedItem && selectedPlacedMeta && (
                <>
                  {selectedPlacedMeta.desc && <p className="text-stone-300 leading-relaxed">{selectedPlacedMeta.desc}</p>}
                  <div className="flex flex-wrap gap-2 text-[10px] text-stone-300 pt-1">
                    <span className="px-2 py-0.5 rounded-md bg-white/10">Tầng {selectedPlacedItem.floor}</span>
                    {selectedPlacedItem.scaleW && selectedPlacedItem.scaleW !== 1 && (
                      <span className="px-2 py-0.5 rounded-md bg-white/10">
                        Tỷ lệ {Math.round(selectedPlacedItem.scaleW * 100)}%
                      </span>
                    )}
                    {selectedPlacedItem.color && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/10 font-mono">
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-white/40"
                          style={{ backgroundColor: selectedPlacedItem.color }}
                        />
                        {selectedPlacedItem.color}
                      </span>
                    )}
                  </div>
                  {(selectedPlacedItem.kind === 'door-single' || selectedPlacedItem.kind === 'door-double') && (() => {
                    const isItemDoorOpen =
                      selectedPlacedItem.id in tourDoorOverrides
                        ? tourDoorOverrides[selectedPlacedItem.id]
                        : tourAllDoorsOpen !== null
                        ? tourAllDoorsOpen
                        : Boolean(selectedPlacedItem.powerOn);
                    return (
                      <button
                        type="button"
                        onClick={() =>
                          setTourDoorOverrides((prev) => ({
                            ...prev,
                            [selectedPlacedItem.id]: !isItemDoorOpen,
                          }))
                        }
                        className={`w-full mt-1.5 py-2 rounded-xl text-[11px] font-bold border transition-all cursor-pointer ${
                          isItemDoorOpen
                            ? 'bg-emerald-500 text-white border-emerald-400 hover:bg-emerald-600'
                            : 'bg-amber-500 text-stone-950 border-amber-400 hover:bg-amber-400'
                        }`}
                      >
                        {isItemDoorOpen ? '🔓 CỬA ĐANG MỞ — Bấm để Đóng' : '🚪 CỬA ĐANG ĐÓNG — Bấm để Mở vào phòng'}
                      </button>
                    );
                  })()}
                </>
              )}
              {selectedObject === 'interiorWall' && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-stone-400">Màu sơn:</span>
                    <span className="inline-flex items-center gap-1.5 font-mono">
                      <span
                        className="w-3 h-3 rounded-full border border-white/40"
                        style={{
                          backgroundColor:
                            (selectedWallId && config.interior.wallCustoms?.[selectedWallId]?.color) ||
                            config.interiorWallColor,
                        }}
                      />
                      {(selectedWallId && config.interior.wallCustoms?.[selectedWallId]?.color) || config.interiorWallColor}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-stone-400">Ốp / Giấy dán:</span>
                    <span>
                      {WALLPAPER_OPTIONS.find(
                        (w) =>
                          w.id ===
                          ((selectedWallId && config.interior.wallCustoms?.[selectedWallId]?.wallpaper) ||
                            config.interior.wallpaper ||
                            'none')
                      )?.label || 'Sơn trơn mặc định'}
                    </span>
                  </div>
                </div>
              )}
              {selectedObject === 'floor' && (
                <div className="flex items-center justify-between">
                  <span className="text-stone-400">Vật liệu sàn:</span>
                  <span className="font-semibold text-white">{config.interior.floorTile}</span>
                </div>
              )}
              {selectedObject === 'door' && (() => {
                const dId = selectedDoorId || 'main-door';
                const baseOpen = config.interior.doorCustoms?.[dId]?.open ?? Boolean(config.interior.doorOpen);
                const isTourOpen =
                  dId in tourDoorOverrides
                    ? tourDoorOverrides[dId]
                    : tourAllDoorsOpen !== null
                    ? tourAllDoorsOpen
                    : baseOpen;
                return (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-stone-400">Chất liệu:</span>
                      <span className="font-semibold text-white">
                        {config.interior.doorMaterial === 'wood-oak'
                          ? 'Gỗ sồi sáng'
                          : config.interior.doorMaterial === 'wood-walnut'
                          ? 'Gỗ óc chó trầm'
                          : config.interior.doorMaterial === 'steel-black'
                          ? 'Thép đen hiện đại'
                          : 'Kính nhôm Xingfa'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setTourDoorOverrides((prev) => ({
                          ...prev,
                          [dId]: !isTourOpen,
                        }))
                      }
                      className={`w-full py-2 rounded-xl text-[11px] font-bold border transition-all cursor-pointer ${
                        isTourOpen
                          ? 'bg-emerald-500 text-white border-emerald-400 hover:bg-emerald-600'
                          : 'bg-amber-500 text-stone-950 border-amber-400 hover:bg-amber-400'
                      }`}
                    >
                      {isTourOpen ? '🔓 CỬA ĐANG MỞ — Bấm để Đóng' : '🚪 CỬA ĐANG ĐÓNG — Bấm để Mở vào phòng'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const nextAll = !(tourAllDoorsOpen ?? isTourOpen);
                        setTourAllDoorsOpen(nextAll);
                        setTourDoorOverrides({});
                      }}
                      className="w-full py-1.5 rounded-lg text-[10px] font-semibold bg-white/10 hover:bg-white/20 text-stone-200 transition-colors cursor-pointer"
                    >
                      {tourAllDoorsOpen ? '🔒 Đóng lại tất cả cửa' : '✨ Mở tất cả cửa để đi tham quan'}
                    </button>
                  </div>
                );
              })()}
              {selectedObject === 'window' && (
                <div className="flex items-center justify-between">
                  <span className="text-stone-400">Khung cửa sổ:</span>
                  <span className="inline-flex items-center gap-1.5 font-mono">
                    <span
                      className="w-3 h-3 rounded-full border border-white/40"
                      style={{ backgroundColor: config.interior.windowFrameColor || '#26292E' }}
                    />
                    {config.interior.windowFrameColor || '#26292E'}
                  </span>
                </div>
              )}
              {selectedObject === 'staircase' && (
                <div className="flex items-center justify-between">
                  <span className="text-stone-400">Chất liệu bậc:</span>
                  <span className="font-semibold text-white">{config.stairMaterial || 'concrete'}</span>
                </div>
              )}
              <p className="text-[10px] text-amber-300/90 pt-1.5 border-t border-white/10 leading-snug">
                👁️ Đang ở chế độ <strong>Tham quan</strong> (khóa kéo thả để tránh xê dịch). Bấm <em>&ldquo;Tùy chỉnh mẫu này với AI&rdquo;</em> phía trên để tự chỉnh sửa.
              </p>
            </div>
          </div>
        )}

        {/* Floating Interior / Door Object Inspector Menu (hidden in readOnly tour mode) */}
        {!readOnly && selectedObject && config.interior && (
          <div
            className={`absolute bottom-14 left-3 z-30 w-72 ${
              cameraViewMode === 'inside' ? 'max-h-[calc(100%-11.75rem)]' : 'max-h-[calc(100%-8.75rem)]'
            } flex flex-col bg-stone-900/94 backdrop-blur-md text-white rounded-2xl border border-white/15 shadow-xl overflow-hidden transition-opacity duration-150 ${
              isDragging3D ? 'opacity-0 pointer-events-none' : 'opacity-100'
            }`}
          >
            <div className="shrink-0 flex items-center justify-between border-b border-white/10 px-3.5 py-2.5 bg-stone-900/95">
              <span className="text-xs font-bold text-amber-300 flex items-center gap-1.5 truncate pr-2">
                {selectedObject === 'tv' && <Tv className="w-3.5 h-3.5" />}
                {selectedObject === 'lighting' && <Lightbulb className="w-3.5 h-3.5" />}
                {selectedObject === 'catalogItem' && selectedPlacedItem?.kind === 'ac-unit' && <Wind className="w-3.5 h-3.5" />}
                {selectedObject === 'door'
                  ? 'Tùy chỉnh Cửa (Chính & Phòng)'
                  : selectedObject === 'window'
                  ? 'Tùy chỉnh Cửa sổ'
                  : selectedObject === 'roof'
                  ? 'Tùy chỉnh Kiểu mái & Tầng đặc biệt'
                  : selectedObject === 'staircase'
                  ? 'Tùy chỉnh Cầu thang'
                  : selectedObject === 'lighting'
                  ? 'Hệ thống Điện & Đèn trang trí'
                  : selectedObject === 'ceiling'
                  ? 'Loại trần & Màu sơn trần nhà'
                  : selectedObject === 'catalogItem'
                  ? `${selectedPlacedMeta?.emoji || '📦'} ${selectedPlacedMeta?.label || 'Đồ nội thất đã thả'}`
                  : selectedObject === 'tv'
                  ? 'Smart TV Phòng khách'
                  : selectedObject === 'sofa'
                  ? 'Ghế Sofa'
                  : selectedObject === 'bed'
                  ? 'Giường ngủ'
                  : selectedObject === 'wardrobe'
                  ? 'Tủ quần áo phòng ngủ'
                  : selectedObject === 'kitchen'
                  ? 'Hệ Tủ bếp'
                  : selectedObject === 'dining'
                  ? 'Bộ Bàn ăn & Ghế'
                  : selectedObject === 'altar'
                  ? 'Tủ thờ / Không gian thờ'
                  : selectedObject === 'bathroom'
                  ? 'Bộ thiết bị WC mặc định'
                  : selectedObject === 'floor'
                  ? 'Loại đá hoa / Nền nhà'
                  : selectedObject === 'plant'
                  ? '🪴 Cây xanh trong nhà'
                  : selectedObject === 'gardenTree'
                  ? '🌳 Cây xanh sân vườn'
                  : selectedObject === 'storageShelf'
                  ? '📦 Kệ gỗ chứa đồ (Phòng kho)'
                  : selectedObject === 'storageCabinet'
                  ? '🗄️ Tủ chứa đồ (Phòng kho)'
                  : 'Màu sơn & Giấy dán tường'}
              </span>
              <button
                onClick={() => setSelectedObject(null)}
                title="Đóng bảng tùy chỉnh"
                className="shrink-0 p-1 rounded-lg bg-white/10 hover:bg-red-500 text-stone-200 hover:text-white transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="overflow-y-auto px-3.5 py-2.5 space-y-2.5">

            {/* Roof Style & Tum Type Switcher (click directly on any Roof or Tum in 3D!) */}
            {selectedObject === 'roof' && (
              <div className="space-y-2.5">
                <div>
                  <span className="text-[10px] text-stone-400 block mb-1.5">1 · Chọn loại Mái nhà (từ thư viện Admin — thay thế mái cũ):</span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(() => {
                      const defaultRoofs: Array<{
                        kind: string;
                        roofStyle: RoofType;
                        label: string;
                        tier: 'free' | 'login' | 'paid';
                      }> = [
                        { kind: 'flat', roofStyle: 'flat', label: '🏢 Mái bằng hiện đại', tier: 'free' },
                        { kind: 'japanese', roofStyle: 'japanese', label: '🏯 Mái Nhật', tier: 'free' },
                        { kind: 'thai', roofStyle: 'thai', label: '🏡 Mái Thái', tier: 'free' },
                        { kind: 'half-terrace', roofStyle: 'half-terrace', label: '🌤️ Mái lửng (Sân phơi)', tier: 'free' },
                        { kind: 'tum-terrace', roofStyle: 'tum-terrace', label: '🏠 Tầng tum + Sân thượng mở', tier: 'free' },
                      ];
                      const dbRoofs = liveCatalogAssets.filter((a) => a.asset_type === 'roof' && a.kind);
                      const validRoofStyles = new Set<RoofType>(['flat', 'japanese', 'thai', 'half-terrace', 'tum-terrace']);
                      const roofList =
                        dbRoofs.length > 0
                          ? dbRoofs.map((a) => {
                              const rawStyle = String(a.metadata_json?.roof_style || a.kind) as RoofType;
                              return {
                                kind: a.kind,
                                roofStyle: validRoofStyles.has(rawStyle) ? rawStyle : ('flat' as RoofType),
                                label: `${a.icon || '🏠'} ${a.name}`,
                                tier: getAssetAccessTier(a),
                              };
                            })
                          : defaultRoofs;
                      return roofList.map((rItem) => (
                        <button
                          key={rItem.kind}
                          type="button"
                          onClick={() => {
                            if (!checkAssetAccess(rItem.tier, rItem.label)) return;
                            onUpdateRoofConfig?.({ roofType: rItem.roofStyle });
                          }}
                          className={`py-2 px-2 rounded-lg text-[10px] font-semibold text-left cursor-pointer flex items-center justify-between gap-1 ${
                            rItem.roofStyle === 'tum-terrace' ? 'col-span-2 justify-center' : ''
                          } ${
                            config.roofType === rItem.roofStyle
                              ? 'bg-amber-500 text-white shadow-xs'
                              : 'bg-white/10 text-stone-200 hover:bg-white/20'
                          }`}
                        >
                          <span className="truncate">{rItem.label}</span>
                          {isAssetLocked(rItem.tier) && (
                            <span
                              className={`px-1 py-0.2 rounded text-[8px] font-extrabold shrink-0 ${
                                rItem.tier === 'paid' ? 'bg-amber-400 text-stone-950' : 'bg-sky-500 text-white'
                              }`}
                            >
                              {rItem.tier === 'paid' ? '👑' : '🔒'}
                            </span>
                          )}
                        </button>
                      ));
                    })()}
                  </div>
                </div>

                {/* Tum Style Picker: dynamically loaded from Admin DB (`asset_type === 'tum'`) — NO .GLB, 100% interactive rooms/walls! */}
                <div className="pt-2 border-t border-white/10">
                  <span className="text-[10px] text-amber-300 font-semibold block mb-1.5">
                    2 · Chọn loại Tum (từ thư viện Admin — thêm/xóa phòng &amp; đặt đồ tự do):
                  </span>
                  <div className="grid grid-cols-1 gap-1">
                    {(() => {
                      const defaultTumList: Array<{ kind: string; title: string; desc: string; tier: 'free' | 'login' | 'paid' }> = [
                        { kind: 'rear-open', title: '🏠 Tum sau + Sân trước rộng', desc: 'Tum gọn sau 38%, sân mở 62% trồng cây & phơi đồ', tier: 'free' },
                        { kind: 'open-stairbox', title: '☀️ Sân thượng mở 100% (Không mái che)', desc: 'Chỉ hộp cầu thang gọn, toàn bộ sân thượng thoáng mở', tier: 'free' },
                        { kind: 'pergola-garden', title: '🌿 Tum + Giàn lam Pergola', desc: 'Thêm giàn lam che nắng bán phần trên sân thượng', tier: 'free' },
                        { kind: 'japanese-tum', title: '⛩️ Tum mái Nhật 4 dốc', desc: 'Khối tum lợp mái Nhật sang trọng + sân trước thoáng', tier: 'free' },
                        { kind: 'center-split', title: '↔️ Tum giữa (Sân trước + Sân sau)', desc: 'Sân trà phía trước + sân phơi kín đáo phía sau', tier: 'free' },
                        { kind: 'corner-l', title: '📐 Tum góc chữ L siêu thoáng', desc: 'Khối tum gọn góc phải, sân thượng chữ L cực rộng', tier: 'free' },
                      ];
                      const dbTums = liveCatalogAssets.filter((a) => a.asset_type === 'tum' && a.kind);
                      const mergedTums =
                        dbTums.length > 0
                          ? dbTums.map((a) => ({
                              kind: a.kind,
                              title: `${a.icon || '🏠'} ${a.name}`,
                              desc: a.description || 'Kiểu tầng tum tương tác cấu hình trong Admin',
                              tier: getAssetAccessTier(a),
                            }))
                          : defaultTumList;
                      return mergedTums.map((tItem) => {
                        const isActive =
                          config.roofType === 'tum-terrace' && (config.tumStyle || 'rear-open') === tItem.kind;
                        return (
                          <button
                            key={tItem.kind}
                            type="button"
                            onClick={() => {
                              if (!checkAssetAccess(tItem.tier, tItem.title)) return;
                              onUpdateRoofConfig?.({ roofType: 'tum-terrace', tumStyle: tItem.kind });
                            }}
                            className={`px-2.5 py-1.5 rounded-lg text-left transition-colors cursor-pointer ${
                              isActive
                                ? 'bg-emerald-500 text-white shadow-xs'
                                : 'bg-white/8 text-stone-200 hover:bg-white/18'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1.5">
                              <span className="text-[11px] font-bold leading-tight">{tItem.title}</span>
                              {isAssetLocked(tItem.tier) && (
                                <span
                                  className={`px-1.5 py-0.2 rounded text-[8px] font-extrabold shrink-0 ${
                                    tItem.tier === 'paid' ? 'bg-amber-400 text-stone-950' : 'bg-sky-500 text-white'
                                  }`}
                                >
                                  {tItem.tier === 'paid' ? '👑 PRO' : '🔒 Login'}
                                </span>
                              )}
                            </div>
                            <div className={`text-[9px] mt-0.5 ${isActive ? 'text-emerald-50' : 'text-stone-400'}`}>
                              {tItem.desc}
                            </div>
                          </button>
                        );
                      });
                    })()}
                  </div>
                </div>

                <div className="pt-2 border-t border-white/10 space-y-1.5">
                  <span className="text-[10px] text-stone-400 block">Tiện ích mái & tầng đặc biệt:</span>
                  <div className="grid grid-cols-1 gap-1.5">
                    <button
                      onClick={() => onUpdateRoofConfig?.({ hasSolarPanels: !config.hasSolarPanels })}
                      className={`py-1.5 px-2.5 rounded-lg text-[11px] font-semibold text-left cursor-pointer ${
                        config.hasSolarPanels
                          ? 'bg-sky-500 text-white'
                          : 'bg-white/10 text-stone-200 hover:bg-white/20'
                      }`}
                    >
                      {config.hasSolarPanels ? '☀️ Đã lắp Pin năng lượng mặt trời' : '+ Lắp Tấm pin năng lượng mặt trời'}
                    </button>
                    <button
                      onClick={() => onUpdateRoofConfig?.({ hasRooftopGarden: !config.hasRooftopGarden })}
                      className={`py-1.5 px-2.5 rounded-lg text-[11px] font-semibold text-left cursor-pointer ${
                        config.hasRooftopGarden
                          ? 'bg-emerald-500 text-white'
                          : 'bg-white/10 text-stone-200 hover:bg-white/20'
                      }`}
                    >
                      {config.hasRooftopGarden ? '✓ Đã bật Vườn cây sân thượng' : '+ Thêm Vườn cây sân thượng'}
                    </button>
                    <button
                      onClick={() => onUpdateRoofConfig?.({ hasMezzanine: !config.hasMezzanine })}
                      className={`py-1.5 px-2.5 rounded-lg text-[11px] font-semibold text-left cursor-pointer ${
                        config.hasMezzanine
                          ? 'bg-amber-500 text-white'
                          : 'bg-white/10 text-stone-200 hover:bg-white/20'
                      }`}
                    >
                      {config.hasMezzanine ? '✓ Đã bật Tầng lửng thông tầng' : '+ Thêm Tầng lửng thông tầng'}
                    </button>
                    <button
                      onClick={() => onUpdateRoofConfig?.({ hasBasement: !config.hasBasement })}
                      className={`py-1.5 px-2.5 rounded-lg text-[11px] font-semibold text-left cursor-pointer ${
                        config.hasBasement
                          ? 'bg-amber-500 text-white'
                          : 'bg-white/10 text-stone-200 hover:bg-white/20'
                      }`}
                    >
                      {config.hasBasement ? '✓ Đã bật Tầng bán hầm để xe' : '+ Thêm Tầng bán hầm để xe'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Smart Lighting & Electrical Controls */}
            {selectedObject === 'lighting' && (
              <div className="space-y-2.5">
                <button
                  onClick={() => onUpdateInterior?.({ lightsOn: config.interior.lightsOn === false })}
                  className={`w-full py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                    config.interior.lightsOn !== false
                      ? 'bg-amber-500 hover:bg-amber-600 text-white'
                      : 'bg-stone-700 hover:bg-stone-600 text-stone-200'
                  }`}
                >
                  <Lightbulb className="w-3.5 h-3.5" />
                  {config.interior.lightsOn !== false ? 'ĐÈN ĐANG BẬT (Bấm để Tắt)' : 'ĐÈN ĐANG TẮT (Bấm để Bật)'}
                </button>

                <div>
                  <span className="text-[10px] text-stone-400 block mb-1">Kiểu đèn trang trí trần:</span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        ['modern-ring', 'Vòng LED hiện đại'],
                        ['chandelier', 'Đèn chùm đồng'],
                        ['pendant', 'Đèn thả 3 bóng'],
                        ['recessed', 'Đèn LED âm trần'],
                      ] as Array<[LightFixtureStyle, string]>
                    ).map(([st, lbl]) => (
                      <button
                        key={st}
                        onClick={() => onUpdateInterior?.({ lightFixtureStyle: st })}
                        className={`py-1.5 px-2 rounded-lg text-[10px] font-semibold cursor-pointer ${
                          (config.interior.lightFixtureStyle || 'modern-ring') === st
                            ? 'bg-amber-500 text-white'
                            : 'bg-white/10 text-stone-200 hover:bg-white/20'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="text-[10px] text-stone-400 block mb-1">Loại bóng đèn (Nhiệt độ màu):</span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        ['warm-3000k', 'Vàng ấm 3000K', '#FFCC80'],
                        ['neutral-4000k', 'Trung tính 4000K', '#FFF6E8'],
                        ['cool-6500k', 'Trắng sáng 6500K', '#E6F4FF'],
                        ['rgb-mood', 'LED Decor Chill', '#D8B4FE'],
                      ] as Array<[BulbType, string, string]>
                    ).map(([bt, lbl, dot]) => (
                      <button
                        key={bt}
                        onClick={() => onUpdateInterior?.({ bulbType: bt })}
                        className={`flex items-center gap-1.5 py-1.5 px-2 rounded-lg text-[10px] font-semibold cursor-pointer ${
                          (config.interior.bulbType || 'warm-3000k') === bt
                            ? 'bg-amber-500 text-white'
                            : 'bg-white/10 text-stone-200 hover:bg-white/20'
                        }`}
                      >
                        <span className="w-3 h-3 rounded-full border border-black/20 shrink-0" style={{ backgroundColor: dot }} />
                        <span className="truncate">{lbl}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <label className="block pt-0.5">
                  <div className="flex justify-between text-[10px] text-stone-300 mb-0.5">
                    <span>Cường độ sáng (Dimmer)</span>
                    <span className="font-mono text-amber-300">
                      {Math.round((config.interior.lightIntensity ?? 1.15) * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.4}
                    max={2.0}
                    step={0.1}
                    value={config.interior.lightIntensity ?? 1.15}
                    onChange={(e) => onUpdateInterior?.({ lightIntensity: Math.round(parseFloat(e.target.value) * 100) / 100 })}
                    className="w-full accent-amber-400 cursor-pointer"
                  />
                </label>
              </div>
            )}

            {/* Staircase Controls: Position, Size Scale, Material, Railing, Tread & Handrail Colors + Climb Up */}
            {selectedObject === 'staircase' && (
              <div className="space-y-2.5">
                {config.floors > 1 && activeRoomObj && activeRoomObj.floor < config.floors && (
                  <button
                    onClick={() => {
                      const nextFloorRoom = allRooms.find((r) => r.floor === activeRoomObj.floor + 1);
                      if (nextFloorRoom && onEnterRoomRef.current) onEnterRoomRef.current(nextFloorRoom.id);
                    }}
                    className="w-full py-1.5 px-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                  >
                    🚶 Leo lên Tầng {activeRoomObj.floor + 1} ↑
                  </button>
                )}

                <div>
                  <span className="text-[10px] text-stone-400 block mb-1">Vị trí ngang (Trái / Giữa / Phải):</span>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        ['left', 'Bên trái'],
                        ['center', 'Ở giữa'],
                        ['right', 'Bên phải'],
                      ] as const
                    ).map(([pos, lbl]) => (
                      <button
                        key={pos}
                        onClick={() => onUpdateStairConfig?.({ stairPosition: pos })}
                        className={`py-1.5 rounded-lg text-[10px] font-semibold cursor-pointer ${
                          (config.stairPosition || 'left') === pos
                            ? 'bg-amber-500 text-white'
                            : 'bg-white/10 text-stone-200 hover:bg-white/20'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="text-[10px] text-stone-400 block mb-1">
                    Dời theo chiều sâu (giữ diện tích, đồng bộ tầng):
                  </span>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        ['front', '← Ra trước'],
                        ['middle', 'Ở giữa'],
                        ['back', 'Lùi sau →'],
                      ] as const
                    ).map(([dPos, lbl]) => (
                      <button
                        key={dPos}
                        type="button"
                        title="Trượt cầu thang đồng bộ các tầng, giữ nguyên diện tích phòng & tự kiểm tra validate"
                        onClick={() => onUpdateStairConfig?.({ stairDepthPosition: dPos })}
                        className={`py-1.5 rounded-lg text-[10px] font-semibold cursor-pointer ${
                          (config.stairDepthPosition || 'middle') === dPos
                            ? 'bg-amber-500 text-white'
                            : 'bg-white/10 text-stone-200 hover:bg-white/20'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="block">
                  <div className="flex justify-between text-[10px] text-stone-300 mb-0.5">
                    <span>Kích thước lồng thang</span>
                    <span className="font-mono text-amber-300">
                      {Math.round((config.interior.stairWidthScale ?? 1.0) * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.75}
                    max={1.35}
                    step={0.05}
                    value={config.interior.stairWidthScale ?? 1.0}
                    onChange={(e) => onUpdateInterior?.({ stairWidthScale: Math.round(parseFloat(e.target.value) * 100) / 100 })}
                    className="w-full accent-amber-400 cursor-pointer"
                  />
                </label>

                <div>
                  <span className="text-[10px] text-stone-400 block mb-1">Chất liệu bậc thang:</span>
                  <div className="grid grid-cols-5 gap-1">
                    {(
                      [
                        ['concrete', 'Bê tông'],
                        ['wood', 'Gỗ'],
                        ['stone', 'Đá'],
                        ['glass', 'Kính'],
                        ['steel', 'Thép'],
                      ] as const
                    ).map(([mat, lbl]) => (
                      <button
                        key={mat}
                        onClick={() => {
                          onUpdateStairConfig?.({ stairMaterial: mat });
                          onUpdateInterior?.({ stairTreadColor: undefined });
                        }}
                        className={`py-1 rounded-lg text-[10px] font-semibold cursor-pointer ${
                          (config.stairMaterial || 'concrete') === mat
                            ? 'bg-amber-500 text-white'
                            : 'bg-white/10 text-stone-200 hover:bg-white/20'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  onClick={() => onUpdateStairConfig?.({ hasElevator: !config.hasElevator })}
                  className={`w-full py-1.5 px-3 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                    config.hasElevator
                      ? 'bg-sky-500 hover:bg-sky-600 text-white'
                      : 'bg-white/10 hover:bg-white/20 text-stone-200'
                  }`}
                >
                  {config.hasElevator
                    ? '✓ 🛗 Đang có Thang máy gia đình cạnh cầu thang'
                    : '+ 🛗 Thêm Thang máy gia đình xuyên tầng'}
                </button>

                <div>
                  <span className="text-[10px] text-stone-400 block mb-1">Kiểu lan can:</span>
                  <div className="grid grid-cols-4 gap-1">
                    {(
                      [
                        ['glass', 'Kính'],
                        ['wood', 'Gỗ'],
                        ['metal', 'Sắt'],
                        ['none', 'Không'],
                      ] as const
                    ).map(([rail, lbl]) => (
                      <button
                        key={rail}
                        onClick={() => onUpdateStairConfig?.({ stairRailing: rail })}
                        className={`py-1 rounded-lg text-[10px] font-semibold cursor-pointer ${
                          (config.stairRailing || 'glass') === rail
                            ? 'bg-amber-500 text-white'
                            : 'bg-white/10 text-stone-200 hover:bg-white/20'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-0.5">
                  <div>
                    <span className="text-[10px] text-stone-400 block mb-1">Màu bậc thang:</span>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="color"
                        value={config.interior.stairTreadColor || '#C99B6B'}
                        onChange={(e) => onUpdateInterior?.({ stairTreadColor: e.target.value.toUpperCase() })}
                        className="w-7 h-6 rounded cursor-pointer bg-transparent"
                      />
                      <span className="text-[10px] font-mono text-stone-300">
                        {config.interior.stairTreadColor || 'Mặc định'}
                      </span>
                    </div>
                  </div>
                  <div>
                    <span className="text-[10px] text-stone-400 block mb-1">Màu khung/tay vịn:</span>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="color"
                        value={config.interior.stairRailingColor || '#26292E'}
                        onChange={(e) => onUpdateInterior?.({ stairRailingColor: e.target.value.toUpperCase() })}
                        className="w-7 h-6 rounded cursor-pointer bg-transparent"
                      />
                      <span className="text-[10px] font-mono text-stone-300">
                        {config.interior.stairRailingColor || 'Mặc định'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Window Controls: Per-window (default) OR All-windows scope */}
            {selectedObject === 'window' && (() => {
              const curWinId = selectedWindowId;
              const curWinCust = curWinId ? config.interior.windowCustoms?.[curWinId] : undefined;
              const isSingleWin = editScope === 'single' && Boolean(curWinId);
              const effOpen = isSingleWin ? (curWinCust?.open ?? Boolean(config.interior.windowOpen)) : Boolean(config.interior.windowOpen);
              const effMech = isSingleWin ? (curWinCust?.mechanism || config.interior.windowMechanism || 'casement') : (config.interior.windowMechanism || 'casement');
              const effFrame = isSingleWin ? (curWinCust?.frameColor || config.interior.windowFrameColor || '#26292E') : (config.interior.windowFrameColor || '#26292E');
              const effTint = isSingleWin ? (curWinCust?.glassTint || config.interior.windowGlassTint || 'clear-blue') : (config.interior.windowGlassTint || 'clear-blue');

              const applyWinChange = (patch: { open?: boolean; mechanism?: WindowMechanism; frameColor?: string; glassTint?: WindowGlassTint }) => {
                if (isSingleWin && curWinId) {
                  onUpdateInterior?.({
                    windowCustoms: {
                      ...(config.interior.windowCustoms || {}),
                      [curWinId]: { ...(curWinCust || {}), ...patch },
                    },
                  });
                } else {
                  const nextCustoms: Record<string, { open?: boolean; mechanism?: WindowMechanism; frameColor?: string; glassTint?: WindowGlassTint }> = {};
                  for (const [k, v] of Object.entries(config.interior.windowCustoms || {})) {
                    const copy = { ...v };
                    if (patch.open !== undefined) delete copy.open;
                    if (patch.mechanism !== undefined) delete copy.mechanism;
                    if (patch.frameColor !== undefined) delete copy.frameColor;
                    if (patch.glassTint !== undefined) delete copy.glassTint;
                    if (Object.keys(copy).length > 0) nextCustoms[k] = copy;
                  }
                  onUpdateInterior?.({
                    ...(patch.open !== undefined ? { windowOpen: patch.open } : {}),
                    ...(patch.mechanism !== undefined ? { windowMechanism: patch.mechanism } : {}),
                    ...(patch.frameColor !== undefined ? { windowFrameColor: patch.frameColor } : {}),
                    ...(patch.glassTint !== undefined ? { windowGlassTint: patch.glassTint } : {}),
                    windowCustoms: nextCustoms,
                  });
                }
              };

              return (
              <div className="space-y-2.5">
                {curWinId && (
                  <div className="grid grid-cols-2 gap-1 p-0.5 rounded-xl bg-white/10">
                    <button
                      type="button"
                      onClick={() => setEditScope('single')}
                      className={`py-1 px-2 rounded-lg text-[10px] font-bold transition-colors cursor-pointer ${
                        editScope === 'single' ? 'bg-amber-500 text-white' : 'text-stone-300 hover:text-white'
                      }`}
                    >
                      🎯 Chỉ ô cửa này
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditScope('all')}
                      className={`py-1 px-2 rounded-lg text-[10px] font-bold transition-colors cursor-pointer ${
                        editScope === 'all' ? 'bg-amber-500 text-white' : 'text-stone-300 hover:text-white'
                      }`}
                    >
                      🏠 Toàn bộ cửa sổ
                    </button>
                  </div>
                )}

                <button
                  onClick={() => applyWinChange({ open: !effOpen })}
                  className={`w-full py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                    effOpen
                      ? 'bg-emerald-500 hover:bg-emerald-600 text-white'
                      : 'bg-stone-700 hover:bg-stone-600 text-stone-100'
                  }`}
                >
                  {effOpen ? '🪟 CỬA SỔ ĐANG MỞ (Bấm để Đóng)' : '🪟 CỬA SỔ ĐANG ĐÓNG (Bấm để Mở)'}
                </button>

                <div>
                  <span className="text-[10px] text-stone-400 block mb-1">Kiểu mở cửa sổ:</span>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        ['casement', 'Mở quay'],
                        ['sliding', 'Kéo trượt'],
                        ['awning', 'Mở hất A'],
                      ] as Array<[WindowMechanism, string]>
                    ).map(([mech, lbl]) => (
                      <button
                        key={mech}
                        onClick={() => applyWinChange({ mechanism: mech })}
                        className={`py-1.5 rounded-lg text-[10px] font-semibold cursor-pointer ${
                          effMech === mech
                            ? 'bg-amber-500 text-white'
                            : 'bg-white/10 text-stone-200 hover:bg-white/20'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="text-[10px] text-stone-400 block mb-1">Kích cỡ & số lượng:</span>
                  <div className="flex items-center gap-1.5">
                    <div className="grid grid-cols-3 gap-1 flex-1">
                      {(
                        [
                          ['minimal', 'Nhỏ'],
                          ['classic', 'Vừa'],
                          ['large', 'Lớn'],
                        ] as const
                      ).map(([st, lbl]) => (
                        <button
                          key={st}
                          onClick={() => onUpdateWindowConfig?.({ windowStyle: st })}
                          className={`py-1 rounded-lg text-[10px] font-semibold cursor-pointer ${
                            config.windowStyle === st
                              ? 'bg-amber-500 text-white'
                              : 'bg-white/10 text-stone-200 hover:bg-white/20'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-1 bg-white/10 rounded-lg px-1.5 py-0.5">
                      <button
                        onClick={() =>
                          onUpdateWindowConfig?.({ sideWindowCount: Math.max(0, (config.sideWindowCount ?? 2) - 1) })
                        }
                        className="px-1.5 text-xs font-bold hover:text-amber-300 cursor-pointer"
                      >
                        -
                      </button>
                      <span className="text-[10px] font-mono text-amber-300">{config.sideWindowCount ?? 2}</span>
                      <button
                        onClick={() =>
                          onUpdateWindowConfig?.({ sideWindowCount: Math.min(4, (config.sideWindowCount ?? 2) + 1) })
                        }
                        className="px-1.5 text-xs font-bold hover:text-amber-300 cursor-pointer"
                      >
                        +
                      </button>
                    </div>
                  </div>
                </div>

                <div>
                  <span className="text-[10px] text-stone-400 block mb-1">Màu khung cửa sổ:</span>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={effFrame}
                      onChange={(e) => applyWinChange({ frameColor: e.target.value.toUpperCase() })}
                      className="w-8 h-7 rounded cursor-pointer bg-transparent"
                    />
                    <div className="flex gap-1.5">
                      {['#26292E', '#F4F3EE', '#525B63', '#7A4E2D', '#B08D57'].map((hex) => (
                        <button
                          key={hex}
                          onClick={() => applyWinChange({ frameColor: hex })}
                          className={`w-5 h-5 rounded-full border-2 cursor-pointer ${
                            effFrame.toUpperCase() === hex
                              ? 'border-amber-400 scale-110'
                              : 'border-white/30'
                          }`}
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </div>
                  </div>
                </div>

                <div>
                  <span className="text-[10px] text-stone-400 block mb-1">Màu kính:</span>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        ['clear-blue', 'Xanh trong'],
                        ['smoke-grey', 'Xám khói'],
                        ['warm-bronze', 'Trà ấm'],
                      ] as Array<[WindowGlassTint, string]>
                    ).map(([tint, lbl]) => (
                      <button
                        key={tint}
                        onClick={() => applyWinChange({ glassTint: tint })}
                        className={`py-1 rounded-lg text-[10px] font-semibold cursor-pointer ${
                          effTint === tint
                            ? 'bg-amber-500 text-white'
                            : 'bg-white/10 text-stone-200 hover:bg-white/20'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                {cameraViewMode !== 'exterior' && (
                  <div className="grid grid-cols-2 gap-1.5 pt-2 border-t border-white/10">
                    <button
                      onClick={() => addCatalogItem('curtain-fabric')}
                      className="py-1.5 px-2 rounded-lg bg-amber-500/20 hover:bg-amber-500 text-amber-200 hover:text-white text-[10px] font-bold transition-colors cursor-pointer"
                    >
                      + Gắn rèm vải vào ô này
                    </button>
                    <button
                      onClick={() => addCatalogItem('curtain-blind')}
                      className="py-1.5 px-2 rounded-lg bg-amber-500/20 hover:bg-amber-500 text-amber-200 hover:text-white text-[10px] font-bold transition-colors cursor-pointer"
                    >
                      + Gắn rèm cầu vồng
                    </button>
                  </div>
                )}

                {/* Drag / Slide / Add / Delete Built-in Window */}
                <div className="pt-2 border-t border-white/10 space-y-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => setDragModeActive((v) => !v)}
                      className={`flex-1 py-1.5 px-2.5 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                        dragModeActive
                          ? 'bg-amber-500 text-white shadow-xs'
                          : 'bg-white/10 hover:bg-white/20 text-stone-200'
                      }`}
                    >
                      <Move className="w-3.5 h-3.5" />
                      {dragModeActive ? 'Đang bật kéo thả' : 'Kéo thả vị trí'}
                    </button>

                    {selectedWindowId && (
                      <>
                        <button
                          title="Dịch trái dọc tường (-0.3m)"
                          onClick={() => {
                            const cur = config.interior.windowOffsets?.[selectedWindowId] || 0;
                            onUpdateInterior?.({
                              windowOffsets: { ...(config.interior.windowOffsets || {}), [selectedWindowId]: Math.round((cur - 0.3) * 20) / 20 },
                            });
                          }}
                          className="px-2 py-1.5 rounded-lg bg-white/10 hover:bg-amber-500 text-white text-xs font-bold cursor-pointer"
                        >
                          ←
                        </button>
                        <button
                          title="Dịch phải dọc tường (+0.3m)"
                          onClick={() => {
                            const cur = config.interior.windowOffsets?.[selectedWindowId] || 0;
                            onUpdateInterior?.({
                              windowOffsets: { ...(config.interior.windowOffsets || {}), [selectedWindowId]: Math.round((cur + 0.3) * 20) / 20 },
                            });
                          }}
                          className="px-2 py-1.5 rounded-lg bg-white/10 hover:bg-amber-500 text-white text-xs font-bold cursor-pointer"
                        >
                          →
                        </button>
                      </>
                    )}
                  </div>

                  {cameraViewMode !== 'exterior' && (
                    <button
                      onClick={() => addCatalogItem('window-custom')}
                      className="w-full py-1.5 px-2 rounded-lg bg-sky-500/20 hover:bg-sky-500 text-sky-200 hover:text-white text-[11px] font-bold transition-colors cursor-pointer"
                    >
                      + Thêm cửa sổ mới lên tường
                    </button>
                  )}

                  {selectedWindowId && (
                    <button
                      onClick={() => {
                        const next = new Set(config.interior.removedWindows || []);
                        next.add(selectedWindowId);
                        onUpdateInterior?.({ removedWindows: Array.from(next) });
                        setSelectedWindowId(null);
                        setSelectedObject(null);
                      }}
                      className="w-full py-1.5 px-3 rounded-lg bg-red-500/20 hover:bg-red-500 text-red-200 hover:text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Xóa cửa sổ này khỏi tường
                    </button>
                  )}

                  {(config.interior.removedWindows?.length ?? 0) > 0 && (
                    <button
                      onClick={() => onUpdateInterior?.({ removedWindows: [] })}
                      className="w-full py-1.5 px-3 rounded-lg bg-emerald-500/20 hover:bg-emerald-500 text-emerald-200 hover:text-white text-[11px] font-semibold cursor-pointer"
                    >
                      + Khôi phục cửa sổ đã xóa ({config.interior.removedWindows?.length})
                    </button>
                  )}
                </div>
              </div>
              );
            })()}

            {/* Door Controls: Per-door (default) OR All-doors scope */}
            {selectedObject === 'door' && (() => {
              const curDoorId = selectedDoorId;
              const curDoorCust = curDoorId ? config.interior.doorCustoms?.[curDoorId] : undefined;
              const isSingleDoor = editScope === 'single' && Boolean(curDoorId);
              const effDoorOpen = isSingleDoor ? (curDoorCust?.open ?? Boolean(config.interior.doorOpen)) : Boolean(config.interior.doorOpen);
              const effDoorMech = isSingleDoor ? (curDoorCust?.mechanism || config.interior.doorMechanism) : config.interior.doorMechanism;
              const effDoorMat = isSingleDoor ? (curDoorCust?.material || config.interior.doorMaterial) : config.interior.doorMaterial;

              const applyDoorChange = (patch: { open?: boolean; mechanism?: DoorMechanism; material?: DoorMaterial }) => {
                if (isSingleDoor && curDoorId) {
                  onUpdateInterior?.({
                    doorCustoms: {
                      ...(config.interior.doorCustoms || {}),
                      [curDoorId]: { ...(curDoorCust || {}), ...patch },
                    },
                  });
                } else {
                  const nextCustoms: Record<string, { open?: boolean; mechanism?: DoorMechanism; material?: DoorMaterial }> = {};
                  for (const [k, v] of Object.entries(config.interior.doorCustoms || {})) {
                    const copy = { ...v };
                    if (patch.open !== undefined) delete copy.open;
                    if (patch.mechanism !== undefined) delete copy.mechanism;
                    if (patch.material !== undefined) delete copy.material;
                    if (Object.keys(copy).length > 0) nextCustoms[k] = copy;
                  }
                  onUpdateInterior?.({
                    ...(patch.open !== undefined ? { doorOpen: patch.open } : {}),
                    ...(patch.mechanism !== undefined ? { doorMechanism: patch.mechanism } : {}),
                    ...(patch.material !== undefined ? { doorMaterial: patch.material } : {}),
                    doorCustoms: nextCustoms,
                  });
                }
              };

              return (
              <div className="space-y-2.5">
                {curDoorId && (
                  <div className="grid grid-cols-2 gap-1 p-0.5 rounded-xl bg-white/10">
                    <button
                      type="button"
                      onClick={() => setEditScope('single')}
                      className={`py-1 px-2 rounded-lg text-[10px] font-bold transition-colors cursor-pointer ${
                        editScope === 'single' ? 'bg-amber-500 text-white' : 'text-stone-300 hover:text-white'
                      }`}
                    >
                      🎯 Chỉ cánh cửa này
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditScope('all')}
                      className={`py-1 px-2 rounded-lg text-[10px] font-bold transition-colors cursor-pointer ${
                        editScope === 'all' ? 'bg-amber-500 text-white' : 'text-stone-300 hover:text-white'
                      }`}
                    >
                      🏠 Toàn bộ cửa đi
                    </button>
                  </div>
                )}

                <button
                  onClick={() => applyDoorChange({ open: !effDoorOpen })}
                  className={`w-full py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                    effDoorOpen
                      ? 'bg-emerald-500 hover:bg-emerald-600 text-white'
                      : 'bg-stone-700 hover:bg-stone-600 text-stone-100'
                  }`}
                >
                  {effDoorOpen ? '🚪 CỬA ĐANG MỞ (Bấm để Đóng)' : '🚪 CỬA ĐANG ĐÓNG (Bấm để Mở)'}
                </button>

                <div>
                  <span className="text-[10px] text-stone-400 block mb-1">Kiểu mở cửa:</span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        ['swing', 'Mở cánh quay'],
                        ['sliding', 'Kéo trượt ray'],
                      ] as Array<[DoorMechanism, string]>
                    ).map(([mech, lbl]) => (
                      <button
                        key={mech}
                        onClick={() => applyDoorChange({ mechanism: mech })}
                        className={`py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer ${
                          effDoorMech === mech
                            ? 'bg-amber-500 text-white'
                            : 'bg-white/10 text-stone-200 hover:bg-white/20'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="text-[10px] text-stone-400 block mb-1">Vật liệu cửa:</span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        ['glass-alu', 'Kính nhôm Xingfa'],
                        ['wood-oak', 'Gỗ sồi sáng'],
                        ['wood-walnut', 'Gỗ óc chó trầm'],
                        ['steel-black', 'Thép đen hiện đại'],
                      ] as Array<[DoorMaterial, string]>
                    ).map(([mat, lbl]) => (
                      <button
                        key={mat}
                        onClick={() => applyDoorChange({ material: mat })}
                        className={`py-1.5 px-2 rounded-lg text-[10px] font-semibold cursor-pointer ${
                          effDoorMat === mat
                            ? 'bg-amber-500 text-white'
                            : 'bg-white/10 text-stone-200 hover:bg-white/20'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <label className="block">
                    <div className="flex justify-between text-[10px] text-stone-300 mb-0.5">
                      <span>Rộng cửa</span>
                      <span className="font-mono text-amber-300">{(config.interior.doorWidth || 2.6).toFixed(1)}m</span>
                    </div>
                    <input
                      type="range"
                      min={1.4}
                      max={4.5}
                      step={0.1}
                      value={config.interior.doorWidth || 2.6}
                      onChange={(e) => onUpdateInterior?.({ doorWidth: Math.round(parseFloat(e.target.value) * 100) / 100 })}
                      className="w-full accent-amber-400 cursor-pointer"
                    />
                  </label>
                  <label className="block">
                    <div className="flex justify-between text-[10px] text-stone-300 mb-0.5">
                      <span>Cao cửa</span>
                      <span className="font-mono text-amber-300">{(config.interior.doorHeight || 2.55).toFixed(2)}m</span>
                    </div>
                    <input
                      type="range"
                      min={2.0}
                      max={3.1}
                      step={0.05}
                      value={config.interior.doorHeight || 2.55}
                      onChange={(e) => onUpdateInterior?.({ doorHeight: Math.round(parseFloat(e.target.value) * 100) / 100 })}
                      className="w-full accent-amber-400 cursor-pointer"
                    />
                  </label>
                </div>

                {/* Move ONLY the selected door: Main Entrance Door when main-door is selected, OR THIS specific room/WC door along its wall! */}
                <div className="pt-2 border-t border-white/10 space-y-2">
                  {!curDoorId || curDoorId === 'main-door' ? (
                    <label className="block">
                      <div className="flex justify-between text-[10px] text-stone-300 mb-0.5">
                        <span>Dịch vị trí Cửa chính (Trái ↔ Phải)</span>
                        <span className="font-mono text-amber-300">
                          {(config.interior.mainDoorOffsetX || 0) === 0
                            ? 'Chính giữa'
                            : `${(config.interior.mainDoorOffsetX || 0) > 0 ? '+' : ''}${(config.interior.mainDoorOffsetX || 0).toFixed(1)}m`}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-Math.max(1, Number(((config.landWidth - (config.interior.doorWidth || 2.6)) / 2 - 0.35).toFixed(1)))}
                        max={Math.max(1, Number(((config.landWidth - (config.interior.doorWidth || 2.6)) / 2 - 0.35).toFixed(1)))}
                        step={0.1}
                        value={config.interior.mainDoorOffsetX || 0}
                        onChange={(e) => onUpdateInterior?.({ mainDoorOffsetX: Math.round(parseFloat(e.target.value) * 100) / 100 })}
                        className="w-full accent-amber-400 cursor-pointer"
                      />
                    </label>
                  ) : (
                    (() => {
                      const curSlide = config.interior.doorCustoms?.[curDoorId]?.slideOffset ?? 0;
                      const updateThisDoorSlide = (nextOffset: number) => {
                        const prevCustoms = config.interior.doorCustoms || {};
                        onUpdateInterior?.({
                          doorCustoms: {
                            ...prevCustoms,
                            [curDoorId]: {
                              ...(prevCustoms[curDoorId] || {}),
                              slideOffset: Math.round(nextOffset * 100) / 100,
                            },
                          },
                        });
                      };
                      return (
                        <div className="space-y-1.5">
                          <label className="block">
                            <div className="flex justify-between text-[10px] text-stone-300 mb-0.5">
                              <span>Dịch vị trí cánh cửa này dọc tường</span>
                              <span className="font-mono text-amber-300">
                                {Math.abs(curSlide) < 0.08
                                  ? 'Chính giữa'
                                  : curSlide < 0
                                  ? `Lệch đầu (${Math.round(curSlide * 100)}%)`
                                  : `Lệch cuối (+${Math.round(curSlide * 100)}%)`}
                              </span>
                            </div>
                            <input
                              type="range"
                              min={-1}
                              max={1}
                              step={0.1}
                              value={curSlide}
                              onChange={(e) => updateThisDoorSlide(parseFloat(e.target.value))}
                              className="w-full accent-amber-400 cursor-pointer"
                            />
                          </label>
                          <div className="grid grid-cols-3 gap-1">
                            {(
                              [
                                [-0.9, 'Sát đầu tường'],
                                [0, 'Ở giữa'],
                                [0.9, 'Sát cuối tường'],
                              ] as const
                            ).map(([pos, lbl]) => (
                              <button
                                key={pos}
                                type="button"
                                onClick={() => updateThisDoorSlide(pos)}
                                className={`py-1 rounded-lg text-[10px] font-semibold cursor-pointer ${
                                  Math.abs(curSlide - pos) < 0.15
                                    ? 'bg-amber-500 text-white'
                                    : 'bg-white/10 text-stone-200 hover:bg-white/20'
                                }`}
                              >
                                {lbl}
                              </button>
                            ))}
                          </div>
                        </div>
                      );
                    })()
                  )}

                  <div>
                    <span className="text-[10px] text-stone-400 block mb-1">Vị trí Cửa phòng ngủ:</span>
                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          [-1, 'Lệch trái'],
                          [0, 'Ở giữa'],
                          [1, 'Lệch phải'],
                        ] as const
                      ).map(([pos, lbl]) => (
                        <button
                          key={pos}
                          onClick={() => onUpdateInterior?.({ interiorDoorOffsetX: pos })}
                          className={`py-1 rounded-lg text-[10px] font-semibold cursor-pointer ${
                            (config.interior.interiorDoorOffsetX ?? 1) === pos
                              ? 'bg-amber-500 text-white'
                              : 'bg-white/10 text-stone-200 hover:bg-white/20'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>

                  {cameraViewMode !== 'exterior' && (
                    <div className="grid grid-cols-2 gap-1.5 pt-1">
                      <button
                        onClick={() => addCatalogItem('door-single')}
                        className="py-1.5 px-2 rounded-lg bg-amber-500/20 hover:bg-amber-500 text-amber-200 hover:text-white text-[10px] font-bold transition-colors cursor-pointer"
                      >
                        + Thêm cửa 1 cánh
                      </button>
                      <button
                        onClick={() => addCatalogItem('door-double')}
                        className="py-1.5 px-2 rounded-lg bg-amber-500/20 hover:bg-amber-500 text-amber-200 hover:text-white text-[10px] font-bold transition-colors cursor-pointer"
                      >
                        + Thêm cửa đôi
                      </button>
                    </div>
                  )}

                  {/* Delete / Restore Built-in Door on this Wall */}
                  <div className="pt-1.5 border-t border-white/10 space-y-1.5">
                    <button
                      onClick={() => {
                        const targetDoor = selectedDoorId || 'main-door';
                        const next = new Set(config.interior.removedDoors || []);
                        next.add(targetDoor);
                        onUpdateInterior?.({ removedDoors: Array.from(next) });
                        setSelectedDoorId(null);
                        setSelectedObject(null);
                      }}
                      className="w-full py-1.5 px-3 rounded-lg bg-red-500/20 hover:bg-red-500 text-red-200 hover:text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Xóa cửa này khỏi bức tường
                    </button>
                    {(config.interior.removedDoors?.length ?? 0) > 0 && (
                      <button
                        onClick={() => onUpdateInterior?.({ removedDoors: [] })}
                        className="w-full py-1.5 px-3 rounded-lg bg-emerald-500/20 hover:bg-emerald-500 text-emerald-200 hover:text-white text-[11px] font-semibold cursor-pointer"
                      >
                        + Khôi phục cửa đã xóa ({config.interior.removedDoors?.length})
                      </button>
                    )}
                  </div>
                </div>
              </div>
              );
            })()}

                {/* TV Controls: Power, Mount Style (Wall/Stand), Size (55"-100"), Channels */}
                {selectedObject === 'tv' && (
                  <div className="space-y-2.5">
                    <button
                      onClick={() => onUpdateInterior?.({ tvOn: !config.interior.tvOn })}
                      className={`w-full py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                        config.interior.tvOn
                          ? 'bg-emerald-500 hover:bg-emerald-600 text-white'
                          : 'bg-stone-700 hover:bg-stone-600 text-stone-200'
                      }`}
                    >
                      <Power className="w-3.5 h-3.5" />
                      {config.interior.tvOn ? 'TV ĐANG BẬT (Bấm để Tắt)' : 'TV ĐANG TẮT (Bấm để Bật)'}
                    </button>

                    <div>
                      <span className="text-[10px] text-stone-400 block mb-1">Kiểu lắp đặt TV:</span>
                      <div className="grid grid-cols-2 gap-1.5">
                        {(
                          [
                            ['wall', 'Treo tường'],
                            ['stand', 'Để trên kệ bàn'],
                          ] as Array<[TVMountType, string]>
                        ).map(([mount, lbl]) => (
                          <button
                            key={mount}
                            onClick={() => onUpdateInterior?.({ tvMount: mount })}
                            className={`py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer ${
                              (config.interior.tvMount || 'wall') === mount
                                ? 'bg-amber-500 text-white'
                                : 'bg-white/10 text-stone-200 hover:bg-white/20'
                            }`}
                          >
                            {lbl}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <span className="text-[10px] text-stone-400 block mb-1">Kích thước màn hình:</span>
                      <div className="grid grid-cols-5 gap-1">
                        {([55, 65, 75, 85, 100] as TVSizeInch[]).map((inch) => (
                          <button
                            key={inch}
                            onClick={() => onUpdateInterior?.({ tvSizeInch: inch })}
                            className={`py-1.5 rounded-lg text-[10px] font-bold cursor-pointer ${
                              (config.interior.tvSizeInch || 75) === inch
                                ? 'bg-amber-500 text-white'
                                : 'bg-white/10 text-stone-200 hover:bg-white/20'
                            }`}
                          >
                            {inch}&quot;
                          </button>
                        ))}
                      </div>
                    </div>

                    {config.interior.tvOn && (
                      <div>
                        <span className="text-[10px] text-stone-400 block mb-1">Chọn kênh hiển thị:</span>
                        <div className="grid grid-cols-3 gap-1">
                          {(
                            [
                              ['nature', 'Thiên nhiên'],
                              ['cinema', 'Phim 4K'],
                              ['art', 'Tranh Art'],
                            ] as Array<[TVChannel, string]>
                          ).map(([ch, lbl]) => (
                            <button
                              key={ch}
                              onClick={() => onUpdateInterior?.({ tvChannel: ch })}
                              className={`py-1.5 rounded-lg text-[10px] font-semibold cursor-pointer ${
                                config.interior.tvChannel === ch
                                  ? 'bg-amber-500 text-white'
                                  : 'bg-white/10 text-stone-200 hover:bg-white/20'
                              }`}
                            >
                              {lbl}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Ceiling Style & Paint Color Controls */}
                {selectedObject === 'ceiling' && (
                  <div className="space-y-2.5">
                    <div>
                      <span className="text-[10px] text-stone-400 block mb-1">Chọn kiểu trần nhà:</span>
                      <div className="grid grid-cols-2 gap-1.5">
                        {(
                          [
                            ['tray-led', 'Thạch cao giật cấp LED', 'free'],
                            ['flat-gypsum', 'Thạch cao phẳng', 'free'],
                            ['wood-slat', 'Trần lam gỗ ấm', 'free'],
                            ['coffered', 'Trần phào chỉ Cổ điển', 'free'],
                            ['linear-magnetic', 'Ray nam châm & LED tuyến tính', 'paid'],
                            ['gold-trim-neoclassic', 'Tân cổ điển chỉ vàng Luxury', 'paid'],
                            ['starry-sky', 'Trần sao băng hắt sáng', 'paid'],
                            ['curved-wave-led', 'Trần vòm giật cấp LED uốn', 'paid'],
                          ] as Array<[CeilingStyle, string, 'free' | 'paid']>
                        ).map(([st, lbl, tier]) => {
                          const locked = isAssetLocked(tier);
                          return (
                            <button
                              key={st}
                              onClick={() => {
                                if (!checkAssetAccess(tier, lbl)) return;
                                onUpdateInterior?.({ ceilingStyle: st });
                              }}
                              className={`py-1.5 px-2 rounded-lg text-[10px] font-semibold cursor-pointer flex items-center justify-between gap-1 text-left ${
                                (config.interior.ceilingStyle || 'tray-led') === st
                                  ? 'bg-amber-500 text-white'
                                  : 'bg-white/10 text-stone-200 hover:bg-white/20'
                              }`}
                            >
                              <span className="leading-tight">{lbl}</span>
                              {tier === 'paid' && (
                                <span
                                  className={`px-1 py-0.5 rounded text-[8px] font-extrabold shrink-0 ${
                                    locked
                                      ? 'bg-amber-400 text-stone-950'
                                      : 'bg-amber-400/30 text-amber-200'
                                  }`}
                                >
                                  👑 PRO
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <span className="text-[10px] text-stone-400 block mb-1">Màu sơn trần nhà:</span>
                      <div className="flex items-center gap-2 mb-1.5">
                        <input
                          type="color"
                          value={config.interior.ceilingColor || '#FBFBF9'}
                          onChange={(e) => onUpdateInterior?.({ ceilingColor: e.target.value.toUpperCase() })}
                          className="w-8 h-7 rounded cursor-pointer bg-transparent"
                        />
                        <span className="text-xs font-mono text-stone-200">
                          {config.interior.ceilingColor || '#FBFBF9'}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {['#FFFFFF', '#FBFBF9', '#F5EFE6', '#E5E7EB', '#E0F2FE', '#C99B6B', '#374151'].map((hex) => (
                          <button
                            key={hex}
                            onClick={() => onUpdateInterior?.({ ceilingColor: hex })}
                            className={`w-6 h-6 rounded-full border-2 cursor-pointer ${
                              (config.interior.ceilingColor || '#FBFBF9').toUpperCase() === hex
                                ? 'border-amber-400 scale-110'
                                : 'border-white/30'
                            }`}
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* Floor Tile Controls */}
                {selectedObject === 'floor' && (
                  <div className="grid grid-cols-1 gap-1.5">
                    {(
                      [
                        ['marble-white', 'Đá Marble trắng vân mây', '#F7F7F5'],
                        ['marble-grey', 'Đá Marble xám Ý hiện đại', '#9DA3A8'],
                        ['ceramic-cream', 'Gạch men kem sáng bóng', '#F2EFE8'],
                        ['terrazzo', 'Đá mài Terrazzo nghệ thuật', '#EAE6DF'],
                        ['wood-oak', 'Sàn gỗ sồi ấm áp', '#C79B6E'],
                      ] as Array<[FloorTileType, string, string]>
                    ).map(([tile, label, swatchHex]) => (
                      <button
                        key={tile}
                        onClick={() => onUpdateInterior?.({ floorTile: tile })}
                        className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[11px] font-medium text-left cursor-pointer ${
                          config.interior.floorTile === tile
                            ? 'bg-amber-500 text-white font-semibold'
                            : 'bg-white/10 text-stone-200 hover:bg-white/20'
                        }`}
                      >
                        <span
                          className="w-4 h-4 rounded-sm border border-white/40 shrink-0"
                          style={{ backgroundColor: swatchHex }}
                        />
                        <span>{label}</span>
                      </button>
                    ))}
                  </div>
                )}

                {/* Interior Wall Paint Color + Wallpaper (Per-wall default OR All-walls scope!) */}
                {selectedObject === 'interiorWall' && (() => {
                  const isSingleWall = editScope === 'single' && Boolean(selectedWallId);
                  const curWallObj = selectedWallId ? config.interior.wallCustoms?.[selectedWallId] : undefined;
                  const effWallColor = isSingleWall ? (curWallObj?.color || config.interiorWallColor) : config.interiorWallColor;
                  const effWallWp = isSingleWall
                    ? (curWallObj?.wallpaper ?? config.interior.wallpaper ?? 'none')
                    : (config.interior.wallpaper || 'none');

                  const applyWallColor = (hex: string) => {
                    if (isSingleWall && selectedWallId) {
                      onUpdateInterior?.({
                        wallCustoms: {
                          ...(config.interior.wallCustoms || {}),
                          [selectedWallId]: { ...(curWallObj || {}), color: hex, wallpaper: 'none' },
                        },
                      });
                    } else {
                      const nextWC: Record<string, NonNullable<HouseConfig['interior']['wallCustoms']>[string]> = {};
                      for (const [k, v] of Object.entries(config.interior.wallCustoms || {})) {
                        const copy = { ...v };
                        delete copy.color;
                        delete copy.wallpaper;
                        if (Object.keys(copy).length > 0) nextWC[k] = copy;
                      }
                      onUpdateInterior?.({ wallpaper: 'none', wallCustoms: nextWC });
                      onUpdateInteriorWallColor?.(hex);
                    }
                  };

                  const applyWallWp = (wp: WallpaperPattern) => {
                    if (isSingleWall && selectedWallId) {
                      onUpdateInterior?.({
                        wallCustoms: {
                          ...(config.interior.wallCustoms || {}),
                          [selectedWallId]: { ...(curWallObj || {}), wallpaper: wp },
                        },
                      });
                    } else {
                      const nextWC: Record<string, NonNullable<HouseConfig['interior']['wallCustoms']>[string]> = {};
                      for (const [k, v] of Object.entries(config.interior.wallCustoms || {})) {
                        const copy = { ...v };
                        delete copy.wallpaper;
                        if (Object.keys(copy).length > 0) nextWC[k] = copy;
                      }
                      onUpdateInterior?.({ wallpaper: wp, wallCustoms: nextWC });
                    }
                  };

                  return (
                  <div className="space-y-2.5">
                    {selectedWallId && (
                      <div className="grid grid-cols-2 gap-1 p-0.5 rounded-xl bg-white/10">
                        <button
                          type="button"
                          onClick={() => setEditScope('single')}
                          className={`py-1 px-2 rounded-lg text-[10px] font-bold transition-colors cursor-pointer ${
                            editScope === 'single' ? 'bg-amber-500 text-white' : 'text-stone-300 hover:text-white'
                          }`}
                        >
                          🎯 Chỉ bức tường này
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditScope('all')}
                          className={`py-1 px-2 rounded-lg text-[10px] font-bold transition-colors cursor-pointer ${
                            editScope === 'all' ? 'bg-amber-500 text-white' : 'text-stone-300 hover:text-white'
                          }`}
                        >
                          🏠 Toàn bộ tường nhà
                        </button>
                      </div>
                    )}

                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={effWallColor}
                        onChange={(e) => applyWallColor(e.target.value.toUpperCase())}
                        className="w-9 h-8 rounded cursor-pointer bg-transparent"
                      />
                      <span className="text-xs font-mono text-stone-200">{effWallColor}</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {['#F7F4EC', '#FFFFFF', '#E8DFD3', '#DCE4E8', '#E2E8DF', '#D9CFC4', '#CBD5E1'].map((hex) => (
                        <button
                          key={hex}
                          onClick={() => applyWallColor(hex)}
                          className={`w-6 h-6 rounded-full border-2 cursor-pointer ${
                            effWallColor.toUpperCase() === hex ? 'border-amber-400 scale-110' : 'border-white/30'
                          }`}
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </div>

                    <div className="pt-2 border-t border-white/10">
                      <span className="text-[10px] text-stone-400 block mb-1.5">Giấy dán tường & Ốp tường:</span>
                      <div className="grid grid-cols-2 gap-1">
                        {WALLPAPER_OPTIONS.map((wp) => (
                          <button
                            key={wp.id}
                            onClick={() => applyWallWp(wp.id)}
                            className={`flex items-center gap-1.5 px-2 py-1 rounded-lg text-[10px] font-medium text-left cursor-pointer ${
                              effWallWp === wp.id
                                ? 'bg-amber-500 text-white font-semibold'
                                : 'bg-white/10 text-stone-200 hover:bg-white/20'
                            }`}
                          >
                            <span
                              className="w-3 h-3 rounded-xs border border-white/40 shrink-0"
                              style={{ backgroundColor: wp.preview }}
                            />
                            <span className="truncate">{wp.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="pt-2 border-t border-white/10 space-y-1.5">
                      {selectedWallRoomId && onResizeRoomWeight && (() => {
                        const targetRm = allRooms.find((r) => r.id === selectedWallRoomId);
                        if (!targetRm) return null;
                        const specs = getFloorRoomSpecs(config, targetRm.floor);
                        const curWeight = specs.find((s) => s.id === targetRm.id)?.weight ?? 1.0;
                        return (
                          <div className="bg-white/5 rounded-xl p-2 space-y-1.5 mb-1">
                            <div className="flex justify-between text-[10px] text-amber-300 font-semibold">
                              <span>Diện tích {targetRm.label}:</span>
                              <span className="font-mono">
                                {targetRm.width}m × {targetRm.depth}m ({targetRm.areaM2} m²)
                              </span>
                            </div>
                            <input
                              type="range"
                              min={0.5}
                              max={2.4}
                              step={0.05}
                              value={curWeight}
                              onChange={(e) => onResizeRoomWeight(targetRm.floor, targetRm.id, Math.round(parseFloat(e.target.value) * 100) / 100)}
                              className="w-full accent-amber-400 cursor-pointer"
                            />
                            <div className="flex justify-between text-[9px] text-stone-400">
                              <span>Thu nhỏ phòng</span>
                              <span>Kéo dãn mở rộng</span>
                            </div>
                          </div>
                        );
                      })()}
                      {selectedWallId && (() => {
                        const curWCust = config.interior.wallCustoms?.[selectedWallId] || {};
                        const updateWallCust = (patch: {
                          height?: number;
                          lengthScale?: number;
                          align?: 'start' | 'center' | 'end';
                          material?: 'default' | 'gypsum' | 'glass' | 'brick' | 'wood-slat';
                          railing?: WallRailingMaterial;
                        }) => {
                          onUpdateInterior?.({
                            wallCustoms: {
                              ...(config.interior.wallCustoms || {}),
                              [selectedWallId]: { ...curWCust, ...patch },
                            },
                          });
                        };
                        const curH = curWCust.height ?? (config.floorHeight || 3.4);
                        return (
                          <>
                            {/* Per-Segment Wall Height (Tường lửng), Length & Railing Material! */}
                            <div className="bg-white/5 rounded-xl p-2 space-y-2 mb-1">
                              <div className="flex items-center justify-between text-[10px] font-semibold text-amber-300">
                                <span>Chiều cao đoạn tường này</span>
                                <span className="font-mono">
                                  {curWCust.height == null ? 'Kín trần' : `${curWCust.height.toFixed(1)}m`}
                                </span>
                              </div>
                              <div className="grid grid-cols-3 gap-1">
                                <button
                                  onClick={() => updateWallCust({ height: undefined, railing: 'none' })}
                                  className={`py-1 rounded text-[9px] font-semibold cursor-pointer ${
                                    curWCust.height == null ? 'bg-amber-500 text-white' : 'bg-white/10 text-stone-200 hover:bg-white/20'
                                  }`}
                                >
                                  Tường kín
                                </button>
                                <button
                                  onClick={() => updateWallCust({ height: 1.0 })}
                                  className={`py-1 rounded text-[9px] font-semibold cursor-pointer ${
                                    curWCust.height != null && curWCust.height >= 0.7 && curWCust.height <= 1.3
                                      ? 'bg-amber-500 text-white'
                                      : 'bg-white/10 text-stone-200 hover:bg-white/20'
                                  }`}
                                >
                                  Tường lửng 1m
                                </button>
                                <button
                                  onClick={() =>
                                    updateWallCust({
                                      height: 0.2,
                                      railing: curWCust.railing && curWCust.railing !== 'none' ? curWCust.railing : 'glass',
                                    })
                                  }
                                  className={`py-1 rounded text-[9px] font-semibold cursor-pointer ${
                                    curWCust.height != null && curWCust.height <= 0.35
                                      ? 'bg-amber-500 text-white'
                                      : 'bg-white/10 text-stone-200 hover:bg-white/20'
                                  }`}
                                >
                                  Chỉ lan can
                                </button>
                              </div>
                              <input
                                type="range"
                                min={0.2}
                                max={3.2}
                                step={0.1}
                                value={Math.min(3.2, curH)}
                                onChange={(e) => updateWallCust({ height: parseFloat(e.target.value) })}
                                className="w-full accent-amber-400 cursor-pointer"
                              />

                              <label className="block">
                                <div className="flex justify-between text-[10px] text-stone-300 mb-0.5">
                                  <span>Chiều dài đoạn tường</span>
                                  <span className="font-mono text-amber-300">
                                    {Math.round((curWCust.lengthScale ?? 1) * 100)}%
                                  </span>
                                </div>
                                <input
                                  type="range"
                                  min={0.3}
                                  max={1.0}
                                  step={0.05}
                                  value={curWCust.lengthScale ?? 1}
                                  onChange={(e) => updateWallCust({ lengthScale: parseFloat(e.target.value) })}
                                  className="w-full accent-amber-400 cursor-pointer"
                                />
                              </label>

                              {(curWCust.lengthScale ?? 1) < 0.99 && (
                                <div>
                                  <span className="text-[10px] text-stone-400 block mb-1">
                                    Áp sát tường về một phía (chừa lối đi bên kia):
                                  </span>
                                  <div className="grid grid-cols-3 gap-1">
                                    {(
                                      [
                                        ['start', '⬅ Áp trái / sau'],
                                        ['center', '↔ Ở giữa'],
                                        ['end', 'Áp phải / trước ➡'],
                                      ] as const
                                    ).map(([al, lbl]) => (
                                      <button
                                        key={al}
                                        type="button"
                                        onClick={() => updateWallCust({ align: al })}
                                        className={`py-1 px-1 rounded-md text-[10px] font-semibold cursor-pointer ${
                                          (curWCust.align ?? 'start') === al
                                            ? 'bg-amber-500 text-white'
                                            : 'bg-white/10 text-stone-300 hover:bg-white/20'
                                        }`}
                                      >
                                        {lbl}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              )}

                              <div>
                                <span className="text-[10px] text-stone-400 block mb-1">
                                  Loại vách ngăn / Chất liệu tường:
                                </span>
                                <div className="grid grid-cols-3 gap-1">
                                  {(
                                    [
                                      ['default', 'Sơn thường'],
                                      ['gypsum', 'Thạch cao'],
                                      ['glass', 'Kính cường lực'],
                                      ['brick', 'Tường gạch'],
                                      ['wood-slat', 'Lam gỗ'],
                                    ] as const
                                  ).map(([matId, lbl]) => (
                                    <button
                                      key={matId}
                                      type="button"
                                      onClick={() => updateWallCust({ material: matId })}
                                      className={`py-1 px-1.5 rounded-md text-[10px] font-semibold cursor-pointer ${
                                        (curWCust.material || 'default') === matId
                                          ? 'bg-amber-500 text-white'
                                          : 'bg-white/10 text-stone-300 hover:bg-white/20'
                                      }`}
                                    >
                                      {lbl}
                                    </button>
                                  ))}
                                </div>
                              </div>

                              <div>
                                <span className="text-[10px] text-stone-400 block mb-1">
                                  Lan can phía trên (tường lửng / sân thượng):
                                </span>
                                <div className="grid grid-cols-3 gap-1">
                                  {(
                                    [
                                      ['none', 'Không'],
                                      ['glass', 'Kính'],
                                      ['iron-black', 'Sắt đen'],
                                      ['wood-slat', 'Lam gỗ'],
                                      ['inox', 'Inox 304'],
                                    ] as Array<[WallRailingMaterial, string]>
                                  ).map(([rm, lbl]) => (
                                    <button
                                      key={rm}
                                      onClick={() =>
                                        updateWallCust({
                                          railing: rm,
                                          height:
                                            rm !== 'none' && curWCust.height == null ? 0.9 : curWCust.height,
                                        })
                                      }
                                      className={`py-1 rounded text-[9px] font-semibold cursor-pointer ${
                                        (curWCust.railing || 'none') === rm
                                          ? 'bg-amber-500 text-white'
                                          : 'bg-white/10 text-stone-200 hover:bg-white/20'
                                      }`}
                                    >
                                      {lbl}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            </div>

                            <button
                              onClick={() => {
                                const next = new Set(config.interior.punchedWalls || []);
                                if (next.has(selectedWallId)) next.delete(selectedWallId);
                                else next.add(selectedWallId);
                                onUpdateInterior?.({ punchedWalls: Array.from(next) });
                              }}
                              className="w-full py-1.5 px-3 rounded-lg bg-amber-500/20 hover:bg-amber-500 text-amber-200 hover:text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                            >
                              {(config.interior.punchedWalls || []).includes(selectedWallId)
                                ? '🧱 Lấp kín lại lối đi trên đoạn tường này'
                                : '🚪 Đục lối đi trên đoạn tường này'}
                            </button>

                            <button
                              onClick={() => {
                                const next = new Set(config.interior.removedWalls || []);
                                next.add(selectedWallId);
                                onUpdateInterior?.({ removedWalls: Array.from(next) });
                                setSelectedWallId(null);
                                setSelectedObject(null);
                              }}
                              className="w-full py-1.5 px-3 rounded-lg bg-red-500/20 hover:bg-red-500 text-red-200 hover:text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Xóa riêng đoạn tường này
                            </button>
                          </>
                        );
                      })()}
                      {cameraViewMode !== 'exterior' && (
                        <button
                          onClick={() => addCatalogItem('wall-custom')}
                          className="w-full py-1.5 px-3 rounded-lg bg-sky-500/20 hover:bg-sky-500 text-sky-200 hover:text-white text-xs font-semibold cursor-pointer"
                        >
                          + Thêm 1 bức tường ngăn mới
                        </button>
                      )}
                      {(config.interior.removedWalls?.length ?? 0) > 0 && (
                        <button
                          onClick={() => onUpdateInterior?.({ removedWalls: [] })}
                          className="w-full py-1.5 px-3 rounded-lg bg-emerald-500/20 hover:bg-emerald-500 text-emerald-200 hover:text-white text-xs font-semibold cursor-pointer"
                        >
                          + Khôi phục tất cả vách đã xóa ({config.interior.removedWalls?.length})
                        </button>
                      )}
                    </div>
                  </div>
                  );
                })()}

                {/* Sofa Style & Color */}
                {selectedObject === 'sofa' && (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          ['l-shape', 'Chữ L'],
                          ['modern', '3 chỗ'],
                          ['minimal', 'Thấp Nhật'],
                        ] as Array<[SofaStyle, string]>
                      ).map(([st, lbl]) => (
                        <button
                          key={st}
                          onClick={() => onUpdateInterior?.({ sofaStyle: st })}
                          className={`py-1.5 rounded-lg text-[10px] font-semibold cursor-pointer ${
                            config.interior.sofaStyle === st ? 'bg-amber-500 text-white' : 'bg-white/10 text-stone-200'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={config.interior.sofaColor}
                        onChange={(e) => onUpdateInterior?.({ sofaColor: e.target.value.toUpperCase() })}
                        className="w-8 h-7 rounded cursor-pointer bg-transparent"
                      />
                      <div className="flex gap-1.5">
                        {['#6E7B85', '#D6CFC2', '#8C5E4A', '#3B4D59', '#4A5D4E', '#333538'].map((hex) => (
                          <button
                            key={hex}
                            onClick={() => onUpdateInterior?.({ sofaColor: hex })}
                            className="w-5 h-5 rounded-full border border-white/40 cursor-pointer"
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* Indoor Plant & Yard Tree Controls (resize, move, remove!) */}
                {(selectedObject === 'plant' || selectedObject === 'gardenTree') && (
                  <div className="space-y-2.5">
                    <div>
                      <div className="flex items-center justify-between text-[10px] text-stone-300 mb-1">
                        <span>Kích thước cây (tán gọn trong {selectedObject === 'plant' ? 'phòng' : 'lô đất'}):</span>
                        <span className="font-mono font-bold text-amber-300">
                          {Math.round(
                            ((selectedObject === 'plant'
                              ? config.interior.plantScale
                              : config.interior.gardenTreeScale) ?? 1) * 100
                          )}
                          %
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.5}
                        max={1.4}
                        step={0.1}
                        value={
                          selectedObject === 'plant'
                            ? config.interior.plantScale ?? 1.0
                            : config.interior.gardenTreeScale ?? 1.0
                        }
                        onChange={(e) => {
                          const v = Math.round(parseFloat(e.target.value) * 100) / 100;
                          onUpdateInterior?.(
                            selectedObject === 'plant' ? { plantScale: v } : { gardenTreeScale: v }
                          );
                        }}
                        className="w-full accent-amber-400 cursor-pointer"
                      />
                    </div>
                    <p className="text-[10px] text-stone-400">
                      💡 Kéo trực tiếp cây trên màn hình 3D để đổi vị trí, hoặc bấm Xóa để ẩn cây này.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        const curHidden = new Set(config.interior?.hiddenObjects || []);
                        curHidden.add(selectedObject);
                        onUpdateInterior?.({ hiddenObjects: Array.from(curHidden) });
                        setSelectedObject(null);
                      }}
                      className="w-full py-1.5 px-3 rounded-lg bg-red-500/20 hover:bg-red-500 text-red-200 hover:text-white text-xs font-semibold cursor-pointer"
                    >
                      🗑️ Xóa {selectedObject === 'plant' ? 'cây trong nhà' : 'cây sân vườn'}
                    </button>
                  </div>
                )}

                {/* Bed Style & Bedding Color */}
                {selectedObject === 'bed' && (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-2 gap-1">
                      {(
                        [
                          ['modern', 'Hiện đại'],
                          ['luxury', 'Bọc nệm'],
                          ['minimal', 'Giường bệt'],
                          ['bunk', 'Giường tầng'],
                        ] as Array<[BedStyle, string]>
                      ).map(([st, lbl]) => (
                        <button
                          key={st}
                          onClick={() => onUpdateInterior?.({ bedStyle: st })}
                          className={`py-1.5 rounded-lg text-[10px] font-semibold cursor-pointer ${
                            config.interior.bedStyle === st ? 'bg-amber-500 text-white' : 'bg-white/10 text-stone-200'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={config.interior.bedColor}
                        onChange={(e) => onUpdateInterior?.({ bedColor: e.target.value.toUpperCase() })}
                        className="w-8 h-7 rounded cursor-pointer bg-transparent"
                      />
                      <div className="flex gap-1.5">
                        {['#A38F78', '#6B7E8C', '#7F9480', '#C48B7B', '#4B5563', '#E5DDD0'].map((hex) => (
                          <button
                            key={hex}
                            onClick={() => onUpdateInterior?.({ bedColor: hex })}
                            className="w-5 h-5 rounded-full border border-white/40 cursor-pointer"
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* Dining Table Style & Wood Color */}
                {selectedObject === 'dining' && (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          ['rect-4', 'Chữ nhật 4 ghế'],
                          ['rect-6', 'Bàn dài 6 ghế'],
                          ['round-4', 'Bàn tròn 4 ghế'],
                        ] as Array<[DiningStyle, string]>
                      ).map(([st, lbl]) => (
                        <button
                          key={st}
                          onClick={() => onUpdateInterior?.({ diningStyle: st })}
                          className={`py-1.5 rounded-lg text-[10px] font-semibold cursor-pointer ${
                            (config.interior.diningStyle || 'rect-4') === st
                              ? 'bg-amber-500 text-white'
                              : 'bg-white/10 text-stone-200 hover:bg-white/20'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={config.interior.diningColor || '#9C663B'}
                        onChange={(e) => onUpdateInterior?.({ diningColor: e.target.value.toUpperCase() })}
                        className="w-8 h-7 rounded cursor-pointer bg-transparent"
                      />
                      <div className="flex gap-1.5">
                        {['#9C663B', '#5A3A28', '#C99B6B', '#F5F5F4', '#334155', '#27272A'].map((hex) => (
                          <button
                            key={hex}
                            onClick={() => onUpdateInterior?.({ diningColor: hex })}
                            className="w-5 h-5 rounded-full border border-white/40 cursor-pointer"
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* Altar Cabinet Style & Wood Color */}
                {selectedObject === 'altar' && (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          ['traditional', 'Án gian + Bàn cơm'],
                          ['modern-slat', 'Kèm vách lam gỗ'],
                          ['compact', 'Tủ thờ gọn'],
                        ] as Array<[AltarStyle, string]>
                      ).map(([st, lbl]) => (
                        <button
                          key={st}
                          onClick={() => onUpdateInterior?.({ altarStyle: st })}
                          className={`py-1.5 rounded-lg text-[10px] font-semibold cursor-pointer ${
                            (config.interior.altarStyle || 'traditional') === st
                              ? 'bg-amber-500 text-white'
                              : 'bg-white/10 text-stone-200 hover:bg-white/20'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={config.interior.altarColor || '#6B3E26'}
                        onChange={(e) => onUpdateInterior?.({ altarColor: e.target.value.toUpperCase() })}
                        className="w-8 h-7 rounded cursor-pointer bg-transparent"
                      />
                      <div className="flex gap-1.5">
                        {['#6B3E26', '#4A2511', '#8B5A2B', '#A66F3E', '#C99B6B', '#2C1B12'].map((hex) => (
                          <button
                            key={hex}
                            onClick={() => onUpdateInterior?.({ altarColor: hex })}
                            className="w-5 h-5 rounded-full border border-white/40 cursor-pointer"
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* Built-in Bathroom Fixtures Helper Info */}
                {selectedObject === 'bathroom' && (
                  <div className="space-y-2">
                    <p className="text-[11px] text-stone-300 leading-relaxed">
                      Bộ thiết bị WC mặc định gồm: <strong>Tủ chậu rửa mặt (Lavabo) + Gương LED + Vách kính vòi sen + Bồn cầu</strong>. Anh có thể kéo thả, xoay 90° hoặc bấm nút thùng rác bên dưới để xóa đi và tự bố trí từng món từ Thư viện.
                    </p>
                    <button
                      onClick={() => {
                        setCatalogTab('furniture');
                        setCatalogCategory('bathroom');
                        setShowCatalogDrawer(true);
                      }}
                      className="w-full py-1.5 px-3 rounded-lg bg-amber-500/20 hover:bg-amber-500 text-amber-200 hover:text-white text-[11px] font-bold transition-colors cursor-pointer"
                    >
                      + Mở Thư viện đồ Nhà vệ sinh
                    </button>
                  </div>
                )}

                {/* Built-in Bedroom Wardrobe Color */}
                {selectedObject === 'wardrobe' && (
                  <div className="space-y-2">
                    <span className="text-[10px] text-stone-400 block">Màu tủ quần áo:</span>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={config.interior.wardrobeColor || '#F5F5F4'}
                        onChange={(e) => onUpdateInterior?.({ wardrobeColor: e.target.value.toUpperCase() })}
                        className="w-8 h-7 rounded cursor-pointer bg-transparent"
                      />
                      <div className="flex gap-1.5">
                        {['#F5F5F4', '#E5DDD0', '#C99B6B', '#8B5A2B', '#52525B', '#334155'].map((hex) => (
                          <button
                            key={hex}
                            onClick={() => onUpdateInterior?.({ wardrobeColor: hex })}
                            className="w-5 h-5 rounded-full border border-white/40 cursor-pointer"
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* Kitchen Cabinet Color */}
                {selectedObject === 'kitchen' && (
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={config.interior.kitchenCabinetColor}
                      onChange={(e) => onUpdateInterior?.({ kitchenCabinetColor: e.target.value.toUpperCase() })}
                      className="w-9 h-8 rounded cursor-pointer bg-transparent"
                    />
                    <div className="flex gap-1.5">
                      {['#F2EFE9', '#D4C8B8', '#5B6770', '#7D9282', '#9C663B', '#2F3640'].map((hex) => (
                        <button
                          key={hex}
                          onClick={() => onUpdateInterior?.({ kitchenCabinetColor: hex })}
                          className="w-6 h-6 rounded-full border border-white/40 cursor-pointer"
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </div>
                  </div>
                )}

                {/* Placed Catalog Item Inspector (Doors, Bunk Bed, AC, TV, Sofa, Trial Stair...) */}
                {selectedObject === 'catalogItem' && selectedPlacedItem && selectedPlacedMeta && (
                  <div className="space-y-2.5">
                    {selectedPlacedMeta.isDoor && (
                      <>
                        <button
                          onClick={() => updateSelectedPlacedItem({ powerOn: !selectedPlacedItem.powerOn })}
                          className={`w-full py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                            selectedPlacedItem.powerOn
                              ? 'bg-emerald-500 hover:bg-emerald-600 text-white'
                              : 'bg-stone-700 hover:bg-stone-600 text-stone-100'
                          }`}
                        >
                          {selectedPlacedItem.powerOn ? '🚪 CỬA ĐANG MỞ (Bấm để Đóng)' : '🚪 CỬA ĐANG ĐÓNG (Bấm để Mở)'}
                        </button>
                        <div className="grid grid-cols-2 gap-1.5">
                          {(
                            [
                              ['swing', 'Mở cánh quay'],
                              ['sliding', 'Kéo trượt ray'],
                            ] as Array<[DoorMechanism, string]>
                          ).map(([mech, lbl]) => (
                            <button
                              key={mech}
                              onClick={() => updateSelectedPlacedItem({ doorMechanism: mech })}
                              className={`py-1.5 rounded-lg text-[10px] font-semibold cursor-pointer ${
                                (selectedPlacedItem.doorMechanism || 'swing') === mech
                                  ? 'bg-amber-500 text-white'
                                  : 'bg-white/10 text-stone-200 hover:bg-white/20'
                              }`}
                            >
                              {lbl}
                            </button>
                          ))}
                        </div>
                        <div>
                          <span className="text-[10px] text-stone-400 block mb-1">Chất liệu cửa:</span>
                          <div className="grid grid-cols-2 gap-1.5">
                            {(
                              [
                                ['glass-alu', 'Kính nhôm Xingfa'],
                                ['wood-oak', 'Gỗ sồi sáng'],
                                ['wood-walnut', 'Gỗ óc chó trầm'],
                                ['steel-black', 'Thép đen hiện đại'],
                              ] as Array<[DoorMaterial, string]>
                            ).map(([mat, lbl]) => (
                              <button
                                key={mat}
                                onClick={() => {
                                  const matDefaultColor: Record<DoorMaterial, string> = {
                                    'glass-alu': '#1E242B',
                                    'wood-oak': '#C4915E',
                                    'wood-walnut': '#5A3A28',
                                    'steel-black': '#272A2E',
                                  };
                                  updateSelectedPlacedItem({ doorMaterial: mat, color: matDefaultColor[mat] });
                                }}
                                className={`py-1.5 px-2 rounded-lg text-[10px] font-semibold cursor-pointer ${
                                  selectedPlacedItem.doorMaterial === mat
                                    ? 'bg-amber-500 text-white'
                                    : 'bg-white/10 text-stone-200 hover:bg-white/20'
                                }`}
                              >
                                {lbl}
                              </button>
                            ))}
                          </div>
                        </div>

                        <label className="block">
                          <div className="flex justify-between text-[10px] text-stone-300 mb-0.5">
                            <span>Độ rộng cửa</span>
                            <span className="font-mono text-amber-300">
                              {Math.round((selectedPlacedItem.scaleW || 1) * 100)}%
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0.7}
                            max={1.8}
                            step={0.05}
                            value={selectedPlacedItem.scaleW || 1}
                            onChange={(e) => updateSelectedPlacedItem({ scaleW: parseFloat(e.target.value) })}
                            className="w-full accent-amber-400 cursor-pointer"
                          />
                        </label>
                      </>
                    )}

                    {selectedPlacedMeta.isWindow && (
                      <>
                        <button
                          onClick={() => updateSelectedPlacedItem({ powerOn: !selectedPlacedItem.powerOn })}
                          className={`w-full py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                            selectedPlacedItem.powerOn
                              ? 'bg-emerald-500 hover:bg-emerald-600 text-white'
                              : 'bg-stone-700 hover:bg-stone-600 text-stone-100'
                          }`}
                        >
                          {selectedPlacedItem.powerOn ? '🪟 CỬA SỔ ĐANG MỞ (Bấm để Đóng)' : '🪟 CỬA SỔ ĐANG ĐÓNG (Bấm để Mở)'}
                        </button>
                        <label className="block">
                          <div className="flex justify-between text-[10px] text-stone-300 mb-0.5">
                            <span>Chiều rộng cửa sổ</span>
                            <span className="font-mono text-amber-300">
                              {Math.round((selectedPlacedItem.scaleW || 1) * 100)}%
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0.6}
                            max={2.0}
                            step={0.05}
                            value={selectedPlacedItem.scaleW || 1}
                            onChange={(e) => updateSelectedPlacedItem({ scaleW: parseFloat(e.target.value) })}
                            className="w-full accent-amber-400 cursor-pointer"
                          />
                        </label>
                      </>
                    )}

                    {selectedPlacedMeta.isCurtain && (
                      <>
                        <button
                          onClick={() => updateSelectedPlacedItem({ powerOn: !selectedPlacedItem.powerOn })}
                          className={`w-full py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                            selectedPlacedItem.powerOn
                              ? 'bg-amber-500 hover:bg-amber-600 text-white'
                              : 'bg-stone-700 hover:bg-stone-600 text-stone-100'
                          }`}
                        >
                          {selectedPlacedItem.kind === 'curtain-blind'
                            ? selectedPlacedItem.powerOn
                              ? '☀️ RÈM ĐANG CUỐN LÊN (Bấm để Kéo xuống)'
                              : '🌙 RÈM ĐANG KÉO KÍN (Bấm để Cuốn lên)'
                            : selectedPlacedItem.powerOn
                            ? '☀️ RÈM ĐANG VÉN MỞ (Bấm để Kéo kín)'
                            : '🌙 RÈM ĐANG KÉO KÍN (Bấm để Vén mở)'}
                        </button>
                        <label className="block">
                          <div className="flex justify-between text-[10px] text-stone-300 mb-0.5">
                            <span>Chiều rộng rèm</span>
                            <span className="font-mono text-amber-300">
                              {Math.round((selectedPlacedItem.scaleW || 1) * 100)}%
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0.6}
                            max={2.2}
                            step={0.05}
                            value={selectedPlacedItem.scaleW || 1}
                            onChange={(e) => updateSelectedPlacedItem({ scaleW: parseFloat(e.target.value) })}
                            className="w-full accent-amber-400 cursor-pointer"
                          />
                        </label>
                      </>
                    )}

                    {selectedPlacedMeta.hasGlb && selectedPlacedMeta.allowResize && (
                      <label className="block">
                        <div className="flex justify-between items-center text-[10px] text-stone-300 mb-0.5">
                          <span>
                            Kích thước 3D (~{(selectedPlacedMeta.glbTargetWidth * (selectedPlacedItem.scaleW || 1)).toFixed(2)}m)
                          </span>
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-amber-300">
                              {Math.round((selectedPlacedItem.scaleW || 1) * 100)}%
                            </span>
                            {(selectedPlacedItem.scaleW || 1) !== 1 && (
                              <button
                                type="button"
                                onClick={() => updateSelectedPlacedItem({ scaleW: 1 })}
                                className="px-1.5 py-0.2 rounded bg-white/15 hover:bg-white/25 text-[9px] text-white cursor-pointer"
                              >
                                100%
                              </button>
                            )}
                          </div>
                        </div>
                        <input
                          type="range"
                          min={selectedPlacedMeta.glbMinScale}
                          max={selectedPlacedMeta.glbMaxScale}
                          step={0.05}
                          value={selectedPlacedItem.scaleW || 1}
                          onChange={(e) => updateSelectedPlacedItem({ scaleW: parseFloat(e.target.value) })}
                          className="w-full accent-amber-400 cursor-pointer"
                        />
                      </label>
                    )}

                    {!selectedPlacedMeta.hasGlb && (selectedPlacedItem.kind === 'partition-slat' ||
                      selectedPlacedItem.kind === 'partition-glass' ||
                      selectedPlacedItem.kind === 'partition-gypsum' ||
                      selectedPlacedItem.kind === 'partition-brick' ||
                      selectedPlacedItem.kind === 'railing-glass' ||
                      selectedPlacedItem.kind === 'railing-iron' ||
                      selectedPlacedItem.kind === 'railing-wood' ||
                      selectedPlacedItem.kind === 'wall-custom' ||
                      selectedPlacedItem.kind === 'bookshelf' ||
                      selectedPlacedItem.kind === 'bathtub' ||
                      selectedPlacedItem.kind === 'toilet' ||
                      selectedPlacedItem.kind === 'sink-only' ||
                      selectedPlacedItem.kind === 'sink-vanity' ||
                      selectedPlacedItem.kind === 'wall-mirror' ||
                      selectedPlacedItem.kind === 'fridge' ||
                      selectedPlacedItem.kind === 'wardrobe-glass' ||
                      selectedPlacedItem.kind === 'shower-glass' ||
                      selectedPlacedItem.kind === 'elevator' ||
                      selectedPlacedItem.kind === 'altar-cabinet' ||
                      selectedPlacedItem.kind === 'wine-cabinet' ||
                      selectedPlacedItem.kind === 'plant-pot' ||
                      selectedPlacedItem.kind === 'washing-machine' ||
                      selectedPlacedItem.kind === 'water-tank' ||
                      selectedPlacedItem.kind === 'drying-rack' ||
                      selectedPlacedItem.kind === 'terrace-table-set' ||
                      selectedPlacedItem.kind === 'pool-indoor-lap' ||
                      selectedPlacedItem.kind === 'pool-glass-infinity' ||
                      selectedPlacedItem.kind === 'pool-jacuzzi-spa' ||
                      selectedPlacedItem.kind === 'pool-garden-mini' ||
                      selectedPlacedItem.kind === 'wooden-pavilion-unit') && (
                      <label className="block">
                        <div className="flex justify-between text-[10px] text-stone-300 mb-0.5">
                          <span>
                            {selectedPlacedItem.kind === 'plant-pot'
                              ? 'Kích thước chậu cây (gọn trong phòng)'
                              : selectedPlacedItem.kind === 'washing-machine'
                              ? 'Kích thước máy giặt'
                              : selectedPlacedItem.kind === 'water-tank'
                              ? 'Dung tích / Kích thước bồn nước'
                              : selectedPlacedItem.kind === 'drying-rack'
                              ? 'Chiều dài giàn phơi inox'
                              : selectedPlacedItem.kind === 'fridge'
                              ? 'Cỡ tủ lạnh (Mini ↔ 2 cánh lớn)'
                              : selectedPlacedItem.kind === 'bathtub'
                              ? `Kích thước bồn tắm (${(1.85 * (selectedPlacedItem.scaleW || 1)).toFixed(1)}m × ${(0.88 * Math.min(1.45, 0.75 + (selectedPlacedItem.scaleW || 1) * 0.25)).toFixed(1)}m)`
                              : selectedPlacedItem.kind === 'toilet'
                              ? 'Kích thước bồn cầu'
                              : selectedPlacedItem.kind === 'wall-mirror'
                              ? 'Kích thước gương treo tường'
                              : selectedPlacedItem.kind === 'sink-only' || selectedPlacedItem.kind === 'sink-vanity'
                              ? 'Kích thước bồn rửa mặt'
                              : selectedPlacedItem.kind === 'elevator'
                              ? 'Kích thước lồng thang máy'
                              : selectedPlacedItem.kind === 'altar-cabinet'
                              ? 'Chiều rộng tủ thờ'
                              : selectedPlacedItem.kind === 'wine-cabinet'
                              ? 'Chiều rộng tủ rượu'
                              : selectedPlacedItem.kind === 'wall-custom'
                              ? `Chiều dài bức tường (${(2.0 * (selectedPlacedItem.scaleW || 1)).toFixed(1)}m)`
                              : selectedPlacedItem.kind === 'bookshelf'
                              ? 'Chiều rộng tủ sách'
                              : selectedPlacedItem.kind === 'shower-glass'
                              ? 'Chiều rộng vách kính tắm'
                              : selectedPlacedItem.kind === 'wardrobe-glass'
                              ? 'Chiều rộng tủ quần áo'
                              : selectedPlacedItem.kind === 'partition-brick'
                              ? `Chiều rộng vách tường gạch (${(1.8 * (selectedPlacedItem.scaleW || 1)).toFixed(1)}m)`
                              : selectedPlacedItem.kind === 'partition-glass'
                              ? `Chiều rộng vách kính (${(1.8 * (selectedPlacedItem.scaleW || 1)).toFixed(1)}m)`
                              : selectedPlacedItem.kind === 'partition-gypsum'
                              ? `Chiều rộng vách thạch cao (${(1.8 * (selectedPlacedItem.scaleW || 1)).toFixed(1)}m)`
                              : selectedPlacedItem.kind === 'railing-glass' ||
                                selectedPlacedItem.kind === 'railing-iron' ||
                                selectedPlacedItem.kind === 'railing-wood'
                              ? `Chiều dài lan can (${(1.8 * (selectedPlacedItem.scaleW || 1)).toFixed(1)}m)`
                              : `Chiều rộng vách lam gỗ (${(1.6 * (selectedPlacedItem.scaleW || 1)).toFixed(1)}m)`}
                          </span>
                          <span className="font-mono text-amber-300">
                            {Math.round((selectedPlacedItem.scaleW || 1) * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={
                            selectedPlacedItem.kind === 'plant-pot'
                              ? 0.5
                              : selectedPlacedItem.kind === 'bathtub' || selectedPlacedItem.kind === 'toilet' || selectedPlacedItem.kind === 'elevator'
                              ? 0.75
                              : 0.45
                          }
                          max={
                            selectedPlacedItem.kind === 'plant-pot'
                              ? 1.5
                              : selectedPlacedItem.kind === 'bathtub' || selectedPlacedItem.kind === 'toilet' || selectedPlacedItem.kind === 'elevator'
                              ? 1.85
                              : 3.0
                          }
                          step={0.05}
                          value={Math.round((selectedPlacedItem.scaleW || 1) * 100) / 100}
                          onChange={(e) =>
                            updateSelectedPlacedItem({ scaleW: Math.round(parseFloat(e.target.value) * 100) / 100 })
                          }
                          className="w-full accent-amber-400 cursor-pointer"
                        />
                      </label>
                    )}

                    {selectedPlacedMeta.hasPower && (
                      <button
                        onClick={() => updateSelectedPlacedItem({ powerOn: selectedPlacedItem.powerOn === false })}
                        className={`w-full py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                          selectedPlacedItem.powerOn !== false
                            ? 'bg-sky-500 hover:bg-sky-600 text-white'
                            : 'bg-stone-700 hover:bg-stone-600 text-stone-200'
                        }`}
                      >
                        <Power className="w-3.5 h-3.5" />
                        {selectedPlacedItem.kind === 'ac-unit'
                          ? selectedPlacedItem.powerOn !== false
                            ? '❄️ ĐIỀU HÒA ĐANG BẬT (24°C • Bấm để Tắt)'
                            : '❄️ ĐIỀU HÒA ĐANG TẮT (Bấm để Bật)'
                          : selectedPlacedItem.kind === 'elevator'
                          ? selectedPlacedItem.powerOn
                            ? '🛗 CỬA THANG MÁY ĐANG MỞ (Bấm để Đóng)'
                            : '🛗 CỬA THANG MÁY ĐANG ĐÓNG (Bấm để Mở)'
                          : selectedPlacedItem.kind === 'altar-cabinet'
                          ? selectedPlacedItem.powerOn !== false
                            ? '🏮 ĐÈN THỜ ĐANG BẬT (Bấm để Tắt)'
                            : '🏮 ĐÈN THỜ ĐANG TẮT (Bấm để Bật)'
                          : selectedPlacedItem.kind === 'wine-cabinet'
                          ? selectedPlacedItem.powerOn !== false
                            ? '🍷 ĐÈN LED TỦ RƯỢU ĐANG BẬT (Bấm để Tắt)'
                            : '🍷 ĐÈN LED TỦ RƯỢU ĐANG TẮT (Bấm để Bật)'
                          : selectedPlacedItem.kind === 'wall-custom'
                          ? selectedPlacedItem.powerOn
                            ? '🧱 LẤP KÍN LỐI ĐI TRÊN TƯỜNG NÀY'
                            : '🚪 ĐỤC LỐI ĐI TRÊN BỨC TƯỜNG NÀY'
                          : selectedPlacedItem.kind === 'shower-glass' || selectedPlacedItem.kind === 'shower-head'
                          ? selectedPlacedItem.powerOn !== false
                            ? '🚿 VÒI HOA SEN ĐANG XẢ NƯỚC (Bấm để Tắt)'
                            : '🚿 VÒI HOA SEN ĐÃ TẮT (Bấm để Xả nước)'
                          : selectedPlacedItem.kind === 'sink-vanity' ||
                            selectedPlacedItem.kind === 'wall-mirror' ||
                            selectedPlacedItem.kind === 'vanity-desk' ||
                            selectedPlacedItem.kind === 'wardrobe-glass'
                          ? selectedPlacedItem.powerOn !== false
                            ? '💡 ĐÈN LED ĐANG BẬT (Bấm để Tắt)'
                            : '💡 ĐÈN LED ĐANG TẮT (Bấm để Bật)'
                          : selectedPlacedItem.powerOn !== false
                          ? '📺 TV ĐANG BẬT (Bấm để Tắt)'
                          : '📺 TV ĐANG TẮT (Bấm để Bật)'}
                      </button>
                    )}

                    {selectedPlacedMeta.isTV && (
                      <div className="space-y-2">
                        <div>
                          <span className="text-[10px] text-stone-400 block mb-1">Đổi kiểu lắp đặt TV:</span>
                          <div className="grid grid-cols-3 gap-1">
                            {(
                              [
                                ['tv-wall', 'Treo tường'],
                                ['tv-rolling', 'Chân bánh xe'],
                                ['tv-set', 'Kèm kệ tủ'],
                              ] as Array<[CatalogItemKind, string]>
                            ).map(([tvKind, lbl]) => (
                              <button
                                key={tvKind}
                                onClick={() => {
                                  const targetMeta = CATALOG_ITEMS.find((c) => c.kind === tvKind);
                                  if (tvKind === 'tv-wall') {
                                    const snapped = snapDoorToNearestWall(
                                      selectedPlacedItem.floor,
                                      selectedPlacedItem.x,
                                      selectedPlacedItem.z
                                    );
                                    updateSelectedPlacedItem({
                                      kind: tvKind,
                                      label: targetMeta?.label || lbl,
                                      x: snapped.x,
                                      z: snapped.z,
                                      rotY: snapped.rotY,
                                    });
                                  } else {
                                    updateSelectedPlacedItem({ kind: tvKind, label: targetMeta?.label || lbl });
                                  }
                                }}
                                className={`py-1.5 rounded-lg text-[10px] font-semibold cursor-pointer ${
                                  selectedPlacedItem.kind === tvKind
                                    ? 'bg-amber-500 text-white'
                                    : 'bg-white/10 text-stone-200 hover:bg-white/20'
                                }`}
                              >
                                {lbl}
                              </button>
                            ))}
                          </div>
                        </div>

                        <label className="block">
                          <div className="flex justify-between text-[10px] text-stone-300 mb-0.5">
                            <span>Cỡ màn hình TV</span>
                            <span className="font-mono text-amber-300">
                              {Math.round(65 * (selectedPlacedItem.scaleW || 1))}&quot;
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0.75}
                            max={1.55}
                            step={0.05}
                            value={selectedPlacedItem.scaleW || 1}
                            onChange={(e) => updateSelectedPlacedItem({ scaleW: parseFloat(e.target.value) })}
                            className="w-full accent-amber-400 cursor-pointer"
                          />
                        </label>
                      </div>
                    )}

                    {selectedPlacedMeta.colorable && (
                      <div className="space-y-2.5">
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <span className="text-[10px] text-stone-400">
                              {selectedPlacedMeta.hasGlb
                                ? selectedPlacedMeta.glbSlots?.mainLabel
                                  ? `Màu chính (${selectedPlacedMeta.glbSlots.mainLabel}):`
                                  : 'Màu chính mô hình 3D:'
                                : 'Đổi màu sắc vật dụng:'}
                            </span>
                            {selectedPlacedMeta.hasGlb && selectedPlacedItem.color && (
                              <button
                                type="button"
                                onClick={() => updateSelectedPlacedItem({ color: undefined })}
                                className="text-[10px] text-amber-300 hover:text-amber-200 underline cursor-pointer"
                              >
                                ↺ Màu gốc
                              </button>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            <input
                              type="color"
                              value={selectedPlacedItem.color || selectedPlacedMeta.defaultColor || '#E5DDD0'}
                              onChange={(e) => updateSelectedPlacedItem({ color: e.target.value.toUpperCase() })}
                              className="w-8 h-7 rounded cursor-pointer bg-transparent"
                            />
                            <div className="flex flex-wrap gap-1.5">
                              {(selectedPlacedMeta.colorPresets && selectedPlacedMeta.colorPresets.length > 0
                                ? selectedPlacedMeta.colorPresets
                                : ['#E5DDD0', '#A38F78', '#6E7B85', '#5B8A72', '#9C663B', '#334155']
                              ).map((hex) => (
                                <button
                                  key={hex}
                                  onClick={() => updateSelectedPlacedItem({ color: hex })}
                                  className={`w-5 h-5 rounded-full border cursor-pointer ${
                                    selectedPlacedItem.color?.toUpperCase() === hex.toUpperCase()
                                      ? 'border-amber-400 ring-2 ring-amber-400/60'
                                      : 'border-white/40'
                                  }`}
                                  style={{ backgroundColor: hex }}
                                />
                              ))}
                            </div>
                          </div>
                        </div>

                        {selectedPlacedMeta.hasGlb && selectedPlacedMeta.glbSlots?.hasMain2 && (
                          <div>
                            <div className="flex items-center justify-between mb-1">
                              <span className="text-[10px] text-stone-400">
                                {selectedPlacedMeta.glbSlots.main2Label
                                  ? `Màu phụ 2 (${selectedPlacedMeta.glbSlots.main2Label}):`
                                  : 'Màu phụ 2 (_MAIN2):'}
                              </span>
                              {selectedPlacedItem.color2 && (
                                <button
                                  type="button"
                                  onClick={() => updateSelectedPlacedItem({ color2: undefined })}
                                  className="text-[10px] text-amber-300 hover:text-amber-200 underline cursor-pointer"
                                >
                                  ↺ Màu gốc
                                </button>
                              )}
                            </div>
                            <div className="flex items-center gap-2">
                              <input
                                type="color"
                                value={selectedPlacedItem.color2 || '#E5DDD0'}
                                onChange={(e) => updateSelectedPlacedItem({ color2: e.target.value.toUpperCase() })}
                                className="w-8 h-7 rounded cursor-pointer bg-transparent"
                              />
                              <div className="flex flex-wrap gap-1.5">
                                {['#F5F3EE', '#D8CFC2', '#94A3B8', '#5B8A72', '#8B5A2B', '#334155'].map((hex) => (
                                  <button
                                    key={hex}
                                    onClick={() => updateSelectedPlacedItem({ color2: hex })}
                                    className={`w-5 h-5 rounded-full border cursor-pointer ${
                                      selectedPlacedItem.color2?.toUpperCase() === hex.toUpperCase()
                                        ? 'border-amber-400 ring-2 ring-amber-400/60'
                                        : 'border-white/40'
                                    }`}
                                    style={{ backgroundColor: hex }}
                                  />
                                ))}
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    <div className="pt-2 border-t border-white/10 space-y-2">
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => setDragModeActive((v) => !v)}
                          className={`flex-1 py-1.5 px-2.5 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                            dragModeActive
                              ? 'bg-amber-500 text-white shadow-xs'
                              : 'bg-white/10 hover:bg-white/20 text-stone-200'
                          }`}
                        >
                          <Move className="w-3.5 h-3.5" />
                          {dragModeActive ? 'Đang bật kéo thả' : 'Kéo thả vị trí'}
                        </button>

                        <button
                          title="Xoay 90°"
                          onClick={() => updateSelectedPlacedItem({ rotY: (selectedPlacedItem.rotY || 0) + Math.PI / 2 })}
                          className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-stone-200 cursor-pointer"
                        >
                          <RotateCw className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {/* Precision 4-way nudge buttons for fine placement */}
                      <div className="flex items-center justify-between gap-1 bg-white/5 rounded-lg p-1">
                        <span className="text-[10px] text-stone-400 pl-1">Dịch nhanh:</span>
                        <div className="flex items-center gap-1">
                          {(
                            [
                              ['←', -0.25, 0],
                              ['↑', 0, -0.25],
                              ['↓', 0, 0.25],
                              ['→', 0.25, 0],
                            ] as const
                          ).map(([arrow, dx, dz]) => (
                            <button
                              key={arrow}
                              onClick={() => {
                                const nx = Math.round((selectedPlacedItem.x + dx) * 20) / 20;
                                const nz = Math.round((selectedPlacedItem.z + dz) * 20) / 20;
                                if (selectedPlacedMeta.isDoor || selectedPlacedMeta.isCurtain) {
                                  const snapped = snapDoorToNearestWall(selectedPlacedItem.floor, nx, nz);
                                  updateSelectedPlacedItem({ x: snapped.x, z: snapped.z, rotY: snapped.rotY });
                                } else {
                                  updateSelectedPlacedItem({ x: nx, z: nz });
                                }
                              }}
                              className="w-6 h-6 rounded bg-white/10 hover:bg-amber-500 text-white text-xs font-bold cursor-pointer"
                            >
                              {arrow}
                            </button>
                          ))}
                        </div>
                      </div>

                      <button
                        onClick={() => {
                          const next = (config.interior?.placedItems || []).filter(
                            (it) => it.id !== selectedPlacedItem.id
                          );
                          onUpdateInterior?.({ placedItems: next });
                          setSelectedCatalogItemId(null);
                          setSelectedObject(null);
                        }}
                        className="w-full py-1.5 px-3 rounded-lg bg-red-500/20 hover:bg-red-500 text-red-200 hover:text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        {selectedPlacedMeta.isDoor
                          ? 'Xóa cửa này khỏi bức tường'
                          : selectedPlacedMeta.isCurtain
                          ? 'Xóa rèm cửa này'
                          : 'Xóa vật dụng này khỏi phòng'}
                      </button>

                      {dragModeActive && (
                        <p className="text-[10px] text-amber-300/90 leading-snug">
                          {selectedPlacedMeta.isDoor || selectedPlacedMeta.isCurtain
                            ? 'Nhấn giữ & kéo trực tiếp trên màn hình 3D — vật dụng sẽ tự động bám sát & xoay khớp theo từng bức tường.'
                            : 'Nhấn giữ & kéo trực tiếp đồ vật trên màn hình 3D để ướm vị trí trong phòng.'}
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {/* Shared Position Drag / Rotate 90° / Remove Bar for Movable Furniture */}
                {(['tv', 'sofa', 'bed', 'wardrobe', 'kitchen', 'dining', 'altar', 'bathroom', 'storageShelf', 'storageCabinet'] as InteriorObjectType[]).includes(selectedObject) && (
                  <div className="pt-2.5 border-t border-white/10 space-y-2">
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => setDragModeActive((v) => !v)}
                        className={`flex-1 py-1.5 px-2.5 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                          dragModeActive
                            ? 'bg-amber-500 text-white shadow-xs'
                            : 'bg-white/10 hover:bg-white/20 text-stone-200'
                        }`}
                      >
                        <Move className="w-3.5 h-3.5" />
                        {dragModeActive ? 'Đang bật kéo thả 3D' : 'Kéo thả vị trí'}
                      </button>

                      <button
                        title="Xoay 90°"
                        onClick={() => {
                          const cur = config.interior.objectOffsets?.[selectedObject] || { dx: 0, dz: 0, rotY: 0 };
                          onUpdateInterior?.({
                            objectOffsets: {
                              ...(config.interior.objectOffsets || {}),
                              [selectedObject]: { ...cur, rotY: (cur.rotY || 0) + Math.PI / 2 },
                            },
                          });
                        }}
                        className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-stone-200 cursor-pointer"
                      >
                        <RotateCw className="w-3.5 h-3.5" />
                      </button>

                      <button
                        title="Đặt lại vị trí gốc"
                        onClick={() => {
                          const next = { ...(config.interior.objectOffsets || {}) };
                          delete next[selectedObject];
                          onUpdateInterior?.({ objectOffsets: next });
                        }}
                        className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-stone-200 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>

                      <button
                        title="Xóa đối tượng này khỏi phòng"
                        onClick={() => {
                          const hidden = new Set(config.interior.hiddenObjects || []);
                          hidden.add(selectedObject);
                          onUpdateInterior?.({ hiddenObjects: Array.from(hidden) });
                          setSelectedObject(null);
                          setDragModeActive(false);
                        }}
                        className="p-1.5 rounded-lg bg-red-500/20 hover:bg-red-500 text-red-300 hover:text-white transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {dragModeActive && (
                      <p className="text-[10px] text-amber-300/90 leading-snug">
                        Nhấn giữ & kéo trực tiếp đồ vật trên màn hình 3D để di chuyển (hoặc giữ phím Shift + kéo bất cứ lúc nào).
                      </p>
                    )}
                  </div>
                )}
            </div>
              </div>
            )}

            {/* Floating Zoom In / Zoom Out Controls (+ / -) — always accessible on desktop, trackpad & mobile */}
            <div
              className={`absolute right-3 z-20 flex flex-col gap-1 bg-stone-900/85 backdrop-blur-md p-1 rounded-xl border border-white/15 shadow-lg ${
                cameraViewMode === 'inside' ? 'bottom-44' : 'bottom-14'
              }`}
            >
              <button
                type="button"
                title="Phóng to (+)"
                aria-label="Phóng to"
                onClick={() => {
                  const cam = cameraRef.current;
                  const ctrl = controlsRef.current;
                  if (!cam || !ctrl) return;
                  if (cameraModeRef.current === 'inside') {
                    cam.fov = Math.max(42, cam.fov - 6);
                    cam.updateProjectionMatrix();
                  } else {
                    const offset = cam.position.clone().sub(ctrl.target);
                    const nextLen = Math.max(ctrl.minDistance, offset.length() * 0.78);
                    offset.setLength(nextLen);
                    cam.position.copy(ctrl.target).add(offset);
                    ctrl.update();
                  }
                }}
                className="p-2 rounded-lg bg-white/10 hover:bg-amber-500 active:bg-amber-600 text-white transition-colors cursor-pointer"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <button
                type="button"
                title="Thu nhỏ (-)"
                aria-label="Thu nhỏ"
                onClick={() => {
                  const cam = cameraRef.current;
                  const ctrl = controlsRef.current;
                  if (!cam || !ctrl) return;
                  if (cameraModeRef.current === 'inside') {
                    cam.fov = Math.min(82, cam.fov + 6);
                    cam.updateProjectionMatrix();
                  } else {
                    const offset = cam.position.clone().sub(ctrl.target);
                    const nextLen = Math.min(ctrl.maxDistance, offset.length() * 1.28);
                    offset.setLength(nextLen);
                    cam.position.copy(ctrl.target).add(offset);
                    ctrl.update();
                  }
                }}
                className="p-2 rounded-lg bg-white/10 hover:bg-amber-500 active:bg-amber-600 text-white transition-colors cursor-pointer"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
            </div>

            {/* On-screen First-Person Walkthrough D-Pad + Floor Up/Down */}
            {cameraViewMode === 'inside' && activeRoomObj && (
            <div className="absolute bottom-14 right-3 flex items-end gap-2">
              {config.floors > 1 && (
                <div className="flex flex-col gap-1 bg-stone-900/80 backdrop-blur-sm p-1.5 rounded-xl border border-white/15 shadow-lg">
                  <button
                    title="Lên tầng trên"
                    onClick={() => {
                      const nextFloor = Math.min(config.floors, activeRoomObj.floor + 1);
                      const targetRoom = allRooms.find((r) => r.floor === nextFloor);
                      if (targetRoom && onEnterRoomRef.current) onEnterRoomRef.current(targetRoom.id);
                    }}
                    disabled={activeRoomObj.floor >= config.floors}
                    className="p-1.5 rounded-lg bg-white/10 hover:bg-amber-500 disabled:opacity-30 text-white transition-colors cursor-pointer"
                  >
                    <ChevronUp className="w-4 h-4" />
                  </button>
                  <span className="text-[10px] font-bold text-amber-300 text-center">T{activeRoomObj.floor}</span>
                  <button
                    title="Xuống tầng dưới"
                    onClick={() => {
                      const prevFloor = Math.max(1, activeRoomObj.floor - 1);
                      const targetRoom = allRooms.find((r) => r.floor === prevFloor);
                      if (targetRoom && onEnterRoomRef.current) onEnterRoomRef.current(targetRoom.id);
                    }}
                    disabled={activeRoomObj.floor <= 1}
                    className="p-1.5 rounded-lg bg-white/10 hover:bg-amber-500 disabled:opacity-30 text-white transition-colors cursor-pointer"
                  >
                    <ChevronDown className="w-4 h-4" />
                  </button>
                </div>
              )}

              <div className="grid grid-cols-3 gap-1 bg-stone-900/80 backdrop-blur-sm p-1.5 rounded-xl border border-white/15 shadow-lg">
                <div />
                <button
                  title="Đi tiến (W)"
                  onPointerDown={() => keysPressedRef.current.add('w')}
                  onPointerUp={() => keysPressedRef.current.delete('w')}
                  onPointerLeave={() => keysPressedRef.current.delete('w')}
                  className="p-2 rounded-lg bg-white/15 hover:bg-amber-500 active:bg-amber-600 text-white transition-colors cursor-pointer"
                >
                  <ArrowUp className="w-4 h-4" />
                </button>
                <div />
                <button
                  title="Đi sang trái (A)"
                  onPointerDown={() => keysPressedRef.current.add('a')}
                  onPointerUp={() => keysPressedRef.current.delete('a')}
                  onPointerLeave={() => keysPressedRef.current.delete('a')}
                  className="p-2 rounded-lg bg-white/15 hover:bg-amber-500 active:bg-amber-600 text-white transition-colors cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
                <button
                  title="Đi lùi (S)"
                  onPointerDown={() => keysPressedRef.current.add('s')}
                  onPointerUp={() => keysPressedRef.current.delete('s')}
                  onPointerLeave={() => keysPressedRef.current.delete('s')}
                  className="p-2 rounded-lg bg-white/15 hover:bg-amber-500 active:bg-amber-600 text-white transition-colors cursor-pointer"
                >
                  <ArrowDown className="w-4 h-4" />
                </button>
                <button
                  title="Đi sang phải (D)"
                  onPointerDown={() => keysPressedRef.current.add('d')}
                  onPointerUp={() => keysPressedRef.current.delete('d')}
                  onPointerLeave={() => keysPressedRef.current.delete('d')}
                  className="p-2 rounded-lg bg-white/15 hover:bg-amber-500 active:bg-amber-600 text-white transition-colors cursor-pointer"
                >
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
            )}
        {placementNotice && (
          <div className="absolute top-16 left-1/2 -translate-x-1/2 z-50 max-w-md bg-amber-950/95 border border-amber-400/70 text-amber-100 px-4 py-2.5 rounded-xl text-xs font-medium shadow-2xl flex items-center gap-2">
            <span>⚠️ {placementNotice}</span>
            <button
              type="button"
              onClick={() => setPlacementNotice(null)}
              className="text-amber-300 hover:text-white font-bold cursor-pointer shrink-0"
            >
              ✕
            </button>
          </div>
        )}

        {isDragging3D && (
          <div className="pointer-events-none absolute bottom-14 left-1/2 -translate-x-1/2 z-30 bg-amber-500 text-white px-4 py-1.5 rounded-full text-xs font-bold shadow-lg">
            📍 Đang di chuyển đồ — Thả chuột để đặt xuống vị trí này
          </div>
        )}

        {cameraViewMode === 'cutaway' && (
          <div className="absolute top-2 left-2 sm:top-3 sm:left-3 z-20 flex flex-wrap items-center gap-1 sm:gap-2 max-w-[calc(100%-112px)] sm:max-w-[62%]">
            <div className="pointer-events-none bg-stone-900/85 backdrop-blur-sm text-white px-2 py-1 sm:px-3 sm:py-1.5 rounded-xl text-[10px] sm:text-[11px] font-medium shadow-sm max-w-full">
              <div className="truncate">
                {cutawayFloor === 1.5 ? 'Tầng lửng' : `Tầng ${cutawayFloor}`} • {config.landWidth}×{config.landDepth}m ({config.floors}T)
              </div>
              <div className="hidden sm:block text-[10px] text-amber-300 truncate">
                {readOnly
                  ? 'Chế độ tham quan 3D • Nhấp vào phòng hoặc đồ vật để xem thông số'
                  : 'Kéo thanh vàng trên tường để đổi diện tích phòng'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowCutawayFrontWall((v) => !v)}
              title="Bật/tắt tường & cửa mặt trước để dễ treo TV/tranh hoặc nhìn thoáng từ phía trước"
              className={`px-2 py-1 sm:px-2.5 sm:py-1.5 rounded-xl text-[10px] sm:text-[11px] font-bold border shadow-sm transition-all cursor-pointer whitespace-nowrap ${
                showCutawayFrontWall
                  ? 'bg-stone-900/90 hover:bg-stone-800 text-amber-300 border-amber-400/40'
                  : 'bg-white/95 hover:bg-stone-100 text-stone-800 border-stone-300'
              }`}
            >
              <span className="sm:hidden">{showCutawayFrontWall ? '👁️ Tường' : '👁️ Ẩn tường'}</span>
              <span className="hidden sm:inline">{showCutawayFrontWall ? '👁️ Tường trước: Hiện' : '👁️ Tường trước: Ẩn thấp'}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowRoomLabels((v) => !v)}
              title="Bật/tắt toàn bộ nhãn tên & kích thước phòng trong chế độ Mặt cắt để quan sát nội thất thoáng hơn"
              className={`px-2 py-1 sm:px-2.5 sm:py-1.5 rounded-xl text-[10px] sm:text-[11px] font-bold border shadow-sm transition-all cursor-pointer whitespace-nowrap ${
                showRoomLabels
                  ? 'bg-stone-900/90 hover:bg-stone-800 text-amber-300 border-amber-400/40'
                  : 'bg-white/95 hover:bg-stone-100 text-stone-800 border-stone-300'
              }`}
            >
              <span className="sm:hidden">{showRoomLabels ? '🏷️ Nhãn' : '🏷️ Ẩn nhãn'}</span>
              <span className="hidden sm:inline">{showRoomLabels ? '🏷️ Nhãn phòng: Hiện' : '🏷️ Nhãn phòng: Ẩn'}</span>
            </button>
          </div>
        )}

        {/* Furniture & Materials Catalog Toggle Button + Floating Drawer (Hidden in readOnly tour mode!) */}
        {!readOnly && cameraViewMode !== 'exterior' && (
          <>
            <button
              onClick={() => {
                setShowCatalogDrawer((v) => {
                  const next = !v;
                  if (next) {
                    Promise.all([fetchPublicCatalogAssets(true), fetchPublicCatalogThumbs(true)]).then(([assets, map]) => {
                      if (assets.length > 0) setFetchedCatalogAssets(assets);
                      if (Object.keys(map).length > 0) setLiveCatalogThumbs(map);
                    });
                  }
                  return next;
                });
              }}
              className={`absolute z-20 top-2 right-2 sm:top-3 sm:right-3 flex items-center gap-1 sm:gap-1.5 px-2.5 py-1.5 sm:px-3 rounded-xl text-[11px] sm:text-xs font-bold shadow-lg border transition-all cursor-pointer whitespace-nowrap ${
                showCatalogDrawer
                  ? 'bg-amber-500 text-white border-amber-300'
                  : 'bg-stone-900/90 hover:bg-amber-500 text-amber-300 hover:text-white border-amber-400/40'
              }`}
            >
              <PackagePlus className="w-3.5 h-3.5 shrink-0" />
              <span className="sm:hidden">Thư viện</span>
              <span className="hidden sm:inline">Thư viện đồ &amp; Vật liệu</span>
              {(config.interior?.placedItems?.length ?? 0) > 0 && (
                <span className="ml-0.5 px-1.5 py-0.2 rounded-full bg-white/20 text-[10px]">
                  {config.interior?.placedItems?.length}
                </span>
              )}
            </button>

            {showCatalogDrawer && (
              <div
                className="absolute z-40 top-12 sm:top-13 right-2 sm:right-3 w-[calc(100%-1rem)] max-w-72 max-h-[68%] flex flex-col bg-stone-900/95 backdrop-blur-md text-white rounded-2xl border border-white/15 shadow-2xl overflow-hidden"
              >
                <div className="flex items-center justify-between px-3 py-2.5 border-b border-white/10">
                  <div className="flex items-center gap-1 bg-white/10 p-0.5 rounded-lg flex-1 mr-2">
                    <button
                      onClick={() => setCatalogTab('furniture')}
                      className={`flex-1 py-1 rounded-md text-[11px] font-bold transition-colors cursor-pointer ${
                        catalogTab === 'furniture' ? 'bg-amber-500 text-white' : 'text-stone-300 hover:text-white'
                      }`}
                    >
                      Đồ nội thất 3D
                    </button>
                    <button
                      onClick={() => setCatalogTab('materials')}
                      className={`flex-1 py-1 rounded-md text-[11px] font-bold transition-colors cursor-pointer ${
                        catalogTab === 'materials' ? 'bg-amber-500 text-white' : 'text-stone-300 hover:text-white'
                      }`}
                    >
                      Vật liệu &amp; Kiến trúc
                    </button>
                  </div>
                  <button
                    onClick={() => setShowCatalogDrawer(false)}
                    className="p-1 rounded-md hover:bg-white/15 text-stone-300 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Unified Search Input across ALL active Admin assets (furniture, staircase, wallpaper, floor_tile, ceiling, wall_art, roof, tum) */}
                <div className="px-2.5 pt-2 pb-1.5 border-b border-white/10 shrink-0">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-stone-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={catalogSearch}
                      onChange={(e) => setCatalogSearch(e.target.value)}
                      placeholder="Tìm tất cả (cầu thang, tủ thờ, đá, trần, mái...)"
                      className="w-full pl-8 pr-7 py-1.5 rounded-xl bg-white/10 border border-white/15 text-[11px] text-white placeholder:text-stone-400 focus:outline-none focus:border-amber-400"
                    />
                    {catalogSearch && (
                      <button
                        type="button"
                        onClick={() => setCatalogSearch('')}
                        title="Xóa từ khóa"
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded-full hover:bg-white/15 text-stone-300 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>

                {catalogSearch.trim() ? (
                  <div className="p-2.5 overflow-y-auto space-y-2">
                    {(() => {
                      const q = normalizeVi(catalogSearch.trim());
                      const typeLabelMap: Record<string, string> = {
                        furniture: 'Đồ nội thất',
                        staircase: 'Cầu thang',
                        wallpaper: 'Giấy dán & Ốp',
                        floor_tile: 'Đá & Sàn gỗ',
                        ceiling: 'Trần nhà',
                        wall_art: 'Tranh treo',
                        roof: 'Mái nhà',
                        tum: 'Tầng tum',
                        facade: 'Mặt tiền',
                      };
                      type SearchHit = {
                        key: string;
                        assetType: string;
                        kind: string;
                        label: string;
                        desc: string;
                        emoji: string;
                        thumb: string;
                        tier: 'free' | 'login' | 'paid';
                        dbAsset?: PublicCatalogAssetRow;
                      };
                      const allHits: SearchHit[] = [];
                      const seenSlugs = new Set<string>();
                      const seenFurnitureKinds = new Set<string>();

                      // 1. Include 100% of active Admin DB assets first (never silently drop any visible item!)
                      for (const a of liveCatalogAssets) {
                        const uniq = a.id || a.slug || `${a.asset_type}-${a.kind}-${a.name}`;
                        if (seenSlugs.has(uniq)) continue;
                        seenSlugs.add(uniq);
                        if (a.asset_type === 'furniture' && a.kind) seenFurnitureKinds.add(a.kind);
                        allHits.push({
                          key: uniq,
                          assetType: a.asset_type,
                          kind: a.kind,
                          label: (a.name || a.kind).replace(/^\[.*?\]\s*/, ''),
                          desc: a.description || '',
                          emoji: a.icon || '📦',
                          thumb:
                            a.thumbnail_url ||
                            resolveCatalogThumb([a.slug, a.kind, `item-${a.kind}`], `/static/previews/catalog/item-${a.kind}.svg`),
                          tier: getAssetAccessTier(a),
                          dbAsset: a,
                        });
                      }
                      // 2. Append built-in fallback furniture items not yet in DB
                      for (const it of CATALOG_ITEMS) {
                        if (seenFurnitureKinds.has(it.kind)) continue;
                        const defaultPreviewSrc =
                          it.kind === 'stair-compact'
                            ? '/static/previews/catalog/stair-concrete.svg'
                            : `/static/previews/catalog/item-${it.kind}.svg`;
                        allHits.push({
                          key: `builtin-f-${it.kind}`,
                          assetType: 'furniture',
                          kind: it.kind,
                          label: it.label,
                          desc: it.desc || '',
                          emoji: it.emoji,
                          thumb: resolveCatalogThumb([it.kind, `item-${it.kind}`], defaultPreviewSrc),
                          tier: 'free',
                        });
                      }

                      const matched = allHits.filter((h) =>
                        normalizeVi(`${h.label} ${h.desc} ${h.kind} ${typeLabelMap[h.assetType] || h.assetType}`).includes(q)
                      );

                      if (matched.length === 0) {
                        return (
                          <div className="py-6 text-center text-[11px] text-stone-400">
                            Không tìm thấy vật phẩm nào khớp &ldquo;{catalogSearch}&rdquo;.
                          </div>
                        );
                      }

                      const applySearchHit = (hit: SearchHit) => {
                        if (hit.assetType === 'furniture') {
                          addCatalogItem(hit.kind as CatalogItemKind, undefined, undefined, hit.dbAsset);
                          return;
                        }
                        if (!checkAssetAccess(hit.tier, hit.label)) return;
                        if (hit.assetType === 'staircase') {
                          onUpdateStairConfig?.({ stairMaterial: hit.kind as HouseConfig['stairMaterial'] });
                        } else if (hit.assetType === 'wallpaper') {
                          onUpdateInterior?.({ wallpaper: hit.kind as WallpaperPattern });
                        } else if (hit.assetType === 'floor_tile') {
                          onUpdateInterior?.({ floorTile: hit.kind as FloorTileType });
                        } else if (hit.assetType === 'ceiling') {
                          onUpdateInterior?.({ ceilingStyle: hit.kind as CeilingStyle });
                        } else if (hit.assetType === 'wall_art') {
                          addCatalogItem((hit.kind || 'wall-art-landscape') as CatalogItemKind, undefined, undefined, hit.dbAsset);
                        } else if (hit.assetType === 'roof') {
                          const rawStyle = String(hit.dbAsset?.metadata_json?.roof_style || hit.kind) as RoofType;
                          const validRoofs: RoofType[] = ['flat', 'japanese', 'thai', 'half-terrace', 'tum-terrace'];
                          onUpdateRoofConfig?.({ roofType: validRoofs.includes(rawStyle) ? rawStyle : 'flat' });
                        } else if (hit.assetType === 'tum') {
                          onUpdateRoofConfig?.({ roofType: 'tum-terrace', tumStyle: hit.kind as TumStyle });
                        } else if (hit.assetType === 'facade') {
                          onUpdateFacadeStyle?.(hit.kind as FacadeStyle);
                        }
                      };

                      return (
                        <div className="space-y-1.5">
                          <div className="text-[10px] text-amber-300/90">
                            Tìm thấy <strong>{matched.length}</strong> vật phẩm đang hiển thị:
                          </div>
                          <div className="grid grid-cols-2 gap-1.5">
                            {matched.map((hit) => {
                              const locked = isAssetLocked(hit.tier);
                              return (
                                <button
                                  key={hit.key}
                                  type="button"
                                  draggable={hit.assetType === 'furniture'}
                                  onDragStart={(e) => {
                                    if (hit.assetType === 'furniture') {
                                      e.dataTransfer.setData('text/catalog-kind', hit.kind);
                                      if (hit.dbAsset?.id) e.dataTransfer.setData('text/catalog-asset-id', hit.dbAsset.id);
                                      e.dataTransfer.effectAllowed = 'copy';
                                    }
                                  }}
                                  onMouseEnter={() =>
                                    setHoveredCatalogItem({
                                      label: hit.label,
                                      desc: `${typeLabelMap[hit.assetType] || hit.assetType}${hit.desc ? ` • ${hit.desc}` : ''}`,
                                      emoji: hit.emoji,
                                      tier: hit.tier,
                                    })
                                  }
                                  onMouseLeave={() => setHoveredCatalogItem(null)}
                                  onClick={() => applySearchHit(hit)}
                                  className="relative flex flex-col items-start p-1.5 rounded-xl bg-white/8 hover:bg-amber-500/25 border border-white/10 hover:border-amber-400/60 text-left transition-all cursor-pointer"
                                >
                                  <span className="absolute top-1.5 left-1.5 z-10 px-1.5 py-0.2 rounded bg-stone-950/80 text-stone-200 text-[8px] font-bold">
                                    {typeLabelMap[hit.assetType] || hit.assetType}
                                  </span>
                                  {hit.tier !== 'free' && (
                                    <span
                                      className={`absolute top-1.5 right-1.5 z-10 px-1.5 py-0.2 rounded-md text-[8px] font-extrabold shadow-xs ${
                                        hit.tier === 'paid'
                                          ? locked
                                            ? 'bg-amber-500 text-stone-950'
                                            : 'bg-amber-500/40 text-amber-200'
                                          : locked
                                          ? 'bg-sky-500 text-white'
                                          : 'bg-sky-500/40 text-sky-200'
                                      }`}
                                    >
                                      {hit.tier === 'paid' ? '👑 PRO' : '🔒 Login'}
                                    </span>
                                  )}
                                  <div className="w-full h-14 rounded-lg overflow-hidden bg-stone-100/95 mb-1.5 flex items-center justify-center">
                                    <img
                                      src={hit.thumb}
                                      alt={hit.label}
                                      loading="lazy"
                                      className={`w-full h-full ${isRasterPhotoUrl(hit.thumb) ? 'object-cover' : 'object-contain'}`}
                                    />
                                  </div>
                                  <div className="flex items-start gap-1 w-full">
                                    <span className="text-xs leading-tight shrink-0">{hit.emoji}</span>
                                    <span className="text-[10px] font-bold text-white leading-tight line-clamp-2">{hit.label}</span>
                                  </div>
                                  <span className="text-[9px] text-stone-400 mt-0.5 line-clamp-1">{hit.desc}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                ) : catalogTab === 'furniture' ? (
                  <div className="p-2.5 overflow-y-auto space-y-2">
                    {/* Quick Category Filter Pills */}
                    <div className="flex flex-wrap gap-1">
                      {(
                        [
                          ['all', 'Tất cả'],
                          ['bathroom', 'Nhà vệ sinh'],
                          ['bedroom', 'Phòng ngủ'],
                          ['door', 'Tường & Cửa'],
                          ['living', 'Khách & Bếp'],
                        ] as const
                      ).map(([cat, lbl]) => (
                        <button
                          key={cat}
                          onClick={() => setCatalogCategory(cat)}
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold transition-colors cursor-pointer ${
                            catalogCategory === cat
                              ? 'bg-amber-500 text-white'
                              : 'bg-white/10 text-stone-300 hover:bg-white/20'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                    <p className="text-[10px] text-amber-300/90 leading-snug">
                      💡 Kéo thả trực tiếp vào sàn 3D hoặc bấm để đặt vào Tầng{' '}
                      {cameraViewMode === 'inside' ? activeRoomObj?.floor || 1 : cutawayFloor}:
                    </p>
                    {(() => {
                      // Show 100% of active Admin DB furniture items (deduped by id/slug, NEVER silently dropping variants of same kind!),
                      // plus built-in fallback items whose kind isn't yet present in DB.
                      type MergedFurnitureItem = {
                        key: string;
                        kind: CatalogItemKind;
                        category: 'living' | 'bedroom' | 'bathroom' | 'door';
                        label: string;
                        emoji: string;
                        defaultColor: string;
                        desc: string;
                        thumb?: string;
                        accessTier: 'free' | 'login' | 'paid';
                        dbAsset?: PublicCatalogAssetRow;
                      };
                      const mergedCatalog: MergedFurnitureItem[] = [];
                      const dbFurniture = liveCatalogAssets.filter((a) => a.asset_type === 'furniture' && a.kind);
                      const coveredKinds = new Set<string>();

                      for (const a of dbFurniture) {
                        const staticDef = CATALOG_ITEMS.find((c) => c.kind === a.kind || `item-${c.kind}` === a.slug);
                        coveredKinds.add(a.kind);
                        if (staticDef) coveredKinds.add(staticDef.kind);
                        const mappedCat = (
                          a.category === 'structure' || a.category === 'door'
                            ? 'door'
                            : ['living', 'bedroom', 'bathroom'].includes(a.category)
                            ? a.category
                            : staticDef?.category || 'living'
                        ) as 'living' | 'bedroom' | 'bathroom' | 'door';
                        mergedCatalog.push({
                          key: a.id || a.slug || `db-${a.kind}-${a.name}`,
                          kind: (staticDef?.kind || a.kind) as CatalogItemKind,
                          category: mappedCat,
                          label: a.name || staticDef?.label || a.kind,
                          emoji: a.icon || staticDef?.emoji || '📦',
                          defaultColor: a.default_color || staticDef?.defaultColor || '#CBD5E1',
                          desc: a.description || staticDef?.desc || '',
                          thumb: a.thumbnail_url || undefined,
                          accessTier: getAssetAccessTier(a),
                          dbAsset: a,
                        });
                      }
                      for (const it of CATALOG_ITEMS) {
                        if (!coveredKinds.has(it.kind)) {
                          mergedCatalog.push({
                            key: `builtin-${it.kind}`,
                            kind: it.kind,
                            category: it.category,
                            label: it.label,
                            emoji: it.emoji,
                            defaultColor: it.defaultColor,
                            desc: it.desc || '',
                            thumb: undefined,
                            accessTier: 'free',
                          });
                        }
                      }

                      const visibleItems = mergedCatalog.filter(
                        (it) => catalogCategory === 'all' || it.category === catalogCategory
                      );
                      if (visibleItems.length === 0) {
                        return (
                          <div className="py-6 text-center text-[11px] text-stone-400">
                            Chưa có vật dụng nào trong nhóm này.
                          </div>
                        );
                      }
                      return (
                        <div className="grid grid-cols-2 gap-1.5">
                          {visibleItems.map((item) => {
                            const defaultPreviewSrc =
                              item.kind === 'stair-compact'
                                ? '/static/previews/catalog/stair-concrete.svg'
                                : `/static/previews/catalog/item-${item.kind}.svg`;
                            const previewSrc =
                              item.thumb ||
                              resolveCatalogThumb([item.kind, `item-${item.kind}`], defaultPreviewSrc);
                            const locked = isAssetLocked(item.accessTier);
                            return (
                              <button
                                key={item.key}
                                draggable
                                title={`${item.label}${item.desc ? ` — ${item.desc}` : ''}`}
                                onMouseEnter={() =>
                                  setHoveredCatalogItem({
                                    label: item.label,
                                    desc: item.desc,
                                    emoji: item.emoji,
                                    tier: item.accessTier,
                                  })
                                }
                                onMouseLeave={() => setHoveredCatalogItem(null)}
                                onDragStart={(e) => {
                                  e.dataTransfer.setData('text/catalog-kind', item.kind);
                                  if (item.dbAsset?.id) {
                                    e.dataTransfer.setData('text/catalog-asset-id', item.dbAsset.id);
                                  }
                                  e.dataTransfer.effectAllowed = 'copy';
                                }}
                                onClick={() => addCatalogItem(item.kind, undefined, undefined, item.dbAsset)}
                                className="relative flex flex-col items-start p-1.5 rounded-xl bg-white/8 hover:bg-amber-500/25 border border-white/10 hover:border-amber-400/60 text-left transition-all cursor-grab active:cursor-grabbing"
                              >
                                {item.accessTier !== 'free' && (
                                  <span
                                    className={`absolute top-1.5 right-1.5 z-10 px-1.5 py-0.2 rounded-md text-[8px] font-extrabold shadow-xs ${
                                      item.accessTier === 'paid'
                                        ? locked
                                          ? 'bg-amber-500 text-stone-950'
                                          : 'bg-amber-500/40 text-amber-200'
                                        : locked
                                        ? 'bg-sky-500 text-white'
                                        : 'bg-sky-500/40 text-sky-200'
                                    }`}
                                  >
                                    {item.accessTier === 'paid' ? '👑 PRO' : '🔒 Login'}
                                  </span>
                                )}
                                <div className="w-full h-15 rounded-lg overflow-hidden bg-stone-100/95 mb-1.5 flex items-center justify-center">
                                  <img
                                    src={previewSrc}
                                    alt={item.label}
                                    loading="lazy"
                                    className={`w-full h-full ${isRasterPhotoUrl(previewSrc) ? 'object-cover' : 'object-contain'}`}
                                  />
                                </div>
                                <div className="flex items-start gap-1 w-full">
                                  <span className="text-xs leading-tight shrink-0">{item.emoji}</span>
                                  <span className="text-[10px] font-bold text-white leading-tight line-clamp-2">{item.label}</span>
                                </div>
                                <span className="text-[9px] text-stone-400 mt-0.5 line-clamp-1">{item.desc}</span>
                              </button>
                            );
                          })}
                        </div>
                      );
                    })()}
                  </div>
                ) : (
                  <div className="p-2.5 overflow-y-auto space-y-3">
                    {/* Cầu thang (đồng bộ 100% từ DB asset_type = staircase) */}
                    <div>
                      <span className="text-[10px] font-bold text-amber-300 uppercase tracking-wide block mb-1.5">
                        Cầu thang (Bê tông / Gỗ / Đá / Kính / Sắt)
                      </span>
                      <div className="grid grid-cols-2 gap-1">
                        {(() => {
                          const defaultStairs: Array<{
                            key: string;
                            kind: HouseConfig['stairMaterial'];
                            label: string;
                            thumb: string;
                            tier: 'free' | 'login' | 'paid';
                          }> = [
                            { key: 'def-concrete', kind: 'concrete', label: 'Bê tông đúc sẵn', thumb: resolveCatalogThumb(['stair-concrete', 'concrete'], '/static/previews/catalog/stair-concrete.svg'), tier: 'free' },
                            { key: 'def-wood', kind: 'wood', label: 'Gỗ sồi hiện đại', thumb: resolveCatalogThumb(['stair-wood', 'wood'], '/static/previews/catalog/stair-wood.svg'), tier: 'free' },
                            { key: 'def-stone', kind: 'stone', label: 'Đá Marble', thumb: resolveCatalogThumb(['stair-stone', 'stone'], '/static/previews/catalog/stair-stone.svg'), tier: 'free' },
                            { key: 'def-glass', kind: 'glass', label: 'Kính cường lực', thumb: resolveCatalogThumb(['stair-glass', 'glass'], '/static/previews/catalog/stair-glass.svg'), tier: 'free' },
                            { key: 'def-steel', kind: 'steel', label: 'Xương cá sắt', thumb: resolveCatalogThumb(['stair-steel', 'steel'], '/static/previews/catalog/stair-steel.svg'), tier: 'free' },
                          ];
                          const dbStairs = liveCatalogAssets.filter((a) => a.asset_type === 'staircase');
                          const list =
                            dbStairs.length > 0
                              ? dbStairs.map((a) => ({
                                  key: a.id || a.slug || `${a.kind}-${a.name}`,
                                  kind: a.kind as HouseConfig['stairMaterial'],
                                  label: a.name,
                                  thumb: a.thumbnail_url || `/static/previews/catalog/${a.slug}.svg`,
                                  tier: getAssetAccessTier(a),
                                }))
                              : defaultStairs;
                          return list.map((st) => {
                            const locked = isAssetLocked(st.tier);
                            return (
                              <button
                                key={st.key}
                                type="button"
                                onClick={() => {
                                  if (!checkAssetAccess(st.tier, st.label)) return;
                                  onUpdateStairConfig?.({ stairMaterial: st.kind });
                                }}
                                className={`flex items-center justify-between gap-1.5 px-1.5 py-1.5 rounded-lg text-[10px] font-semibold text-left cursor-pointer ${
                                  (config.stairMaterial || 'concrete') === st.kind
                                    ? 'bg-amber-500 text-white'
                                    : 'bg-white/10 text-stone-200 hover:bg-white/20'
                                }`}
                              >
                                <span className="flex items-center gap-1.5 min-w-0">
                                  <img
                                    src={st.thumb}
                                    alt={st.label}
                                    className="w-6 h-5 rounded-xs object-cover shrink-0 bg-stone-100"
                                  />
                                  <span className="truncate">{st.label}</span>
                                </span>
                                {st.tier !== 'free' && (
                                  <span
                                    className={`px-1 py-0.2 rounded text-[8px] font-extrabold shrink-0 ${
                                      st.tier === 'paid'
                                        ? locked
                                          ? 'bg-amber-400 text-stone-950'
                                          : 'bg-amber-400/30 text-amber-200'
                                        : locked
                                        ? 'bg-sky-500 text-white'
                                        : 'bg-sky-500/30 text-sky-200'
                                    }`}
                                  >
                                    {st.tier === 'paid' ? '👑 PRO' : '🔒'}
                                  </span>
                                )}
                              </button>
                            );
                          });
                        })()}
                      </div>
                    </div>

                    <div>
                      <span className="text-[10px] font-bold text-amber-300 uppercase tracking-wide block mb-1.5">
                        Giấy dán tường &amp; Ốp tường
                      </span>
                      <div className="grid grid-cols-1 gap-1">
                        {(() => {
                          const dbWps = liveCatalogAssets.filter((a) => a.asset_type === 'wallpaper' && a.kind);
                          const rows: Array<{
                            key: string;
                            id: string;
                            label: string;
                            preview: string;
                            thumb: string;
                            tier: 'free' | 'login' | 'paid';
                          }> = [];
                          const noneOpt = WALLPAPER_OPTIONS.find((w) => w.id === 'none');
                          if (noneOpt) {
                            rows.push({
                              key: 'wp-none',
                              id: 'none',
                              label: noneOpt.label,
                              preview: noneOpt.preview,
                              thumb: '',
                              tier: 'free',
                            });
                          }
                          const coveredWpKinds = new Set<string>(['none']);
                          // Show 100% of active DB wallpaper items (never drop variants by semKey!)
                          for (const a of dbWps) {
                            coveredWpKinds.add(a.kind);
                            rows.push({
                              key: a.id || a.slug || `wp-${a.kind}-${a.name}`,
                              id: a.kind,
                              label: a.name.replace(/^\[.*?\]\s*/, ''),
                              preview: a.default_color || '#E5DDD0',
                              thumb:
                                a.thumbnail_url ||
                                resolveCatalogThumb([a.slug, `wp-${a.kind}`, a.kind], `/static/previews/catalog/wp-${a.kind}.svg`),
                              tier: getAssetAccessTier(a),
                            });
                          }
                          // Append built-in fallbacks only if DB has none for that kind
                          for (const wp of WALLPAPER_OPTIONS) {
                            if (coveredWpKinds.has(wp.id)) continue;
                            rows.push({
                              key: `builtin-wp-${wp.id}`,
                              id: wp.id,
                              label: wp.label,
                              preview: wp.preview,
                              thumb: resolveCatalogThumb([`wp-${wp.id}`, wp.id], `/static/previews/catalog/wp-${wp.id}.svg`),
                              tier: 'free',
                            });
                          }
                          return rows.map((wp) => {
                            const locked = isAssetLocked(wp.tier);
                            return (
                              <button
                                key={wp.key}
                                onClick={() => {
                                  if (!checkAssetAccess(wp.tier, wp.label)) return;
                                  onUpdateInterior?.({ wallpaper: wp.id as WallpaperPattern });
                                }}
                                className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-[11px] text-left cursor-pointer ${
                                  (config.interior?.wallpaper || 'none') === wp.id
                                    ? 'bg-amber-500 text-white font-semibold'
                                    : 'bg-white/10 text-stone-200 hover:bg-white/20'
                                }`}
                              >
                                <span className="flex items-center gap-2 min-w-0">
                                  {wp.id !== 'none' ? (
                                    <img
                                      src={wp.thumb}
                                      alt={wp.label}
                                      className="w-7 h-6 rounded-sm object-cover border border-white/30 shrink-0 bg-stone-100"
                                    />
                                  ) : (
                                    <span
                                      className="w-7 h-6 rounded-sm border border-white/40 shrink-0"
                                      style={{ backgroundColor: wp.preview }}
                                    />
                                  )}
                                  <span className="truncate">{wp.label}</span>
                                </span>
                                {wp.tier !== 'free' && (
                                  <span
                                    className={`px-1.5 py-0.2 rounded text-[8px] font-extrabold shrink-0 ${
                                      wp.tier === 'paid'
                                        ? locked
                                          ? 'bg-amber-400 text-stone-950'
                                          : 'bg-amber-400/30 text-amber-200'
                                        : locked
                                        ? 'bg-sky-500 text-white'
                                        : 'bg-sky-500/30 text-sky-200'
                                    }`}
                                  >
                                    {wp.tier === 'paid' ? '👑 PRO' : '🔒 Login'}
                                  </span>
                                )}
                              </button>
                            );
                          });
                        })()}
                      </div>
                    </div>

                    <div>
                      <span className="text-[10px] font-bold text-amber-300 uppercase tracking-wide block mb-1.5">
                        Tranh treo tường nghệ thuật
                      </span>
                      <div className="grid grid-cols-3 gap-1">
                        {(() => {
                          const dbArt = liveCatalogAssets.filter((a) => a.asset_type === 'wall_art');
                          const artList =
                            dbArt.length > 0
                              ? dbArt.map((a) => ({
                                  key: a.id || a.slug,
                                  lbl: a.name,
                                  thumb: a.thumbnail_url || `/static/previews/catalog/${a.slug}.svg`,
                                  tier: getAssetAccessTier(a),
                                  dbAsset: a,
                                }))
                              : [
                                  { key: 'wall-art-landscape', lbl: 'Sơn thủy', thumb: resolveCatalogThumb(['wall-art-landscape'], '/static/previews/catalog/wall-art-landscape.svg'), tier: 'free' as const, dbAsset: undefined },
                                  { key: 'wall-art-botanical', lbl: 'Lá nhiệt đới', thumb: resolveCatalogThumb(['wall-art-botanical'], '/static/previews/catalog/wall-art-botanical.svg'), tier: 'free' as const, dbAsset: undefined },
                                  { key: 'wall-art-abstract', lbl: 'Trừu tượng', thumb: resolveCatalogThumb(['wall-art-abstract'], '/static/previews/catalog/wall-art-abstract.svg'), tier: 'free' as const, dbAsset: undefined },
                                ];
                          return artList.map((art) => {
                            const locked = isAssetLocked(art.tier);
                            return (
                              <button
                                key={art.key}
                                type="button"
                                onClick={() => {
                                  if (!checkAssetAccess(art.tier, art.lbl)) return;
                                  addCatalogItem(
                                    ((art.dbAsset?.kind || art.key) as CatalogItemKind),
                                    undefined,
                                    undefined,
                                    art.dbAsset
                                  );
                                }}
                                className="relative flex flex-col items-center p-1 rounded-lg bg-white/10 hover:bg-amber-500/25 border border-white/10 hover:border-amber-400/60 transition-colors cursor-pointer"
                              >
                                {art.tier !== 'free' && (
                                  <span
                                    className={`absolute top-1 right-1 z-10 px-1 rounded text-[7px] font-extrabold ${
                                      art.tier === 'paid'
                                        ? locked
                                          ? 'bg-amber-400 text-stone-950'
                                          : 'bg-amber-400/35 text-amber-200'
                                        : locked
                                        ? 'bg-sky-500 text-white'
                                        : 'bg-sky-500/35 text-sky-200'
                                    }`}
                                  >
                                    {art.tier === 'paid' ? '👑' : '🔒'}
                                  </span>
                                )}
                                <img
                                  src={art.thumb}
                                  alt={art.lbl}
                                  className="w-full h-11 rounded-md object-cover bg-stone-100"
                                />
                                <span className="text-[9px] text-stone-200 mt-0.5 truncate w-full text-center">{art.lbl}</span>
                              </button>
                            );
                          });
                        })()}
                      </div>
                    </div>

                    <div>
                      <span className="text-[10px] font-bold text-amber-300 uppercase tracking-wide block mb-1.5">
                        Trần nhà (Thạch cao / Lam gỗ)
                      </span>
                      <div className="grid grid-cols-2 gap-1">
                        {(() => {
                          const defaultCeilings: Array<{
                            key: string;
                            kind: CeilingStyle;
                            lbl: string;
                            thumb: string;
                            tier: 'free' | 'login' | 'paid';
                          }> = [
                            { key: 'def-tray-led', kind: 'tray-led', lbl: 'Giật cấp LED', thumb: resolveCatalogThumb(['ceil-tray-led', 'tray-led'], '/static/previews/catalog/ceil-tray-led.svg'), tier: 'free' },
                            { key: 'def-flat-gypsum', kind: 'flat-gypsum', lbl: 'Thạch cao phẳng', thumb: resolveCatalogThumb(['ceil-flat-gypsum', 'flat-gypsum'], '/static/previews/catalog/ceil-flat-gypsum.svg'), tier: 'free' },
                            { key: 'def-wood-slat', kind: 'wood-slat', lbl: 'Trần lam gỗ', thumb: resolveCatalogThumb(['ceil-wood-slat', 'wood-slat'], '/static/previews/catalog/ceil-wood-slat.svg'), tier: 'free' },
                            { key: 'def-coffered', kind: 'coffered', lbl: 'Phào chỉ Cổ điển', thumb: resolveCatalogThumb(['ceil-coffered', 'coffered'], '/static/previews/catalog/ceil-coffered.svg'), tier: 'free' },
                            { key: 'def-linear-magnetic', kind: 'linear-magnetic', lbl: 'Ray nam châm LED', thumb: '/static/previews/catalog/ceil-linear-magnetic.webp', tier: 'paid' },
                            { key: 'def-gold-trim-neoclassic', kind: 'gold-trim-neoclassic', lbl: 'Tân cổ điển chỉ vàng', thumb: '/static/previews/catalog/ceil-gold-trim-neoclassic.webp', tier: 'paid' },
                            { key: 'def-starry-sky', kind: 'starry-sky', lbl: 'Trần sao băng LED', thumb: '/static/previews/catalog/ceil-starry-sky.webp', tier: 'paid' },
                            { key: 'def-curved-wave-led', kind: 'curved-wave-led', lbl: 'Trần vòm LED uốn', thumb: '/static/previews/catalog/ceil-curved-wave-led.webp', tier: 'paid' },
                          ];
                          const proCeilingPhotoMap: Partial<Record<CeilingStyle, string>> = {
                            'linear-magnetic': '/static/previews/catalog/ceil-linear-magnetic.webp',
                            'gold-trim-neoclassic': '/static/previews/catalog/ceil-gold-trim-neoclassic.webp',
                            'starry-sky': '/static/previews/catalog/ceil-starry-sky.webp',
                            'curved-wave-led': '/static/previews/catalog/ceil-curved-wave-led.webp',
                          };
                          const dbCeilings = liveCatalogAssets.filter((a) => a.asset_type === 'ceiling' && a.kind);
                          const dbMapped = dbCeilings.map((a) => {
                            const kind = a.kind as CeilingStyle;
                            const rawThumb = a.thumbnail_url || '';
                            const photoFallback = proCeilingPhotoMap[kind];
                            const thumb =
                              photoFallback && (!rawThumb || rawThumb.endsWith('.svg'))
                                ? photoFallback
                                : rawThumb || resolveCatalogThumb([a.slug, `ceil-${a.kind}`, a.kind], `/static/previews/catalog/ceil-${a.kind}.svg`);
                            return {
                              key: a.id || a.slug || `ceil-${a.kind}-${a.name}`,
                              kind,
                              lbl: a.name,
                              thumb,
                              tier: getAssetAccessTier(a),
                            };
                          });
                          const dbKindSet = new Set(dbMapped.map((d) => d.kind));
                          const list =
                            dbMapped.length > 0
                              ? [...dbMapped, ...defaultCeilings.filter((d) => d.tier === 'paid' && !dbKindSet.has(d.kind))]
                              : defaultCeilings;
                          return list.map((c) => {
                            const locked = isAssetLocked(c.tier);
                            return (
                              <button
                                key={c.key}
                                type="button"
                                onClick={() => {
                                  if (!checkAssetAccess(c.tier, c.lbl)) return;
                                  onUpdateInterior?.({ ceilingStyle: c.kind });
                                }}
                                className={`flex items-center justify-between gap-1.5 px-1.5 py-1.5 rounded-lg text-[10px] font-semibold text-left cursor-pointer ${
                                  (config.interior?.ceilingStyle || 'tray-led') === c.kind
                                    ? 'bg-amber-500 text-white'
                                    : 'bg-white/10 text-stone-200 hover:bg-white/20'
                                }`}
                              >
                                <span className="flex items-center gap-1.5 min-w-0">
                                  <img
                                    src={c.thumb}
                                    alt={c.lbl}
                                    className="w-6 h-5 rounded-xs object-cover shrink-0 bg-stone-100"
                                  />
                                  <span className="truncate">{c.lbl}</span>
                                </span>
                                {c.tier !== 'free' && (
                                  <span
                                    className={`px-1 py-0.2 rounded text-[8px] font-extrabold shrink-0 ${
                                      c.tier === 'paid'
                                        ? locked
                                          ? 'bg-amber-400 text-stone-950'
                                          : 'bg-amber-400/30 text-amber-200'
                                        : locked
                                        ? 'bg-sky-500 text-white'
                                        : 'bg-sky-500/30 text-sky-200'
                                    }`}
                                  >
                                    {c.tier === 'paid' ? '👑 PRO' : '🔒'}
                                  </span>
                                )}
                              </button>
                            );
                          });
                        })()}
                      </div>
                    </div>

                    <div>
                      <span className="text-[10px] font-bold text-amber-300 uppercase tracking-wide block mb-1.5">
                        Đá hoa &amp; Sàn gỗ
                      </span>
                      <div className="grid grid-cols-1 gap-1">
                        {(() => {
                          const defaultTiles: Array<[string, string]> = [
                            ['marble-white', 'Đá Marble trắng vân mây'],
                            ['marble-grey', 'Đá Marble xám Ý hiện đại'],
                            ['ceramic-cream', 'Gạch men kem sáng bóng'],
                            ['terrazzo', 'Đá mài Terrazzo nghệ thuật'],
                            ['wood-oak', 'Sàn gỗ sồi ấm áp'],
                          ];
                          const dbTiles = liveCatalogAssets.filter((a) => a.asset_type === 'floor_tile' && a.kind);
                          const rows: Array<{
                            key: string;
                            id: string;
                            label: string;
                            thumb: string;
                            tier: 'free' | 'login' | 'paid';
                          }> = [];
                          const coveredTileKinds = new Set<string>();
                          // Show 100% of active DB floor_tile items (never silently drop variants!)
                          for (const a of dbTiles) {
                            coveredTileKinds.add(a.kind);
                            rows.push({
                              key: a.id || a.slug || `tile-${a.kind}-${a.name}`,
                              id: a.kind,
                              label: a.name.replace(/^\[.*?\]\s*/, ''),
                              thumb:
                                a.thumbnail_url ||
                                resolveCatalogThumb([a.slug, `tile-${a.kind}`, a.kind], `/static/previews/catalog/tile-${a.kind}.svg`),
                              tier: getAssetAccessTier(a),
                            });
                          }
                          for (const [tile, label] of defaultTiles) {
                            if (coveredTileKinds.has(tile)) continue;
                            rows.push({
                              key: `builtin-tile-${tile}`,
                              id: tile,
                              label,
                              thumb: resolveCatalogThumb([`tile-${tile}`, tile], `/static/previews/catalog/tile-${tile}.svg`),
                              tier: 'free',
                            });
                          }
                          return rows.map((tile) => {
                            const locked = isAssetLocked(tile.tier);
                            return (
                              <button
                                key={tile.key}
                                onClick={() => {
                                  if (!checkAssetAccess(tile.tier, tile.label)) return;
                                  onUpdateInterior?.({ floorTile: tile.id as FloorTileType });
                                }}
                                className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-[11px] text-left cursor-pointer ${
                                  config.interior?.floorTile === tile.id
                                    ? 'bg-amber-500 text-white font-semibold'
                                    : 'bg-white/10 text-stone-200 hover:bg-white/20'
                                }`}
                              >
                                <span className="flex items-center gap-2 min-w-0">
                                  <img
                                    src={tile.thumb}
                                    alt={tile.label}
                                    className="w-7 h-6 rounded-sm object-cover border border-white/30 shrink-0 bg-stone-100"
                                  />
                                  <span className="truncate">{tile.label}</span>
                                </span>
                                {tile.tier !== 'free' && (
                                  <span
                                    className={`px-1.5 py-0.2 rounded text-[8px] font-extrabold shrink-0 ${
                                      tile.tier === 'paid'
                                        ? locked
                                          ? 'bg-amber-400 text-stone-950'
                                          : 'bg-amber-400/30 text-amber-200'
                                        : locked
                                        ? 'bg-sky-500 text-white'
                                        : 'bg-sky-500/30 text-sky-200'
                                    }`}
                                  >
                                    {tile.tier === 'paid' ? '👑 PRO' : '🔒 Login'}
                                  </span>
                                )}
                              </button>
                            );
                          });
                        })()}
                      </div>
                    </div>

                    {/* Mái nhà, Tầng Tum & Mặt tiền đang hiển thị từ Admin DB */}
                    {(() => {
                      const dbRoofs = liveCatalogAssets.filter((a) => a.asset_type === 'roof' && a.kind);
                      const dbTums = liveCatalogAssets.filter((a) => a.asset_type === 'tum' && a.kind);
                      const dbFacades = liveCatalogAssets.filter((a) => a.asset_type === 'facade' && a.kind);
                      if (dbRoofs.length === 0 && dbTums.length === 0 && dbFacades.length === 0) return null;
                      const validRoofs: RoofType[] = ['flat', 'japanese', 'thai', 'half-terrace', 'tum-terrace'];
                      return (
                        <>
                          {dbFacades.length > 0 && (
                            <div>
                              <span className="text-[10px] font-bold text-amber-300 uppercase tracking-wide block mb-1.5">
                                Kiểu Mặt tiền nghệ thuật ({dbFacades.length})
                              </span>
                              <div className="grid grid-cols-2 gap-1">
                                {dbFacades.map((fc) => {
                                  const tier = getAssetAccessTier(fc);
                                  const locked = isAssetLocked(tier);
                                  const thumbSrc =
                                    fc.thumbnail_url ||
                                    resolveCatalogThumb([fc.slug, fc.kind], `/static/previews/catalog/${fc.slug}.svg`);
                                  return (
                                    <button
                                      key={fc.id || fc.slug}
                                      type="button"
                                      title={`${fc.name}${fc.description ? ` — ${fc.description}` : ''}`}
                                      onClick={() => {
                                        if (!checkAssetAccess(tier, fc.name)) return;
                                        onUpdateFacadeStyle?.(fc.kind as FacadeStyle);
                                      }}
                                      className={`flex items-center justify-between gap-1.5 px-1.5 py-1.5 rounded-lg text-[10px] font-semibold text-left cursor-pointer ${
                                        (config.facadeStyle || 'modern-box') === fc.kind
                                          ? 'bg-amber-500 text-white'
                                          : 'bg-white/10 text-stone-200 hover:bg-white/20'
                                      }`}
                                    >
                                      <span className="flex items-center gap-1.5 min-w-0">
                                        <img
                                          src={thumbSrc}
                                          alt={fc.name}
                                          className="w-6 h-5 rounded-xs object-cover shrink-0 bg-stone-100"
                                        />
                                        <span className="truncate">
                                          {String(fc.metadata_json?.short_label || fc.name.replace(/^Mặt tiền\s+/i, ''))}
                                        </span>
                                      </span>
                                      {tier !== 'free' && (
                                        <span
                                          className={`px-1 py-0.2 rounded text-[8px] font-extrabold shrink-0 ${
                                            tier === 'paid'
                                              ? locked
                                                ? 'bg-amber-400 text-stone-950'
                                                : 'bg-amber-400/30 text-amber-200'
                                              : locked
                                              ? 'bg-sky-500 text-white'
                                              : 'bg-sky-500/30 text-sky-200'
                                          }`}
                                        >
                                          {tier === 'paid' ? '👑' : '🔒'}
                                        </span>
                                      )}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                          {dbRoofs.length > 0 && (
                            <div>
                              <span className="text-[10px] font-bold text-amber-300 uppercase tracking-wide block mb-1.5">
                                Kiểu Mái nhà
                              </span>
                              <div className="grid grid-cols-2 gap-1">
                                {dbRoofs.map((r) => {
                                  const tier = getAssetAccessTier(r);
                                  const locked = isAssetLocked(tier);
                                  const rawStyle = String(r.metadata_json?.roof_style || r.kind) as RoofType;
                                  const roofStyle = validRoofs.includes(rawStyle) ? rawStyle : 'flat';
                                  return (
                                    <button
                                      key={r.id || r.slug}
                                      type="button"
                                      onClick={() => {
                                        if (!checkAssetAccess(tier, r.name)) return;
                                        onUpdateRoofConfig?.({ roofType: roofStyle });
                                      }}
                                      className={`flex items-center justify-between gap-1 px-1.5 py-1.5 rounded-lg text-[10px] font-semibold text-left cursor-pointer ${
                                        config.roofType === roofStyle
                                          ? 'bg-amber-500 text-white'
                                          : 'bg-white/10 text-stone-200 hover:bg-white/20'
                                      }`}
                                    >
                                      <span className="truncate">{r.icon ? `${r.icon} ` : ''}{r.name}</span>
                                      {tier !== 'free' && (
                                        <span
                                          className={`px-1 py-0.2 rounded text-[8px] font-extrabold shrink-0 ${
                                            tier === 'paid'
                                              ? locked
                                                ? 'bg-amber-400 text-stone-950'
                                                : 'bg-amber-400/30 text-amber-200'
                                              : locked
                                              ? 'bg-sky-500 text-white'
                                              : 'bg-sky-500/30 text-sky-200'
                                          }`}
                                        >
                                          {tier === 'paid' ? '👑' : '🔒'}
                                        </span>
                                      )}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                          {dbTums.length > 0 && (
                            <div>
                              <span className="text-[10px] font-bold text-amber-300 uppercase tracking-wide block mb-1.5">
                                Kiểu Tầng Tum
                              </span>
                              <div className="grid grid-cols-2 gap-1">
                                {dbTums.map((t) => {
                                  const tier = getAssetAccessTier(t);
                                  const locked = isAssetLocked(tier);
                                  return (
                                    <button
                                      key={t.id || t.slug}
                                      type="button"
                                      onClick={() => {
                                        if (!checkAssetAccess(tier, t.name)) return;
                                        onUpdateRoofConfig?.({ roofType: 'tum-terrace', tumStyle: t.kind as TumStyle });
                                      }}
                                      className={`flex items-center justify-between gap-1 px-1.5 py-1.5 rounded-lg text-[10px] font-semibold text-left cursor-pointer ${
                                        config.roofType === 'tum-terrace' && (config.tumStyle || 'rear-open') === t.kind
                                          ? 'bg-amber-500 text-white'
                                          : 'bg-white/10 text-stone-200 hover:bg-white/20'
                                      }`}
                                    >
                                      <span className="truncate">{t.icon ? `${t.icon} ` : ''}{t.name}</span>
                                      {tier !== 'free' && (
                                        <span
                                          className={`px-1 py-0.2 rounded text-[8px] font-extrabold shrink-0 ${
                                            tier === 'paid'
                                              ? locked
                                                ? 'bg-amber-400 text-stone-950'
                                                : 'bg-amber-400/30 text-amber-200'
                                              : locked
                                              ? 'bg-sky-500 text-white'
                                              : 'bg-sky-500/30 text-sky-200'
                                          }`}
                                        >
                                          {tier === 'paid' ? '👑' : '🔒'}
                                        </span>
                                      )}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </>
                      );
                    })()}
                  </div>
                )}

                {/* Always-visible Hover Detail Tooltip Footer (never clipped by scroll) */}
                {hoveredCatalogItem && (
                  <div className="px-3 py-2 border-t border-amber-400/30 bg-stone-950/95 text-[11px] shrink-0">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="font-bold text-amber-300 leading-snug">
                        {hoveredCatalogItem.emoji ? `${hoveredCatalogItem.emoji} ` : ''}
                        {hoveredCatalogItem.label}
                      </span>
                      {hoveredCatalogItem.tier && isAssetLocked(hoveredCatalogItem.tier) && (
                        <span
                          className={`px-1.5 py-0.2 rounded text-[9px] font-extrabold shrink-0 ${
                            hoveredCatalogItem.tier === 'paid'
                              ? 'bg-amber-400 text-stone-950'
                              : 'bg-sky-500 text-white'
                          }`}
                        >
                          {hoveredCatalogItem.tier === 'paid' ? '👑 PRO' : '🔒 Login'}
                        </span>
                      )}
                    </div>
                    {hoveredCatalogItem.desc && (
                      <p className="text-[10px] text-stone-300 mt-0.5 leading-snug">{hoveredCatalogItem.desc}</p>
                    )}
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {/* Access Tier Gate Modal (Login Required / Paid PRO Material or 3D Model) */}
        {accessGateModal && (
          <div className="absolute inset-0 z-40 bg-stone-950/70 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white text-stone-900 rounded-2xl max-w-sm w-full p-5 shadow-2xl border border-stone-200 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className={`w-9 h-9 rounded-xl flex items-center justify-center text-lg ${
                      accessGateModal.tier === 'paid' ? 'bg-amber-100' : 'bg-sky-100'
                    }`}
                  >
                    {accessGateModal.tier === 'paid' ? '👑' : '🔒'}
                  </span>
                  <div>
                    <h4 className="font-extrabold text-sm text-stone-900">
                      {accessGateModal.tier === 'paid' ? 'Chất liệu / Mô hình 3D PRO' : 'Yêu cầu đăng nhập'}
                    </h4>
                    <p className="text-[11px] text-stone-500 truncate max-w-[210px]">{accessGateModal.label}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setAccessGateModal(null)}
                  className="p-1 rounded-lg hover:bg-stone-100 text-stone-400 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-stone-600 leading-relaxed">
                {accessGateModal.tier === 'paid'
                  ? 'Đây là chất liệu ảnh thật PBR / mô hình 3D cao cấp dành cho thành viên gói Trả phí (PRO). Anh/chị có thể nâng cấp tài khoản hoặc sử dụng các vật liệu miễn phí có sẵn.'
                  : 'Chất liệu thật này hoàn toàn miễn phí cho thành viên. Vui lòng đăng nhập hoặc đăng ký tài khoản (mất 10 giây bằng Google) để mở khóa ngay!'}
              </p>
              <div className="flex flex-col gap-2 pt-1">
                {!getStoredUser() && (
                  <button
                    type="button"
                    onClick={() => {
                      setAccessGateModal(null);
                      window.dispatchEvent(new CustomEvent('ngoinhaso:open-login'));
                    }}
                    className="w-full py-2.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold cursor-pointer transition-colors"
                  >
                    {accessGateModal.tier === 'paid' ? 'Đăng nhập tài khoản PRO' : 'Đăng nhập / Đăng ký miễn phí'}
                  </button>
                )}
                {accessGateModal.tier === 'paid' && (
                  <a
                    href="/gioi-thieu"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold text-center transition-colors"
                  >
                    👑 Liên hệ nâng cấp gói PRO ↗
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setAccessGateModal(null)}
                  className="w-full py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-semibold cursor-pointer"
                >
                  Để sau
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }
);

House3DViewer.displayName = 'House3DViewer';
