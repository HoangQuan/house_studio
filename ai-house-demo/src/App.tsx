import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Box,
  Building2,
  Calculator,
  Car,
  Check,
  ChevronLeft,
  ChevronRight,
  DoorOpen,
  Download,
  FilePlus2,
  FileUp,
  FolderOpen,
  Globe,
  HardHat,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  Loader2,
  Lock,
  Maximize2,
  MessageCircle,
  Mic,
  MicOff,
  Minimize2,
  Moon,
  Paintbrush,
  Pencil,
  Redo2,
  RotateCcw,
  Save,
  Send,
  Share2,
  Shield,
  Sparkles,
  Sun,
  Sunset,
  Trash2,
  Undo2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { AboutContactPage } from './components/AboutContactPage';
import { RoomDecorPage } from './components/RoomDecorPage';
import { AdminPage } from './components/AdminPage';
import { AIDesigningOverlay } from './components/AIDesigningOverlay';
import { ClientProgressPage } from './components/ClientProgressPage';
import { CompanyPortalPage } from './components/CompanyPortalPage';
import { Floorplan2DViewer } from './components/Floorplan2DViewer';
import { DesignDetailPage } from './components/DesignDetailPage';
import { HomePage } from './components/HomePage';
import { House3DViewer, House3DViewerHandle } from './components/House3DViewer';
import { LandPolygonEditor } from './components/LandPolygonEditor';
import { LoginModal } from './components/LoginModal';
import { ProfilePage } from './components/ProfilePage';
import {
  AdminTemplateItem,
  adminUpdateTemplate,
  AuthUser,
  clearAuthSession,
  fetchMeApi,
  getStoredUser,
} from './services/authApi';
import { initGA, trackEvent, trackPageView } from './utils/analytics';
import { applyPageSEO } from './utils/seo';
import {
  createSampleLandPhotoDataUrl,
  DEFAULT_PAINT_CONFIG,
  getRecommendedLandPreset,
  LandPhotoPreset,
  PAINT_PRESETS,
  PAINT_SWATCHES,
  PAINT_ZONE_LABELS,
  REAL_LAND_PHOTOS,
} from './data/paintPalettes';
import { FACADE_STYLE_LABELS, getFacadeStyleInfo, HOUSE_TEMPLATES, HouseTemplate } from './data/houseTemplates';
import {
  analyzeInitialDesignPrompt,
  chatAndPatchHouse,
  CompositeAngleMode,
  generateLandComposite,
} from './services/geminiService';
import { isChatCompositeImageIntent } from './utils/chatIntent';
import {
  CompositeGalleryItem,
  fetchDesignFromBackend,
  fetchPublicCatalogAssets,
  fetchPublicPricingMaterials,
  fetchPublicTemplates,
  getGuestSessionId,
  getSavedServerDesignId,
  PublicCatalogAssetRow,
  PublicPricingMaterial,
  renameDesignApi,
  setSavedServerDesignId,
  syncDesignToBackend,
} from './services/backendApi';
import {
  ArchitecturalConcept,
  CameraViewMode,
  CatalogItemKind,
  ChatMessage,
  FacadeStyle,
  HouseConfig,
  HouseConfigPatch,
  HouseStyle,
  LightingMode,
  PaintBrand,
  PaintSwatch,
  PaintZone,
  RoofType,
  RoomType,
} from './types/house';
import { calculatePaintEstimate, formatVND, formatVNDExact, generateFloorSummaries, validateDesignForSave } from './utils/calculations';
import { createRectPolygon, getActualFrontageWidth, getPolygonBounds, isIrregularLandPolygon } from './utils/landPolygon';
import {
  DEFAULT_OPTIMIZER_WEIGHTS,
  generateIrregularParetoOptions,
  OptimizerWeights,
  ParetoProfileId,
} from './utils/layoutEngine/irregularOptimizer';
import { getSolverFeatureFlags, setSolverFeatureFlags } from './utils/solverV2/featureFlags';
import {
  applyRoomActionsWithValidation,
  computeBuildingLayout,
  getFloorRoomSpecs,
  sanitizeOrphanedTumWindows,
  validateArchitecturalJson,
} from './utils/roomLayout';
import { tryAttachEnsuiteWcSafely, tryFlipEnsuiteSideSafely, trySafeRoomSwap, trySafeStairDepthPosition } from './utils/safeLayoutOps';
import { computeAuxiliaryFloorLayouts, houseConfigToProgram, routeProgram } from './utils/layoutEngine';
import {
  createCompactThumbnail,
  deleteSavedDesign,
  exportDesignAsJson,
  listSavedDesigns,
  loadAutoDraft,
  loadAutoDraftMessages,
  saveAutoDraft,
  saveAutoDraftMessages,
  SavedDesign,
  upsertSavedDesign,
} from './utils/storage';

const INITIAL_CONFIG: HouseConfig = {
  landWidth: 5,
  landDepth: 16,
  frontSetback: 3,
  floors: 3,
  floorHeight: 3.4,
  bedrooms: 3,
  bathrooms: 2,
  style: 'modern',
  facadeStyle: 'modern-box',
  studioBackdrop: 'garden',
  roofType: 'flat',
  hasBalcony: true,
  hasWoodSlats: true,
  hasGate: true,
  hasGarden: true,
  hasGarage: false,
  hasCar: false,
  hasPool: false,
  hasRooftopGarden: false,
  interiorWallColor: '#F7F4EC',
  interior: {
    tvOn: true,
    tvChannel: 'nature',
    tvMount: 'wall',
    tvSizeInch: 75,
    sofaStyle: 'l-shape',
    sofaColor: '#6E7B85',
    bedStyle: 'modern',
    bedColor: '#A38F78',
    kitchenCabinetColor: '#F2EFE9',
    floorTile: 'marble-white',
    doorOpen: false,
    doorMechanism: 'swing',
    doorMaterial: 'glass-alu',
    doorWidth: 2.6,
    doorHeight: 2.55,
    windowOpen: false,
    windowMechanism: 'casement',
    windowFrameColor: '#26292E',
    windowGlassTint: 'clear-blue',
    lightsOn: true,
    lightFixtureStyle: 'modern-ring',
    bulbType: 'warm-3000k',
    lightIntensity: 1.15,
  },
  openPlanLiving: true,
  stairPosition: 'left',
  stairMaterial: 'concrete',
  stairRailing: 'glass',
  windowStyle: 'large',
  sideWindowCount: 2,
  frontExtraWindows: false,
  paint: DEFAULT_PAINT_CONFIG,
  lighting: 'day',
  userNotes: 'Nhà 3 tầng hiện đại, có sân để xe, thoáng sáng, 3 phòng ngủ',
};

const INITIAL_WELCOME_CHAT_CONTENT =
  'Xin chào! Mình là trợ lý kiến trúc AI. Bạn cứ nhập yêu cầu tự nhiên như "đổi sang mái Nhật", "tăng lên 3 tầng", "sơn màu kem ấm" hoặc "phối màu hợp mệnh Mộc" — mô hình 3D sẽ cập nhật ngay lập tức!';

interface PreviousDesignSnapshot {
  config: HouseConfig;
  concept: ArchitecturalConcept | null;
  messages: ChatMessage[];
  name: string;
  currentDesignId: string | null;
  serverDesignId: string | null;
  isPublic: boolean;
  thumbnail: string;
  hasUnsavedChanges: boolean;
  capturedAt: number;
}

function hasMeaningfulDraftDiff(draft: HouseConfig): boolean {
  if (
    Math.abs(draft.landWidth - INITIAL_CONFIG.landWidth) > 0.05 ||
    Math.abs(draft.landDepth - INITIAL_CONFIG.landDepth) > 0.05 ||
    Math.abs(draft.frontSetback - INITIAL_CONFIG.frontSetback) > 0.05 ||
    draft.floors !== INITIAL_CONFIG.floors ||
    draft.bedrooms !== INITIAL_CONFIG.bedrooms ||
    draft.bathrooms !== INITIAL_CONFIG.bathrooms ||
    draft.style !== INITIAL_CONFIG.style ||
    draft.roofType !== INITIAL_CONFIG.roofType ||
    (draft.houseShape || 'rectangle') !== 'rectangle' ||
    (draft.facadeStyle || 'modern-box') !== INITIAL_CONFIG.facadeStyle ||
    Boolean(draft.hasGarage) ||
    Boolean(draft.hasPool) ||
    Boolean(draft.hasBasement) ||
    Boolean(draft.hasMezzanine) ||
    Boolean(draft.hasElevator) ||
    Boolean(draft.landPolygon && draft.landPolygon.length >= 3) ||
    Boolean(draft.floorOverrides && Object.keys(draft.floorOverrides).length > 0) ||
    Boolean(draft.customRoomsByFloor && Object.keys(draft.customRoomsByFloor).length > 0) ||
    Boolean(draft.roomSwapsByFloor && Object.keys(draft.roomSwapsByFloor).length > 0) ||
    Boolean(draft.stairDepthPosition && draft.stairDepthPosition !== 'middle') ||
    Boolean(draft.interior?.placedItems && draft.interior.placedItems.length > 0) ||
    (draft.userNotes || '').trim() !== INITIAL_CONFIG.userNotes.trim() ||
    draft.paint?.mainWall?.hex !== INITIAL_CONFIG.paint.mainWall.hex ||
    draft.paint?.accentWall?.hex !== INITIAL_CONFIG.paint.accentWall.hex ||
    draft.paint?.roof?.hex !== INITIAL_CONFIG.paint.roof.hex
  ) {
    return true;
  }
  return false;
}

const STEPS = [
  { id: 1, label: 'Khu đất & Yêu cầu', icon: Upload },
  { id: 2, label: 'Ý tưởng 3D & Ghép đất', icon: Building2 },
  { id: 3, label: 'Phối màu sơn', icon: Paintbrush },
  { id: 4, label: 'Tóm tắt & Dự toán', icon: Calculator },
];

function applyConfigPatch(prev: HouseConfig, patch: HouseConfigPatch): { nextConfig: HouseConfig; realAppliedNotes: string[] } {
  const nextPaint = { ...prev.paint };
  const realAppliedNotes: string[] = [];

  if (patch.paint) {
    (Object.keys(patch.paint) as PaintZone[]).forEach((zone) => {
      const val = patch.paint?.[zone];
      if (!val) return;
      if (typeof val === 'string') {
        const matched = PAINT_SWATCHES.find((s) => s.hex.toLowerCase() === val.toLowerCase());
        nextPaint[zone] = matched || {
          id: `custom-${zone}-${val}`,
          brand: 'Dulux',
          code: val.toUpperCase(),
          name: `Màu AI gợi ý (${val.toUpperCase()})`,
          hex: val,
          tone: 'neutral',
        };
      } else {
        nextPaint[zone] = val;
      }
      realAppliedNotes.push(`Đổi màu ${PAINT_ZONE_LABELS[zone].label}`);
    });
  }

  const { roomActions, furnitureActions, paint: _paint, interior: interiorPatch, ...restPatch } = patch;
  // If a patch sets new rectangular dimensions (landWidth/landDepth) without providing a new landPolygon,
  // or explicitly clears landPolygon, NEVER leak an old irregular polygon from a previous design!
  const dimChangedWithoutNewPoly =
    restPatch.landPolygon === undefined &&
    (('landPolygon' in restPatch) ||
      (restPatch.landWidth !== undefined && Math.abs(restPatch.landWidth - prev.landWidth) > 0.15) ||
      (restPatch.landDepth !== undefined && Math.abs(restPatch.landDepth - prev.landDepth) > 0.15));
  let merged: HouseConfig = {
    ...prev,
    ...restPatch,
    ...(dimChangedWithoutNewPoly ? { landPolygon: undefined } : {}),
    paint: nextPaint,
    interior: interiorPatch
      ? {
          ...(prev.interior || INITIAL_CONFIG.interior),
          ...interiorPatch,
        }
      : prev.interior,
  };

  if (Object.keys(restPatch).length > 0) {
    if (restPatch.floors && restPatch.floors !== prev.floors) realAppliedNotes.push(`Đổi thành ${restPatch.floors} tầng`);
    if (restPatch.roofType && restPatch.roofType !== prev.roofType) realAppliedNotes.push(`Đổi kiểu mái`);
    if (restPatch.tumStyle && restPatch.tumStyle !== prev.tumStyle) realAppliedNotes.push(`Đổi kiểu tầng Tum (${restPatch.tumStyle})`);
    if (restPatch.facadeStyle && restPatch.facadeStyle !== prev.facadeStyle) {
      realAppliedNotes.push(`Đổi mặt tiền: ${getFacadeStyleInfo(restPatch.facadeStyle).label}`);
    }
    if (restPatch.floorOverrides) realAppliedNotes.push(`Cập nhật văng sàn / tường tầng`);
    if (restPatch.stairPosition && restPatch.stairPosition !== prev.stairPosition) realAppliedNotes.push(`Dời cầu thang`);
    if (restPatch.stairMaterial && restPatch.stairMaterial !== prev.stairMaterial) realAppliedNotes.push(`Đổi chất liệu cầu thang`);
    if (restPatch.stairRailing && restPatch.stairRailing !== prev.stairRailing) realAppliedNotes.push(`Đổi lan can cầu thang`);
    if (restPatch.hasCar && !prev.hasCar) realAppliedNotes.push(`Thêm ô tô 3D`);
    if (restPatch.hasGarage && !prev.hasGarage) realAppliedNotes.push(`Thêm gara có mái che`);
    if (restPatch.hasPool && !prev.hasPool) realAppliedNotes.push(`Thêm hồ bơi`);
    if (restPatch.hasBasement !== undefined && restPatch.hasBasement !== prev.hasBasement) {
      realAppliedNotes.push(restPatch.hasBasement ? `Thêm tầng bán hầm để xe` : `Bỏ tầng bán hầm`);
    }
    if (restPatch.hasMezzanine !== undefined && restPatch.hasMezzanine !== prev.hasMezzanine) {
      realAppliedNotes.push(restPatch.hasMezzanine ? `Thêm tầng lửng thông tầng` : `Bỏ tầng lửng`);
    }
    if (restPatch.hasElevator !== undefined && restPatch.hasElevator !== prev.hasElevator) {
      realAppliedNotes.push(restPatch.hasElevator ? `Thêm Thang máy gia đình xuyên tầng` : `Bỏ thang máy gia đình`);
    }
    if (restPatch.dualFrontFacade !== undefined && restPatch.dualFrontFacade !== prev.dualFrontFacade) {
      realAppliedNotes.push(restPatch.dualFrontFacade ? `Bật kiến trúc 2 mặt tiền trước – sau đối xứng` : `Tắt chế độ 2 mặt tiền`);
    }
    if (restPatch.rearSetback !== undefined && restPatch.rearSetback !== prev.rearSetback) {
      realAppliedNotes.push(restPatch.rearSetback === 0 ? `Xây sát ranh hậu (lùi sau 0m)` : `Đặt khoảng lùi sau ${restPatch.rearSetback}m`);
    }
    if (restPatch.hasSolarPanels !== undefined && restPatch.hasSolarPanels !== prev.hasSolarPanels) {
      realAppliedNotes.push(restPatch.hasSolarPanels ? `Lắp tấm pin năng lượng mặt trời trên mái` : `Gỡ tấm pin mặt trời`);
    }
    if (restPatch.houseShape && restPatch.houseShape !== prev.houseShape) {
      realAppliedNotes.push(restPatch.houseShape === 'l-shape' ? `Chuyển sang dáng Nhà chữ L` : `Chuyển sang dáng Nhà vuông/ống`);
    }
    if (restPatch.sideWindowCount !== undefined && restPatch.sideWindowCount !== prev.sideWindowCount) {
      realAppliedNotes.push(`Cập nhật ${restPatch.sideWindowCount} cửa sổ/bên`);
    }
    if (restPatch.frontExtraWindows !== undefined && restPatch.frontExtraWindows !== prev.frontExtraWindows) {
      realAppliedNotes.push(restPatch.frontExtraWindows ? `Mở thêm cửa sổ mặt tiền` : `Đóng bớt cửa sổ phụ mặt tiền`);
    }
    if (restPatch.interiorWallColor && restPatch.interiorWallColor !== prev.interiorWallColor) {
      realAppliedNotes.push(`Đổi màu sơn tường trong nhà (${restPatch.interiorWallColor})`);
    }
  }

  if (interiorPatch) {
    const prevInt = prev.interior || INITIAL_CONFIG.interior;
    if (interiorPatch.hallwayWidth != null && interiorPatch.hallwayWidth !== prevInt.hallwayWidth) {
      realAppliedNotes.push(`Đổi chiều rộng hành lang thành ${interiorPatch.hallwayWidth}m`);
    }
    if (interiorPatch.wcWidth != null && interiorPatch.wcWidth !== prevInt.wcWidth) {
      realAppliedNotes.push(`Đổi kích thước WC thành ${interiorPatch.wcWidth}m`);
    }
    if (interiorPatch.balconyRailingStyle && interiorPatch.balconyRailingStyle !== prevInt.balconyRailingStyle) {
      const lbl =
        interiorPatch.balconyRailingStyle === 'glass'
          ? 'Lan can kính cường lực'
          : interiorPatch.balconyRailingStyle === 'iron'
          ? 'Lan can sắt sơn tĩnh điện'
          : 'Lan can gỗ';
      realAppliedNotes.push(`Đổi kiểu lan can ban công/sân thượng: ${lbl}`);
    }
    if (interiorPatch.tvMount && interiorPatch.tvMount !== prevInt.tvMount) {
      realAppliedNotes.push(
        interiorPatch.tvMount === 'wall' ? `Chuyển Tivi sang dạng treo / dán tường` : `Chuyển Tivi sang đặt kệ đứng`
      );
    }
    const hasOtherInteriorDiff = Object.entries(interiorPatch).some(
      ([k, v]) =>
        k !== 'hallwayWidth' &&
        k !== 'wcWidth' &&
        k !== 'balconyRailingStyle' &&
        JSON.stringify((prevInt as unknown as Record<string, unknown>)[k]) !== JSON.stringify(v)
    );
    if (hasOtherInteriorDiff) {
      realAppliedNotes.push(`Cập nhật nội thất (TV / Cửa / Sàn / Vật liệu)`);
    }
  }

  if (roomActions && roomActions.length > 0) {
    const res = applyRoomActionsWithValidation(merged, roomActions);
    merged = res.nextConfig;
    realAppliedNotes.push(...res.appliedNotes);
  }

  if (furnitureActions && furnitureActions.length > 0) {
    const layoutsNow = computeBuildingLayout(merged);
    let auxMezNow = merged.hasMezzanine ? computeAuxiliaryFloorLayouts(merged).mezzanine : undefined;
    const prevInterior = merged.interior || INITIAL_CONFIG.interior;
    let nextPlaced = [...(prevInterior.placedItems || [])];

    const WALL_SNAPPED_KINDS = new Set([
      'tv-wall',
      'tv-set',
      'ac-unit',
      'wardrobe',
      'wardrobe-glass',
      'bookshelf',
      'altar-cabinet',
      'wine-cabinet',
      'wall-mirror',
      'fridge',
    ]);

    for (const fa of furnitureActions) {
      // Prevent duplicate standalone elevator when built-in multi-floor elevator shaft (`hasElevator: true`) is already active!
      if (fa.action === 'add' && fa.kind === 'elevator' && merged.hasElevator) {
        continue;
      }
      const rawFl = fa.floor as unknown;
      const isMezReq =
        rawFl === 1.5 ||
        String(rawFl ?? '').trim() === '1.5' ||
        /lửng|lung|mezz/i.test(String(rawFl ?? '')) ||
        /lửng|lung|mezz/i.test(fa.roomMatch || '');
      if (isMezReq && !merged.hasMezzanine) {
        merged = { ...merged, hasMezzanine: true };
        auxMezNow = computeAuxiliaryFloorLayouts(merged).mezzanine;
      }
      const targetFl =
        isMezReq && merged.hasMezzanine
          ? 1.5
          : Math.max(1, Math.min(merged.floors, Math.round(Number(fa.floor) || 1)));

      if (fa.action === 'remove') {
        const beforeLen = nextPlaced.length;
        nextPlaced = nextPlaced.filter((it) => !(it.kind === fa.kind && (!fa.floor || it.floor === targetFl)));
        if (nextPlaced.length < beforeLen) {
          realAppliedNotes.push(
            `Đã xóa ${fa.label || fa.kind} (${targetFl === 1.5 ? 'Tầng lửng' : `Tầng ${targetFl}`})`
          );
        }
        continue;
      }

      // Find best matching room on the target floor (supports fuzzy Vietnamese names like "phòng ăn" -> "Bếp & Phòng ăn")
      const floorObj = targetFl === 1.5 ? auxMezNow : layoutsNow.find((fl) => fl.floor === targetFl);
      const roomsOnFloor = (floorObj?.rooms || []).filter(
        (r) => r.type !== 'skylight' && !(targetFl === 1.5 && /thông tầng/i.test(r.label))
      );
      const matchStr = (fa.roomMatch || '').toLowerCase();
      let matchedRoom = roomsOnFloor.find((r) => {
        if (!matchStr) return false;
        const lbl = r.label.toLowerCase();
        if (lbl.includes(matchStr)) return true;
        if (/ăn|bếp/.test(matchStr) && r.type === 'kitchen') return true;
        if (/khách/.test(matchStr) && r.type === 'living') return true;
        if (/ngủ|master/.test(matchStr) && (r.type === 'bedroom' || r.type === 'kids')) return true;
        if (/thờ/.test(matchStr) && r.type === 'altar') return true;
        if (/làm việc|đọc sách|học/.test(matchStr) && r.type === 'study') return true;
        if (/wc|vệ sinh|tắm/.test(matchStr) && r.type === 'bathroom') return true;
        if (/sân thượng|sân phơi|ban công/.test(matchStr) && (r.type === 'balcony' || r.type === 'laundry')) return true;
        if (/kho|để đồ/.test(matchStr) && r.type === 'storage') return true;
        return false;
      });
      if (!matchedRoom && roomsOnFloor.length > 0) {
        matchedRoom = roomsOnFloor[0];
      }

      const count = Math.max(1, Math.min(4, Math.round(fa.count || 1)));
      const isWallSnapped = WALL_SNAPPED_KINDS.has(fa.kind);

      for (let ci = 0; ci < count; ci++) {
        let px = matchedRoom ? matchedRoom.cx : 0;
        let pz = matchedRoom ? matchedRoom.cz : 0;
        let rotY = 0;

        if (matchedRoom) {
          const halfW = matchedRoom.width / 2;
          const halfD = matchedRoom.depth / 2;
          const side = fa.wallSide || (isWallSnapped ? 'left' : 'center');
          const inset = fa.kind === 'tv-wall' || fa.kind === 'ac-unit' || fa.kind === 'wall-mirror' ? 0.14 : 0.34;
          if (side === 'left') {
            px = matchedRoom.cx - Math.max(0.25, halfW - inset);
            pz = matchedRoom.cz + (ci - (count - 1) / 2) * 0.85;
            rotY = Math.PI / 2;
          } else if (side === 'right') {
            px = matchedRoom.cx + Math.max(0.25, halfW - inset);
            pz = matchedRoom.cz + (ci - (count - 1) / 2) * 0.85;
            rotY = -Math.PI / 2;
          } else if (side === 'back') {
            px = matchedRoom.cx + (ci - (count - 1) / 2) * 0.85;
            pz = matchedRoom.cz - Math.max(0.25, halfD - inset);
            rotY = 0;
          } else if (side === 'front') {
            px = matchedRoom.cx + (ci - (count - 1) / 2) * 0.85;
            pz = matchedRoom.cz + Math.max(0.25, halfD - inset);
            rotY = Math.PI;
          } else {
            const sameFloorCount = nextPlaced.filter((it) => it.floor === targetFl).length;
            px = matchedRoom.cx + ((sameFloorCount % 3) - 1) * 0.55;
            pz = matchedRoom.cz + (Math.floor(sameFloorCount / 3) % 2) * 0.5;
          }
        }

        nextPlaced.push({
          id: `ai-${fa.kind}-${Date.now()}-${Math.floor(Math.random() * 10000)}-${ci}`,
          kind: fa.kind as CatalogItemKind,
          label: fa.label || fa.kind,
          floor: targetFl,
          x: Math.round(px * 100) / 100,
          z: Math.round(pz * 100) / 100,
          rotY,
          color: fa.color,
          powerOn: fa.kind === 'tv-wall' || fa.kind === 'tv-set' || fa.kind === 'tv-rolling' || fa.kind === 'ac-unit',
          scaleW: 1,
        });
      }

      const flLabel = targetFl === 1.5 ? 'Tầng lửng' : `Tầng ${targetFl}`;
      realAppliedNotes.push(
        `Thêm ${count > 1 ? `${count}× ` : ''}${fa.label || fa.kind} vào ${matchedRoom ? matchedRoom.label : flLabel} (${flLabel})`
      );
    }

    merged = {
      ...merged,
      interior: {
        ...prevInterior,
        placedItems: nextPlaced,
      },
    };
  }

  return { nextConfig: merged, realAppliedNotes };
}

interface DimensionInputProps {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (val: number) => void;
}

function DimensionInput({ label, value, min, max, onChange }: DimensionInputProps) {
  const [text, setText] = useState(String(value));
  const [isFocused, setIsFocused] = useState(false);

  useEffect(() => {
    if (!isFocused) {
      setText(String(value));
    }
  }, [value, isFocused]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value.replace(',', '.');
    if (raw === '' || /^\d*\.?\d*$/.test(raw)) {
      setText(raw);
      const parsed = parseFloat(raw);
      if (!Number.isNaN(parsed) && parsed >= min && parsed <= max) {
        onChange(parsed);
      }
    }
  };

  const handleBlur = () => {
    setIsFocused(false);
    const parsed = parseFloat(text);
    const clamped = Number.isNaN(parsed) ? min : Math.min(max, Math.max(min, parsed));
    onChange(clamped);
    setText(String(clamped));
  };

  return (
    <label className="block bg-stone-50 px-2.5 py-1.5 rounded-xl border border-stone-200 focus-within:border-stone-500 focus-within:bg-white transition-colors">
      <span className="text-[10px] font-medium text-stone-500 block leading-tight">{label}</span>
      <input
        type="text"
        inputMode="decimal"
        value={text}
        onFocus={() => setIsFocused(true)}
        onChange={handleChange}
        onBlur={handleBlur}
        className="mt-0.5 w-full bg-transparent text-sm sm:text-base font-bold text-stone-900 focus:outline-none"
      />
    </label>
  );
}

const MAX_HISTORY = 60;
const HISTORY_COALESCE_MS = 450;

export default function App() {
  const [routePath, setRoutePath] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.pathname || '/' : '/'
  );
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(() => getStoredUser());
  const [showLoginModal, setShowLoginModal] = useState(false);

  useEffect(() => {
    fetchMeApi().then((u) => {
      if (u) setCurrentUser(u);
    });
  }, []);
  const navigate = useCallback((nextPath: string) => {
    if (typeof window !== 'undefined' && window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setRoutePath(nextPath);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    const onPopState = () => setRoutePath(window.location.pathname || '/');
    const onOpenLoginEvent = () => setShowLoginModal(true);
    const onContractorTrialWelcome = () => {
      setShowLoginModal(false);
      navigate('/company');
    };
    window.addEventListener('popstate', onPopState);
    window.addEventListener('ngoinhaso:open-login', onOpenLoginEvent);
    window.addEventListener('ngoinhaso:contractor-trial-welcome', onContractorTrialWelcome);
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('ngoinhaso:open-login', onOpenLoginEvent);
      window.removeEventListener('ngoinhaso:contractor-trial-welcome', onContractorTrialWelcome);
    };
  }, [navigate]);

  useEffect(() => {
    initGA();
  }, []);

  useEffect(() => {
    trackPageView(routePath);
    if (routePath === '/studio') {
      applyPageSEO({
        title: 'Trình thiết kế nhà 3D Studio — Ngôi Nhà Số',
        description:
          'Thiết kế nhà 3D tương tác bằng tiếng Việt cùng Kiến trúc sư AI: xem mặt cắt từng tầng, kéo tường, đặt nội thất, phối màu sơn Dulux/Jotun/Nippon và ghép ảnh khu đất thật.',
        canonicalPath: '/studio',
      });
    }
  }, [routePath]);

  const [step, setStep] = useState<number>(() => {
    try {
      const raw = sessionStorage.getItem('ai-house-demo:studio-ui-v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (typeof parsed.step === 'number' && parsed.step >= 1 && parsed.step <= 4) return parsed.step;
      }
    } catch {
      // ignore
    }
    return 1;
  });
  const [showAdvancedStep1, setShowAdvancedStep1] = useState<boolean>(false);
  const lastEditTimeRef = useRef<number>(0);
  const [history, setHistory] = useState<{
    past: HouseConfig[];
    present: HouseConfig;
    future: HouseConfig[];
  }>(() => {
    const draft = loadAutoDraft();
    const initial = draft ? { ...INITIAL_CONFIG, ...draft, studioBackdrop: 'garden' as const } : INITIAL_CONFIG;
    return { past: [], present: initial, future: [] };
  });

  const config = history.present;
  const canUndo = history.past.length > 0;
  const canRedo = history.future.length > 0;

  const setConfig = useCallback((updater: React.SetStateAction<HouseConfig>) => {
    const now = Date.now();
    setHistory((prev) => {
      const next = typeof updater === 'function' ? updater(prev.present) : updater;
      if (next === prev.present) return prev;
      // Coalesce rapid continuous edits (wall/furniture dragging, sliders) within 450ms into a single undo step
      const shouldCoalesce = now - lastEditTimeRef.current < HISTORY_COALESCE_MS && prev.past.length > 0;
      lastEditTimeRef.current = now;
      if (shouldCoalesce) {
        return {
          past: prev.past,
          present: next,
          future: [],
        };
      }
      const nextPast = [...prev.past, prev.present];
      if (nextPast.length > MAX_HISTORY) nextPast.shift();
      return {
        past: nextPast,
        present: next,
        future: [],
      };
    });
  }, []);

  const handleUndo = useCallback(() => {
    lastEditTimeRef.current = 0;
    setHistory((prev) => {
      if (prev.past.length === 0) return prev;
      const previous = prev.past[prev.past.length - 1];
      return {
        past: prev.past.slice(0, -1),
        present: previous,
        future: [prev.present, ...prev.future].slice(0, MAX_HISTORY),
      };
    });
  }, []);

  const handleRedo = useCallback(() => {
    lastEditTimeRef.current = 0;
    setHistory((prev) => {
      if (prev.future.length === 0) return prev;
      const [next, ...restFuture] = prev.future;
      return {
        past: [...prev.past, prev.present].slice(-MAX_HISTORY),
        present: next,
        future: restFuture,
      };
    });
  }, []);
  const [savedDesigns, setSavedDesigns] = useState<SavedDesign[]>(() => listSavedDesigns());
  const [currentDesignId, setCurrentDesignId] = useState<string | null>(() => {
    const draft = loadAutoDraft();
    if (!draft) return null;
    const draftSig = JSON.stringify({ ...INITIAL_CONFIG, ...draft, studioBackdrop: 'garden' as const });
    const matched = listSavedDesigns().find(
      (d) => JSON.stringify({ ...INITIAL_CONFIG, ...d.config, studioBackdrop: 'garden' as const }) === draftSig
    );
    return matched?.id ?? null;
  });
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [lastSavedConfigSig, setLastSavedConfigSig] = useState<string | null>(() => {
    const draft = loadAutoDraft();
    if (!draft) return null;
    const draftSig = JSON.stringify({ ...INITIAL_CONFIG, ...draft, studioBackdrop: 'garden' as const });
    const matched = listSavedDesigns().find(
      (d) => JSON.stringify({ ...INITIAL_CONFIG, ...d.config, studioBackdrop: 'garden' as const }) === draftSig
    );
    return matched ? draftSig : null;
  });
  const [saveSuccessInfo, setSaveSuccessInfo] = useState<{
    name: string;
    shareUrl: string;
    designId: string | null;
  } | null>(null);
  const [copiedSaveShareLink, setCopiedSaveShareLink] = useState(false);
  const [showLibraryModal, setShowLibraryModal] = useState(false);
  const [showAiDraftReadyDialog, setShowAiDraftReadyDialog] = useState(false);
  const [saveNameInput, setSaveNameInput] = useState(() => {
    const draft = loadAutoDraft();
    if (!draft) return '';
    const draftSig = JSON.stringify({ ...INITIAL_CONFIG, ...draft, studioBackdrop: 'garden' as const });
    const matched = listSavedDesigns().find(
      (d) => JSON.stringify({ ...INITIAL_CONFIG, ...d.config, studioBackdrop: 'garden' as const }) === draftSig
    );
    return matched?.name ?? '';
  });
  const step1TouchedFieldsRef = useRef<Set<string>>(new Set());
  const step1TemplateAppliedRef = useRef<boolean>(false);
  const step1UploadedLandPhotoRef = useRef<boolean>(false);
  const [previousDesignSnapshot, setPreviousDesignSnapshot] = useState<PreviousDesignSnapshot | null>(() => {
    const draft = loadAutoDraft();
    const srvId = getSavedServerDesignId();
    if (!draft) return null;
    const restored: HouseConfig = { ...INITIAL_CONFIG, ...draft, studioBackdrop: 'garden' as const };
    if (!srvId && !hasMeaningfulDraftDiff(restored)) return null;
    const restoredSig = JSON.stringify(restored);
    const matched = listSavedDesigns().find(
      (d) => JSON.stringify({ ...INITIAL_CONFIG, ...d.config, studioBackdrop: 'garden' as const }) === restoredSig
    );
    return {
      config: restored,
      concept: null,
      messages: matched?.messages?.length
        ? matched.messages
        : [{ id: 'welcome', role: 'assistant', content: INITIAL_WELCOME_CHAT_CONTENT, timestamp: Date.now() }],
      name: matched?.name || `Nhà ${restored.floors} tầng ${restored.landWidth}×${restored.landDepth}m`,
      currentDesignId: matched?.id ?? null,
      serverDesignId: srvId,
      isPublic: false,
      thumbnail: matched?.thumbnail || '',
      hasUnsavedChanges: !matched,
      capturedAt: matched?.savedAt || Date.now(),
    };
  });
  const [newDesignConfirmMode, setNewDesignConfirmMode] = useState<'generate' | 'reset' | null>(null);
  const [oldDesignSaveNameInput, setOldDesignSaveNameInput] = useState('');
  const [isSavingOldDesign, setIsSavingOldDesign] = useState(false);
  const [oldDesignSaveError, setOldDesignSaveError] = useState<string | null>(null);
  const [isRenamingStudioTitle, setIsRenamingStudioTitle] = useState(false);
  const [studioTitleDraft, setStudioTitleDraft] = useState('');
  const [renamingLocalId, setRenamingLocalId] = useState<string | null>(null);
  const [renamingLocalDraft, setRenamingLocalDraft] = useState('');
  const [renamingRoomTarget, setRenamingRoomTarget] = useState<{
    id: string;
    floor: number;
    label: string;
    type: HouseConfig['customRoomsByFloor'] extends Record<number, Array<{ type: infer T }>> | undefined ? T : never;
  } | null>(null);
  const [renamingRoomDraft, setRenamingRoomDraft] = useState('');
  const [renamingRoomType, setRenamingRoomType] = useState<RoomType>('living');
  const [swappingRoomSource, setSwappingRoomSource] = useState<{ id: string; floor: number; label: string; type: RoomType } | null>(null);
  const [layoutGuardAlert, setLayoutGuardAlert] = useState<string | null>(null);
  const [lightboxImageUrl, setLightboxImageUrl] = useState<string | null>(null);
  const [facadeAccessModal, setFacadeAccessModal] = useState<{ tier: 'login' | 'paid'; label: string } | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [landPhoto, setLandPhoto] = useState<string>(() => createSampleLandPhotoDataUrl('open'));
  const [hasCustomLandPhoto, setHasCustomLandPhoto] = useState<boolean>(false);
  const [compositeImage, setCompositeImage] = useState<string>('');
  const [compositeGallery, setCompositeGallery] = useState<CompositeGalleryItem[]>([]);
  const [compositeNote, setCompositeNote] = useState<string>('');
  const [compositeAngle, setCompositeAngle] = useState<CompositeAngleMode>('front');
  const [savingChatCompositeUrl, setSavingChatCompositeUrl] = useState<string | null>(null);
  const [savedChatCompositeUrls, setSavedChatCompositeUrls] = useState<Record<string, boolean>>({});
  const [viewMode, setViewMode] = useState<'3d' | '2d' | 'composite'>(() => {
    try {
      const raw = sessionStorage.getItem('ai-house-demo:studio-ui-v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed.viewMode === '3d' || parsed.viewMode === '2d' || parsed.viewMode === 'composite') return parsed.viewMode;
      }
    } catch {
      // ignore
    }
    return '3d';
  });
  const [step1LeftTab, setStep1LeftTab] = useState<'photo' | 'draw2d'>('photo');
  const [showMobileLandPanel, setShowMobileLandPanel] = useState(false);
  const [templateFilter, setTemplateFilter] = useState<'all' | 'townhouse' | 'villa' | 'curved'>('all');
  const [liveTemplates, setLiveTemplates] = useState<HouseTemplate[]>(HOUSE_TEMPLATES);

  useEffect(() => {
    fetchPublicTemplates(true).then((list) => {
      if (list.length > 0) setLiveTemplates(list);
    });
  }, []);
  const [activeTemplateId, setActiveTemplateId] = useState<string | null>(null);
  const [adminEditingTemplate, setAdminEditingTemplate] = useState<AdminTemplateItem | null>(null);
  const [savingAdminTemplate, setSavingAdminTemplate] = useState(false);

  const openTemplateForAdminEdit = useCallback(
    (tpl: AdminTemplateItem) => {
      const staticFallback = HOUSE_TEMPLATES.find((ht) => ht.id === tpl.slug);
      const rawPreset = (tpl.preset_json || {}) as Partial<HouseConfig>;
      const fallbackPreset: Partial<HouseConfig> = staticFallback?.preset || {};
      const mergedCfg: HouseConfig = {
        ...INITIAL_CONFIG,
        ...fallbackPreset,
        ...rawPreset,
        paint: {
          ...INITIAL_CONFIG.paint,
          ...(fallbackPreset.paint || {}),
          ...(rawPreset.paint || {}),
        },
        interior: {
          ...INITIAL_CONFIG.interior,
          ...(fallbackPreset.interior || {}),
          ...(rawPreset.interior || {}),
        },
      };
      setConfig(mergedCfg);
      setActiveTemplateId(tpl.slug);
      setAdminEditingTemplate(tpl);
      setConcept({
        title: tpl.name,
        tagline: tpl.summary || '',
        highlights: [],
        colorStory: '',
        usedRealAI: false,
      });
      setStep(2);
      setViewMode('3d');
      setCameraViewMode('cutaway');
      setCutawayFloor(1);
      navigate('/studio');
    },
    [navigate]
  );

  const handleSaveAdminTemplateOverwrite = async () => {
    if (!adminEditingTemplate || savingAdminTemplate) return;
    setSavingAdminTemplate(true);
    try {
      const nextSpecs = `${config.landWidth}×${config.landDepth}m • ${config.floors} tầng • ${config.bedrooms} PN`;
      const updated = await adminUpdateTemplate(adminEditingTemplate.id, {
        ...adminEditingTemplate,
        specs_label: nextSpecs,
        main_hex: config.paint.mainWall.hex,
        accent_hex: config.paint.accentWall.hex,
        roof_hex: config.paint.roof.hex,
        preset_json: config as unknown as Record<string, unknown>,
      });
      setAdminEditingTemplate(updated);
      const refreshed = await fetchPublicTemplates(true);
      if (refreshed.length > 0) setLiveTemplates(refreshed);
      showToast(`✅ Đã lưu đè thiết kế mới cho mẫu gốc "${adminEditingTemplate.name}"!`);
    } catch (err) {
      showToast(`⚠️ ${err instanceof Error ? err.message : 'Lưu đè mẫu thất bại.'}`);
    } finally {
      setSavingAdminTemplate(false);
    }
  };
  const [concept, setConcept] = useState<ArchitecturalConcept | null>(null);
  const [isStartingFromStep1, setIsStartingFromStep1] = useState(false);
  const [cameraViewMode, setCameraViewMode] = useState<CameraViewMode>(() => {
    try {
      const raw = sessionStorage.getItem('ai-house-demo:studio-ui-v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed.cameraViewMode === 'exterior' || parsed.cameraViewMode === 'cutaway' || parsed.cameraViewMode === 'inside') {
          return parsed.cameraViewMode;
        }
      }
    } catch {
      // ignore
    }
    return 'exterior';
  });
  const [cutawayFloor, setCutawayFloor] = useState<number>(() => {
    try {
      const raw = sessionStorage.getItem('ai-house-demo:studio-ui-v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (typeof parsed.cutawayFloor === 'number' && parsed.cutawayFloor >= 1 && parsed.cutawayFloor <= 5) {
          return parsed.cutawayFloor;
        }
      }
    } catch {
      // ignore
    }
    return 1;
  });

  useEffect(() => {
    try {
      sessionStorage.setItem(
        'ai-house-demo:studio-ui-v1',
        JSON.stringify({ step, viewMode, cameraViewMode, cutawayFloor })
      );
    } catch {
      // ignore
    }
  }, [step, viewMode, cameraViewMode, cutawayFloor]);
  const [selectedRoomId, setSelectedRoomId] = useState<string>('f1-living');
  const [showBeforeLand, setShowBeforeLand] = useState(false);
  const [autoRotate, setAutoRotate] = useState(false);
  const [isPreviewFullscreen, setIsPreviewFullscreen] = useState(false);

  // Paint step states
  const [activePaintZone, setActivePaintZone] = useState<PaintZone>('mainWall');
  const [activeBrand, setActiveBrand] = useState<PaintBrand>('Dulux');

  // AI API Key & Model configured strictly via .env (end users never enter API keys)
  const apiKey = (import.meta.env.VITE_GEMINI_API_KEY as string | undefined)?.trim() || '';
  const [aiErrorBanner, setAiErrorBanner] = useState<string | null>(null);
  const renderTextWithContactLink = (text: string) => {
    const regex = /(liên hệ\s*admin)/gi;
    if (!regex.test(text)) return text;
    return text.split(/(liên hệ\s*admin)/gi).map((part, idx) =>
      /^liên hệ\s*admin$/i.test(part) ? (
        <a
          key={idx}
          href="/gioi-thieu"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-0.5 font-bold underline decoration-amber-600 text-amber-800 hover:text-amber-950 cursor-pointer"
        >
          {part}
        </a>
      ) : (
        <React.Fragment key={idx}>{part}</React.Fragment>
      )
    );
  };
  const [isGeneratingComposite, setIsGeneratingComposite] = useState(false);

  // Chat states
  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    const cached = loadAutoDraftMessages();
    if (cached && cached.length > 0) return cached;
    return [
      {
        id: 'welcome',
        role: 'assistant',
        content:
          'Xin chào! Mình là trợ lý kiến trúc AI. Bạn cứ nhập yêu cầu tự nhiên như "đổi sang mái Nhật", "tăng lên 3 tầng", "sơn màu kem ấm" hoặc "phối màu hợp mệnh Mộc" — mô hình 3D sẽ cập nhật ngay lập tức!',
        timestamp: Date.now(),
      },
    ];
  });
  const [chatInput, setChatInput] = useState('');
  const [isChatLoading, setIsChatLoading] = useState(false);
  const [isChatGeneratingImage, setIsChatGeneratingImage] = useState(false);
  const [isMobileChatOpen, setIsMobileChatOpen] = useState(false);
  const [unreadMobileChatCount, setUnreadMobileChatCount] = useState(0);
  const [highlightMobileChatFab, setHighlightMobileChatFab] = useState(false);
  const mobileChatHighlightTimerRef = useRef<number | null>(null);
  const [isVoiceListening, setIsVoiceListening] = useState(false);

  const viewerRef = useRef<House3DViewerHandle>(null);
  const chatScrollDesktopRef = useRef<HTMLDivElement>(null);
  const chatScrollMobileRef = useRef<HTMLDivElement>(null);
  const speechRecRef = useRef<{ stop: () => void } | null>(null);
  const prevMsgCountRef = useRef<number>(messages.length);
  const generateBtnRef = useRef<HTMLButtonElement>(null);
  const [highlightGenerateBtn, setHighlightGenerateBtn] = useState(false);
  const highlightTimerRef = useRef<number | null>(null);

  // Automatically match real-world land photo (Townhouse / Villa / Garden) when user hasn't uploaded or manually chosen a land preset
  const [manualLandPreset, setManualLandPreset] = useState<LandPhotoPreset | null>(null);
  useEffect(() => {
    if (hasCustomLandPhoto || manualLandPreset) return;
    const preset = getRecommendedLandPreset(config);
    const targetUrl = REAL_LAND_PHOTOS[preset].url;
    setLandPhoto((prev) => (prev !== targetUrl ? targetUrl : prev));
  }, [config.landWidth, config.floors, config.houseShape, hasCustomLandPhoto, manualLandPreset]);

  // Scroll ONLY inside the chat container (never yank the main mobile page down!)
  useEffect(() => {
    if (chatScrollDesktopRef.current) {
      chatScrollDesktopRef.current.scrollTop = chatScrollDesktopRef.current.scrollHeight;
    }
    if (chatScrollMobileRef.current) {
      chatScrollMobileRef.current.scrollTop = chatScrollMobileRef.current.scrollHeight;
    }
    if (messages.length > prevMsgCountRef.current) {
      const latest = messages[messages.length - 1];
      if (latest?.role === 'assistant' && !isMobileChatOpen) {
        setUnreadMobileChatCount((c) => Math.min(9, c + 1));
      }
    }
    prevMsgCountRef.current = messages.length;
  }, [messages, isMobileChatOpen]);

  // Always start at the top of the viewport when switching steps so 3D model is immediately visible on mobile
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [step]);

  // Cleanup browser voice recognition on unmount
  useEffect(() => {
    return () => {
      try {
        speechRecRef.current?.stop();
      } catch {
        // ignore
      }
    };
  }, []);

  const handleToggleVoiceInput = () => {
    if (isVoiceListening) {
      try {
        speechRecRef.current?.stop();
      } catch {
        // ignore
      }
      speechRecRef.current = null;
      setIsVoiceListening(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string }; isFinal?: boolean }> }) => void) | null;
        onerror: ((ev: { error?: string }) => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string }; isFinal?: boolean }> }) => void) | null;
        onerror: ((ev: { error?: string }) => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
    };
    const SpeechRecCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRecCtor) {
      showToast('Trình duyệt này chưa hỗ trợ nhận giọng nói (hãy dùng Chrome, Edge hoặc Safari).');
      return;
    }

    try {
      const rec = new SpeechRecCtor();
      rec.lang = 'vi-VN';
      rec.continuous = false;
      rec.interimResults = true;
      const baseText = chatInput.trim();

      rec.onresult = (event) => {
        let spoken = '';
        for (let i = 0; i < event.results.length; i++) {
          spoken += event.results[i]?.[0]?.transcript || '';
        }
        const combined = baseText ? `${baseText} ${spoken.trim()}` : spoken.trim();
        setChatInput(combined);
      };
      rec.onerror = (event) => {
        setIsVoiceListening(false);
        speechRecRef.current = null;
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          showToast('Vui lòng cấp quyền Micro cho trình duyệt để nhập bằng giọng nói.');
        } else if (event.error !== 'no-speech' && event.error !== 'aborted') {
          showToast('Không nhận được giọng nói, bạn thử nói lại nhé.');
        }
      };
      rec.onend = () => {
        setIsVoiceListening(false);
        speechRecRef.current = null;
      };

      speechRecRef.current = rec;
      setIsVoiceListening(true);
      rec.start();
    } catch {
      setIsVoiceListening(false);
      speechRecRef.current = null;
      showToast('Không thể khởi động Micro trên trình duyệt này.');
    }
  };

  // Auto-save current draft to localStorage + debounced sync to PostgreSQL backend (ai-house-api)
  const [serverDesignId, setServerDesignId] = useState<string | null>(() => getSavedServerDesignId());
  const [isPublicDesign, setIsPublicDesign] = useState<boolean>(false);
  // Hydrate chat history & composite image from server on F5 reload if an active serverDesignId exists
  useEffect(() => {
    if (!serverDesignId) return;
    let cancelled = false;
    fetchDesignFromBackend(serverDesignId).then((fetched) => {
      if (cancelled || !fetched) return;
      if (fetched.composite_image_url) {
        setCompositeImage((prev) => prev || fetched.composite_image_url || '');
      }
      if (Array.isArray(fetched.composite_gallery) && fetched.composite_gallery.length > 0) {
        setCompositeGallery(fetched.composite_gallery);
      }
      if (Array.isArray(fetched.chat_messages) && fetched.chat_messages.length > 0) {
        setMessages((prev) => {
          // Only hydrate if local state only has the initial welcome message or fewer messages than cloud
          if (prev.length <= 1 || fetched.chat_messages!.length > prev.length) {
            return fetched.chat_messages!;
          }
          return prev;
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [serverDesignId]);

  useEffect(() => {
    // Never overwrite the saved draft or serverDesignId while user is editing Step 1 with a frozen previous design!
    if (step === 1 && previousDesignSnapshot !== null) return;
    saveAutoDraft(config);
    saveAutoDraftMessages(messages);
    const timer = setTimeout(() => {
      syncDesignToBackend({
        designId: serverDesignId,
        userId: currentUser?.id,
        authorName: currentUser?.full_name || getOwnerDisplayLabel(),
        name: saveNameInput.trim() || buildDefaultDesignName(config, concept?.title),
        status: 'draft',
        isPublic: isPublicDesign,
        source: 'autosave_draft',
        templateSlug: activeTemplateId,
        config,
        concept,
        compositeImageUrl: compositeImage || undefined,
        chatMessages: messages,
        createRevision: false,
      }).then((saved) => {
        if (saved?.id && saved.id !== serverDesignId) {
          setServerDesignId(saved.id);
        }
        if (saved?.composite_image_url && compositeImage.startsWith('data:image/')) {
          setCompositeImage(saved.composite_image_url);
        }
      });
    }, 1800);
    return () => clearTimeout(timer);
  }, [step, previousDesignSnapshot, config, concept, messages, compositeImage, activeTemplateId, serverDesignId, isPublicDesign, currentUser]);

  // Allow exiting fullscreen preview with Escape key
  useEffect(() => {
    if (!isPreviewFullscreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsPreviewFullscreen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isPreviewFullscreen]);

  // Global Undo / Redo keyboard shortcuts (Cmd+Z / Ctrl+Z, Cmd+Shift+Z / Ctrl+Y)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        if (canUndo) {
          e.preventDefault();
          handleUndo();
        }
      } else if ((key === 'z' && e.shiftKey) || (key === 'y' && !e.metaKey)) {
        if (canRedo) {
          e.preventDefault();
          handleRedo();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canUndo, canRedo, handleUndo, handleRedo]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((prev) => (prev === msg ? null : prev)), 2800);
  };

  const getOwnerDisplayLabel = () => {
    const uName = currentUser?.full_name?.trim();
    if (uName) return uName;
    const shortId = getGuestSessionId().replace(/^fp_/i, '').slice(-4).toUpperCase() || 'GUEST';
    return `Khách_${shortId}`;
  };

  const buildDefaultDesignName = (cfg: HouseConfig = config, baseLabel?: string) => {
    const owner = getOwnerDisplayLabel();
    const base =
      (baseLabel || '').trim() ||
      `Nhà ${cfg.floors} tầng ${cfg.landWidth}×${cfg.landDepth}m`;
    return `${base} của ${owner}`;
  };

  const currentConfigSig = useMemo(() => JSON.stringify(config), [config]);
  const hasUnsavedChanges = useMemo(
    () => step >= 2 && (lastSavedConfigSig === null || currentConfigSig !== lastSavedConfigSig),
    [step, lastSavedConfigSig, currentConfigSig]
  );

  // Keep previousDesignSnapshot continuously synced while working on Step 2/3/4,
  // and FROZEN once the user navigates back to Step 1 so Step 1 edits never corrupt the old design!
  useEffect(() => {
    if (step < 2) return;
    const displayName =
      saveNameInput.trim() ||
      savedDesigns.find((d) => d.id === currentDesignId)?.name ||
      buildDefaultDesignName(config, concept?.title);
    setPreviousDesignSnapshot((prev) => ({
      config,
      concept,
      messages: messages.slice(-20),
      name: displayName,
      currentDesignId,
      serverDesignId,
      isPublic: isPublicDesign,
      thumbnail: compositeImage || prev?.thumbnail || '',
      hasUnsavedChanges,
      capturedAt: Date.now(),
    }));
  }, [
    step,
    config,
    concept,
    messages,
    saveNameInput,
    savedDesigns,
    currentDesignId,
    serverDesignId,
    isPublicDesign,
    compositeImage,
    hasUnsavedChanges,
  ]);

  const goToStep1Safely = useCallback(() => {
    if (step >= 2) {
      const snapThumb = compositeImage || viewerRef.current?.captureSnapshot(false) || '';
      if (snapThumb) {
        setPreviousDesignSnapshot((prev) => (prev ? { ...prev, thumbnail: snapThumb } : prev));
      }
    }
    step1TouchedFieldsRef.current.clear();
    step1TemplateAppliedRef.current = false;
    step1UploadedLandPhotoRef.current = false;
    setStep(1);
  }, [step, compositeImage]);

  const handleReturnToPreviousDesign = () => {
    if (!previousDesignSnapshot) return;
    setHistory({ past: [], present: previousDesignSnapshot.config, future: [] });
    setConcept(previousDesignSnapshot.concept);
    if (previousDesignSnapshot.messages.length > 0) {
      setMessages(previousDesignSnapshot.messages);
    }
    setSaveNameInput(previousDesignSnapshot.name);
    setCurrentDesignId(previousDesignSnapshot.currentDesignId);
    setServerDesignId(previousDesignSnapshot.serverDesignId);
    setSavedServerDesignId(previousDesignSnapshot.serverDesignId);
    setIsPublicDesign(previousDesignSnapshot.isPublic);
    setNewDesignConfirmMode(null);
    setOldDesignSaveError(null);
    setStep(2);
    setViewMode('3d');
    showToast(`↩️ Đã quay lại thiết kế "${previousDesignSnapshot.name}"`);
  };

  const resetToFreshBlankStep1 = () => {
    setHistory({ past: [], present: INITIAL_CONFIG, future: [] });
    setCurrentDesignId(null);
    setServerDesignId(null);
    setSavedServerDesignId(null);
    setSaveNameInput('');
    setConcept(null);
    setIsPublicDesign(false);
    setActiveTemplateId(null);
    setAdminEditingTemplate(null);
    setLastSavedConfigSig(null);
    setCompositeImage('');
    setCompositeNote('');
    setHasCustomLandPhoto(false);
    setManualLandPreset(null);
    setStep1LeftTab('photo');
    setMessages([
      {
        id: 'welcome',
        role: 'assistant',
        content: INITIAL_WELCOME_CHAT_CONTENT,
        timestamp: Date.now(),
      },
    ]);
    setPreviousDesignSnapshot(null);
    setNewDesignConfirmMode(null);
    setOldDesignSaveError(null);
    step1TouchedFieldsRef.current.clear();
    step1TemplateAppliedRef.current = false;
    step1UploadedLandPhotoRef.current = false;
    saveAutoDraft(INITIAL_CONFIG);
  };

  const handleRequestFreshBlankStep1 = () => {
    if (!previousDesignSnapshot) {
      resetToFreshBlankStep1();
      showToast('✨ Đã làm mới biểu mẫu — sẵn sàng cho thiết kế mới!');
      return;
    }
    if (!previousDesignSnapshot.hasUnsavedChanges) {
      resetToFreshBlankStep1();
      showToast('✨ Đã làm mới trang — thiết kế cũ vẫn được giữ an toàn trong mục "Đã lưu"!');
      return;
    }
    setOldDesignSaveNameInput(
      previousDesignSnapshot.name ||
        buildDefaultDesignName(previousDesignSnapshot.config, previousDesignSnapshot.concept?.title)
    );
    setOldDesignSaveError(null);
    setNewDesignConfirmMode('reset');
  };

  const savePreviousDesignSnapshot = async (
    snapshot: PreviousDesignSnapshot,
    customName?: string
  ): Promise<{ ok: boolean; savedName?: string; error?: string }> => {
    const finalName =
      (customName || '').trim() ||
      snapshot.name ||
      buildDefaultDesignName(snapshot.config, snapshot.concept?.title);
    const rawPreview = snapshot.thumbnail || landPhoto;
    const thumbnail = await createCompactThumbnail(rawPreview, 360);
    const localId = snapshot.currentDesignId || `design-${Date.now()}`;

    const design: SavedDesign = {
      id: localId,
      name: finalName,
      savedAt: Date.now(),
      config: snapshot.config,
      thumbnail,
      messages: snapshot.messages.slice(-20),
    };
    const updated = upsertSavedDesign(design);
    setSavedDesigns(updated);

    try {
      await syncDesignToBackend({
        designId: snapshot.serverDesignId,
        userId: currentUser?.id || null,
        authorName: currentUser?.full_name || getOwnerDisplayLabel(),
        name: finalName,
        status: 'saved',
        isPublic: snapshot.isPublic,
        source: 'manual',
        revisionNote: `Lưu trước khi tạo thiết kế mới: ${finalName}`,
        config: snapshot.config,
        concept: snapshot.concept,
        thumbnailUrl: thumbnail || undefined,
        createRevision: true,
      });
    } catch {
      // Local save already succeeded
    }
    return { ok: true, savedName: finalName };
  };

  const openSaveDialog = () => {
    const existing = savedDesigns.find((d) => d.id === currentDesignId);
    const defaultName =
      saveNameInput.trim() ||
      existing?.name ||
      buildDefaultDesignName(config);
    setSaveNameInput(defaultName);
    setShowSaveModal(true);
  };

  const handleConfirmSave = async (asNewCopy = false) => {
    const name = saveNameInput.trim() || buildDefaultDesignName(config);
    const rawPreview = compositeImage || viewerRef.current?.captureSnapshot(false) || landPhoto;
    const thumbnail = await createCompactThumbnail(rawPreview, 360);
    const id = !asNewCopy && currentDesignId ? currentDesignId : `design-${Date.now()}`;

    const design: SavedDesign = {
      id,
      name,
      savedAt: Date.now(),
      config,
      thumbnail,
      messages: messages.slice(-20),
    };

    const updated = upsertSavedDesign(design);
    setSavedDesigns(updated);
    setCurrentDesignId(id);
    setSaveNameInput(name);
    setShowSaveModal(false);

    // Also sync to cloud backend so user's "Thiết kế của tôi" updates immediately!
    let finalServerId: string | null = asNewCopy ? null : serverDesignId;
    try {
      const synced = await syncDesignToBackend({
        designId: asNewCopy ? null : serverDesignId,
        userId: currentUser?.id || null,
        authorName: currentUser?.full_name || null,
        name,
        status: 'saved',
        isPublic: isPublicDesign,
        source: 'manual',
        revisionNote: asNewCopy ? `Lưu bản sao mới: ${name}` : `Cập nhật thiết kế: ${name}`,
        config,
        concept,
        thumbnailUrl: thumbnail || undefined,
        compositeImageUrl: compositeImage || undefined,
        landPhotoUrl: landPhoto || undefined,
        chatMessages: messages,
        createRevision: true,
      });
      if (synced?.id) {
        finalServerId = synced.id;
        setServerDesignId(synced.id);
        if (synced.composite_image_url) {
          setCompositeImage(synced.composite_image_url);
        }
      }
    } catch {
      // Local save already succeeded
    }
    setLastSavedConfigSig(JSON.stringify(config));
    const shareUrl = finalServerId
      ? `${window.location.origin}/design/${finalServerId}`
      : `${window.location.origin}/?share=${encodeURIComponent(id)}`;
    setCopiedSaveShareLink(false);
    setSaveSuccessInfo({ name, shareUrl, designId: finalServerId });
    showToast(asNewCopy ? `✓ Đã lưu thành bản mới "${name}"!` : `✓ Đã lưu cập nhật "${name}"!`);
  };

  const handleQuickRenameStudioTitle = async () => {
    const nextName = studioTitleDraft.trim();
    if (!nextName) {
      setIsRenamingStudioTitle(false);
      return;
    }
    setSaveNameInput(nextName);
    setIsRenamingStudioTitle(false);
    if (currentDesignId) {
      const existing = savedDesigns.find((d) => d.id === currentDesignId);
      if (existing) {
        setSavedDesigns(upsertSavedDesign({ ...existing, name: nextName, savedAt: Date.now() }));
      }
    }
    if (serverDesignId) {
      await renameDesignApi(serverDesignId, nextName);
    }
    showToast(`✏️ Đã đổi tên thiết kế thành "${nextName}"`);
  };

  const handleRenameLocalDesign = (design: SavedDesign) => {
    const nextName = renamingLocalDraft.trim();
    if (!nextName) {
      setRenamingLocalId(null);
      return;
    }
    const updated = upsertSavedDesign({ ...design, name: nextName });
    setSavedDesigns(updated);
    if (currentDesignId === design.id) {
      setSaveNameInput(nextName);
    }
    setRenamingLocalId(null);
    showToast(`✏️ Đã đổi tên thành "${nextName}"`);
  };

  const openOwnDesignForEdit = async (
    designId: string,
    preloaded?: { config: HouseConfig; concept: ArchitecturalConcept | null; title: string; isPublic?: boolean }
  ) => {
    let cfg = preloaded?.config;
    let cnc = preloaded?.concept ?? null;
    let name = preloaded?.title || '';
    let pub = preloaded?.isPublic;

    let fetchedComposite = '';
    let fetchedMessages: ChatMessage[] | null = null;

    if (!cfg) {
      const fetched = await fetchDesignFromBackend(designId);
      if (!fetched) {
        showToast('Không tải được dữ liệu thiết kế để chỉnh sửa.');
        return;
      }
      cfg = sanitizeOrphanedTumWindows({ ...INITIAL_CONFIG, ...fetched.config_json, studioBackdrop: 'garden' });
      cnc = fetched.concept_json || null;
      name = fetched.name;
      pub = Boolean(fetched.is_public);
      fetchedComposite = fetched.composite_image_url || '';
      if (Array.isArray(fetched.composite_gallery)) {
        setCompositeGallery(fetched.composite_gallery);
      }
      if (Array.isArray(fetched.chat_messages) && fetched.chat_messages.length > 0) {
        fetchedMessages = fetched.chat_messages;
      }
    } else {
      cfg = sanitizeOrphanedTumWindows(cfg);
      // Still fetch cloud chat history & composite image in background
      fetchDesignFromBackend(designId).then((fetched) => {
        if (!fetched) return;
        if (fetched.composite_image_url) setCompositeImage(fetched.composite_image_url);
        if (Array.isArray(fetched.composite_gallery)) setCompositeGallery(fetched.composite_gallery);
        if (Array.isArray(fetched.chat_messages) && fetched.chat_messages.length > 0) {
          setMessages(fetched.chat_messages);
        }
      });
    }

    setAdminEditingTemplate(null);
    setConfig(cfg);
    setLastSavedConfigSig(JSON.stringify(cfg));
    setConcept(cnc);
    setServerDesignId(designId);
    setSaveNameInput(name);
    if (pub !== undefined) setIsPublicDesign(pub);
    setCompositeImage(fetchedComposite);
    if (fetchedMessages) {
      setMessages(fetchedMessages);
      saveAutoDraftMessages(fetchedMessages);
    }
    setStep(2);
    setViewMode('3d');
    setCameraViewMode('cutaway');
    setCutawayFloor(1);
    navigate('/studio');
    showToast(`✏️ Đang chỉnh sửa "${name}" — bấm Lưu để cập nhật thiết kế này!`);
  };

  const handleLoadDesign = (design: SavedDesign) => {
    const loadedCfg: HouseConfig = sanitizeOrphanedTumWindows({ ...INITIAL_CONFIG, ...design.config, studioBackdrop: 'garden' });
    setConfig(loadedCfg);
    setLastSavedConfigSig(JSON.stringify(loadedCfg));
    setCurrentDesignId(design.id);
    setSaveNameInput(design.name);
    if (design.messages && design.messages.length > 0) {
      setMessages(design.messages);
    }
    setCompositeImage('');
    setViewMode('3d');
    setStep(2);
    setShowLibraryModal(false);
    showToast(`Đã mở lại thiết kế "${design.name}"`);
  };

  const handleDeleteDesign = (id: string) => {
    const updated = deleteSavedDesign(id);
    setSavedDesigns(updated);
    if (currentDesignId === id) setCurrentDesignId(null);
    showToast('Đã xóa thiết kế đã lưu');
  };

  const handleImportJsonFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!parsed?.config?.landWidth) throw new Error('Invalid file');
        const imported: SavedDesign = {
          id: `design-${Date.now()}`,
          name: parsed.name || file.name.replace(/\.json$/i, ''),
          savedAt: Date.now(),
          config: { ...INITIAL_CONFIG, ...parsed.config },
          thumbnail: parsed.thumbnail,
          messages: Array.isArray(parsed.messages) ? parsed.messages : undefined,
        };
        const updated = upsertSavedDesign(imported);
        setSavedDesigns(updated);
        handleLoadDesign(imported);
      } catch {
        showToast('File JSON không hợp lệ!');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const [pricingMaterials, setPricingMaterials] = useState<PublicPricingMaterial[]>([]);
  const [publicCatalogAssets, setPublicCatalogAssets] = useState<PublicCatalogAssetRow[]>([]);
  const [pendingRoofTradeoff, setPendingRoofTradeoff] = useState<{
    patch: Partial<HouseConfig>;
    beforeBeds: number;
    afterBeds: number;
    beforeWcs: number;
    afterWcs: number;
    removedLabels: string[];
    summary: string;
  } | null>(null);

  const requestRoofTumChange = (patch: Partial<HouseConfig>) => {
    const nextCfg: HouseConfig = { ...config, ...patch };
    const beforeLayouts = computeBuildingLayout(config);
    const afterLayouts = computeBuildingLayout(nextCfg);
    const countType = (layouts: ReturnType<typeof computeBuildingLayout>, fn: (t: string) => boolean) =>
      layouts.reduce((acc, fl) => acc + fl.rooms.filter((r) => fn(r.type)).length, 0);
    const beforeBeds = countType(beforeLayouts, (t) => t === 'bedroom' || t === 'kids');
    const afterBeds = countType(afterLayouts, (t) => t === 'bedroom' || t === 'kids');
    const beforeWcs = countType(beforeLayouts, (t) => t === 'bathroom');
    const afterWcs = countType(afterLayouts, (t) => t === 'bathroom');
    if (afterBeds < beforeBeds || afterWcs < beforeWcs) {
      const topBefore = beforeLayouts[beforeLayouts.length - 1]?.rooms || [];
      const topAfterNames = new Set((afterLayouts[afterLayouts.length - 1]?.rooms || []).map((r) => r.label));
      const removedLabels = topBefore
        .filter((r) => !topAfterNames.has(r.label) && (r.type === 'bedroom' || r.type === 'kids' || r.type === 'bathroom' || r.type === 'altar' || r.type === 'study'))
        .map((r) => `${r.label} (${r.areaM2}m²)`);
      const parts: string[] = [];
      if (afterBeds < beforeBeds) parts.push(`Phòng ngủ: ${beforeBeds} → ${afterBeds} PN`);
      if (afterWcs < beforeWcs) parts.push(`WC: ${beforeWcs} → ${afterWcs} WC`);
      setPendingRoofTradeoff({
        patch,
        beforeBeds,
        afterBeds,
        beforeWcs,
        afterWcs,
        removedLabels,
        summary: parts.join(' • '),
      });
      return;
    }
    setConfig((prev) => ({ ...prev, ...patch }));
  };
  useEffect(() => {
    const companyScopeId =
      currentUser && (currentUser.role === 'COMPANY_ADMIN' || currentUser.role === 'ADMIN')
        ? currentUser.id
        : undefined;
    fetchPublicPricingMaterials(companyScopeId).then((rows) => {
      if (rows.length > 0) setPricingMaterials(rows);
    });
    fetchPublicCatalogAssets(Boolean(companyScopeId), companyScopeId).then((rows) => {
      if (rows.length > 0) setPublicCatalogAssets(rows);
    });
  }, [currentUser?.id, currentUser?.role, routePath]);

  const buildingLayouts = useMemo(() => computeBuildingLayout(config), [config]);
  const allRooms = useMemo(() => {
    const base = buildingLayouts.flatMap((fl) => fl.rooms);
    if (!config.hasMezzanine) return base;
    const auxMez = computeAuxiliaryFloorLayouts(config).mezzanine;
    const mezRooms = (auxMez?.rooms || []).filter(
      (r) => r.type !== 'skylight' && !/thông tầng/i.test(r.label)
    );
    if (mezRooms.length === 0) return base;
    const f1Rooms = base.filter((r) => r.floor === 1);
    const upperRooms = base.filter((r) => r.floor > 1);
    return [...f1Rooms, ...mezRooms, ...upperRooms];
  }, [buildingLayouts, config]);
  const liveRoomCounts = useMemo(() => {
    const bedrooms = allRooms.filter((r) => r.type === 'bedroom').length;
    const bathrooms = allRooms.filter((r) => r.type === 'bathroom').length;
    return {
      bedrooms: bedrooms > 0 ? bedrooms : config.bedrooms,
      bathrooms: bathrooms > 0 ? bathrooms : config.bathrooms,
    };
  }, [allRooms, config.bedrooms, config.bathrooms]);
  const floorSummaries = useMemo(() => generateFloorSummaries(config), [config]);
  const paintEstimate = useMemo(
    () =>
      calculatePaintEstimate(config, pricingMaterials, {
        catalogAssets: publicCatalogAssets,
      }),
    [config, pricingMaterials, publicCatalogAssets]
  );

  // ==================== IRREGULAR PLOT PARETO OPTIMIZER (Đợt 2) ====================
  const [irregularPriorityPreset, setIrregularPriorityPreset] = useState<'balanced' | 'area' | 'daylight' | 'cost'>('balanced');
  const [activeIrregularOptionId, setActiveIrregularOptionId] = useState<ParetoProfileId | null>(null);
  const [showParetoPanel, setShowParetoPanel] = useState(true);
  const [expandedScoreOptId, setExpandedScoreOptId] = useState<ParetoProfileId | null>(null);
  const [solverV2Active, setSolverV2Active] = useState<boolean>(() => getSolverFeatureFlags().solverV2Enabled);

  const effectiveOptimizerWeights = useMemo<OptimizerWeights>(() => {
    const base: OptimizerWeights = { ...DEFAULT_OPTIMIZER_WEIGHTS };
    const areaRow = pricingMaterials.find((m) => m.code === 'opt_weight_area');
    const lightRow = pricingMaterials.find((m) => m.code === 'opt_weight_daylight');
    const costRow = pricingMaterials.find((m) => m.code === 'opt_weight_cost');
    if (areaRow && areaRow.unit_price > 0) base.spaceUtilization = areaRow.unit_price;
    if (lightRow && lightRow.unit_price > 0) base.daylightVent = lightRow.unit_price;
    if (costRow && costRow.unit_price > 0) base.costEfficiency = costRow.unit_price;

    if (irregularPriorityPreset === 'area') {
      base.spaceUtilization += 15;
    } else if (irregularPriorityPreset === 'daylight') {
      base.daylightVent += 15;
    } else if (irregularPriorityPreset === 'cost') {
      base.costEfficiency += 12;
      base.structureBuildability += 6;
    }
    return base;
  }, [pricingMaterials, irregularPriorityPreset]);

  const irregularPareto = useMemo(() => {
    const flags = getSolverFeatureFlags();
    if (!flags.irregularLotEnabled || !flags.paretoOptionsEnabled) return null;
    if (step !== 2 || !isIrregularLandPolygon(config.landPolygon)) return null;
    return generateIrregularParetoOptions(
      config,
      pricingMaterials,
      publicCatalogAssets,
      effectiveOptimizerWeights
    );
  }, [step, config, pricingMaterials, publicCatalogAssets, effectiveOptimizerWeights]);

  const [isDraggingLandPhoto, setIsDraggingLandPhoto] = useState(false);

  const loadLandPhotoFile = useCallback((file: File) => {
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setLandPhoto(reader.result);
        setHasCustomLandPhoto(true);
        step1UploadedLandPhotoRef.current = true;
        setManualLandPreset(null);
        setCompositeImage('');
        showToast('✓ Đã nhận ảnh khu đất thật!');
      }
    };
    reader.readAsDataURL(file);
  }, []);

  // Allow Ctrl+V / Cmd+V pasting a land photo directly when on Step 1 -> "Ảnh khu đất" tab
  useEffect(() => {
    if (step !== 1 || step1LeftTab !== 'photo') return;
    const onPaste = (e: ClipboardEvent) => {
      const cd = e.clipboardData;
      if (!cd) return;
      if (cd.files && cd.files.length > 0) {
        const imgFile = Array.from(cd.files).find((f) => f.type.startsWith('image/'));
        if (imgFile) {
          e.preventDefault();
          loadLandPhotoFile(imgFile);
          return;
        }
      }
      const items = cd.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        if (items[i].type?.startsWith('image/')) {
          const f = items[i].getAsFile();
          if (f) {
            e.preventDefault();
            loadLandPhotoFile(f);
            return;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [step, step1LeftTab, loadLandPhotoFile]);

  const handleLandPhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    loadLandPhotoFile(file);
  };

  const captureFreshExterior3DSnapshot = async (
    angleMode: CompositeAngleMode = compositeAngle
  ): Promise<string | null> => {
    const prevCameraMode = cameraViewMode;
    if (prevCameraMode !== 'exterior') {
      setCameraViewMode('exterior');
      // Wait for React commit + Three.js full exterior rebuild (roof, Tum, upper floors, doors) + 2 painted frames
      await new Promise((r) => setTimeout(r, 280));
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    } else {
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    }
    const snapshot =
      viewerRef.current?.captureSnapshot(true, true, angleMode) ||
      viewerRef.current?.captureSnapshot(true, false, angleMode) ||
      viewerRef.current?.captureSnapshot(false, true, angleMode) ||
      null;
    if (prevCameraMode !== 'exterior') {
      setCameraViewMode(prevCameraMode);
    }
    return snapshot;
  };

  const handleGenerateComposite = async (
    switchToCompositeTab = true,
    forceLocal3DOverlay = false,
    overrideAngle?: CompositeAngleMode
  ) => {
    const effectiveLandPhoto = landPhoto || createSampleLandPhotoDataUrl(getRecommendedLandPreset(config));
    if (!effectiveLandPhoto) return;
    const activeAngle = overrideAngle || compositeAngle;
    setIsGeneratingComposite(true);
    try {
      const snapshot = await captureFreshExterior3DSnapshot(activeAngle);
      const result = await generateLandComposite(
        effectiveLandPhoto,
        snapshot,
        config,
        apiKey,
        forceLocal3DOverlay,
        undefined,
        activeAngle
      );
      if (result.errorNotice) {
        setAiErrorBanner(result.errorNotice);
      } else if (result.usedRealAI) {
        setAiErrorBanner(null);
      }
      if (result.imageUrl) {
        setCompositeImage(result.imageUrl);
        setCompositeNote(result.note);
        if (switchToCompositeTab) {
          setViewMode('composite');
          setShowBeforeLand(false);
        }
        // Tự động lưu & nén nhẹ ảnh phối cảnh lên server để hiển thị ngay trên trang /design/:id
        const designTitle = saveNameInput.trim() || buildDefaultDesignName(config, concept?.title);
        syncDesignToBackend({
          designId: serverDesignId,
          userId: currentUser?.id || null,
          authorName: currentUser?.full_name || getOwnerDisplayLabel(),
          name: designTitle,
          status: serverDesignId ? 'saved' : 'draft',
          isPublic: isPublicDesign,
          source: 'ai_chat',
          revisionNote: 'Cập nhật ảnh phối cảnh ghép trên đất',
          templateSlug: activeTemplateId,
          config,
          concept,
          compositeImageUrl: result.imageUrl,
          landPhotoUrl: effectiveLandPhoto,
          createRevision: false,
        }).then((synced) => {
          if (synced?.id) {
            setServerDesignId(synced.id);
            if (synced.composite_image_url) {
              setCompositeImage(synced.composite_image_url);
            }
            if (synced.composite_gallery) {
              setCompositeGallery(synced.composite_gallery);
            }
          }
        });
      }
    } finally {
      setIsGeneratingComposite(false);
    }
  };

  const handleSaveChatCompositeToLibrary = async (imgUrl: string) => {
    if (!imgUrl || savingChatCompositeUrl === imgUrl) return;
    setSavingChatCompositeUrl(imgUrl);
    try {
      setCompositeImage(imgUrl);
      const nextGallery: CompositeGalleryItem[] = [
        ...compositeGallery.filter((g) => g.url !== imgUrl),
        {
          url: imgUrl,
          label: `Phối cảnh ${compositeAngle === 'front' ? 'chính diện' : 'góc chéo 3/4'}`,
          createdAt: Date.now(),
        },
      ];
      setCompositeGallery(nextGallery);
      const designName = saveNameInput.trim() || buildDefaultDesignName(config, concept?.title);
      const synced = await syncDesignToBackend({
        designId: serverDesignId,
        userId: currentUser?.id || null,
        authorName: currentUser?.full_name || getOwnerDisplayLabel(),
        name: designName,
        status: 'saved',
        isPublic: isPublicDesign,
        source: 'ai_chat',
        revisionNote: 'Lưu ảnh phối cảnh AI từ khung chat vào thư viện',
        templateSlug: activeTemplateId,
        config,
        concept,
        thumbnailUrl: viewerRef.current?.captureSnapshot() || undefined,
        compositeImageUrl: imgUrl,
        compositeGallery: nextGallery,
        landPhotoUrl: landPhoto || undefined,
        chatMessages: messages,
        createRevision: false,
      });
      if (synced?.id) {
        setServerDesignId(synced.id);
        if (synced.composite_image_url) {
          setCompositeImage(synced.composite_image_url);
        }
        if (synced.composite_gallery) {
          setCompositeGallery(synced.composite_gallery);
        }
      }
      // Cập nhật cả thư viện local
      const id = currentDesignId || `design-${Date.now()}`;
      const existing = savedDesigns.find((d) => d.id === id);
      const savedEntry: SavedDesign = {
        id,
        name: designName,
        savedAt: Date.now(),
        config,
        thumbnail: synced?.composite_image_url || imgUrl || existing?.thumbnail,
        messages: messages.slice(-20),
      };
      setSavedDesigns(upsertSavedDesign(savedEntry));
      setCurrentDesignId(id);
      setSaveNameInput(designName);
      setSavedChatCompositeUrls((prev) => ({ ...prev, [imgUrl]: true }));
      showToast('✓ Đã lưu ảnh phối cảnh vào thư viện thiết kế!');
    } catch {
      showToast('⚠️ Không lưu được ảnh phối cảnh — vui lòng thử lại.');
    } finally {
      setSavingChatCompositeUrl(null);
    }
  };

  const handleApplyReferenceTemplate = (tpl: HouseTemplate) => {
    setActiveTemplateId(tpl.id);
    step1TemplateAppliedRef.current = true;
    setManualLandPreset(null);
    setStep1LeftTab('photo');
    // Reset cleanly from INITIAL_CONFIG so structural flags (hasBasement, hasElevator, hasMezzanine, hasPool, houseShape, floorOverrides...) NEVER leak from a previous design!
    setConfig({
      ...INITIAL_CONFIG,
      ...tpl.preset,
      floorOverrides: tpl.preset.floorOverrides,
      landPolygon: undefined,
      customRoomsByFloor: undefined,
      stairDepthPosition: undefined,
      roomSwapsByFloor: undefined,
      userNotes: tpl.samplePrompt,
      paint: {
        ...INITIAL_CONFIG.paint,
        mainWall: {
          ...INITIAL_CONFIG.paint.mainWall,
          hex: tpl.mainHex,
          name: `Tông mẫu (${tpl.mainHex})`,
        },
        accentWall: {
          ...INITIAL_CONFIG.paint.accentWall,
          hex: tpl.accentHex,
          name: `Điểm nhấn (${tpl.accentHex})`,
        },
        roof: {
          ...INITIAL_CONFIG.paint.roof,
          hex: tpl.roofHex,
          name: `Mái (${tpl.roofHex})`,
        },
      },
    });
    setHighlightGenerateBtn(true);
    if (highlightTimerRef.current) {
      window.clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = window.setTimeout(() => setHighlightGenerateBtn(false), 12000);

    // Smooth-scroll back up so the user sees the filled specs & animated AI Generate button
    window.setTimeout(() => {
      if (window.innerWidth < 1024 && generateBtnRef.current) {
        generateBtnRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }, 60);

    showToast(`💡 Đã áp dụng mẫu "${tpl.name}" — bấm "Tạo phương án kiến trúc 3D bằng AI" để dựng nhà ngay!`);
  };

  const executeStartFromStep1 = async (asNewDesign: boolean) => {
    if (isStartingFromStep1) return;
    setHighlightGenerateBtn(false);
    setNewDesignConfirmMode(null);
    setOldDesignSaveError(null);
    setIsStartingFromStep1(true);
    try {
      // Detach from old design identity cleanly when creating a brand-new design so auto-save & Save NEVER overwrite the previous design!
      if (asNewDesign) {
        setCurrentDesignId(null);
        setServerDesignId(null);
        setSavedServerDesignId(null);
        setSaveNameInput('');
        setIsPublicDesign(false);
        setAdminEditingTemplate(null);
        setLastSavedConfigSig(null);
        setPreviousDesignSnapshot(null);
        if (!step1TemplateAppliedRef.current) {
          setActiveTemplateId(null);
        }
        if (!step1UploadedLandPhotoRef.current) {
          setHasCustomLandPhoto(false);
          setManualLandPreset(null);
        }
      }

      // Reset stale per-house interior items, walls, doors, floor overrides & custom rooms from any previous design!
      // Also: if the Step 1 prompt explicitly specifies rectangular WxD dimensions (e.g. "trên đất 9x18m")
      // WITHOUT irregular-lot keywords, clear any stale irregular landPolygon carried over from a previous design!
      const step1Notes = (config.userNotes || '').toLowerCase();
      const step1MentionsIrregular =
        /(đất\s*méo|dat\s*meo|xiên|xien|nở\s*hậu|no\s*hau|thóp\s*hậu|thop\s*hau|hình\s*thang|hinh\s*thang|vát\s*góc|vat\s*goc|đa\s*giác|tam\s*giác)/i.test(
          step1Notes
        );
      const step1RectMatch = step1Notes.match(
        /(?:^|[\s,(])(\d+(?:[.,]\d+)?)\s*[x×]\s*(\d+(?:[.,]\d+)?)\s*m?(?:$|[\s,.;)!?])/i
      );
      let step1W = config.landWidth;
      let step1D = config.landDepth;
      let step1Poly = config.landPolygon;
      if (step1RectMatch && !step1MentionsIrregular) {
        const pw = parseFloat(step1RectMatch[1].replace(',', '.'));
        const pd = parseFloat(step1RectMatch[2].replace(',', '.'));
        if (pw >= 3 && pw <= 20 && pd >= 7 && pd <= 35) {
          step1W = Math.max(3.5, Math.min(18, pw));
          step1D = Math.max(8, Math.min(30, pd));
          step1Poly = undefined;
        }
      }

      const touched = step1TouchedFieldsRef.current;
      const keepTemplatePreset = step1TemplateAppliedRef.current;
      const freshBaseConfig: HouseConfig =
        asNewDesign && !keepTemplatePreset
          ? {
              ...INITIAL_CONFIG,
              landWidth: step1W,
              landDepth: step1D,
              frontSetback: config.frontSetback,
              landPolygon: step1Poly,
              floors: config.floors,
              bedrooms: config.bedrooms,
              bathrooms: config.bathrooms,
              style: config.style,
              roofType: config.roofType,
              sideWindowCount: step1W >= 8 ? 2 : 0,
              houseShape: touched.has('houseShape') ? config.houseShape : 'rectangle',
              hasBasement: touched.has('hasBasement') ? config.hasBasement : false,
              hasMezzanine: touched.has('hasMezzanine') ? config.hasMezzanine : false,
              hasElevator: touched.has('hasElevator') ? config.hasElevator : false,
              hasPool: touched.has('hasPool') ? config.hasPool : false,
              hasGarage: touched.has('hasGarage') ? config.hasGarage : false,
              hasCar: touched.has('hasGarage') ? config.hasCar : false,
              userNotes: config.userNotes,
              interior: {
                ...INITIAL_CONFIG.interior,
                placedItems: [],
                objectOffsets: {},
                hiddenObjects: [],
                removedWalls: [],
                punchedWalls: [],
                removedDoors: [],
                removedWindows: [],
                windowOffsets: {},
                mainDoorOffsetX: 0,
              },
            }
          : {
              ...config,
              landWidth: step1W,
              landDepth: step1D,
              landPolygon: step1Poly,
              floorOverrides: undefined,
              customRoomsByFloor: undefined,
              stairDepthPosition: undefined,
              roomSwapsByFloor: undefined,
              interior: {
                ...config.interior,
                placedItems: [],
                objectOffsets: {},
                hiddenObjects: [],
                removedWalls: [],
                punchedWalls: [],
                removedDoors: [],
                removedWindows: [],
                windowOffsets: {},
                mainDoorOffsetX: 0,
              },
            };

      const useCustomPhotoForAI = asNewDesign
        ? step1UploadedLandPhotoRef.current && hasCustomLandPhoto
        : hasCustomLandPhoto;
      const result = await analyzeInitialDesignPrompt(
        freshBaseConfig,
        useCustomPhotoForAI ? landPhoto : null,
        apiKey
      );
      if (result.errorNotice) {
        setAiErrorBanner(result.errorNotice);
      } else if (result.concept.usedRealAI) {
        setAiErrorBanner(null);
      }
      let nextConfig = freshBaseConfig;
      let repairNotes: string[] = [];
      if (result.patch && Object.keys(result.patch).length > 0) {
        // Architectural principle (Layout Engine v2):
        // - For standard prompts, Parametric Layout Engine v2 guarantees 0-error staircase, corridor, doors & WC geometry.
        // - When the user EXPLICITLY specifies a custom per-floor room program (e.g. "Tầng 1 làm hết đất gara; Tầng 2 bể bơi + gym; Tầng 4 Khách + bếp; Tầng 5 gian thờ + nhà sàn gỗ"),
        //   preserve `roomActions` & `customRoomsByFloor` so every requested floor function renders accurately on 2D & 3D!
        const hasExplicitCustomProgram =
          Array.isArray(result.patch.roomActions) &&
          result.patch.roomActions.length > 0 &&
          (result.patch.roomActions.filter((a) => a.action === 'set_floor_rooms').length >= 2 ||
            result.patch.roomActions.some(
              (a) =>
                (a.action === 'set_floor_rooms' &&
                  a.rooms.some((r) =>
                    ['garage-room', 'pool', 'wooden-pavilion', 'gym'].includes(r.type)
                  )) ||
                (a.action === 'add' &&
                  ['garage-room', 'pool', 'wooden-pavilion', 'gym'].includes(a.type))
            ));
        if (hasExplicitCustomProgram) {
          const applied = applyConfigPatch(freshBaseConfig, result.patch);
          const validated = validateArchitecturalJson(applied.nextConfig);
          nextConfig = validated.config;
          repairNotes = validated.repairNotes;
        } else {
          const { customRoomsByFloor: _ignoredAiRooms, roomActions: _ignoredStep1Actions, ...programPatch } = result.patch;
          void _ignoredAiRooms;
          void _ignoredStep1Actions;
          const applied = applyConfigPatch(freshBaseConfig, programPatch);
          const validated = validateArchitecturalJson(applied.nextConfig);
          nextConfig = { ...validated.config, customRoomsByFloor: undefined };
          repairNotes = validated.repairNotes;
        }
      }
      if (asNewDesign) {
        setHistory({ past: [], present: nextConfig, future: [] });
        step1TouchedFieldsRef.current.clear();
        step1TemplateAppliedRef.current = false;
        step1UploadedLandPhotoRef.current = false;
      } else {
        setConfig(nextConfig);
      }
      setConcept(result.concept);
      setCompositeImage('');
      setCompositeNote('');
      setViewMode('3d');
      setCameraViewMode('cutaway');
      setCutawayFloor(1);
      setStep(2);
      if (!result.errorNotice) {
        setShowAiDraftReadyDialog(true);
      }
      trackEvent('generate_3d_ai', {
        land_width: nextConfig.landWidth,
        land_depth: nextConfig.landDepth,
        floors: nextConfig.floors,
        style: nextConfig.style,
      });

      const routeEval = routeProgram(houseConfigToProgram(nextConfig));
      const allInitChanges = [
        ...result.appliedChanges,
        ...repairNotes,
        ...routeEval.decision.adjustments,
      ];
      const routerWarningBlock =
        routeEval.decision.warnings.length > 0
          ? `\n\n⚠️ Lưu ý kiến trúc:\n${routeEval.decision.warnings.map((w) => `• ${w}`).join('\n')}`
          : '';
      const initAssistantMsg: ChatMessage = {
        id: `init-${Date.now()}`,
        role: 'assistant',
        content: `✨ Đã dựng xong phương án "${result.concept.title}" (${nextConfig.landWidth}m × ${nextConfig.landDepth}m, ${nextConfig.floors} tầng, ${nextConfig.bedrooms} PN, ${nextConfig.bathrooms} WC) ở chế độ Mặt cắt 3D Tầng 1! Bạn xem bố trí các phòng từng tầng, kéo chỉnh hoặc chat thêm cho thật ưng ý — khi nào thấy ổn hãy bấm "Ghép lên ảnh đất" ở góc trên để AI vẽ phối cảnh thực tế nhé!${routerWarningBlock}`,
        appliedChanges: allInitChanges.length > 0 ? allInitChanges : undefined,
        timestamp: Date.now(),
      };
      if (asNewDesign) {
        setMessages([
          {
            id: 'welcome',
            role: 'assistant',
            content: INITIAL_WELCOME_CHAT_CONTENT,
            timestamp: Date.now() - 1,
          },
          initAssistantMsg,
        ]);
      } else {
        setMessages((prev) => [...prev, initAssistantMsg]);
      }
    } finally {
      setIsStartingFromStep1(false);
    }
  };

  const handleStartFromStep1 = () => {
    if (isStartingFromStep1) return;
    if (previousDesignSnapshot) {
      setOldDesignSaveNameInput(
        previousDesignSnapshot.name ||
          buildDefaultDesignName(previousDesignSnapshot.config, previousDesignSnapshot.concept?.title)
      );
      setOldDesignSaveError(null);
      setNewDesignConfirmMode('generate');
      return;
    }
    void executeStartFromStep1(true);
  };

  const handleConfirmSaveOldAndProceed = async () => {
    if (!previousDesignSnapshot || isSavingOldDesign) return;
    setIsSavingOldDesign(true);
    setOldDesignSaveError(null);
    try {
      const res = await savePreviousDesignSnapshot(previousDesignSnapshot, oldDesignSaveNameInput);
      if (!res.ok) {
        setOldDesignSaveError(res.error || 'Thiết kế cũ đang có lỗi cấu trúc nên chưa thể lưu.');
        return;
      }
      const mode = newDesignConfirmMode;
      setNewDesignConfirmMode(null);
      if (mode === 'reset') {
        resetToFreshBlankStep1();
        showToast(`✓ Đã lưu "${res.savedName}" và làm mới trang thiết kế!`);
      } else {
        showToast(`✓ Đã lưu thiết kế cũ "${res.savedName}" — đang tạo thiết kế mới bằng AI!`);
        await executeStartFromStep1(true);
      }
    } finally {
      setIsSavingOldDesign(false);
    }
  };

  const handleSendChat = async (overrideText?: string) => {
    const text = (overrideText ?? chatInput).trim();
    if (!text || isChatLoading) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: text,
      timestamp: Date.now(),
    };
    setMessages((prev) => [...prev, userMsg]);
    setChatInput('');
    setIsChatLoading(true);

    try {
      // Detect architectural render / land-composite image request directly inside AI Chat -> send house structure + 3D snapshot + land photo to Muse AI!
      const wantsCompositeImage = isChatCompositeImageIntent(text);
      if (wantsCompositeImage) {
        setIsChatGeneratingImage(true);
        const chatAngle: CompositeAngleMode = /chính diện|mặt tiền thẳng/i.test(text)
          ? 'front'
          : /trái/i.test(text) && /chéo|3\/4/i.test(text)
          ? 'three-quarter-left'
          : /chéo|3\/4|chiều sâu|nghiêng/i.test(text)
          ? 'three-quarter-right'
          : compositeAngle;
        const snapshot = await captureFreshExterior3DSnapshot(chatAngle);

        const effectiveLandPhoto = landPhoto || createSampleLandPhotoDataUrl(getRecommendedLandPreset(config));
        const comp = await generateLandComposite(
          effectiveLandPhoto,
          snapshot,
          config,
          apiKey,
          false,
          text,
          chatAngle
        );
        if (comp.errorNotice) {
          setAiErrorBanner(comp.errorNotice);
        } else if (comp.usedRealAI) {
          setAiErrorBanner(null);
        }
        if (comp.imageUrl) {
          setCompositeImage(comp.imageUrl);
          setCompositeNote(comp.note);
        }
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            content: comp.errorNotice
              ? `⚠️ ${comp.errorNotice}`
              : `✨ Em đã gửi cấu trúc nhà (${config.landWidth}×${config.landDepth}m, ${config.floors} tầng) kèm ảnh khu đất để AI dựng ảnh phối cảnh thực tế. Anh nhấn trực tiếp vào ảnh bên dưới để phóng to nhé!`,
            imageUrl: comp.imageUrl || undefined,
            appliedChanges: comp.imageUrl
              ? comp.usedRealAI
                ? ['Đã tạo ảnh phối cảnh AI']
                : ['Bản ghép xem trước 3D']
              : undefined,
            timestamp: Date.now(),
          },
        ]);
        return;
      }

      const res = await chatAndPatchHouse(text, config, apiKey);
      if (res.errorNotice) {
        setAiErrorBanner(res.errorNotice);
      } else if (res.usedRealAI) {
        setAiErrorBanner(null);
      }
      let verifiedChanges: string[] = [];
      if (res.patch && Object.keys(res.patch).length > 0) {
        const applied = applyConfigPatch(config, res.patch);
        const validated = validateArchitecturalJson(applied.nextConfig);
        setConfig(validated.config);
        verifiedChanges = [...applied.realAppliedNotes, ...validated.repairNotes];
        const touchedMez =
          validated.config.hasMezzanine &&
          ((res.patch.roomActions || []).some((a) => a.floor === 1.5) ||
            (res.patch.furnitureActions || []).some((a) => a.floor === 1.5));
        if (touchedMez && cameraViewMode === 'cutaway') {
          setCutawayFloor(1.5);
        }
      }
      // Detect when user asked to enable a feature that is ALREADY active on the current design so we give a helpful, clear reply instead of a generic "no change" warning!
      let alreadyActiveHint = '';
      if (verifiedChanges.length === 0 && res.patch) {
        if (res.patch.hasMezzanine === true && config.hasMezzanine) {
          alreadyActiveHint =
            'ℹ️ Ngôi nhà hiện đã có sẵn **Tầng lửng** rồi bạn nhé! Bạn có thể bấm tab "Tầng lửng" ở phía trên để xem mặt cắt, hoặc gõ "thêm phòng ngủ trên tầng lửng" / "thêm giường lên tầng lửng".';
        } else if (res.patch.hasBasement === true && config.hasBasement) {
          alreadyActiveHint = 'ℹ️ Ngôi nhà hiện đã có sẵn **Tầng bán hầm** rồi bạn nhé!';
        } else if (res.patch.hasElevator === true && config.hasElevator) {
          alreadyActiveHint = 'ℹ️ Ngôi nhà hiện đã có sẵn **Thang máy gia đình** rồi bạn nhé!';
        } else if (res.patch.roofType === 'tum-terrace' && config.roofType === 'tum-terrace') {
          alreadyActiveHint =
            'ℹ️ Tầng trên cùng hiện đã là **Tầng tum + Sân thượng mở** rồi bạn nhé! Bạn có thể chọn đổi kiểu tum hoặc đặt thêm giàn phơi / cây xanh lên sân thượng.';
        } else if (res.patch.hasPool === true && config.hasPool) {
          alreadyActiveHint = 'ℹ️ Ngôi nhà hiện đã có sẵn **Hồ bơi** rồi bạn nhé!';
        }
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content:
            verifiedChanges.length > 0
              ? res.reply
              : alreadyActiveHint ||
                `⚠️ Hiện chưa có thông số 2D/3D nào thay đổi từ yêu cầu này (hoặc đã trùng với cấu hình hiện tại). Bạn có thể thử yêu cầu cụ thể như "nới hành lang lên 1,2m", "WC rộng 1,3m", "đổi lan can kính", "thêm phòng làm việc tầng 2", hoặc chỉnh trực tiếp trên mặt bằng 2D/3D.`,
          appliedChanges: verifiedChanges.length > 0 ? verifiedChanges : undefined,
          timestamp: Date.now(),
        },
      ]);

      // On mobile: auto-minimize chat flyout when 3D design actually changed so user sees the result right away + gently highlight Chat AI FAB
      if (verifiedChanges.length > 0 && window.innerWidth < 1024) {
        if (mobileChatHighlightTimerRef.current) {
          window.clearTimeout(mobileChatHighlightTimerRef.current);
        }
        window.setTimeout(() => {
          setIsMobileChatOpen(false);
          setUnreadMobileChatCount((c) => Math.max(1, Math.min(9, c + 1)));
          setHighlightMobileChatFab(true);
          mobileChatHighlightTimerRef.current = window.setTimeout(() => {
            setHighlightMobileChatFab(false);
          }, 4500);
        }, 420);
        showToast(`✨ ${verifiedChanges[0]}`);
      }
    } finally {
      setIsChatLoading(false);
      setIsChatGeneratingImage(false);
    }
  };

  const handleSelectSwatch = (swatch: PaintSwatch) => {
    setConfig((prev) => ({
      ...prev,
      paint: {
        ...prev.paint,
        [activePaintZone]: swatch,
      },
    }));
  };

  const handleDownloadPreview = () => {
    const url = viewMode === 'composite' && compositeImage ? compositeImage : viewerRef.current?.captureSnapshot(false);
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = `ai-home-${config.landWidth}x${config.landDepth}-${config.floors}tang.png`;
    a.click();
  };

  const quickPromptsStep2 = [
    'Tạo ảnh phối cảnh thật trên đất',
    'Thêm phòng đọc sách tầng 3',
    'Tầng 2 văng mặt trước 1.2m',
    'Thêm ô tô & chỗ để xe',
    'Đổi cầu thang kính lan can kính',
    'Bật đèn buổi tối',
  ];

  const quickPromptsStep3 = [
    'Sơn tường màu kem ấm',
    'Sơn tường nhấn xám ghi đậm',
    'Phối màu hợp mệnh Mộc',
    'Phối màu hợp mệnh Kim',
    'Xem ánh sáng hoàng hôn',
  ];

  const handleTogglePublicDesign = async () => {
    if (!currentUser) {
      showToast('🔒 Vui lòng đăng nhập để đặt chế độ Công khai cho thiết kế!');
      setShowLoginModal(true);
      return;
    }
    const nextPublic = !isPublicDesign;
    setIsPublicDesign(nextPublic);
    const rawSnap = viewerRef.current?.captureSnapshot(false) || undefined;
    const thumb = rawSnap ? await createCompactThumbnail(rawSnap) : undefined;
    const saved = await syncDesignToBackend({
      designId: serverDesignId,
      userId: currentUser.id,
      authorName: currentUser.full_name,
      name: saveNameInput.trim() || buildDefaultDesignName(config, concept?.title),
      status: nextPublic ? 'published' : 'draft',
      isPublic: nextPublic,
      source: 'manual',
      revisionNote: nextPublic ? 'Đặt chế độ Công khai lên Trang chủ' : 'Chuyển về chế độ Riêng tư',
      templateSlug: activeTemplateId,
      config,
      concept,
      thumbnailUrl: thumb,
      createRevision: false,
    });
    if (saved?.id) setServerDesignId(saved.id);
    showToast(
      nextPublic
        ? '🌐 Đã đặt chế độ Công khai — thiết kế sẽ hiển thị trên Bảng xếp hạng Trang chủ!'
        : '🔒 Đã chuyển về Riêng tư (ẩn khỏi Trang chủ, ai có link chia sẻ vẫn xem được).'
    );
  };

  const handleShareDesign = async () => {
    const rawSnap = viewerRef.current?.captureSnapshot(false) || undefined;
    const thumb = rawSnap ? await createCompactThumbnail(rawSnap) : undefined;
    const savedLocalName = savedDesigns.find((d) => d.id === currentDesignId)?.name?.trim();
    const designTitle =
      savedLocalName ||
      saveNameInput.trim() ||
      buildDefaultDesignName(config, concept?.title);

    // 1. Save to PostgreSQL backend (works for BOTH logged-in users AND guests via guest_session_id!)
    const serverSaved = await syncDesignToBackend({
      designId: serverDesignId,
      userId: currentUser?.id,
      authorName: currentUser?.full_name || 'Khách trải nghiệm',
      name: designTitle,
      status: 'published',
      isPublic: currentUser ? isPublicDesign : false,
      source: 'manual',
      revisionNote: 'Xuất bản link tham quan 3D',
      templateSlug: activeTemplateId,
      config,
      concept,
      thumbnailUrl: thumb,
      createRevision: true,
    });

    let shareId = serverSaved?.id || '';
    if (serverSaved?.id) {
      setServerDesignId(serverSaved.id);
    } else {
      // 2. Fallback to localStorage saved design so sharing & preview works seamlessly offline too
      const localId = currentDesignId || `design-${Date.now()}`;
      const updatedList = upsertSavedDesign({
        id: localId,
        name: designTitle,
        savedAt: Date.now(),
        config,
        thumbnail: thumb,
      });
      setCurrentDesignId(localId);
      setSavedDesigns(updatedList);
      shareId = localId;
    }

    const shareUrl = `${window.location.origin}/design/${shareId}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast('🔗 Đã sao chép link tham quan 3D! Đang mở trang chi tiết...');
    } catch {
      showToast('🔗 Đang mở trang chi tiết tham quan 3D...');
    }
    navigate(`/design/${shareId}`);
  };

  if (routePath === '/') {
    return (
      <>
        <HomePage
          currentUser={currentUser}
          onStartStudio={() => {
            goToStep1Safely();
            navigate('/studio');
          }}
          onTryTemplateInStudio={(tpl) => {
            goToStep1Safely();
            handleApplyReferenceTemplate(tpl);
            navigate('/studio');
          }}
          onViewTemplateDetail={(slug) => navigate(`/design/tpl-${slug}`)}
          onViewPublicDesign={(designId) => navigate(`/design/${designId}`)}
          onOpenAbout={() => navigate('/gioi-thieu')}
          onOpenDecor={() => navigate('/decor')}
          onOpenLogin={() => setShowLoginModal(true)}
          onOpenAdmin={() => navigate('/admin')}
          onOpenCompanyPortal={() => navigate('/company')}
          onOpenProfile={() => navigate('/profile')}
        />
        {showLoginModal && (
          <LoginModal
            onClose={() => setShowLoginModal(false)}
            onSuccess={(u) => {
              setCurrentUser(u);
              setShowLoginModal(false);
              if (u.role === 'ADMIN') {
                navigate('/admin');
              } else if (u.role === 'COMPANY_ADMIN') {
                navigate('/company');
              }
            }}
          />
        )}
      </>
    );
  }

  if (routePath === '/decor' || routePath === '/decor-phong') {
    return (
      <>
        <RoomDecorPage
          currentUser={currentUser}
          onBackHome={() => navigate('/')}
          onOpenHouseStudio={() => {
            goToStep1Safely();
            navigate('/studio');
          }}
          onOpenLogin={() => setShowLoginModal(true)}
        />
        {showLoginModal && (
          <LoginModal
            onClose={() => setShowLoginModal(false)}
            onSuccess={(u) => {
              setCurrentUser(u);
              setShowLoginModal(false);
            }}
          />
        )}
      </>
    );
  }

  if (routePath === '/gioi-thieu' || routePath === '/about' || routePath === '/lien-he') {
    return (
      <AboutContactPage
        onBackHome={() => navigate('/')}
        onStartStudio={() => {
          goToStep1Safely();
          navigate('/studio');
        }}
      />
    );
  }

  if (routePath === '/profile' || routePath === '/ca-nhan') {
    return (
      <>
        <ProfilePage
          currentUser={currentUser}
          onUserUpdated={(u) => setCurrentUser(u)}
          onLogout={() => {
            clearAuthSession();
            setCurrentUser(null);
            navigate('/');
          }}
          onOpenLogin={() => setShowLoginModal(true)}
          onBackHome={() => navigate('/')}
          onStartStudio={() => {
            goToStep1Safely();
            navigate('/studio');
          }}
          onOpenDesign={(designKey) => navigate(`/design/${designKey}`)}
          onEditDesign={(designId) => openOwnDesignForEdit(designId)}
          onOpenClientProgress={(shareToken) => navigate(`/tien-do/${shareToken}`)}
          onOpenCompanyPortal={() => navigate('/company')}
        />
        {showLoginModal && (
          <LoginModal
            onClose={() => setShowLoginModal(false)}
            onSuccess={(u) => {
              setCurrentUser(u);
              setShowLoginModal(false);
            }}
          />
        )}
      </>
    );
  }

  if (routePath.startsWith('/tien-do/')) {
    const shareToken = decodeURIComponent(routePath.slice('/tien-do/'.length).replace(/\/+$/, ''));
    return (
      <ClientProgressPage
        shareToken={shareToken}
        onBackHome={() => navigate('/')}
        onOpenDesign3D={(designId) => navigate(`/design/${designId}`)}
      />
    );
  }

  if (routePath === '/company') {
    return (
      <>
        <CompanyPortalPage
          currentUser={currentUser}
          onBackHome={() => navigate('/')}
          onOpenStudio={() => {
            goToStep1Safely();
            navigate('/studio');
          }}
          onOpenAdmin={() => navigate('/admin')}
          onOpenDesign3D={(designId) => navigate(`/design/${designId}`)}
          onOpenLogin={() => setShowLoginModal(true)}
          onLogout={() => {
            clearAuthSession();
            setCurrentUser(null);
            navigate('/');
          }}
        />
        {showLoginModal && (
          <LoginModal
            onClose={() => setShowLoginModal(false)}
            onSuccess={(u) => {
              setCurrentUser(u);
              setShowLoginModal(false);
            }}
          />
        )}
      </>
    );
  }

  if (routePath === '/admin') {
    return (
      <>
        <AdminPage
          currentUser={currentUser}
          onBackHome={() => navigate('/')}
          onOpenLogin={() => setShowLoginModal(true)}
          onEditTemplateInStudio={openTemplateForAdminEdit}
          onOpenCompanyPortal={() => navigate('/company')}
          onLogout={() => {
            clearAuthSession();
            setCurrentUser(null);
            navigate('/');
          }}
        />
        {showLoginModal && (
          <LoginModal
            onClose={() => setShowLoginModal(false)}
            onSuccess={(u) => {
              setCurrentUser(u);
              setShowLoginModal(false);
            }}
          />
        )}
      </>
    );
  }

  if (routePath.startsWith('/design/')) {
    const slugOrId = decodeURIComponent(routePath.slice('/design/'.length).replace(/\/+$/, ''));
    return (
      <>
        <DesignDetailPage
          designSlugOrId={slugOrId}
          baseInitialConfig={INITIAL_CONFIG}
          currentUser={currentUser}
          onOpenLogin={() => setShowLoginModal(true)}
          onBackHome={() => navigate('/')}
          onAdminEditTemplate={openTemplateForAdminEdit}
          onEditOwnDesign={(designId, ownCfg, ownConcept, ownTitle, ownPublic) =>
            openOwnDesignForEdit(designId, {
              config: ownCfg,
              concept: ownConcept,
              title: ownTitle,
              isPublic: ownPublic,
            })
          }
          onCloneToStudio={(clonedCfg, clonedConcept, clonedTitle) => {
            setServerDesignId(null);
            setSavedServerDesignId(null);
            setCurrentDesignId(null);
            setLastSavedConfigSig(null);
            setSaveNameInput(buildDefaultDesignName(clonedCfg, clonedTitle));
            setConfig(clonedCfg);
            setConcept(clonedConcept);
            setStep(2);
            trackEvent('clone_template_to_studio', {
              title: clonedTitle,
              floors: clonedCfg.floors,
              style: clonedCfg.style,
            });
            setViewMode('3d');
            setCameraViewMode('cutaway');
            setCutawayFloor(1);
            showToast(`✨ Đã mở "${clonedTitle}" trong AI Studio — bạn có thể chỉnh sửa tự do!`);
            navigate('/studio');
          }}
        />
        {showLoginModal && (
          <LoginModal
            onClose={() => setShowLoginModal(false)}
            onSuccess={(u) => {
              setCurrentUser(u);
              setShowLoginModal(false);
            }}
          />
        )}
      </>
    );
  }

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip flex flex-col bg-stone-50 text-stone-900">
      {/* ================= HEADER ================= */}
      <header className="sticky top-0 z-30 w-full max-w-full bg-white/95 backdrop-blur-md border-b border-stone-200">
        {/* Row 1: Brand + Actions */}
        <div className="max-w-7xl w-full mx-auto px-2.5 sm:px-6 h-14 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 shrink-0">
            <button
              type="button"
              onClick={() => navigate('/')}
              title="Quay về Trang chủ giới thiệu"
              className="flex items-center gap-1.5 sm:gap-2 text-left hover:opacity-85 transition-opacity cursor-pointer shrink-0"
            >
              <img
                src="/logo-192.png"
                alt="Ngôi Nhà Số"
                className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl object-cover shadow-sm shrink-0"
              />
              <div className="hidden sm:block whitespace-nowrap">
                <h1 className="font-extrabold text-sm sm:text-base leading-tight tracking-tight">Ngôi Nhà Số</h1>
                <p className="hidden lg:block text-[11px] text-stone-500 leading-tight">
                  Từ ảnh khu đất đến 3D &amp; màu sơn
                </p>
              </div>
            </button>

            <span
              className={`hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border whitespace-nowrap shrink-0 ${
                apiKey
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-stone-100 border-stone-200 text-stone-600'
              }`}
            >
              <Sparkles className="w-3 h-3" />
              <span>{apiKey ? 'AI Kiến trúc sư' : 'Chế độ Demo'}</span>
            </span>

            {/* Inline Editable Design Name Pill in Studio Header */}
            {isRenamingStudioTitle ? (
              <div className="hidden md:flex items-center gap-1">
                <input
                  type="text"
                  value={studioTitleDraft}
                  onChange={(e) => setStudioTitleDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleQuickRenameStudioTitle();
                    } else if (e.key === 'Escape') {
                      setIsRenamingStudioTitle(false);
                    }
                  }}
                  autoFocus
                  maxLength={160}
                  placeholder="Nhập tên thiết kế..."
                  className="w-44 lg:w-56 px-2.5 py-1 rounded-lg border-2 border-amber-400 bg-white text-xs font-bold text-stone-900 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleQuickRenameStudioTitle}
                  className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                >
                  Lưu
                </button>
                <button
                  type="button"
                  onClick={() => setIsRenamingStudioTitle(false)}
                  className="p-1 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-600 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setStudioTitleDraft(saveNameInput || buildDefaultDesignName(config));
                  setIsRenamingStudioTitle(true);
                }}
                title="Bấm để đặt lại tên thiết kế"
                className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-amber-50/80 hover:bg-amber-100 border border-amber-200 text-xs font-bold text-stone-800 max-w-[220px] lg:max-w-[270px] cursor-pointer transition-colors"
              >
                <span className="truncate">
                  {saveNameInput || buildDefaultDesignName(config)}
                </span>
                <span className="text-[10px] text-amber-700 shrink-0">✏️</span>
              </button>
            )}
          </div>

          {/* Right Action Buttons: Undo / Redo / Admin / Visibility / Share / Save / Library */}
          <div className="flex items-center gap-1 sm:gap-1.5 min-w-0 overflow-x-auto py-1">
            <div className="flex items-center bg-stone-100 p-0.5 rounded-lg border border-stone-200 shrink-0">
              <button
                type="button"
                onClick={handleUndo}
                disabled={!canUndo}
                title={canUndo ? `Hoàn tác (${history.past.length} bước • ⌘Z / Ctrl+Z)` : 'Chưa có thao tác để hoàn tác'}
                className="p-1.5 rounded-md text-stone-700 hover:bg-white hover:shadow-xs disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:shadow-none disabled:cursor-not-allowed transition-all cursor-pointer"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={!canRedo}
                title={canRedo ? `Làm lại (${history.future.length} bước • ⇧⌘Z / Ctrl+Y)` : 'Chưa có thao tác để làm lại'}
                className="p-1.5 rounded-md text-stone-700 hover:bg-white hover:shadow-xs disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:shadow-none disabled:cursor-not-allowed transition-all cursor-pointer"
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>
            </div>

            {currentUser && (
              <button
                type="button"
                onClick={() => navigate('/profile')}
                title="Trang cá nhân của tôi"
                className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg text-xs font-semibold bg-stone-100 hover:bg-stone-200 text-stone-800 border border-stone-200 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {currentUser.avatar_url ? (
                  <img
                    src={currentUser.avatar_url}
                    alt={currentUser.full_name}
                    className="w-5 h-5 rounded-full object-cover shrink-0"
                  />
                ) : (
                  <span className="w-5 h-5 rounded-full bg-stone-800 text-amber-400 text-[10px] font-bold flex items-center justify-center shrink-0">
                    {(currentUser.full_name || 'U')[0]?.toUpperCase()}
                  </span>
                )}
                <span className="hidden lg:inline max-w-[90px] truncate">{currentUser.full_name}</span>
              </button>
            )}

            {currentUser && (currentUser.role === 'ADMIN' || currentUser.role === 'COMPANY_ADMIN') && (
              <button
                type="button"
                onClick={() => navigate('/company')}
                title="Quản lý Công trình, Khách hàng, Nhà cung cấp & Sổ thu chi"
                className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 rounded-lg text-xs font-extrabold bg-amber-400 hover:bg-amber-300 text-stone-950 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <HardHat className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden md:inline">Công trình</span>
              </button>
            )}
            {currentUser && currentUser.role === 'ADMIN' && (
              <button
                type="button"
                onClick={() => navigate('/admin')}
                title="Mở trang Quản trị hệ thống (Chỉ ADMIN)"
                className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-stone-900 hover:bg-stone-800 text-amber-300 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Shield className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">Admin</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleTogglePublicDesign}
              title={
                isPublicDesign
                  ? 'Đang Công khai trên Bảng xếp hạng Trang chủ (Bấm để ẩn khỏi Trang chủ)'
                  : 'Đang Riêng tư — ẩn khỏi Trang chủ, ai có link chia sẻ vẫn xem được (Bấm để Công khai)'
              }
              className={`inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                isPublicDesign
                  ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-300'
                  : 'bg-white hover:bg-stone-100 text-stone-700 border-stone-200'
              }`}
            >
              {isPublicDesign ? (
                <Globe className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              ) : (
                <Lock className="w-3.5 h-3.5 text-stone-500 shrink-0" />
              )}
              <span className="hidden md:inline">{isPublicDesign ? 'Công khai' : 'Riêng tư'}</span>
            </button>

            <button
              type="button"
              onClick={handleShareDesign}
              title="Tạo link trang tham quan 3D chuẩn SEO để chia sẻ"
              className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Share2 className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Chia sẻ</span>
            </button>

            <button
              type="button"
              onClick={openSaveDialog}
              title={
                hasUnsavedChanges
                  ? 'Thiết kế đang có thay đổi chưa lưu — Bấm để lưu ngay!'
                  : 'Lưu thiết kế hiện tại'
              }
              className={`relative inline-flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs border transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                hasUnsavedChanges
                  ? 'bg-amber-500 hover:bg-amber-600 text-stone-950 font-extrabold border-amber-400 shadow-md ring-2 ring-amber-300/80'
                  : 'bg-stone-900 hover:bg-stone-800 text-white font-bold border-stone-900 shadow-xs'
              }`}
            >
              <Save className="w-3.5 h-3.5 shrink-0" />
              <span className="sm:hidden">Lưu</span>
              <span className="hidden sm:inline">{hasUnsavedChanges ? 'Lưu ngay' : 'Lưu'}</span>
              {hasUnsavedChanges && (
                <span className="w-2 h-2 rounded-full bg-red-600 animate-pulse shrink-0" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setShowLibraryModal(true)}
              title="Mở danh sách thiết kế đã lưu"
              className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white hover:bg-stone-100 text-stone-800 border border-stone-200 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <FolderOpen className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              <span className="hidden md:inline">Đã lưu</span>
              {savedDesigns.length > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-stone-900 text-white text-[10px] font-bold">
                  {savedDesigns.length}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Row 2: Clean Responsive 4-Step Progress Stepper (never wraps or overflows) */}
        <nav
          aria-label="Các bước thiết kế"
          className="border-t border-stone-100 bg-stone-50/90"
        >
          <div className="max-w-7xl mx-auto px-3 sm:px-6 py-1.5 flex items-center justify-start md:justify-center gap-1.5 overflow-x-auto">
            {STEPS.map((s) => {
              const Icon = s.icon;
              const isActive = step === s.id;
              const isDone = step > s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => (s.id === 1 && step >= 2 ? goToStep1Safely() : setStep(s.id))}
                  className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'bg-stone-900 text-white shadow-xs'
                      : isDone
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100'
                      : 'bg-white text-stone-600 border border-stone-200/80 hover:text-stone-900 hover:bg-stone-100'
                  }`}
                >
                  <span
                    className={`w-4 h-4 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0 ${
                      isActive
                        ? 'bg-amber-400 text-stone-950'
                        : isDone
                        ? 'bg-emerald-600 text-white'
                        : 'bg-stone-200 text-stone-600'
                    }`}
                  >
                    {isDone ? <Check className="w-2.5 h-2.5" /> : s.id}
                  </span>
                  <Icon className="w-3.5 h-3.5 hidden sm:block shrink-0" />
                  <span>{s.label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      </header>

      {/* ================= ADMIN TEMPLATE OVERWRITE BANNER ================= */}
      {adminEditingTemplate && currentUser?.role === 'ADMIN' && (
        <div className="bg-emerald-900 text-white border-b border-emerald-700">
          <div className="max-w-7xl mx-auto px-3 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <span className="px-2 py-0.5 rounded-md bg-emerald-500 text-stone-950 font-extrabold text-[10px] uppercase shrink-0">
                ADMIN SỬA MẪU GỐC
              </span>
              <span className="font-bold truncate">
                {adminEditingTemplate.name}
              </span>
              <span className="hidden md:inline text-emerald-200 font-mono text-[11px]">
                ({adminEditingTemplate.slug})
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={savingAdminTemplate}
                onClick={handleSaveAdminTemplateOverwrite}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 disabled:opacity-60 text-stone-950 font-extrabold cursor-pointer shadow-xs transition-colors"
              >
                {savingAdminTemplate ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                <span>{savingAdminTemplate ? 'Đang lưu...' : 'Lưu đè lên Mẫu gốc'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setAdminEditingTemplate(null);
                  navigate('/admin');
                }}
                className="px-2.5 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white font-semibold cursor-pointer"
              >
                ← Về Admin
              </button>
              <button
                type="button"
                title="Thoát chế độ sửa mẫu gốc"
                onClick={() => setAdminEditingTemplate(null)}
                className="p-1.5 rounded-lg hover:bg-white/15 text-emerald-200 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MAIN CONTENT ================= */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-6 overflow-x-hidden">
        {aiErrorBanner && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2.5 px-4 py-2.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs shadow-xs">
            <span className="font-medium leading-relaxed">⚠️ {renderTextWithContactLink(aiErrorBanner)}</span>
            <div className="flex items-center gap-2 shrink-0">
              {/hạn mức|liên hệ\s*admin/i.test(aiErrorBanner) && (
                <a
                  href="/gioi-thieu"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold transition-colors whitespace-nowrap"
                >
                  Liên hệ ngay ↗
                </a>
              )}
              <button
                type="button"
                onClick={() => setAiErrorBanner(null)}
                title="Đóng thông báo"
                className="p-1 rounded-lg hover:bg-amber-200/60 text-amber-800 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
        {/* ==================== STEP 1: SPECS (PRIMARY) & OPTIONAL LAND PHOTO/2D (SECONDARY) ==================== */}
        {step === 1 && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start">
            {/* Existing Design Context Banner so user always knows Step 1 holds previous design specs */}
            {previousDesignSnapshot && (
              <div
                className={`lg:col-span-12 rounded-2xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-2xs ${
                  previousDesignSnapshot.hasUnsavedChanges
                    ? 'bg-amber-50/90 border-amber-300/90'
                    : 'bg-stone-100/90 border-stone-200'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                      previousDesignSnapshot.hasUnsavedChanges
                        ? 'bg-amber-200/80 text-amber-900'
                        : 'bg-white border border-stone-200 text-stone-700'
                    }`}
                  >
                    <FolderOpen className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-stone-900 truncate">
                        Đang giữ thông số của thiết kế trước: {previousDesignSnapshot.name}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                          previousDesignSnapshot.hasUnsavedChanges
                            ? 'bg-amber-200 text-amber-950'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {previousDesignSnapshot.hasUnsavedChanges ? 'Chưa lưu' : 'Đã lưu'}
                      </span>
                    </div>
                    <p className="text-[11px] text-stone-600 mt-0.5">
                      {previousDesignSnapshot.config.landWidth}×{previousDesignSnapshot.config.landDepth}m ·{' '}
                      {previousDesignSnapshot.config.floors} tầng · {previousDesignSnapshot.config.bedrooms} PN ·{' '}
                      {previousDesignSnapshot.config.bathrooms} WC — Khi bạn bấm &ldquo;Tạo phương án 3D&rdquo;, hệ thống sẽ hỏi để lưu lại bản cũ nếu cần.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleReturnToPreviousDesign}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white hover:bg-stone-50 text-stone-800 border border-stone-300 text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    Xem lại 3D cũ
                  </button>
                  <button
                    type="button"
                    onClick={handleRequestFreshBlankStep1}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold transition-colors cursor-pointer shadow-xs"
                  >
                    <FilePlus2 className="w-3.5 h-3.5 text-amber-400" />
                    Thiết kế mới trống
                  </button>
                </div>
              </div>
            )}

            {/* PRIMARY (Left on Desktop, VERY TOP on Mobile): Compact Card-based Specs & AI Prompt */}
            <div className="lg:col-span-7 space-y-2.5">
              {/* Card 1: Đất của bạn */}
              <div className="bg-white rounded-2xl border border-stone-200 p-3 sm:p-3.5 shadow-xs space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <h2 className="font-bold text-sm text-stone-900">1 · Đất của bạn</h2>
                    <span className="text-[11px] text-stone-400">Chọn nhanh hoặc sửa số</span>
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-bold whitespace-nowrap">
                    ✨ Bước chính
                  </span>
                </div>

                {/* 3 Quick Land Presets */}
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'nha-ong', title: 'Nhà ống', sub: '5 × 15m', w: 5, d: 15, f: 2, floors: 3, beds: 3, baths: 3 },
                      { id: 'nha-pho', title: 'Nhà phố', sub: '8 × 15m', w: 8, d: 15, f: 3, floors: 2, beds: 3, baths: 2 },
                      { id: 'biet-thu', title: 'Biệt thự', sub: '10 × 18m', w: 10, d: 18, f: 5, floors: 2, beds: 4, baths: 3 },
                    ] as const
                  ).map((p) => {
                    const isMatch =
                      Math.abs(config.landWidth - p.w) < 0.3 && Math.abs(config.landDepth - p.d) < 0.6;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() =>
                          setConfig((prev) => ({
                            ...prev,
                            landWidth: p.w,
                            landDepth: p.d,
                            frontSetback: p.f,
                            floors: p.floors,
                            bedrooms: p.beds,
                            bathrooms: p.baths,
                            landPolygon: undefined,
                            sideWindowCount: p.w >= 8 ? 2 : 0,
                          }))
                        }
                        className={`text-left px-2.5 py-2 rounded-xl border-2 transition-all cursor-pointer ${
                          isMatch
                            ? 'border-emerald-700 bg-emerald-50/70 shadow-2xs'
                            : 'border-stone-200 bg-white hover:border-stone-300'
                        }`}
                      >
                        <div className={`text-xs font-bold leading-tight ${isMatch ? 'text-emerald-950' : 'text-stone-900'}`}>
                          {p.title}
                        </div>
                        <div className={`text-[11px] leading-tight mt-0.5 ${isMatch ? 'text-emerald-800 font-medium' : 'text-stone-500'}`}>
                          {p.sub}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* 4 Dimension Inputs (Mặt tiền, Chiều sâu, Sân trước, Lùi sau) */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <DimensionInput
                    label="Mặt tiền (m)"
                    value={config.landWidth}
                    min={3.5}
                    max={18}
                    onChange={(val) =>
                      setConfig((prev) => ({ ...prev, landWidth: Math.round(val * 100) / 100, landPolygon: undefined }))
                    }
                  />
                  <DimensionInput
                    label="Chiều sâu (m)"
                    value={config.landDepth}
                    min={8}
                    max={30}
                    onChange={(val) => setConfig((prev) => ({ ...prev, landDepth: val, landPolygon: undefined }))}
                  />
                  <DimensionInput
                    label="Sân trước (m)"
                    value={config.frontSetback}
                    min={0}
                    max={8}
                    onChange={(val) => setConfig((prev) => ({ ...prev, frontSetback: val }))}
                  />
                  <DimensionInput
                    label="Lùi sau (m)"
                    value={config.rearSetback ?? 1}
                    min={0}
                    max={5}
                    onChange={(val) => setConfig((prev) => ({ ...prev, rearSetback: val }))}
                  />
                </div>
              </div>

              {/* Card 2: Quy mô (Compact +/- Steppers) */}
              <div className="bg-white rounded-2xl border border-stone-200 p-3 sm:p-3.5 shadow-xs space-y-2">
                <div className="flex items-baseline gap-2">
                  <h2 className="font-bold text-sm text-stone-900">2 · Quy mô</h2>
                  <span className="text-[11px] text-stone-400">Chạm + / − để chỉnh</span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { key: 'floors', label: 'Số tầng', min: 1, max: 5, val: config.floors },
                      { key: 'bedrooms', label: 'Phòng ngủ', min: 1, max: 8, val: config.bedrooms },
                      { key: 'bathrooms', label: 'Nhà vệ sinh', min: 1, max: 6, val: config.bathrooms },
                    ] as const
                  ).map((item) => (
                    <div
                      key={item.key}
                      className="rounded-xl border border-stone-200 bg-stone-50/50 py-2 px-2 flex flex-col items-center gap-1"
                    >
                      <span className="text-[10px] font-medium text-stone-500">{item.label}</span>
                      <div className="flex items-center justify-center gap-2 sm:gap-3">
                        <button
                          type="button"
                          disabled={item.val <= item.min}
                          onClick={() =>
                            setConfig((prev) => ({
                              ...prev,
                              [item.key]: Math.max(item.min, item.val - 1),
                            }))
                          }
                          className="w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-white border border-stone-300 hover:border-stone-500 disabled:opacity-35 flex items-center justify-center text-stone-800 font-bold text-xs transition-colors cursor-pointer"
                          aria-label={`Giảm ${item.label}`}
                        >
                          −
                        </button>
                        <span className="text-sm sm:text-base font-extrabold text-stone-900 w-5 text-center tabular-nums">
                          {item.val}
                        </span>
                        <button
                          type="button"
                          disabled={item.val >= item.max}
                          onClick={() =>
                            setConfig((prev) => ({
                              ...prev,
                              [item.key]: Math.min(item.max, item.val + 1),
                            }))
                          }
                          className="w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-white border border-stone-300 hover:border-stone-500 disabled:opacity-35 flex items-center justify-center text-stone-800 font-bold text-xs transition-colors cursor-pointer"
                          aria-label={`Tăng ${item.label}`}
                        >
                          +
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Card 3: Phong cách (Single-row 4 cols on desktop, compact gradient bars) */}
              <div className="bg-white rounded-2xl border border-stone-200 p-3 sm:p-3.5 shadow-xs space-y-2">
                <div className="flex items-baseline gap-2">
                  <h2 className="font-bold text-sm text-stone-900">3 · Phong cách</h2>
                  <span className="text-[11px] text-stone-400">Kiểu mái tự chọn theo phong cách</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(
                    [
                      {
                        val: 'modern' as HouseStyle,
                        label: 'Hiện đại',
                        roof: 'flat' as RoofType,
                        grad: 'from-sky-100 via-blue-200 to-blue-300',
                      },
                      {
                        val: 'japanese' as HouseStyle,
                        label: 'Nhật Bản',
                        roof: 'japanese' as RoofType,
                        grad: 'from-amber-100 via-stone-200 to-stone-300',
                      },
                      {
                        val: 'neoclassical' as HouseStyle,
                        label: 'Tân cổ điển',
                        roof: 'thai' as RoofType,
                        grad: 'from-amber-200 via-amber-500 to-amber-800',
                      },
                      {
                        val: 'tropical' as HouseStyle,
                        label: 'Nhiệt đới',
                        roof: 'flat' as RoofType,
                        grad: 'from-emerald-100 via-emerald-300 to-emerald-600',
                      },
                    ]
                  ).map((st) => {
                    const active = config.style === st.val;
                    return (
                      <button
                        key={st.val}
                        type="button"
                        onClick={() =>
                          setConfig((prev) => ({
                            ...prev,
                            style: st.val,
                            roofType: st.roof,
                          }))
                        }
                        className={`text-left p-2 rounded-xl border-2 transition-all cursor-pointer ${
                          active
                            ? 'border-emerald-700 bg-emerald-50/60 shadow-2xs'
                            : 'border-stone-200 bg-white hover:border-stone-300'
                        }`}
                      >
                        <div className={`h-4 w-full rounded-md bg-gradient-to-r ${st.grad}`} />
                        <div className={`mt-1.5 text-xs ${active ? 'font-extrabold text-emerald-950' : 'font-semibold text-stone-800'}`}>
                          {st.label}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Architectural Rule-of-Thumb Notice (compact 1-line) */}
              <div className="px-3 py-2 rounded-xl bg-amber-50 border border-amber-200/90 text-[11px] text-amber-900 leading-snug">
                ⚠️ Hồ bơi cần đất từ <strong>11 × 22m</strong> · Gara cần sân trước <strong>≥ 4,5m</strong> · Thang máy thường dùng từ <strong>3 tầng</strong>.
              </div>

              {/* Collapsible Advanced Options Card (Mái · Dáng nhà · Tiện ích) */}
              <div className="bg-white rounded-2xl border border-stone-200 shadow-xs overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowAdvancedStep1((v) => !v)}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-stone-50 transition-colors cursor-pointer"
                >
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="font-bold text-xs sm:text-sm text-stone-900">Tùy chọn nâng cao</span>
                    <span className="text-[11px] text-stone-400 hidden sm:inline">Chỉnh kiểu mái, chữ L, bán hầm, lửng, thang máy...</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="px-2 py-0.5 rounded-full bg-stone-100 text-stone-600 text-[10px] font-semibold">
                      Mái · Dáng nhà · Tiện ích
                    </span>
                    <span className="text-stone-400 text-[11px] font-bold">{showAdvancedStep1 ? '▲' : '▼'}</span>
                  </div>
                </button>

                {showAdvancedStep1 && (
                  <div className="px-4 sm:px-5 pb-4 pt-2 border-t border-stone-100 space-y-4">
                    {/* Roof Selection (All 5 roof types) */}
                    <div>
                      <span className="text-xs font-semibold text-stone-700 block mb-2">Kiểu mái</span>
                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
                        {(
                          [
                            ['flat', 'Mái bằng'],
                            ['japanese', 'Mái Nhật (4 dốc)'],
                            ['thai', 'Mái Thái (Chữ A)'],
                            ['half-terrace', 'Mái lửng sân phơi'],
                            ['tum-terrace', 'Tầng tum + Sân thượng'],
                          ] as Array<[RoofType, string]>
                        ).map(([val, label]) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() => requestRoofTumChange({ roofType: val })}
                            className={`py-2 px-2.5 rounded-xl text-xs font-medium border transition-all cursor-pointer ${
                              config.roofType === val
                                ? 'bg-amber-50 text-amber-900 border-amber-400 font-semibold shadow-2xs'
                                : 'bg-white text-stone-600 border-stone-200 hover:border-stone-400'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* House Shape & Special Structure Options */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <span className="text-xs font-semibold text-stone-700 block mb-2">Dáng khối nhà</span>
                        <div className="grid grid-cols-2 gap-2">
                          {(
                            [
                              ['rectangle', 'Chữ nhật (Tiêu chuẩn)'],
                              ['l-shape', 'Nhà chữ L (Sân góc)'],
                            ] as const
                          ).map(([shape, label]) => (
                            <button
                              key={shape}
                              type="button"
                              onClick={() => {
                                step1TouchedFieldsRef.current.add('houseShape');
                                setConfig({ ...config, houseShape: shape });
                              }}
                              className={`py-2 px-2.5 rounded-xl text-xs font-medium border transition-all cursor-pointer ${
                                (config.houseShape || 'rectangle') === shape
                                  ? 'bg-stone-900 text-white border-stone-900 font-semibold shadow-2xs'
                                  : 'bg-white text-stone-600 border-stone-200 hover:border-stone-400'
                              }`}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <span className="text-xs font-semibold text-stone-700 block mb-2">Cấu trúc &amp; Tiện ích thêm</span>
                        <div className="flex flex-wrap gap-1.5">
                          {(
                            [
                              ['hasBasement', 'Bán hầm'],
                              ['hasMezzanine', 'Tầng lửng'],
                              ['hasElevator', 'Thang máy'],
                              ['dualFrontFacade', '2 mặt tiền trước–sau'],
                              ['hasPool', 'Hồ bơi sân trước'],
                              ['hasGarage', 'Gara sân trước'],
                            ] as const
                          ).map(([key, label]) => {
                            const active = Boolean(config[key]);
                            return (
                              <button
                                key={key}
                                type="button"
                                onClick={() => {
                                  step1TouchedFieldsRef.current.add(key);
                                  setConfig({
                                    ...config,
                                    [key]: !active,
                                    ...(key === 'hasGarage' ? { hasCar: !active } : {}),
                                    ...(key === 'dualFrontFacade' && !active ? { rearSetback: 0 } : {}),
                                  });
                                }}
                                className={`py-1.5 px-2.5 rounded-xl text-xs font-medium border transition-all cursor-pointer ${
                                  active
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-400 font-semibold'
                                    : 'bg-white text-stone-600 border-stone-200 hover:border-stone-400'
                                }`}
                              >
                                {active ? `✓ ${label}` : `+ ${label}`}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Hero Free-form Prompt Box (Compact centerpiece) */}
              <div className="bg-white rounded-2xl border border-stone-200 p-3 sm:p-3.5 shadow-xs space-y-2.5">
              <div className="p-2.5 sm:p-3 rounded-xl bg-amber-50/70 border border-amber-300/90 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-amber-950 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                    Mô tả chi tiết ngôi nhà mong muốn (Prompt tự do cho AI)
                  </label>
                  <span className="text-[10px] font-semibold bg-amber-200/80 text-amber-900 px-2 py-0.5 rounded-full">
                    Quan trọng nhất
                  </span>
                </div>
                <textarea
                  rows={2}
                  value={config.userNotes}
                  onChange={(e) => setConfig({ ...config, userNotes: e.target.value })}
                  placeholder="Mô tả càng chi tiết, AI dựng 3D & phối cảnh càng sát ý! VD: Nhà 3 tầng phong cách nhiệt đới, tầng 2 văng mặt trước 1.2m, tầng 3 lùi 3m làm sân thượng trồng cây, có gara ô tô, cầu thang kính, 5 phòng ngủ và 3 nhà vệ sinh..."
                  className="w-full rounded-xl border border-amber-300 bg-white p-2.5 text-xs sm:text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-500"
                />
                <div className="flex flex-wrap gap-1.5">
                  {[
                    'mặt tiền nhiệt đới bo cong',
                    'ban công vòm Địa Trung Hải',
                    'gạch bông gió chắn nắng',
                    'tầng 2 văng mặt trước 1.2m',
                    'có thang máy gia đình',
                    'có gara và ô tô',
                  ].map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() =>
                        setConfig((prev) => ({
                          ...prev,
                          userNotes: prev.userNotes.toLowerCase().includes(chip.toLowerCase())
                            ? prev.userNotes
                            : prev.userNotes.trim()
                            ? `${prev.userNotes.trim()}, ${chip}`
                            : chip,
                        }))
                      }
                      className="text-[11px] font-medium px-2.5 py-1 rounded-full bg-white border border-amber-200 text-amber-900 hover:bg-amber-100 transition-colors cursor-pointer"
                    >
                      + {chip}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                {isIrregularLandPolygon(config.landPolygon) && (
                  <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-amber-950 bg-amber-100/80 border border-amber-300 rounded-lg px-3 py-1.5">
                    <span>
                      📐 Đang áp dụng dáng đất méo 2D ({config.landWidth}×{config.landDepth}m)
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setConfig((prev) => ({ ...prev, landPolygon: undefined }));
                        setStep1LeftTab('photo');
                        showToast('✓ Đã đặt lại về đất vuông tiêu chuẩn');
                      }}
                      className="px-2 py-0.5 rounded-md bg-white hover:bg-amber-50 text-amber-900 border border-amber-300 text-[10px] font-bold cursor-pointer shrink-0"
                    >
                      ✕ Bỏ đất méo
                    </button>
                  </div>
                )}
                {highlightGenerateBtn && !isStartingFromStep1 && (
                  <div className="flex items-center justify-center gap-1.5 text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-300 rounded-lg px-3 py-1 animate-bounce">
                    <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                    Đã điền thông số mẫu — Bấm nút bên dưới để dựng nhà 3D ngay!
                  </div>
                )}
                <button
                  ref={generateBtnRef}
                  onClick={handleStartFromStep1}
                  disabled={isStartingFromStep1}
                  className={`ai-cta-btn w-full py-3.5 px-5 rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-70 ${
                    highlightGenerateBtn && !isStartingFromStep1
                      ? 'ai-cta-btn-active bg-gradient-to-r from-amber-500 via-amber-400 to-amber-500 hover:from-amber-400 hover:to-amber-500 text-stone-950 border-2 border-amber-300 shadow-lg'
                      : 'bg-stone-900 hover:bg-stone-800 text-white shadow-md'
                  }`}
                >
                  {isStartingFromStep1 ? (
                    <>
                      <Loader2 className="w-4 h-4 text-amber-400 animate-spin" />
                      Kiến trúc sư AI đang phân tích yêu cầu &amp; lên phương án...
                    </>
                  ) : (
                    <>
                      <Wand2
                        className={`w-4 h-4 ${
                          highlightGenerateBtn ? 'text-stone-950 animate-pulse' : 'text-amber-400'
                        }`}
                      />
                      <span>Tạo phương án kiến trúc 3D bằng AI</span>
                      <ChevronRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </div>
              </div>
            </div>

            {/* SECONDARY (Right on Desktop, Collapsible Optional Card on Mobile): Land Photo OR 2D Shape */}
            <div className="lg:col-span-5 bg-white rounded-2xl border border-stone-200 shadow-sm overflow-hidden">
              {/* Mobile collapsible toggle header */}
              <button
                type="button"
                onClick={() => setShowMobileLandPanel((v) => !v)}
                className="lg:hidden w-full px-4 py-3.5 flex items-center justify-between gap-2 text-left bg-stone-50/80 hover:bg-stone-100/80 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <ImageIcon className="w-4 h-4 text-amber-600 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-stone-900 truncate">
                      2. Tải ảnh khu đất hoặc Vẽ dáng đất 2D
                    </div>
                    <div className="text-[11px] text-stone-500 truncate">
                      {hasCustomLandPhoto
                        ? 'Đã tải ảnh khu đất thật'
                        : 'Tùy chọn — bỏ qua nếu chưa có ảnh đất'}
                    </div>
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-lg bg-white border border-stone-200 text-[11px] font-semibold text-stone-700 shrink-0">
                  {showMobileLandPanel ? 'Thu gọn' : 'Mở rộng'}
                </span>
              </button>

              {/* Desktop header */}
              <div className="hidden lg:flex items-center justify-between px-5 pt-4 pb-1">
                <div>
                  <h2 className="font-semibold text-sm text-stone-800">2. Ảnh khu đất &amp; Dáng đất 2D</h2>
                  <p className="text-[11px] text-stone-500">Không bắt buộc — dùng khi muốn ghép ảnh thật hoặc vẽ đất méo</p>
                </div>
                <span className="px-2 py-0.5 rounded-full bg-stone-100 text-stone-600 text-[10px] font-semibold whitespace-nowrap">
                  Tùy chọn
                </span>
              </div>

              <div className={`${showMobileLandPanel ? 'block' : 'hidden'} lg:block p-4 sm:p-5 lg:pt-3 space-y-3.5`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1 bg-stone-100 p-1 rounded-xl">
                    <button
                      type="button"
                      onClick={() => setStep1LeftTab('photo')}
                      className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                        step1LeftTab === 'photo'
                          ? 'bg-white text-stone-900 shadow-xs'
                          : 'text-stone-600 hover:text-stone-900'
                      }`}
                    >
                      <ImageIcon className="w-3.5 h-3.5" />
                      Ảnh khu đất
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (!config.landPolygon) {
                          setConfig((prev) => ({
                            ...prev,
                            landPolygon: createRectPolygon(prev.landWidth, prev.landDepth),
                          }));
                        }
                        setStep1LeftTab('draw2d');
                      }}
                      className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                        step1LeftTab === 'draw2d'
                          ? 'bg-amber-500 text-white shadow-xs'
                          : 'text-stone-600 hover:text-stone-900'
                      }`}
                    >
                      <LayoutGrid className="w-3.5 h-3.5" />
                      Vẽ dáng đất 2D
                    </button>
                  </div>

                  {step1LeftTab === 'photo' && (
                    <div className="flex flex-wrap items-center gap-1 bg-stone-100 p-0.5 rounded-lg">
                      {(['open', 'townhouse', 'villa', 'garden'] as LandPhotoPreset[]).map((preset) => {
                        const active = !hasCustomLandPhoto && landPhoto === REAL_LAND_PHOTOS[preset].url;
                        return (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => {
                              setHasCustomLandPhoto(false);
                              setManualLandPreset(preset);
                              setLandPhoto(REAL_LAND_PHOTOS[preset].url);
                              setCompositeImage('');
                            }}
                            className={`text-[11px] font-semibold px-2 py-1 rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                              active ? 'bg-white text-amber-800 shadow-xs' : 'text-stone-600 hover:text-stone-900'
                            }`}
                          >
                            {REAL_LAND_PHOTOS[preset].label}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {step1LeftTab === 'photo' ? (
                  <>
                    <div
                      onDragOver={(e) => {
                        if (Array.from(e.dataTransfer.types || []).includes('Files')) {
                          e.preventDefault();
                          e.dataTransfer.dropEffect = 'copy';
                          if (!isDraggingLandPhoto) setIsDraggingLandPhoto(true);
                        }
                      }}
                      onDragLeave={(e) => {
                        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                          setIsDraggingLandPhoto(false);
                        }
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        setIsDraggingLandPhoto(false);
                        const file = e.dataTransfer.files?.[0];
                        if (file) loadLandPhotoFile(file);
                      }}
                      className={`relative aspect-[16/10] w-full rounded-xl overflow-hidden bg-stone-100 border-2 border-dashed group transition-all ${
                        isDraggingLandPhoto ? 'border-amber-500 ring-2 ring-amber-400/50 bg-amber-50' : 'border-stone-300'
                      }`}
                    >
                      {landPhoto ? (
                        <>
                          <img src={landPhoto} alt="Khu đất" className="w-full h-full object-cover" />
                          {!hasCustomLandPhoto && (
                            <div className="absolute top-2 left-2 px-2 py-1 rounded-lg bg-stone-900/80 text-white text-[10px] font-semibold backdrop-blur-xs pointer-events-none">
                              Ảnh minh họa · Tải, kéo thả hoặc dán (Ctrl/Cmd+V) ảnh đất thật
                            </div>
                          )}
                        </>
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center text-stone-400">
                          <ImageIcon className="w-9 h-9 mb-1.5" />
                          <span className="text-xs">Kéo thả hoặc dán (Ctrl/Cmd+V) ảnh khu đất</span>
                        </div>
                      )}

                      {isDraggingLandPhoto && (
                        <div className="pointer-events-none absolute inset-0 z-20 bg-amber-50/90 flex flex-col items-center justify-center gap-1 text-amber-950 font-bold text-xs">
                          <Upload className="w-6 h-6 text-amber-600 animate-bounce" />
                          Thả ảnh khu đất vào đây
                        </div>
                      )}

                      <label className="absolute inset-0 bg-stone-900/0 group-hover:bg-stone-900/40 transition-all flex items-center justify-center cursor-pointer">
                        <span className="opacity-0 group-hover:opacity-100 transition-opacity bg-white text-stone-900 px-3.5 py-2 rounded-xl text-xs font-semibold shadow-md flex items-center gap-2">
                          <Upload className="w-3.5 h-3.5" />
                          Tải / Kéo thả / Dán ảnh khu đất
                        </span>
                        <input type="file" accept="image/*" onChange={handleLandPhotoUpload} className="hidden" />
                      </label>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-semibold cursor-pointer">
                        <Upload className="w-3.5 h-3.5 text-amber-400" />
                        {hasCustomLandPhoto ? 'Đổi ảnh khu đất khác' : 'Tải ảnh khu đất thật'}
                        <input type="file" accept="image/*" onChange={handleLandPhotoUpload} className="hidden" />
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          if (!config.landPolygon) {
                            setConfig((prev) => ({
                              ...prev,
                              landPolygon: createRectPolygon(prev.landWidth, prev.landDepth),
                            }));
                          }
                          setStep1LeftTab('draw2d');
                        }}
                        className="text-xs font-semibold text-amber-700 hover:underline cursor-pointer"
                      >
                        Đất méo / nở hậu? Vẽ 2D →
                      </button>
                    </div>
                  </>
                ) : (
                  <LandPolygonEditor
                    polygon={config.landPolygon || createRectPolygon(config.landWidth, config.landDepth)}
                    landWidth={config.landWidth}
                    landDepth={config.landDepth}
                    frontSetback={config.frontSetback}
                    onChange={(nextPoly) => {
                      const bounds = getPolygonBounds(nextPoly);
                      const trueFrontage = getActualFrontageWidth(nextPoly, bounds.width);
                      setConfig((prev) => ({
                        ...prev,
                        landPolygon: nextPoly,
                        // Store TRUE street frontage width (e.g. 4.2m) rather than inflated outer bounding box (6.8m)!
                        landWidth: Math.max(3.5, Math.min(18, trueFrontage)),
                        landDepth: Math.max(8, Math.min(30, bounds.depth)),
                      }));
                    }}
                  />
                )}
              </div>
            </div>

            {/* Bottom Full-Width: 10 Reference House Templates Gallery (Inspiration for AI Prompt) */}
            <div className="lg:col-span-12 bg-white rounded-2xl border border-stone-200 p-5 shadow-sm space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-stone-900 flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-amber-500" />
                    Thư viện 10 mẫu nhà đẹp tham khảo
                  </h3>
                  <p className="text-xs text-stone-500">
                    Bấm chọn 1 mẫu để lấy cảm hứng điền nhanh thông số & gợi ý prompt — anh/chị vẫn thoải mái viết thêm yêu cầu riêng cho AI ở ô trên.
                  </p>
                </div>
                <div className="flex items-center gap-1 bg-stone-100 p-1 rounded-xl">
                  {(
                    [
                      ['all', 'Tất cả (10)'],
                      ['curved', 'Bo cong / Vòm'],
                      ['townhouse', 'Nhà phố'],
                      ['villa', 'Biệt thự'],
                    ] as const
                  ).map(([cat, label]) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setTemplateFilter(cat)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                        templateFilter === cat
                          ? 'bg-white text-stone-900 shadow-xs'
                          : 'text-stone-600 hover:text-stone-900'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                {liveTemplates.filter((t) => templateFilter === 'all' || t.category === templateFilter).map((tpl) => {
                  const isSelected = activeTemplateId === tpl.id;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => handleApplyReferenceTemplate(tpl)}
                      className={`text-left rounded-xl border p-3 transition-all cursor-pointer flex flex-col justify-between gap-2 hover:shadow-md ${
                        isSelected
                          ? 'border-amber-500 bg-amber-50/60 ring-2 ring-amber-400/40'
                          : 'border-stone-200 bg-stone-50/40 hover:border-stone-400 hover:bg-white'
                      }`}
                    >
                      <div className="space-y-1.5">
                        {/* Visual Architectural Preview Image (from Seeder / PostgreSQL) */}
                        <div className="relative w-full h-24 rounded-lg overflow-hidden bg-stone-100 border border-stone-200/80">
                          <img
                            src={tpl.thumbnailUrl || `/static/previews/templates/${tpl.id}.svg`}
                            alt={tpl.name}
                            loading="lazy"
                            className="w-full h-full object-cover"
                          />
                          <span className="absolute top-1.5 left-1.5 text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-stone-900/85 text-white backdrop-blur-xs">
                            {tpl.tag}
                          </span>
                          <div className="absolute bottom-1.5 right-1.5 flex items-center gap-0.5 bg-white/90 px-1 py-0.5 rounded-full shadow-xs">
                            <span
                              className="w-2.5 h-2.5 rounded-full border border-stone-300"
                              style={{ backgroundColor: tpl.mainHex }}
                              title="Màu sơn chính"
                            />
                            <span
                              className="w-2.5 h-2.5 rounded-full border border-stone-300"
                              style={{ backgroundColor: tpl.accentHex }}
                              title="Điểm nhấn"
                            />
                            <span
                              className="w-2.5 h-2.5 rounded-full border border-stone-300"
                              style={{ backgroundColor: tpl.roofHex }}
                              title="Màu mái"
                            />
                          </div>
                        </div>
                        <div className="text-xs font-bold text-stone-900 leading-snug">{tpl.name}</div>
                        <div className="text-[11px] font-semibold text-amber-800">{tpl.specsLabel}</div>
                        <p className="text-[11px] text-stone-600 line-clamp-2 leading-relaxed">{tpl.summary}</p>
                      </div>
                      <div className="pt-1.5 border-t border-stone-200/70 flex items-center justify-between text-[10px] font-semibold text-stone-500">
                        <span>{getFacadeStyleInfo(tpl.preset.facadeStyle).short}</span>
                        <span className={isSelected ? 'text-amber-700' : 'text-stone-800'}>
                          {isSelected ? '✓ Đã chọn' : 'Thử mẫu →'}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* ==================== STEP 2 & STEP 3: INTERACTIVE 3D + 2D BLUEPRINT + AI COMPOSITE ==================== */}
        {(step === 2 || step === 3) && (
          <div className="space-y-4">
            {/* Architect Concept Brief Banner (Generated from Step 1 prompt) */}
            {concept && step === 2 && (
              <div className="bg-gradient-to-r from-stone-900 via-stone-800 to-stone-900 text-white rounded-2xl p-4 sm:p-5 shadow-md border border-stone-700/80 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1.5 max-w-2xl">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-400/20 text-amber-300 border border-amber-400/30">
                      <Sparkles className="w-3 h-3" />
                      {concept.usedRealAI ? 'Đề xuất từ Ngôi Nhà Số AI' : 'Phương án kiến trúc đề xuất'}
                    </span>
                    <span className="text-[11px] text-stone-400">
                      {config.landWidth}m × {config.landDepth}m • {config.floors} tầng • {liveRoomCounts.bedrooms} PN • {liveRoomCounts.bathrooms} WC
                    </span>
                  </div>
                  <h2 className="text-base sm:text-lg font-bold tracking-tight text-white">{concept.title}</h2>
                  <p className="text-xs text-stone-300 leading-relaxed">{concept.tagline}</p>
                  {hasCustomLandPhoto && concept.siteAnalysis && (
                    <div className="mt-1.5 inline-flex flex-wrap items-center gap-1.5 bg-amber-500/20 border border-amber-400/40 text-amber-200 px-2.5 py-1 rounded-lg text-[11px]">
                      <span className="font-bold">📍 AI đọc ảnh đất: {concept.siteAnalysis.siteType}</span>
                      {concept.siteAnalysis.neighborNotes && (
                        <span className="text-stone-200">— {concept.siteAnalysis.neighborNotes}</span>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap gap-1.5 lg:max-w-md lg:justify-end">
                  {concept.highlights.map((h, i) => (
                    <span
                      key={i}
                      className="text-[11px] bg-white/10 text-stone-100 border border-white/15 px-2.5 py-1 rounded-lg"
                    >
                      ✓ {h}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* ==================== IRREGULAR PLOT 3-OPTION PARETO COMPARISON (ONLY FOR IRREGULAR PLOTS) ==================== */}
            {step === 2 && irregularPareto && (
              <div className="bg-white rounded-2xl border border-amber-200/90 shadow-sm overflow-hidden">
                <div className="px-4 py-3 bg-gradient-to-r from-amber-50 via-stone-50 to-emerald-50/50 border-b border-amber-200/70 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-amber-500 text-white text-xs font-bold shrink-0">
                      A/B/C
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3 className="text-xs sm:text-sm font-bold text-stone-900 truncate">
                          So sánh Phương án Tối ưu Đất méo ({irregularPareto.options.length} phương án Pareto)
                        </h3>
                        <button
                          type="button"
                          onClick={() => {
                            const next = !solverV2Active;
                            setSolverFeatureFlags({ solverV2Enabled: next, estimateV2Enabled: next });
                            setSolverV2Active(next);
                            setConfig((prev) => ({ ...prev }));
                            showToast(next ? '⚡ Đã bật Solver V2 (phân hoạch mm)' : '↩️ Đã chuyển về Solver V1 (Kill Switch)');
                          }}
                          title="Chuyển nhanh giữa Solver V2 (phân hoạch mm) và Solver V1 dự phòng"
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold cursor-pointer transition-all ${
                            solverV2Active
                              ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                              : 'bg-stone-200 text-stone-700 hover:bg-stone-300'
                          }`}
                        >
                          {solverV2Active ? '⚡ Solver V2 (Bấm để về V1)' : 'Solver V1 (Bấm để bật V2)'}
                        </button>
                      </div>
                      <p className="text-[11px] text-stone-500 truncate">
                        Chấm điểm đa mục tiêu theo diện tích sử dụng, vùng nêm, diện tích chết, sáng thoáng &amp; chi phí
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        ['balanced', 'Cân bằng'],
                        ['area', 'Ưu tiên Diện tích'],
                        ['daylight', 'Ưu tiên Sáng thoáng'],
                        ['cost', 'Ưu tiên Tiết kiệm'],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setIrregularPriorityPreset(id)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${
                          irregularPriorityPreset === id
                            ? 'bg-stone-900 text-white shadow-xs'
                            : 'bg-white border border-stone-200 text-stone-600 hover:bg-stone-100'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setShowParetoPanel((v) => !v)}
                      className="px-2 py-1 rounded-lg text-[11px] font-semibold text-stone-500 hover:text-stone-900 hover:bg-white/80 cursor-pointer"
                    >
                      {showParetoPanel ? 'Thu gọn' : 'Mở rộng'}
                    </button>
                  </div>
                </div>

                {showParetoPanel && (
                  <div className="p-3 sm:p-4 space-y-3">
                    {irregularPareto.warnings.length > 0 && (
                      <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] text-amber-900 space-y-0.5">
                        {irregularPareto.warnings.map((w, i) => (
                          <div key={i}>⚠️ {w}</div>
                        ))}
                      </div>
                    )}

                    {irregularPareto.options.length > 0 && (
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        {irregularPareto.options.map((opt) => {
                          const isSelected = activeIrregularOptionId === opt.id;
                          const isExpanded = expandedScoreOptId === opt.id;
                          const deadColor =
                            opt.metrics.deadAreaPct <= 5
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : opt.metrics.deadAreaPct <= 10
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : 'bg-rose-50 text-rose-800 border-rose-200';
                          return (
                            <div
                              key={opt.id}
                              className={`rounded-xl border p-3 flex flex-col justify-between gap-2.5 transition-all ${
                                isSelected
                                  ? 'border-amber-500 bg-amber-50/35 ring-2 ring-amber-400/30 shadow-sm'
                                  : 'border-stone-200 bg-stone-50/40 hover:border-stone-300'
                              }`}
                            >
                              <div className="space-y-2">
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5">
                                      <span className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-stone-900 text-white text-[10px] font-bold shrink-0">
                                        {opt.code}
                                      </span>
                                      <span className="text-xs font-bold text-stone-900 truncate">{opt.title}</span>
                                    </div>
                                    <p className="text-[11px] text-stone-500 mt-0.5 leading-snug">{opt.subtitle}</p>
                                  </div>
                                  <div className="shrink-0 text-right">
                                    <span className="inline-flex items-baseline gap-0.5 px-2 py-0.5 rounded-lg bg-stone-900 text-amber-300 text-xs font-extrabold">
                                      {opt.score.total}
                                      <span className="text-[9px] text-stone-400 font-normal">/100</span>
                                    </span>
                                  </div>
                                </div>

                                {/* Mandatory Spatial Metrics Grid (Single Source of Truth) */}
                                <div className="grid grid-cols-2 gap-1.5 text-[10px]">
                                  <div className="rounded-lg bg-white border border-stone-200/80 px-2 py-1">
                                    <div className="text-stone-400">Sàn xây dựng / Tầng</div>
                                    <div className="font-bold text-stone-800">
                                      {opt.unifiedFloorAreaM2}m²/T ({opt.metrics.utilizationPct}% đất)
                                    </div>
                                  </div>
                                  <div className="rounded-lg bg-white border border-stone-200/80 px-2 py-1">
                                    <div className="text-stone-400">Tận dụng vùng nêm</div>
                                    <div className="font-bold text-emerald-700">
                                      {opt.metrics.wedgeUtilizationPct}% ({opt.metrics.wedgeAssignedM2}/{opt.metrics.wedgeTotalM2}m²)
                                    </div>
                                  </div>
                                  <div className={`rounded-lg border px-2 py-1 ${deadColor}`}>
                                    <div className="opacity-80">Diện tích chết</div>
                                    <div className="font-bold">
                                      {opt.metrics.deadAreaPct}% ({opt.metrics.deadAreaM2}m²)
                                    </div>
                                  </div>
                                  <div className="rounded-lg bg-white border border-stone-200/80 px-2 py-1">
                                    <div className="text-stone-400">Hiệu quả phòng chính</div>
                                    <div className="font-bold text-stone-800">{opt.metrics.mainRoomEfficiencyPct}%</div>
                                  </div>
                                </div>

                                {/* Cost Range + Separate Cabinet Cost */}
                                <div className="text-[11px] bg-white rounded-lg border border-stone-200/80 px-2.5 py-1.5 space-y-0.5">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-stone-500">Dự toán sơ bộ:</span>
                                    <span className="font-bold text-stone-900">
                                      {formatVND(opt.estimatedCostMinVND)} – {formatVND(opt.estimatedCostMaxVND)}
                                    </span>
                                  </div>
                                  <div className="flex items-center justify-between gap-2 text-[10px] text-stone-500">
                                    <span>Tủ đóng: {opt.cabinetAreaM2}m²/T ({opt.cabinetCostVND > 0 ? formatVND(opt.cabinetCostVND) : '0 đ'})</span>
                                    <span>Vùng mở: {opt.openZoneAreaM2}m²/T</span>
                                  </div>
                                </div>

                                {/* Plain-Vietnamese Wedge Explainability (P1.3) */}
                                <div className="text-[10px] text-stone-700 bg-amber-50/70 border border-amber-200/70 rounded-lg px-2 py-1 leading-snug">
                                  🧩 {opt.wedgeSummary}
                                </div>

                                {/* Pros & Cons */}
                                <div className="space-y-0.5 text-[10px] leading-snug">
                                  {opt.pros.slice(0, 2).map((p, idx) => (
                                    <div key={idx} className="text-emerald-800">✓ {p}</div>
                                  ))}
                                  {opt.cons.slice(0, 2).map((c, idx) => (
                                    <div key={idx} className="text-amber-800">• {c}</div>
                                  ))}
                                </div>

                                {/* Expandable 7-Component Score Breakdown */}
                                <div>
                                  <button
                                    type="button"
                                    onClick={() => setExpandedScoreOptId(isExpanded ? null : opt.id)}
                                    className="text-[10px] font-semibold text-stone-600 hover:text-stone-900 underline cursor-pointer"
                                  >
                                    {isExpanded ? 'Ẩn chi tiết 7 tiêu chí điểm' : 'Xem chi tiết 7 tiêu chí điểm'}
                                  </button>
                                  {isExpanded && (
                                    <div className="mt-1.5 rounded-lg bg-white border border-stone-200 p-2 text-[10px] space-y-1">
                                      <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-stone-700">
                                        <span>1. Tận dụng đất &amp; nêm:</span>
                                        <strong className="text-right">{opt.score.spaceUtilization}đ</strong>
                                        <span>2. Giao thông &amp; công năng:</span>
                                        <strong className="text-right">{opt.score.trafficFunction}đ</strong>
                                        <span>3. Sáng &amp; thông gió:</span>
                                        <strong className="text-right">{opt.score.daylightVent}đ</strong>
                                        <span>4. Riêng tư &amp; liền kề:</span>
                                        <strong className="text-right">{opt.score.privacyAdjacency}đ</strong>
                                        <span>5. Kết cấu &amp; dễ thi công:</span>
                                        <strong className="text-right">{opt.score.structureBuildability}đ</strong>
                                        <span>6. Hiệu quả chi phí:</span>
                                        <strong className="text-right">{opt.score.costEfficiency}đ</strong>
                                        <span>7. Phong thủy ánh sáng:</span>
                                        <strong className="text-right">{opt.score.lightFengShui}đ</strong>
                                      </div>
                                      {opt.score.deductionReasons.length > 0 && (
                                        <div className="pt-1 border-t border-stone-100 text-rose-700 space-y-0.5">
                                          <div className="font-semibold">Lý do trừ điểm:</div>
                                          {opt.score.deductionReasons.map((r, idx) => (
                                            <div key={idx}>– {r}</div>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </div>
                              </div>

                              <button
                                type="button"
                                onClick={() => {
                                  setConfig((prev) => ({
                                    ...prev,
                                    ...opt.configPatch,
                                    customRoomsByFloor: undefined,
                                  }));
                                  setActiveIrregularOptionId(opt.id);
                                  showToast(`✓ Đã áp dụng Phương án ${opt.code}: ${opt.title}`);
                                }}
                                className={`w-full py-1.5 px-3 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                                  isSelected
                                    ? 'bg-emerald-600 text-white shadow-xs'
                                    : 'bg-stone-900 hover:bg-stone-800 text-white'
                                }`}
                              >
                                {isSelected ? `✓ Đang chọn Phương án ${opt.code}` : `Áp dụng Phương án ${opt.code}`}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <div className="text-[10px] text-stone-500 flex items-center justify-between gap-2 pt-1 border-t border-stone-100">
                      <span>ℹ️ {irregularPareto.note}</span>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
            {/* LEFT VIEWPORT (7 cols, or Fullscreen overlay when expanded — z-[70] sits cleanly above sticky header!) */}
            <div
              className={
                isPreviewFullscreen
                  ? 'fixed inset-0 z-[70] bg-stone-950/95 backdrop-blur-sm p-3 sm:p-4 flex flex-col gap-2.5'
                  : 'lg:col-span-7 min-w-0 flex flex-col gap-3'
              }
            >
              {/* Mode Switcher Bar: 3 Crystal-Clear Views */}
              <div className="bg-white rounded-2xl border border-stone-200 p-2 flex flex-wrap items-center justify-between gap-2 shadow-sm">
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-1 bg-stone-100 p-1 rounded-xl w-full sm:w-auto">
                  <button
                    onClick={() => {
                      if (!compositeImage) {
                        handleGenerateComposite(true);
                      } else {
                        setViewMode('composite');
                      }
                    }}
                    className={`flex-1 sm:flex-initial justify-center flex items-center gap-1 px-2 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                      viewMode === 'composite'
                        ? 'bg-white text-stone-900 shadow-sm'
                        : 'text-stone-600 hover:text-stone-900'
                    }`}
                  >
                    <ImageIcon className="w-3.5 h-3.5 shrink-0" />
                    <span className="sm:hidden">Ghép đất</span>
                    <span className="hidden sm:inline">Phối cảnh trên đất</span>
                  </button>
                  <button
                    onClick={() => setViewMode('2d')}
                    className={`flex-1 sm:flex-initial justify-center flex items-center gap-1 px-2 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                      viewMode === '2d' ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-600 hover:text-stone-900'
                    }`}
                  >
                    <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
                    <span className="sm:hidden">Bản 2D</span>
                    <span className="hidden sm:inline">Mặt bằng 2D</span>
                  </button>
                  <button
                    onClick={() => setViewMode('3d')}
                    className={`flex-1 sm:flex-initial justify-center flex items-center gap-1 px-2 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                      viewMode === '3d' ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-600 hover:text-stone-900'
                    }`}
                  >
                    <Box className="w-3.5 h-3.5 shrink-0" />
                    <span className="sm:hidden">3D</span>
                    <span className="hidden sm:inline">Mô hình 3D</span>
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  {/* Lighting Switcher */}
                  <div className="flex items-center bg-stone-100 p-1 rounded-lg">
                    {(
                      [
                        ['day', Sun, 'Ban ngày'],
                        ['sunset', Sunset, 'Hoàng hôn'],
                        ['night', Moon, 'Buổi tối'],
                      ] as Array<[LightingMode, typeof Sun, string]>
                    ).map(([mode, Icon, title]) => (
                      <button
                        key={mode}
                        title={title}
                        onClick={() => setConfig({ ...config, lighting: mode })}
                        className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                          config.lighting === mode ? 'bg-white text-amber-600 shadow-sm' : 'text-stone-500 hover:text-stone-800'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                      </button>
                    ))}
                  </div>

                  {/* Chọn góc ghép ảnh trên đất: Chính diện hoặc Góc chéo 3/4 có chiều sâu */}
                  <div
                    className="flex items-center bg-stone-100 p-0.5 rounded-lg border border-stone-200 text-[11px] font-bold"
                    title="Chọn góc chụp ngôi nhà khi ghép lên đất"
                  >
                    <button
                      type="button"
                      onClick={() => setCompositeAngle('front')}
                      className={`px-2 py-1 rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                        compositeAngle === 'front'
                          ? 'bg-white text-stone-900 shadow-xs'
                          : 'text-stone-500 hover:text-stone-800'
                      }`}
                    >
                      Chính diện
                    </button>
                    <button
                      type="button"
                      onClick={() => setCompositeAngle('three-quarter-right')}
                      className={`px-2 py-1 rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                        compositeAngle !== 'front'
                          ? 'bg-white text-amber-700 shadow-xs'
                          : 'text-stone-500 hover:text-stone-800'
                      }`}
                    >
                      Góc chéo 3/4
                    </button>
                  </div>

                  <button
                    onClick={() => handleGenerateComposite(true)}
                    disabled={isGeneratingComposite}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 disabled:opacity-60 text-white text-xs font-semibold transition-colors cursor-pointer shadow-sm"
                  >
                    {isGeneratingComposite ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    {compositeImage ? 'Cập nhật ảnh ghép' : 'Ghép lên ảnh đất'}
                  </button>

                  {isPreviewFullscreen && (
                    <div className="flex items-center bg-stone-100 p-0.5 rounded-lg border border-stone-200">
                      <button
                        type="button"
                        onClick={handleUndo}
                        disabled={!canUndo}
                        title={canUndo ? `Hoàn tác (${history.past.length} bước • ⌘Z)` : 'Hoàn tác'}
                        className="p-1.5 rounded-md text-stone-700 hover:bg-white disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                      >
                        <Undo2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={handleRedo}
                        disabled={!canRedo}
                        title={canRedo ? `Làm lại (${history.future.length} bước • ⇧⌘Z)` : 'Làm lại'}
                        className="p-1.5 rounded-md text-stone-700 hover:bg-white disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                      >
                        <Redo2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  <button
                    onClick={() => setIsPreviewFullscreen((v) => !v)}
                    title={isPreviewFullscreen ? 'Thu nhỏ (Esc)' : 'Mở rộng toàn màn hình'}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                      isPreviewFullscreen
                        ? 'bg-stone-900 text-white border-stone-900 hover:bg-stone-800'
                        : 'bg-stone-100 hover:bg-stone-200 text-stone-800 border-stone-200'
                    }`}
                  >
                    {isPreviewFullscreen ? (
                      <>
                        <Minimize2 className="w-3.5 h-3.5" />
                        <span>Thu nhỏ</span>
                      </>
                    ) : (
                      <Maximize2 className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>

              {/* Interior / Walkthrough Camera Mode Bar (when in 3D view) */}
              {viewMode === '3d' && (
                <div className="bg-white rounded-2xl border border-stone-200 px-2.5 sm:px-3 py-2 flex flex-wrap items-center justify-between gap-2 shadow-sm">
                  <div className="grid grid-cols-3 sm:flex sm:flex-wrap items-center gap-1 w-full sm:w-auto">
                    <button
                      onClick={() => setCameraViewMode('exterior')}
                      className={`flex-1 sm:flex-initial justify-center flex items-center gap-1 px-2 sm:px-2.5 py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                        cameraViewMode === 'exterior'
                          ? 'bg-stone-900 text-white shadow-xs'
                          : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
                      }`}
                    >
                      <Building2 className="w-3.5 h-3.5 shrink-0" />
                      Ngoại thất
                    </button>
                    <button
                      onClick={() => setCameraViewMode('cutaway')}
                      className={`flex-1 sm:flex-initial justify-center flex items-center gap-1 px-2 sm:px-2.5 py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                        cameraViewMode === 'cutaway'
                          ? 'bg-stone-900 text-white shadow-xs'
                          : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
                      }`}
                    >
                      <Layers className="w-3.5 h-3.5 shrink-0" />
                      <span className="sm:hidden">Mặt cắt</span>
                      <span className="hidden sm:inline">Mặt cắt phòng</span>
                    </button>
                    <button
                      onClick={() => setCameraViewMode('inside')}
                      className={`flex-1 sm:flex-initial justify-center flex items-center gap-1 px-2 sm:px-2.5 py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                        cameraViewMode === 'inside'
                          ? 'bg-amber-500 text-white shadow-xs'
                          : 'bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100'
                      }`}
                    >
                      <DoorOpen className="w-3.5 h-3.5 shrink-0" />
                      <span className="sm:hidden">Vào nhà</span>
                      <span className="hidden sm:inline">Đi vào trong nhà</span>
                    </button>
                  </div>

                  {/* Sub-controls for Cutaway Floor or Inside Room */}
                  {cameraViewMode === 'cutaway' && (
                    <div className="flex flex-wrap items-center gap-1">
                      {Array.from({ length: config.floors }, (_, i) => i + 1).map((fl) => (
                        <React.Fragment key={fl}>
                          <button
                            onClick={() => setCutawayFloor(fl)}
                            className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                              cutawayFloor === fl
                                ? 'bg-amber-100 text-amber-900 border border-amber-300'
                                : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
                            }`}
                          >
                            {config.roofType === 'tum-terrace' && config.floors >= 2 && fl === config.floors
                              ? `Tầng ${fl} (Tum & Sân thượng)`
                              : `Tầng ${fl}`}
                          </button>
                          {fl === 1 && config.hasMezzanine && (
                            <button
                              onClick={() => setCutawayFloor(1.5)}
                              className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                                cutawayFloor === 1.5
                                  ? 'bg-sky-600 text-white border border-sky-700 shadow-2xs'
                                  : 'bg-sky-50 text-sky-800 border border-sky-200 hover:bg-sky-100'
                              }`}
                            >
                              Tầng lửng
                            </button>
                          )}
                        </React.Fragment>
                      ))}
                    </div>
                  )}

                  {/* Quick 1-click toggles for Special Floor Structures (Tum + Open Terrace, Mezzanine, Basement) */}
                  <div className="w-full flex flex-wrap items-center gap-1.5 pt-1 border-t border-stone-100">
                    <span className="text-[10px] font-bold text-stone-400 uppercase tracking-wide mr-0.5">
                      Kết cấu đặc biệt:
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        requestRoofTumChange({
                          roofType: config.roofType === 'tum-terrace' ? 'flat' : 'tum-terrace',
                        })
                      }
                      className={`px-2 py-0.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                        config.roofType === 'tum-terrace'
                          ? 'bg-emerald-600 text-white border-emerald-700 shadow-2xs'
                          : 'bg-stone-50 text-stone-600 border-stone-200 hover:bg-stone-100'
                      }`}
                    >
                      {config.roofType === 'tum-terrace' ? '✓ Tầng tum + Sân thượng mở' : '+ Tầng tum + Sân thượng mở'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (config.hasMezzanine && cutawayFloor === 1.5) {
                          setCutawayFloor(1);
                        }
                        setConfig((prev) => ({
                          ...prev,
                          hasMezzanine: !prev.hasMezzanine,
                        }));
                      }}
                      className={`px-2 py-0.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                        config.hasMezzanine
                          ? 'bg-amber-500 text-white border-amber-600 shadow-2xs'
                          : 'bg-stone-50 text-stone-600 border-stone-200 hover:bg-stone-100'
                      }`}
                    >
                      {config.hasMezzanine ? '✕ Xóa Gác lửng' : '+ Gác lửng'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setConfig((prev) => ({
                          ...prev,
                          hasBasement: !prev.hasBasement,
                        }))
                      }
                      className={`px-2 py-0.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                        config.hasBasement
                          ? 'bg-stone-800 text-white border-stone-900 shadow-2xs'
                          : 'bg-stone-50 text-stone-600 border-stone-200 hover:bg-stone-100'
                      }`}
                    >
                      {config.hasBasement ? '✕ Xóa Bán hầm' : '+ Bán hầm'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setConfig((prev) => {
                          const nextDual = !prev.dualFrontFacade;
                          return {
                            ...prev,
                            dualFrontFacade: nextDual,
                            ...(nextDual ? { rearSetback: 0 } : {}),
                          };
                        })
                      }
                      title="Dựng kiến trúc mặt tiền đối xứng cả mặt trước và mặt sau"
                      className={`px-2 py-0.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                        config.dualFrontFacade
                          ? 'bg-indigo-600 text-white border-indigo-700 shadow-2xs'
                          : 'bg-stone-50 text-stone-600 border-stone-200 hover:bg-stone-100'
                      }`}
                    >
                      {config.dualFrontFacade ? '✓ 2 mặt tiền trước–sau' : '+ 2 mặt tiền trước–sau'}
                    </button>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-stone-50 border border-stone-200 text-stone-700">
                      <span className="text-stone-500">Mặt sau lùi:</span>
                      <button
                        type="button"
                        onClick={() =>
                          setConfig((prev) => ({
                            ...prev,
                            rearSetback: Math.max(0, Math.round(((prev.rearSetback ?? 1) - 0.5) * 10) / 10),
                          }))
                        }
                        className="w-4 h-4 rounded bg-stone-200 hover:bg-stone-300 text-stone-800 font-bold leading-none cursor-pointer"
                        title="Giảm khoảng lùi mặt sau (0m = xây sát ranh sau)"
                      >
                        −
                      </button>
                      <span className="font-bold text-stone-900 tabular-nums min-w-[26px] text-center">
                        {config.rearSetback ?? 1}m
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setConfig((prev) => ({
                            ...prev,
                            rearSetback: Math.min(5, Math.round(((prev.rearSetback ?? 1) + 0.5) * 10) / 10),
                          }))
                        }
                        className="w-4 h-4 rounded bg-stone-200 hover:bg-stone-300 text-stone-800 font-bold leading-none cursor-pointer"
                        title="Tăng khoảng lùi mặt sau (tạo sân sau / giếng trời)"
                      >
                        +
                      </button>
                    </span>
                  </div>

                  {(cameraViewMode === 'inside' || cameraViewMode === 'cutaway') && (() => {
                    const visibleChips =
                      cameraViewMode === 'inside'
                        ? allRooms
                        : allRooms.filter((rm) => rm.floor === cutawayFloor && rm.type !== 'skylight');
                    if (visibleChips.length === 0) return null;
                    return (
                      <div className="w-full space-y-1.5 pt-1 pb-0.5 border-t border-stone-100">
                        <div className="w-full flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] font-bold text-stone-400 uppercase tracking-wide mr-0.5">
                            Phòng (✏️ tên · ⇄ đổi vị trí):
                          </span>
                          {visibleChips.map((rm) => {
                            const isSwapSource = swappingRoomSource?.id === rm.id;
                            const isSwapCandidate =
                              Boolean(swappingRoomSource) &&
                              swappingRoomSource?.floor === rm.floor &&
                              swappingRoomSource?.id !== rm.id &&
                              rm.floor !== 1.5 &&
                              !['hallway', 'balcony', 'skylight'].includes(rm.type);
                            const canSwapThis =
                              rm.floor !== 1.5 && !['hallway', 'balcony', 'skylight'].includes(rm.type);
                            return (
                              <div
                                key={rm.id}
                                className={`inline-flex items-center rounded-lg overflow-hidden border transition-colors ${
                                  isSwapSource
                                    ? 'bg-indigo-600 text-white border-indigo-700 shadow-xs ring-2 ring-indigo-300'
                                    : isSwapCandidate
                                    ? 'bg-indigo-50 text-indigo-900 border-indigo-300 hover:bg-indigo-100'
                                    : selectedRoomId === rm.id && cameraViewMode === 'inside'
                                    ? 'bg-amber-500 text-white border-amber-600 shadow-xs'
                                    : 'bg-stone-100 text-stone-700 border-stone-200 hover:bg-stone-200/80'
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (isSwapCandidate && swappingRoomSource) {
                                      const isWcAndBed =
                                        (swappingRoomSource.type === 'bathroom' && rm.type === 'bedroom') ||
                                        (swappingRoomSource.type === 'bedroom' && rm.type === 'bathroom');
                                      const res = isWcAndBed
                                        ? tryAttachEnsuiteWcSafely(
                                            config,
                                            rm.floor,
                                            swappingRoomSource.type === 'bathroom' ? swappingRoomSource.id : rm.id,
                                            swappingRoomSource.type === 'bedroom' ? swappingRoomSource.id : rm.id
                                          )
                                        : trySafeRoomSwap(config, rm.floor, swappingRoomSource.id, rm.id);
                                      setSwappingRoomSource(null);
                                      if (res.ok && res.nextConfig) {
                                        setConfig(res.nextConfig);
                                        setLayoutGuardAlert(null);
                                        showToast(res.message);
                                      } else {
                                        setLayoutGuardAlert(res.message);
                                        showToast(`⚠️ ${res.message}`);
                                      }
                                      return;
                                    }
                                    setSelectedRoomId(rm.id);
                                    if (cameraViewMode !== 'inside') setCameraViewMode('inside');
                                  }}
                                  title={
                                    isSwapCandidate
                                      ? (swappingRoomSource?.type === 'bathroom' && rm.type === 'bedroom') ||
                                        (swappingRoomSource?.type === 'bedroom' && rm.type === 'bathroom')
                                        ? `Bấm để gắn WC khép kín ngay cạnh "${rm.type === 'bedroom' ? rm.label : swappingRoomSource?.label}"`
                                        : `Bấm để đổi vị trí với "${swappingRoomSource?.label}"`
                                      : `Vào xem "${rm.label}" (${rm.width}m × ${rm.depth}m = ${rm.areaM2} m²)`
                                  }
                                  className="whitespace-nowrap pl-2.5 pr-1.5 py-1 text-[11px] font-semibold cursor-pointer"
                                >
                                  {rm.floor === 1.5 ? 'TL' : `T${rm.floor}`} • {rm.label} ({rm.areaM2}m²)
                                  {rm.ensuiteParentId && (
                                    <span className="ml-1 px-1 py-0.2 rounded bg-sky-600/90 text-white text-[9px] font-bold">
                                      Khép kín
                                    </span>
                                  )}
                                </button>
                                {rm.type === 'bathroom' && rm.ensuiteParentId && (
                                  <>
                                    <button
                                      type="button"
                                      title="Đảo WC khép kín sang trái / phải phòng ngủ (để sát cửa sổ hoặc sát giữa)"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        const res = tryFlipEnsuiteSideSafely(config, rm.floor, rm.id);
                                        if (res.ok && res.nextConfig) {
                                          setConfig(res.nextConfig);
                                          setLayoutGuardAlert(null);
                                          showToast(res.message);
                                        } else {
                                          setLayoutGuardAlert(res.message);
                                          showToast(`⚠️ ${res.message}`);
                                        }
                                      }}
                                      className="px-1.5 py-1 border-l border-stone-200/80 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-[10px] font-bold cursor-pointer transition-colors"
                                    >
                                      ⇄ Trái/Phải
                                    </button>
                                    <button
                                      type="button"
                                      title="Tách WC khép kín ra lại hành lang chung"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        const res = tryAttachEnsuiteWcSafely(config, rm.floor, rm.id, null);
                                        if (res.ok && res.nextConfig) {
                                          setConfig(res.nextConfig);
                                          setLayoutGuardAlert(null);
                                          showToast(res.message);
                                        } else {
                                          setLayoutGuardAlert(res.message);
                                          showToast(`⚠️ ${res.message}`);
                                        }
                                      }}
                                      className="px-1.5 py-1 border-l border-stone-200/80 bg-sky-50 hover:bg-sky-100 text-sky-800 text-[10px] font-bold cursor-pointer transition-colors"
                                    >
                                      ↩ Tách
                                    </button>
                                  </>
                                )}
                                <button
                                  type="button"
                                  title={`Đổi tên / công năng "${rm.label}"`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSwappingRoomSource(null);
                                    setRenamingRoomTarget({ id: rm.id, floor: rm.floor, label: rm.label, type: rm.type });
                                    setRenamingRoomDraft(rm.label);
                                    setRenamingRoomType(rm.type);
                                  }}
                                  className={`px-1.5 py-1 border-l cursor-pointer transition-colors ${
                                    isSwapSource || (selectedRoomId === rm.id && cameraViewMode === 'inside')
                                      ? 'border-white/30 hover:bg-black/15 text-white'
                                      : 'border-stone-200/80 hover:bg-amber-100 text-stone-500 hover:text-amber-800'
                                  }`}
                                >
                                  <Pencil className="w-3 h-3" />
                                </button>
                                {canSwapThis && (
                                  <button
                                    type="button"
                                    title={
                                      isSwapSource
                                        ? 'Hủy đổi vị trí'
                                        : isSwapCandidate
                                        ? `Đổi vị trí "${swappingRoomSource?.label}" ↔ "${rm.label}"`
                                        : `Đổi vị trí "${rm.label}" với phòng khác trên cùng tầng`
                                    }
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setRenamingRoomTarget(null);
                                      if (isSwapSource) {
                                        setSwappingRoomSource(null);
                                        return;
                                      }
                                      if (isSwapCandidate && swappingRoomSource) {
                                        const isWcAndBed =
                                          (swappingRoomSource.type === 'bathroom' && rm.type === 'bedroom') ||
                                          (swappingRoomSource.type === 'bedroom' && rm.type === 'bathroom');
                                        const res = isWcAndBed
                                          ? tryAttachEnsuiteWcSafely(
                                              config,
                                              rm.floor,
                                              swappingRoomSource.type === 'bathroom' ? swappingRoomSource.id : rm.id,
                                              swappingRoomSource.type === 'bedroom' ? swappingRoomSource.id : rm.id
                                            )
                                          : trySafeRoomSwap(config, rm.floor, swappingRoomSource.id, rm.id);
                                        setSwappingRoomSource(null);
                                        if (res.ok && res.nextConfig) {
                                          setConfig(res.nextConfig);
                                          setLayoutGuardAlert(null);
                                          showToast(res.message);
                                        } else {
                                          setLayoutGuardAlert(res.message);
                                          showToast(`⚠️ ${res.message}`);
                                        }
                                        return;
                                      }
                                      setSwappingRoomSource({ id: rm.id, floor: rm.floor, label: rm.label, type: rm.type });
                                      setLayoutGuardAlert(null);
                                    }}
                                    className={`px-1.5 py-1 border-l text-[11px] font-bold cursor-pointer transition-colors ${
                                      isSwapSource
                                        ? 'border-white/30 hover:bg-indigo-700 text-white'
                                        : isSwapCandidate
                                        ? 'border-indigo-300 bg-indigo-600 text-white hover:bg-indigo-700'
                                        : selectedRoomId === rm.id && cameraViewMode === 'inside'
                                        ? 'border-amber-400/60 hover:bg-amber-600 text-white'
                                        : 'border-stone-200/80 hover:bg-indigo-100 text-stone-500 hover:text-indigo-800'
                                    }`}
                                  >
                                    ⇄
                                  </button>
                                )}
                              </div>
                            );
                          })}
                          {cameraViewMode === 'cutaway' && (
                            <select
                              value=""
                              onChange={(e) => {
                                const rt = e.target.value as RoomType;
                                if (!rt) return;
                                const labelMap: Record<RoomType, string> = {
                                  living: 'Phòng khách',
                                  kitchen: 'Bếp & Phòng ăn',
                                  bedroom: 'Phòng ngủ mới',
                                  bathroom: 'WC mới',
                                  'garage-room': 'Gara ô tô trong nhà',
                                  pool: 'Khu Bể bơi trong nhà',
                                  'wooden-pavilion': 'Nhà sàn bằng gỗ',
                                  altar: 'Phòng thờ',
                                  gym: 'Phòng Gym / Thể thao',
                                  study: 'Phòng đọc sách / Làm việc',
                                  balcony: 'Ban công / Sân thượng',
                                  laundry: 'Phòng giặt & Sân phơi',
                                  dressing: 'Phòng thay đồ',
                                  entertainment: 'Giải trí / Karaoke',
                                  kids: 'Phòng trẻ em',
                                  'tea-room': 'Phòng trà / SHC',
                                  storage: 'Phòng kho',
                                  skylight: 'Giếng trời tiểu cảnh',
                                  hallway: 'Hành lang / Sảnh chung',
                                };
                                const lbl = labelMap[rt] || 'Phòng mới';
                                setConfig((prev) => {
                                  const { nextConfig } = applyRoomActionsWithValidation(prev, [
                                    { action: 'add', floor: cutawayFloor, type: rt, label: lbl },
                                  ]);
                                  return nextConfig;
                                });
                                showToast(
                                  `➕ Đã thêm "${lbl}" vào ${cutawayFloor === 1.5 ? 'Tầng lửng' : `Tầng ${cutawayFloor}`}`
                                );
                              }}
                              title="Thêm nhanh phòng mới vào tầng đang xem"
                              className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer transition-colors"
                            >
                              <option value="">+ Thêm phòng {cutawayFloor === 1.5 ? 'lửng' : `T${cutawayFloor}`}</option>
                              <option value="living">🛋️ Phòng khách</option>
                              <option value="kitchen">🍽️ Bếp &amp; Phòng ăn</option>
                              <option value="bedroom">🛏️ Phòng ngủ mới</option>
                              <option value="bathroom">🚿 Nhà vệ sinh (WC)</option>
                              <option value="garage-room">🚗 Gara ô tô trong nhà</option>
                              <option value="pool">🏊 Khu Bể bơi trong nhà</option>
                              <option value="wooden-pavilion">🏯 Nhà sàn bằng gỗ</option>
                              <option value="altar">🏮 Phòng thờ / Gian thờ</option>
                              <option value="gym">🏋️ Phòng Gym / Thể thao</option>
                              <option value="study">📚 Phòng đọc sách / Làm việc</option>
                              <option value="balcony">🌿 Ban công / Sân thượng</option>
                              <option value="laundry">🫧 Phòng giặt &amp; Sân phơi</option>
                              <option value="dressing">👗 Phòng thay đồ (Walk-in)</option>
                              <option value="entertainment">🎬 Giải trí / Karaoke</option>
                              <option value="kids">🧸 Phòng trẻ em</option>
                              <option value="tea-room">🍵 Phòng trà / SHC</option>
                              <option value="storage">📦 Phòng kho</option>
                              <option value="skylight">☀️ Giếng trời tiểu cảnh</option>
                              <option value="hallway">🚪 Hành lang / Sảnh chung</option>
                            </select>
                          )}
                        </div>
                        {swappingRoomSource && (
                          <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-indigo-50 border border-indigo-300 text-[11px] text-indigo-950">
                            <span>
                              ⇄ Đang chọn <strong>{swappingRoomSource.label}</strong> (Tầng {swappingRoomSource.floor}) —{' '}
                              {swappingRoomSource.type === 'bathroom'
                                ? 'bấm vào phòng ngủ bất kỳ cùng tầng để gắn WC khép kín ngay cạnh/trong phòng ngủ, hoặc bấm vào WC khác để đổi chỗ.'
                                : 'bấm vào phòng khác cùng tầng để đổi vị trí an toàn (hoặc bấm vào WC để gắn WC khép kín vào phòng ngủ này).'}
                            </span>
                            <button
                              type="button"
                              onClick={() => setSwappingRoomSource(null)}
                              className="px-2 py-0.5 rounded-md bg-white hover:bg-indigo-100 border border-indigo-300 text-indigo-800 font-bold text-[10px] cursor-pointer"
                            >
                              ✕ Hủy
                            </button>
                          </div>
                        )}
                        {layoutGuardAlert && (
                          <div className="flex items-start justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-amber-50 border border-amber-300 text-[11px] text-amber-950">
                            <span>
                              ⚠️ <strong>Đã chặn thao tác để bảo vệ kết cấu:</strong> {layoutGuardAlert}
                            </span>
                            <button
                              type="button"
                              onClick={() => setLayoutGuardAlert(null)}
                              className="px-1.5 py-0.5 rounded hover:bg-amber-200/60 text-amber-900 font-bold cursor-pointer shrink-0"
                            >
                              ✕
                            </button>
                          </div>
                        )}
                        {renamingRoomTarget && (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              const trimmed = renamingRoomDraft.trim();
                              if (!trimmed) return;
                              setConfig((prev) => {
                                const { nextConfig } = applyRoomActionsWithValidation(prev, [
                                  {
                                    action: 'rename',
                                    floor: renamingRoomTarget.floor,
                                    labelMatch: renamingRoomTarget.label,
                                    newLabel: trimmed,
                                    newType: renamingRoomType,
                                  },
                                ]);
                                return nextConfig;
                              });
                              showToast(`✏️ Đã đổi "${renamingRoomTarget.label}" → "${trimmed}"`);
                              setRenamingRoomTarget(null);
                            }}
                            className="flex flex-wrap items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-amber-50 border border-amber-300 text-xs"
                          >
                            <span className="font-bold text-amber-900 shrink-0">
                              Đổi tên ({renamingRoomTarget.floor === 1.5 ? 'Tầng lửng' : `T${renamingRoomTarget.floor}`}):
                            </span>
                            <input
                              type="text"
                              autoFocus
                              value={renamingRoomDraft}
                              onChange={(e) => setRenamingRoomDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Escape') setRenamingRoomTarget(null);
                              }}
                              placeholder="Nhập tên phòng mới..."
                              className="flex-1 min-w-[140px] max-w-[230px] px-2.5 py-1 rounded-lg bg-white border border-amber-400 text-stone-900 text-xs focus:outline-none focus:ring-1 focus:ring-amber-500"
                            />
                            <select
                              value={renamingRoomType}
                              onChange={(e) => setRenamingRoomType(e.target.value as RoomType)}
                              title="Đổi công năng & nội thất mặc định"
                              className="px-2 py-1 rounded-lg bg-white border border-stone-300 text-stone-800 text-[11px] cursor-pointer"
                            >
                              <option value="living">Phòng khách</option>
                              <option value="kitchen">Bếp &amp; Phòng ăn</option>
                              <option value="bedroom">Phòng ngủ</option>
                              <option value="bathroom">Nhà vệ sinh / Phòng tắm</option>
                              <option value="garage-room">Gara ô tô trong nhà</option>
                              <option value="pool">Khu Bể bơi</option>
                              <option value="wooden-pavilion">Nhà sàn bằng gỗ</option>
                              <option value="altar">Phòng thờ</option>
                              <option value="study">Phòng làm việc / Đọc sách</option>
                              <option value="storage">Phòng kho</option>
                              <option value="laundry">Giặt phơi</option>
                              <option value="balcony">Ban công / Sân thượng</option>
                              <option value="dressing">Phòng thay đồ</option>
                              <option value="gym">Phòng Gym</option>
                              <option value="entertainment">Giải trí / Karaoke</option>
                              <option value="kids">Phòng trẻ em</option>
                              <option value="tea-room">Phòng trà / SHC</option>
                              <option value="skylight">Giếng trời tiểu cảnh</option>
                              <option value="hallway">Hành lang / Sảnh</option>
                            </select>
                            <button
                              type="submit"
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" /> Lưu
                            </button>
                            <button
                              type="button"
                              onClick={() => setRenamingRoomTarget(null)}
                              className="px-2 py-1 rounded-lg bg-white border border-stone-300 text-stone-600 hover:bg-stone-100 text-[11px] font-semibold cursor-pointer"
                            >
                              Hủy
                            </button>
                          </form>
                        )}
                      </div>
                    );
                  })()}
                </div>
              )}

              {/* Main 3D / Composite Stage */}
              <div
                className={`relative bg-stone-200 rounded-2xl border border-stone-200 overflow-hidden shadow-sm ${
                  isPreviewFullscreen ? 'flex-1 min-h-0' : 'h-[360px] sm:h-[500px] lg:h-[540px]'
                }`}
              >
                {/* Keep 3D Viewer mounted so snapshot works instantly even when viewing composite */}
                <div className={`w-full h-full ${viewMode === '3d' ? 'block' : 'invisible absolute inset-0'}`}>
                  <House3DViewer
                    ref={viewerRef}
                    config={config}
                    activePaintZone={step === 3 ? activePaintZone : null}
                    onSelectPaintZone={(zone) => {
                      setActivePaintZone(zone);
                      if (step === 2) setStep(3);
                    }}
                    onEnterRoom={(roomId) => {
                      setSelectedRoomId(roomId);
                      setCameraViewMode('inside');
                    }}
                    onUpdateInterior={(patch) =>
                      setConfig((prev) => ({
                        ...prev,
                        interior: {
                          ...(prev.interior || INITIAL_CONFIG.interior),
                          ...patch,
                        },
                      }))
                    }
                    onUpdateInteriorWallColor={(hex) =>
                      setConfig((prev) => ({ ...prev, interiorWallColor: hex }))
                    }
                    onUpdateWindowConfig={(patch) =>
                      setConfig((prev) => ({ ...prev, ...patch }))
                    }
                    onUpdateStairConfig={(patch) => {
                      if (patch.stairDepthPosition !== undefined) {
                        const res = trySafeStairDepthPosition(config, patch.stairDepthPosition);
                        if (res.ok && res.nextConfig) {
                          setConfig(res.nextConfig);
                          setLayoutGuardAlert(null);
                          showToast(res.message);
                        } else {
                          setLayoutGuardAlert(res.message);
                          showToast(`⚠️ ${res.message}`);
                        }
                        return;
                      }
                      setConfig((prev) => ({ ...prev, ...patch }));
                    }}
                    onUpdateRoofConfig={(patch) => requestRoofTumChange(patch)}
                    onUpdateFacadeStyle={(style) => setConfig((prev) => ({ ...prev, facadeStyle: style }))}
                    onUpdateFloorOverride={(floorNum, patch) =>
                      setConfig((prev) => ({
                        ...prev,
                        floorOverrides: {
                          ...(prev.floorOverrides || {}),
                          [floorNum]: {
                            frontDelta: 0,
                            backDelta: 0,
                            leftDelta: 0,
                            rightDelta: 0,
                            splitShift: 0,
                            ...(prev.floorOverrides?.[floorNum] || {}),
                            ...patch,
                          },
                        },
                      }))
                    }
                    onResizeRoomWeight={(floorNum, roomId, nextWeight) =>
                      setConfig((prev) => {
                        const existing = getFloorRoomSpecs(prev, floorNum);
                        const clamped = Math.max(0.45, Math.min(2.6, Math.round(nextWeight * 20) / 20));
                        const updated = existing.map((r) =>
                          r.id === roomId ? { ...r, weight: clamped } : r
                        );
                        return {
                          ...prev,
                          customRoomsByFloor: {
                            ...(prev.customRoomsByFloor || {}),
                            [floorNum]: updated,
                          },
                        };
                      })
                    }
                    autoRotate={autoRotate}
                    cameraViewMode={cameraViewMode}
                    cutawayFloor={cutawayFloor}
                    selectedRoomId={selectedRoomId}
                  />
                </div>

                {/* 2D Architectural Floorplan View */}
                {viewMode === '2d' && (
                  <div className="w-full h-full relative bg-[#F8F6F1]">
                    <Floorplan2DViewer
                      config={config}
                      selectedFloor={cutawayFloor}
                      onSelectFloor={setCutawayFloor}
                      onUpdateWedgeOverride={(wedgeId, role) =>
                        setConfig((prev) => ({
                          ...prev,
                          irregularWedgeOverrides: {
                            ...(prev.irregularWedgeOverrides || {}),
                            [wedgeId]: role,
                          },
                        }))
                      }
                      onEnterRoom={(roomId) => {
                        setSelectedRoomId(roomId);
                        setViewMode('3d');
                        setCameraViewMode('inside');
                      }}
                      onSwapRooms={(floorNum, roomIdA, roomIdB) => {
                        const res = trySafeRoomSwap(config, floorNum, roomIdA, roomIdB);
                        if (res.ok && res.nextConfig) {
                          setConfig(res.nextConfig);
                          setLayoutGuardAlert(null);
                          showToast(res.message);
                        } else {
                          setLayoutGuardAlert(res.message);
                          showToast(`⚠️ ${res.message}`);
                        }
                      }}
                      onUpdateFloorOverride={(floorNum, patch) =>
                        setConfig((prev) => ({
                          ...prev,
                          floorOverrides: {
                            ...(prev.floorOverrides || {}),
                            [floorNum]: {
                              frontDelta: 0,
                              backDelta: 0,
                              leftDelta: 0,
                              rightDelta: 0,
                              splitShift: 0,
                              ...(prev.floorOverrides?.[floorNum] || {}),
                              ...patch,
                            },
                          },
                        }))
                      }
                      onResizeRoomWeight={(floorNum, roomId, nextWeight) =>
                        setConfig((prev) => {
                          const existing = getFloorRoomSpecs(prev, floorNum);
                          const clamped = Math.max(0.45, Math.min(2.6, Math.round(nextWeight * 20) / 20));
                          const updated = existing.map((r) =>
                            r.id === roomId ? { ...r, weight: clamped } : r
                          );
                          return {
                            ...prev,
                            customRoomsByFloor: {
                              ...(prev.customRoomsByFloor || {}),
                              [floorNum]: updated,
                            },
                          };
                        })
                      }
                      onApplyRoomAction={(action) => {
                        setConfig((prev) => {
                          const { nextConfig, appliedNotes } = applyRoomActionsWithValidation(prev, [action]);
                          if (appliedNotes[0]) showToast(appliedNotes[0]);
                          return nextConfig;
                        });
                      }}
                      onToggleRemoveWall={(wallId) => {
                        setConfig((prev) => {
                          const cur = new Set(prev.interior?.removedWalls || []);
                          const removing = !cur.has(wallId);
                          if (removing) cur.add(wallId);
                          else cur.delete(wallId);
                          showToast(removing ? 'Đã xóa vách ngăn (mở thông phòng)' : 'Đã khôi phục vách ngăn');
                          return {
                            ...prev,
                            interior: {
                              ...(prev.interior || INITIAL_CONFIG.interior),
                              removedWalls: Array.from(cur),
                            },
                          };
                        });
                      }}
                      onUndo={canUndo ? handleUndo : undefined}
                    />
                  </div>
                )}

                {/* Composite Image Overlay */}
                {viewMode === 'composite' && (
                  <div className="w-full h-full relative bg-stone-900 flex items-center justify-center">
                    {isGeneratingComposite ? (
                      <div className="text-center text-white space-y-3 p-6">
                        <Loader2 className="w-10 h-10 animate-spin mx-auto text-amber-400" />
                        <p className="text-sm font-medium">
                          {apiKey
                            ? 'AI đang ghép ngôi nhà lên ảnh khu đất thật...'
                            : 'Đang ghép phối cảnh 3D lên ảnh khu đất...'}
                        </p>
                      </div>
                    ) : (
                      <>
                        <img
                          src={showBeforeLand ? landPhoto : compositeImage || landPhoto}
                          alt="Phối cảnh ghép đất"
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2">
                          <div className="bg-stone-900/75 backdrop-blur-sm text-stone-100 text-[11px] px-3 py-1.5 rounded-lg max-w-md">
                            {compositeNote}
                          </div>
                          <div className="flex items-center gap-1.5">
                            {apiKey && (
                              <button
                                onClick={() => handleGenerateComposite(true, true)}
                                disabled={isGeneratingComposite}
                                title="Ghép trực tiếp khối 3D lên ảnh chụp gốc mà không để AI vẽ lại bối cảnh"
                                className="bg-amber-500 hover:bg-amber-600 text-white px-3 py-1.5 rounded-lg text-xs font-semibold shadow-md cursor-pointer"
                              >
                                Ghép 3D giữ 100% ảnh gốc
                              </button>
                            )}
                            {hasCustomLandPhoto && (
                              <button
                                onMouseDown={() => setShowBeforeLand(true)}
                                onMouseUp={() => setShowBeforeLand(false)}
                                onMouseLeave={() => setShowBeforeLand(false)}
                                onClick={() => setShowBeforeLand((v) => !v)}
                                className="bg-white/95 text-stone-900 px-3 py-1.5 rounded-lg text-xs font-semibold shadow-md cursor-pointer"
                              >
                                {showBeforeLand ? 'Đang xem: Đất gốc' : 'So sánh đất gốc'}
                              </button>
                            )}
                          </div>
                        </div>
                        {/* Thanh chọn nhiều ảnh phối cảnh đã lưu trong thư viện của thiết kế */}
                        {compositeGallery.length > 1 && (
                          <div className="absolute top-3 left-3 right-3 flex items-center gap-1.5 overflow-x-auto pb-1">
                            <span className="px-2 py-1 rounded-lg bg-stone-950/75 text-amber-300 text-[10px] font-extrabold backdrop-blur-xs shrink-0">
                              🖼️ {compositeGallery.length} ảnh đã lưu
                            </span>
                            {compositeGallery.map((item, gIdx) => {
                              const isCurrent = compositeImage === item.url;
                              return (
                                <div
                                  key={`${item.url}-${gIdx}`}
                                  className={`relative group shrink-0 w-14 h-10 rounded-lg overflow-hidden border-2 transition-all ${
                                    isCurrent ? 'border-amber-400 ring-2 ring-amber-400/60' : 'border-white/70 opacity-85 hover:opacity-100'
                                  }`}
                                >
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setCompositeImage(item.url);
                                      setShowBeforeLand(false);
                                    }}
                                    title={item.label || `Ảnh phối cảnh #${gIdx + 1}`}
                                    className="w-full h-full block cursor-pointer"
                                  >
                                    <img src={item.url} alt="" className="w-full h-full object-cover" />
                                  </button>
                                  <button
                                    type="button"
                                    title="Gỡ ảnh này khỏi thư viện"
                                    onClick={() => {
                                      const filtered = compositeGallery.filter((g) => g.url !== item.url);
                                      setCompositeGallery(filtered);
                                      const nextMain = isCurrent ? filtered[filtered.length - 1]?.url || '' : compositeImage;
                                      setCompositeImage(nextMain);
                                      if (serverDesignId) {
                                        void syncDesignToBackend({
                                          designId: serverDesignId,
                                          userId: currentUser?.id || null,
                                          authorName: currentUser?.full_name || getOwnerDisplayLabel(),
                                          name: saveNameInput.trim() || buildDefaultDesignName(config, concept?.title),
                                          status: 'saved',
                                          isPublic: isPublicDesign,
                                          source: 'manual',
                                          config,
                                          concept,
                                          compositeImageUrl: nextMain || '',
                                          compositeGallery: filtered,
                                          createRevision: false,
                                        });
                                      }
                                    }}
                                    className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-stone-950/85 hover:bg-red-600 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                                  >
                                    <X className="w-2.5 h-2.5" />
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}

                {/* Bottom 3D Quick Controls */}
                {viewMode === '3d' && (
                  <div className="absolute bottom-2 left-2 right-2 sm:bottom-3 sm:left-3 sm:right-3 flex items-center justify-between gap-1.5 pointer-events-none">
                    <div className="pointer-events-auto flex items-center gap-1 sm:gap-1.5 bg-white/90 backdrop-blur-sm border border-stone-200 px-2 py-1 sm:px-2.5 sm:py-1.5 rounded-xl text-[10px] sm:text-xs text-stone-700 shadow-sm whitespace-nowrap overflow-hidden min-w-0">
                      <span className="font-semibold">
                        {config.landWidth}×{config.landDepth}m
                      </span>
                      <span className="text-stone-300">|</span>
                      <span>{config.floors}T</span>
                      <span className="text-stone-300">|</span>
                      <span>
                        {liveRoomCounts.bedrooms}PN•{liveRoomCounts.bathrooms}WC
                      </span>
                      <span className="hidden sm:inline text-stone-300">|</span>
                      <span className="hidden sm:inline truncate">
                        {config.roofType === 'flat'
                          ? 'Mái bằng'
                          : config.roofType === 'tum-terrace'
                          ? 'Tầng tum + Sân thượng'
                          : config.roofType === 'half-terrace'
                          ? 'Mái lửng (Sân phơi)'
                          : config.roofType === 'japanese'
                          ? 'Mái Nhật'
                          : 'Mái Thái'}
                      </span>
                    </div>

                    <div className="pointer-events-auto flex items-center gap-1 sm:gap-1.5 shrink-0">
                      <button
                        onClick={() => setAutoRotate((v) => !v)}
                        className={`px-2 py-1 sm:px-2.5 sm:py-1.5 rounded-xl text-[10px] sm:text-xs font-medium border shadow-sm transition-colors cursor-pointer whitespace-nowrap ${
                          autoRotate
                            ? 'bg-stone-900 text-white border-stone-900'
                            : 'bg-white/90 text-stone-700 border-stone-200 hover:bg-white'
                        }`}
                      >
                        {autoRotate ? 'Đang xoay' : 'Tự xoay'}
                      </button>
                      <button
                        onClick={() => viewerRef.current?.resetCamera()}
                        title="Đặt lại góc nhìn"
                        className="p-1 sm:p-1.5 rounded-xl bg-white/90 hover:bg-white border border-stone-200 text-stone-700 shadow-sm cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                      </button>
                      <button
                        onClick={handleDownloadPreview}
                        title="Tải ảnh hiện tại"
                        className="p-1 sm:p-1.5 rounded-xl bg-white/90 hover:bg-white border border-stone-200 text-stone-700 shadow-sm cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Quick Architectural Toggles (Step 2) */}
              {step === 2 && !isPreviewFullscreen && (
                <div className="bg-white rounded-2xl border border-stone-200 p-3.5 flex flex-wrap items-center gap-2 shadow-sm">
                  <span className="text-xs font-semibold text-stone-500 mr-1 flex items-center gap-1">
                    <Layers className="w-3.5 h-3.5" /> Chỉnh nhanh:
                  </span>
                  {[1, 2, 3, 4, 5].map((f) => (
                    <button
                      key={f}
                      onClick={() => setConfig({ ...config, floors: f })}
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium border cursor-pointer ${
                        config.floors === f
                          ? 'bg-stone-900 text-white border-stone-900'
                          : 'bg-stone-50 text-stone-600 border-stone-200 hover:bg-stone-100'
                      }`}
                    >
                      {f} tầng
                    </button>
                  ))}
                  <button
                    onClick={() =>
                      setConfig((prev) => ({
                        ...prev,
                        houseShape: prev.houseShape === 'l-shape' ? 'rectangle' : 'l-shape',
                      }))
                    }
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold border cursor-pointer ${
                      config.houseShape === 'l-shape'
                        ? 'bg-amber-500 text-white border-amber-500'
                        : 'bg-stone-50 text-stone-600 border-stone-200 hover:bg-stone-100'
                    }`}
                  >
                    {config.houseShape === 'l-shape' ? '✓ Dáng chữ L' : '+ Dáng chữ L'}
                  </button>
                  <span className="text-stone-300">|</span>
                  {(
                    [
                      ['hasBalcony', 'Ban công'],
                      ['hasWoodSlats', 'Lam gỗ'],
                      ['hasGate', 'Cổng'],
                      ['hasGarden', 'Cây xanh'],
                      ['hasPool', 'Hồ bơi'],
                      ['hasSolarPanels', '☀️ Pin mặt trời'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      onClick={() => setConfig({ ...config, [key]: !config[key] })}
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium border cursor-pointer ${
                        config[key]
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          : 'bg-stone-50 text-stone-500 border-stone-200'
                      }`}
                    >
                      {config[key] ? '✓ ' : '+ '}
                      {label}
                    </button>
                  ))}
                  <button
                    onClick={() =>
                      setConfig((prev) => {
                        const next = !(prev.hasCar || prev.hasGarage);
                        return {
                          ...prev,
                          hasCar: next,
                          hasGarage: next,
                          frontSetback: next && prev.frontSetback < 4.5 ? 4.5 : prev.frontSetback,
                        };
                      })
                    }
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium border flex items-center gap-1 cursor-pointer ${
                      config.hasCar || config.hasGarage
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : 'bg-stone-50 text-stone-500 border-stone-200'
                    }`}
                  >
                    <Car className="w-3.5 h-3.5" />
                    {config.hasCar || config.hasGarage ? '✓ Ô tô & Gara' : '+ Ô tô & Gara'}
                  </button>
                  <button
                    onClick={() =>
                      setConfig((prev) => {
                        const nextCount = ((prev.sideWindowCount ?? 0) + 1) % 5;
                        return sanitizeOrphanedTumWindows({
                          ...prev,
                          sideWindowCount: nextCount,
                          frontExtraWindows: nextCount > 0,
                        });
                      })
                    }
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium border cursor-pointer ${
                      (config.sideWindowCount ?? 0) === 0
                        ? 'bg-stone-50 text-stone-600 border-stone-200 hover:bg-stone-100'
                        : 'bg-sky-50 text-sky-800 border-sky-200 hover:bg-sky-100'
                    }`}
                  >
                    {(config.sideWindowCount ?? 0) === 0
                      ? 'Cửa sổ hông: Tắt (0)'
                      : `✓ Cửa sổ (${config.sideWindowCount}/bên)`}
                  </button>
                  <span className="text-stone-300">|</span>
                  <span className="text-[11px] font-semibold text-stone-500">Mặt tiền:</span>
                  {(() => {
                    const dbFacades = publicCatalogAssets.filter((a) => a.asset_type === 'facade' && a.kind);
                    const facadeItems =
                      dbFacades.length > 0
                        ? dbFacades.map((a) => {
                            const rawTier = a.metadata_json?.access_tier;
                            const tier: 'free' | 'login' | 'paid' =
                              rawTier === 'login' || rawTier === 'paid' ? rawTier : 'free';
                            return {
                              key: a.id || a.slug || a.kind,
                              kind: a.kind as FacadeStyle,
                              label: a.name || getFacadeStyleInfo(a.kind).label,
                              short: String(
                                a.metadata_json?.short_label ||
                                  a.name?.replace(/^Mặt tiền\s+/i, '') ||
                                  getFacadeStyleInfo(a.kind).short
                              ),
                              desc: a.description || getFacadeStyleInfo(a.kind).desc,
                              tier,
                            };
                          })
                        : Object.entries(FACADE_STYLE_LABELS).map(([kind, info]) => ({
                            key: `builtin-${kind}`,
                            kind: kind as FacadeStyle,
                            label: info.label,
                            short: info.short,
                            desc: info.desc,
                            tier: 'free' as const,
                          }));
                    const roleLower = String(currentUser?.role || '').toLowerCase();
                    const isAdminLike =
                      Boolean(currentUser) &&
                      (roleLower === 'admin' || roleLower === 'company_admin' || roleLower === 'superadmin');
                    const isLockedTier = (tier: 'free' | 'login' | 'paid') => {
                      if (tier === 'free' || isAdminLike) return false;
                      if (tier === 'login') return !currentUser;
                      if (currentUser?.plan && currentUser.plan.toLowerCase() !== 'free') return false;
                      return true;
                    };
                    return facadeItems.map((fc) => {
                      const locked = isLockedTier(fc.tier);
                      const active = (config.facadeStyle || 'modern-box') === fc.kind;
                      return (
                        <button
                          key={fc.key}
                          type="button"
                          title={fc.desc}
                          onClick={() => {
                            if (locked) {
                              setFacadeAccessModal({
                                tier: fc.tier === 'paid' ? 'paid' : 'login',
                                label: fc.label,
                              });
                              return;
                            }
                            setConfig((prev) => ({ ...prev, facadeStyle: fc.kind }));
                          }}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                            active
                              ? 'bg-amber-500 text-white border-amber-500'
                              : 'bg-stone-50 text-stone-600 border-stone-200 hover:bg-stone-100'
                          }`}
                        >
                          <span>{fc.short}</span>
                          {fc.tier !== 'free' && (
                            <span
                              className={`text-[9px] font-extrabold ${
                                active
                                  ? 'text-white'
                                  : fc.tier === 'paid'
                                  ? locked
                                    ? 'text-amber-600'
                                    : 'text-amber-500/70'
                                  : locked
                                  ? 'text-sky-600'
                                  : 'text-sky-500/70'
                              }`}
                            >
                              {fc.tier === 'paid' ? '👑' : '🔒'}
                            </span>
                          )}
                        </button>
                      );
                    });
                  })()}
                  <button
                    type="button"
                    onClick={() =>
                      setConfig((prev) => ({
                        ...prev,
                        studioBackdrop: prev.studioBackdrop === 'garden' ? 'studio' : 'garden',
                      }))
                    }
                    title="Chuyển đổi giữa nền Studio Kiến trúc (trắng kem) và nền Sân cỏ"
                    className="px-2.5 py-1 rounded-lg text-[11px] font-semibold border bg-stone-100 text-stone-700 border-stone-200 hover:bg-stone-200 cursor-pointer"
                  >
                    {config.studioBackdrop === 'garden' ? '🌿 Nền Sân vườn' : '🏛️ Nền Studio'}
                  </button>
                </div>
              )}
            </div>

            {/* RIGHT PANEL (5 cols): AI CHAT in Step 2 (Desktop inline; Mobile uses floating Messenger flyout!), PAINT STUDIO in Step 3 */}
            <div className="lg:col-span-5 min-w-0 flex flex-col gap-3">
              {step === 2 ? (
                <div className="hidden lg:flex bg-white rounded-2xl border border-stone-200 shadow-sm flex-col h-[520px] sm:h-[580px] overflow-hidden">
                  <div className="px-4 py-3 border-b border-stone-100 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="w-7 h-7 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center">
                        <Sparkles className="w-4 h-4" />
                      </div>
                      <div>
                        <h3 className="text-sm font-semibold">Trợ lý Kiến trúc AI</h3>
                        <p className="text-[11px] text-stone-500">Chat hoặc nói giọng nói để chỉnh trực tiếp 3D</p>
                      </div>
                    </div>
                  </div>

                  {/* Chat Messages */}
                  <div ref={chatScrollDesktopRef} className="flex-1 overflow-y-auto p-4 space-y-3">
                    {messages.map((m) => (
                      <div key={m.id} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
                        <div
                          className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                            m.role === 'user'
                              ? 'bg-stone-900 text-white rounded-br-sm'
                              : 'bg-stone-100 text-stone-800 rounded-bl-sm'
                          }`}
                        >
                          {m.role === 'assistant' ? renderTextWithContactLink(m.content) : m.content}
                          {m.role === 'assistant' && /hạn mức|liên hệ\s*admin/i.test(m.content) && (
                            <div className="mt-2">
                              <a
                                href="/gioi-thieu"
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-[11px] font-bold shadow-xs transition-colors"
                              >
                                📞 Liên hệ Admin để nâng cấp ↗
                              </a>
                            </div>
                          )}
                          {m.imageUrl && (
                            <div className="mt-2 space-y-1.5">
                              <button
                                type="button"
                                onClick={() => setLightboxImageUrl(m.imageUrl || null)}
                                title="Nhấn để phóng to ảnh phối cảnh"
                                className="group relative block w-full overflow-hidden rounded-xl border border-stone-200 bg-stone-900 shadow-sm cursor-zoom-in"
                              >
                                <img
                                  src={m.imageUrl}
                                  alt="Ảnh phối cảnh AI"
                                  className="w-full max-h-56 object-cover group-hover:scale-[1.02] transition-transform duration-200"
                                />
                                <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded-full bg-stone-950/80 text-white text-[10px] font-bold backdrop-blur-xs">
                                  🔍 Nhấn để phóng to
                                </span>
                              </button>
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  disabled={savingChatCompositeUrl === m.imageUrl}
                                  onClick={() => m.imageUrl && handleSaveChatCompositeToLibrary(m.imageUrl)}
                                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                                    savedChatCompositeUrls[m.imageUrl]
                                      ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                      : 'bg-amber-100 hover:bg-amber-200 text-amber-950 border border-amber-300'
                                  }`}
                                >
                                  {savingChatCompositeUrl === m.imageUrl ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : savedChatCompositeUrls[m.imageUrl] ? (
                                    <Check className="w-3 h-3" />
                                  ) : (
                                    <Save className="w-3 h-3" />
                                  )}
                                  {savedChatCompositeUrls[m.imageUrl]
                                    ? 'Đã lưu vào thư viện'
                                    : 'Lưu vào thư viện'}
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                        {m.appliedChanges && m.appliedChanges.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-1.5 max-w-[88%]">
                            {m.appliedChanges.map((c, idx) => (
                              <span
                                key={idx}
                                className="text-[10px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded-full"
                              >
                                ✓ {c}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                    {isChatLoading && (
                      <div className="flex items-center gap-2 text-xs text-stone-400">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />{' '}
                        {isChatGeneratingImage
                          ? 'AI đang dựng ảnh phối cảnh thực tế trên khu đất...'
                          : 'AI đang phân tích & cập nhật 3D...'}
                      </div>
                    )}
                  </div>

                  {/* Quick Prompt Chips */}
                  <div className="px-4 py-2 border-t border-stone-100 flex flex-wrap gap-1.5 bg-stone-50/70">
                    {quickPromptsStep2.map((q) => (
                      <button
                        key={q}
                        onClick={() => handleSendChat(q)}
                        className="text-[11px] px-2.5 py-1 rounded-full bg-white border border-stone-200 text-stone-700 hover:border-stone-400 hover:bg-stone-100 transition-colors cursor-pointer"
                      >
                        {q}
                      </button>
                    ))}
                  </div>

                  {/* Chat Input + Browser Voice Mic */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleSendChat();
                    }}
                    className="p-3 border-t border-stone-200 flex items-center gap-2 bg-white"
                  >
                    <button
                      type="button"
                      onClick={handleToggleVoiceInput}
                      title={isVoiceListening ? 'Dừng nhận giọng nói' : 'Nói yêu cầu bằng giọng nói (Tiếng Việt)'}
                      className={`p-2.5 rounded-xl border transition-all cursor-pointer shrink-0 ${
                        isVoiceListening
                          ? 'bg-red-500 text-white border-red-600 animate-pulse shadow-sm'
                          : 'bg-stone-100 hover:bg-amber-50 text-stone-700 hover:text-amber-800 border-stone-200'
                      }`}
                    >
                      {isVoiceListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                    </button>
                    <input
                      type="text"
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      placeholder={isVoiceListening ? '🎙️ Đang nghe giọng nói tiếng Việt...' : 'VD: Đổi sang mái Nhật, mặt tiền 6m...'}
                      className="flex-1 min-w-0 text-xs px-3.5 py-2.5 rounded-xl bg-stone-100 focus:bg-white border border-transparent focus:border-stone-300 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={isChatLoading || !chatInput.trim()}
                      className="px-3.5 py-2.5 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:opacity-40 text-white cursor-pointer shrink-0"
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  </form>
                </div>
              ) : (
                /* ==================== STEP 3 RIGHT PANEL: PAINT STUDIO ==================== */
                <div className="bg-white rounded-2xl border border-stone-200 shadow-sm p-4 flex flex-col gap-4 h-full">
                  <div>
                    <h3 className="font-semibold text-sm flex items-center gap-2">
                      <Paintbrush className="w-4 h-4 text-amber-600" />
                      Xưởng phối màu sơn ngoại thất
                    </h3>
                    <p className="text-[11px] text-stone-500 mt-0.5">
                      Chọn vùng cần sơn (hoặc click thẳng lên nhà 3D) rồi chọn mã màu thật
                    </p>
                  </div>

                  {/* 1. Paint Zone Selector */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                    {(Object.keys(PAINT_ZONE_LABELS) as PaintZone[]).map((zone) => {
                      const swatch = config.paint[zone];
                      const active = activePaintZone === zone;
                      return (
                        <button
                          key={zone}
                          onClick={() => setActivePaintZone(zone)}
                          className={`flex items-center gap-2 p-2 rounded-xl border text-left transition-all cursor-pointer ${
                            active
                              ? 'border-stone-900 bg-stone-900 text-white shadow-sm'
                              : 'border-stone-200 bg-stone-50 hover:border-stone-400 text-stone-800'
                          }`}
                        >
                          <span
                            className="w-5 h-5 rounded-md border border-black/15 shrink-0"
                            style={{ backgroundColor: swatch.hex }}
                          />
                          <div className="min-w-0">
                            <div className="text-[11px] font-semibold truncate">{PAINT_ZONE_LABELS[zone].label}</div>
                            <div className={`text-[10px] truncate ${active ? 'text-stone-300' : 'text-stone-500'}`}>
                              {swatch.code}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* 1.5 Custom Color Picker (Exterior active zone + Interior walls) */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3 rounded-xl bg-stone-50 border border-stone-200">
                    <div>
                      <span className="text-[11px] font-semibold text-stone-700 block mb-1.5">
                        Chọn màu tự do ({PAINT_ZONE_LABELS[activePaintZone].label})
                      </span>
                      <div className="flex items-center gap-2">
                        <label className="relative w-10 h-9 rounded-lg overflow-hidden border border-stone-300 shadow-xs cursor-pointer shrink-0">
                          <input
                            type="color"
                            value={config.paint[activePaintZone].hex}
                            onChange={(e) => {
                              const hex = e.target.value.toUpperCase();
                              handleSelectSwatch({
                                id: `custom-${activePaintZone}-${hex}`,
                                brand: activeBrand,
                                code: hex,
                                name: `Màu tự chọn (${hex})`,
                                hex,
                                tone: 'neutral',
                              });
                            }}
                            className="absolute -inset-2 w-14 h-14 cursor-pointer"
                          />
                        </label>
                        <input
                          type="text"
                          value={config.paint[activePaintZone].hex}
                          onChange={(e) => {
                            const val = e.target.value.trim();
                            if (/^#[0-9A-Fa-f]{6}$/.test(val)) {
                              handleSelectSwatch({
                                id: `custom-${activePaintZone}-${val.toUpperCase()}`,
                                brand: activeBrand,
                                code: val.toUpperCase(),
                                name: `Màu tự chọn (${val.toUpperCase()})`,
                                hex: val.toUpperCase(),
                                tone: 'neutral',
                              });
                            }
                          }}
                          className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-stone-200 text-xs font-mono font-semibold text-stone-800 focus:outline-none focus:border-stone-500"
                        />
                      </div>
                    </div>

                    <div>
                      <span className="text-[11px] font-semibold text-stone-700 block mb-1.5">
                        Màu sơn tường nội thất (bên trong)
                      </span>
                      <div className="flex items-center gap-2">
                        <label className="relative w-10 h-9 rounded-lg overflow-hidden border border-stone-300 shadow-xs cursor-pointer shrink-0">
                          <input
                            type="color"
                            value={config.interiorWallColor}
                            onChange={(e) =>
                              setConfig((prev) => ({ ...prev, interiorWallColor: e.target.value.toUpperCase() }))
                            }
                            className="absolute -inset-2 w-14 h-14 cursor-pointer"
                          />
                        </label>
                        <span className="flex-1 px-2.5 py-1.5 rounded-lg bg-white border border-stone-200 text-xs font-mono font-semibold text-stone-700">
                          {config.interiorWallColor}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* 2. Curated Presets */}
                  <div>
                    <span className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider block mb-2">
                      Bộ màu kiến trúc sư gợi ý
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      {PAINT_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          onClick={() => setConfig((prev) => ({ ...prev, paint: preset.paint }))}
                          className="p-2.5 rounded-xl border border-stone-200 hover:border-stone-400 bg-stone-50/70 text-left transition-all cursor-pointer"
                        >
                          <div className="flex items-center gap-1 mb-1.5">
                            {[
                              preset.paint.mainWall.hex,
                              preset.paint.accentWall.hex,
                              preset.paint.trim.hex,
                              preset.paint.roof.hex,
                            ].map((hex, i) => (
                              <span
                                key={i}
                                className="w-4 h-4 rounded-full border border-black/15"
                                style={{ backgroundColor: hex }}
                              />
                            ))}
                          </div>
                          <div className="text-xs font-semibold text-stone-800 leading-tight">{preset.name}</div>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* 3. Brand Swatches */}
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider">
                        Bảng màu hãng sơn
                      </span>
                      <div className="flex gap-1 bg-stone-100 p-0.5 rounded-lg">
                        {(['Dulux', 'Jotun', 'Nippon'] as PaintBrand[]).map((brand) => (
                          <button
                            key={brand}
                            onClick={() => setActiveBrand(brand)}
                            className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                              activeBrand === brand ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-500'
                            }`}
                          >
                            {brand}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      {PAINT_SWATCHES.filter((s) => s.brand === activeBrand).map((swatch) => {
                        const isSelected = config.paint[activePaintZone].id === swatch.id;
                        return (
                          <button
                            key={swatch.id}
                            onClick={() => handleSelectSwatch(swatch)}
                            className={`p-2 rounded-xl border text-left transition-all cursor-pointer ${
                              isSelected
                                ? 'border-stone-900 ring-2 ring-stone-900/15 bg-stone-50'
                                : 'border-stone-200 hover:border-stone-400'
                            }`}
                          >
                            <div
                              className="w-full h-9 rounded-lg border border-black/10 mb-1.5 flex items-center justify-center"
                              style={{ backgroundColor: swatch.hex }}
                            >
                              {isSelected && (
                                <Check
                                  className={`w-4 h-4 ${swatch.tone === 'dark' ? 'text-white' : 'text-stone-900'}`}
                                />
                              )}
                            </div>
                            <div className="text-[11px] font-semibold text-stone-800 truncate">{swatch.name}</div>
                            <div className="text-[10px] text-stone-500">{swatch.code}</div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* 4. Mini AI Paint Assistant */}
                  <div className="mt-auto pt-3 border-t border-stone-100 space-y-2">
                    <div className="flex flex-wrap gap-1">
                      {quickPromptsStep3.map((q) => (
                        <button
                          key={q}
                          onClick={() => handleSendChat(q)}
                          className="text-[11px] px-2 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 cursor-pointer"
                        >
                          ✨ {q}
                        </button>
                      ))}
                    </div>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        handleSendChat();
                      }}
                      className="flex items-center gap-2"
                    >
                      <button
                        type="button"
                        onClick={handleToggleVoiceInput}
                        title={isVoiceListening ? 'Dừng nhận giọng nói' : 'Nói yêu cầu phối màu bằng giọng nói'}
                        className={`p-2 rounded-xl border transition-all cursor-pointer shrink-0 ${
                          isVoiceListening
                            ? 'bg-red-500 text-white border-red-600 animate-pulse'
                            : 'bg-stone-100 hover:bg-amber-50 text-stone-700 border-stone-200'
                        }`}
                      >
                        {isVoiceListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                      </button>
                      <input
                        type="text"
                        value={chatInput}
                        onChange={(e) => setChatInput(e.target.value)}
                        placeholder={isVoiceListening ? '🎙️ Đang nghe...' : 'Hỏi AI phối màu (VD: hợp mệnh Thủy, sang trọng)...'}
                        className="flex-1 min-w-0 text-xs px-3 py-2 rounded-xl bg-stone-100 focus:bg-white border border-transparent focus:border-stone-300 focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={isChatLoading || !chatInput.trim()}
                        className="px-3 py-2 rounded-xl bg-stone-900 text-white disabled:opacity-40 cursor-pointer shrink-0"
                      >
                        {isChatLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                      </button>
                    </form>
                  </div>
                </div>
              )}

              {/* Step Navigation Footer */}
              <div className="flex items-center justify-between gap-3">
                <button
                  onClick={() => (step === 2 ? goToStep1Safely() : setStep(step - 1))}
                  className="px-4 py-2.5 rounded-xl border border-stone-200 bg-white hover:bg-stone-50 text-xs font-semibold text-stone-700 flex items-center gap-1.5 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                  Quay lại
                </button>
                <button
                  onClick={() => setStep(step + 1)}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-semibold flex items-center justify-center gap-1.5 shadow-sm cursor-pointer"
                >
                  {step === 2 ? 'Tiếp tục: Chọn màu sơn' : 'Xem tóm tắt & Dự toán sơn'}
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
          </div>
        )}

        {/* ==================== STEP 4: SUMMARY & PAINT ESTIMATE ==================== */}
        {step === 4 && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Visual Summary Card */}
              <div className="lg:col-span-5 bg-white rounded-2xl border border-stone-200 p-4 shadow-sm space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="font-semibold text-base">Phương án ngôi nhà của bạn</h2>
                  <button
                    onClick={handleDownloadPreview}
                    className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-800 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" /> Tải ảnh
                  </button>
                </div>

                <div className="h-72 rounded-xl overflow-hidden border border-stone-200 bg-stone-100">
                  {compositeImage ? (
                    <img src={compositeImage} alt="Phối cảnh hoàn thiện" className="w-full h-full object-cover" />
                  ) : (
                    <House3DViewer ref={viewerRef} config={config} activePaintZone={null} autoRotate={true} />
                  )}
                </div>

                {/* Selected Paint Palette Summary */}
                <div>
                  <h3 className="text-xs font-semibold text-stone-500 uppercase tracking-wider mb-2.5">
                    Bảng mã màu sơn đã chốt
                  </h3>
                  <div className="space-y-2">
                    {(Object.keys(PAINT_ZONE_LABELS) as PaintZone[]).map((zone) => {
                      const sw = config.paint[zone];
                      return (
                        <div
                          key={zone}
                          className="flex items-center justify-between p-2 rounded-xl bg-stone-50 border border-stone-100"
                        >
                          <div className="flex items-center gap-2.5">
                            <span
                              className="w-7 h-7 rounded-lg border border-black/15 shadow-xs"
                              style={{ backgroundColor: sw.hex }}
                            />
                            <div>
                              <div className="text-xs font-semibold text-stone-800">
                                {PAINT_ZONE_LABELS[zone].label}
                              </div>
                              <div className="text-[11px] text-stone-500">{sw.name}</div>
                            </div>
                          </div>
                          <span className="text-[11px] font-mono font-semibold bg-white px-2 py-1 rounded-md border border-stone-200 text-stone-700">
                            {sw.brand} • {sw.code}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Paint Quantity & Construction Estimate + Floorplan Suggestion */}
              <div className="lg:col-span-7 space-y-5">
                {/* Paint Estimate */}
                <div className="bg-white rounded-2xl border border-stone-200 p-5 shadow-sm space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="font-semibold text-base flex items-center gap-2">
                        <Calculator className="w-4 h-4 text-amber-600" />
                        Bóc tách diện tích & Dự toán sơn tham khảo
                      </h2>
                      <p className="text-xs text-stone-500 mt-0.5">
                        Tự động tính từ kích thước {config.landWidth}m × {config.landDepth}m ({config.floors} tầng), đã trừ ~{paintEstimate.deductedOpeningsM2} m² cửa kính
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-200">
                      <span className="text-[11px] text-stone-500 block">Tường ngoại thất</span>
                      <span className="text-lg font-bold text-stone-900">{paintEstimate.exteriorWallAreaM2} m²</span>
                    </div>
                    <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-200">
                      <span className="text-[11px] text-stone-500 block">Tường & trần nội thất</span>
                      <span className="text-lg font-bold text-stone-900">{paintEstimate.interiorWallAreaM2} m²</span>
                    </div>
                    <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200">
                      <span className="text-[11px] text-amber-800 block">Định mức sơn (lót + 2 phủ)</span>
                      <span className="text-lg font-bold text-amber-950">
                        {paintEstimate.primerLiters + paintEstimate.topcoatLiters} lít
                      </span>
                      <span className="text-[10px] text-amber-700 block">
                        ≈ {paintEstimate.buckets18L} thùng 18L + {paintEstimate.buckets5L} lon 5L
                      </span>
                    </div>
                    <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200">
                      <span className="text-[11px] text-emerald-800 block">Chi phí sơn trọn gói (tham khảo)</span>
                      <span className="text-lg font-bold text-emerald-950">
                        {formatVND(paintEstimate.estimatedPaintCostVND)}
                      </span>
                      <span className="text-[10px] text-emerald-700 block">Gồm vật tư + nhân công ước tính</span>
                    </div>
                    <div className="p-3.5 rounded-xl bg-sky-50 border border-sky-200 sm:col-span-2">
                      <span className="text-[11px] text-sky-900 block">
                        Lan can an toàn (ban công, sân phơi, sân thượng, cầu thang — cao 1,1m)
                      </span>
                      <div className="flex items-baseline justify-between gap-2 mt-0.5">
                        <span className="text-base font-bold text-sky-950">
                          {paintEstimate.railingLengthM} mét dài (md)
                        </span>
                        <span className="text-sm font-extrabold text-sky-900">
                          ≈ {formatVND(paintEstimate.estimatedRailingCostVND)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Detailed DB-Driven Cost Breakdown Table (Exact-Sum — Paint already included in turnkey, NOT double-counted!) */}
                  {paintEstimate.costBreakdown && paintEstimate.costBreakdown.length > 0 && (
                    <div className="rounded-xl border border-stone-200 overflow-hidden bg-white">
                      <div className="px-3.5 py-2.5 bg-stone-50 border-b border-stone-200 space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-bold text-stone-800">
                            Bảng kê chi tiết dự toán theo đơn giá Database ({paintEstimate.costBreakdown.length} hạng mục)
                          </span>
                          {paintEstimate.catalogItemsCostVND > 0 && (
                            <span className="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">
                              Đồ nội thất đặt thêm: {formatVND(paintEstimate.catalogItemsCostVND)}
                            </span>
                          )}
                        </div>
                        {paintEstimate.areaFormulaNote && (
                          <div className="text-[10.5px] text-stone-600 font-medium">
                            📐 Công thức quy đổi: {paintEstimate.areaFormulaNote}
                          </div>
                        )}
                      </div>
                      <div className="divide-y divide-stone-100">
                        {paintEstimate.costBreakdown.map((line) => (
                          <div
                            key={line.id}
                            className="px-3.5 py-2 flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="font-semibold text-stone-800 truncate">{line.label}</div>
                              <div className="text-[10.5px] text-stone-500 font-mono">
                                {line.quantity} {line.unit} × {formatVNDExact(line.unitPriceVND)}
                              </div>
                            </div>
                            <span className="font-bold text-stone-900 whitespace-nowrap shrink-0">
                              {formatVND(line.subtotalVND)}
                            </span>
                          </div>
                        ))}
                        <div className="px-3.5 py-2 bg-amber-50/70 flex items-center justify-between gap-2 text-xs">
                          <span className="font-bold text-amber-950">Tổng cộng bảng kê (mức tiêu chuẩn)</span>
                          <span className="font-extrabold text-amber-900">
                            {formatVND(paintEstimate.estimatedBuildCostMinVND)}
                          </span>
                        </div>
                      </div>
                      <div className="px-3.5 py-2 bg-stone-50/80 border-t border-stone-200 text-[10.5px] text-stone-500 leading-relaxed">
                        <strong>Ghi chú tách trùng:</strong> Hạng mục sơn bả tiêu chuẩn (~{formatVND(paintEstimate.estimatedPaintCostVND)}) <strong>đã nằm trong gói Xây dựng trọn gói</strong>, chỉ bóc tách riêng ở ô trên để tham khảo khối lượng mua sơn lẻ (không cộng trùng).
                        <br />
                        <strong>Chưa bao gồm:</strong> Ép cọc/xử lý nền đất yếu · Giấy phép xây dựng &amp; hoàn công · Đấu nối điện nước ngoài ranh đất · Đồ nội thất rời chưa đặt trong 3D · Chi phí dự phòng (5–10%) &amp; thuế VAT.
                      </div>
                    </div>
                  )}

                  <div className="p-3.5 rounded-xl bg-stone-900 text-stone-100 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs text-stone-400">Ước tính chi phí xây dựng trọn gói (tham khảo)</div>
                      <div className="text-base font-bold text-amber-400">
                        {formatVND(paintEstimate.estimatedBuildCostMinVND)} —{' '}
                        {formatVND(paintEstimate.estimatedBuildCostMaxVND)}
                      </div>
                    </div>
                    <span className="text-[11px] text-stone-300 max-w-sm leading-relaxed">
                      * Lưu ý: Toàn bộ bóc tách diện tích và dự toán chi phí trên đây <strong>chỉ mang tính chất tham khảo sơ bộ</strong> ở giai đoạn lên ý tưởng — chi phí thực tế phụ thuộc vào thời điểm, khu vực, chủng loại vật tư và hồ sơ thiết kế của Kiến trúc sư / nhà thầu.
                    </span>
                  </div>
                </div>

                {/* Suggested Floorplan Layout */}
                <div className="bg-white rounded-2xl border border-stone-200 p-5 shadow-sm space-y-3">
                  <h2 className="font-semibold text-base">Gợi ý bố trí công năng từng tầng</h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {floorSummaries.map((fl, idx) => (
                      <div key={idx} className="p-3.5 rounded-xl bg-stone-50 border border-stone-200 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-stone-900">{fl.floorName}</span>
                          <span className="text-[11px] font-medium text-stone-500">~{fl.areaM2} m²</span>
                        </div>
                        <ul className="space-y-1">
                          {fl.rooms.map((r, rIdx) => (
                            <li key={rIdx} className="text-xs text-stone-600 flex items-start gap-1.5">
                              <span className="text-amber-600 mt-0.5">•</span>
                              <span>{r}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    onClick={() => setStep(3)}
                    className="px-4 py-2.5 rounded-xl border border-stone-200 bg-white hover:bg-stone-50 text-xs font-semibold text-stone-700 flex items-center gap-1.5 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    Chỉnh lại màu sơn
                  </button>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={openSaveDialog}
                      className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm cursor-pointer"
                    >
                      <Save className="w-3.5 h-3.5" />
                      Lưu thiết kế này
                    </button>
                    <button
                      onClick={() => goToStep1Safely()}
                      className="px-4 py-2.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-semibold cursor-pointer"
                    >
                      Thử khu đất mới
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* ================= SAVE DESIGN MODAL ================= */}
      {showSaveModal && (() => {
        const saveAdvisory = validateDesignForSave(config);
        const hasAdvisoryWarnings = !saveAdvisory.canSave && saveAdvisory.errors.length > 0;
        return (
        <div className="fixed inset-0 z-50 bg-stone-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl border border-stone-200 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base flex items-center gap-2">
                <Save className="w-4 h-4 text-amber-600" />
                Lưu thiết kế
              </h3>
              <button
                onClick={() => setShowSaveModal(false)}
                className="p-1 rounded-lg hover:bg-stone-100 text-stone-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="text-xs font-semibold text-stone-700 block mb-1.5">Tên phương án thiết kế</label>
              <input
                type="text"
                value={saveNameInput}
                onChange={(e) => setSaveNameInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleConfirmSave(false);
                }}
                placeholder="VD: Nhà phố 3 tầng phương án 1"
                className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm focus:outline-none focus:ring-2 focus:ring-stone-900/15"
              />
              <p className="text-[11px] text-stone-400 mt-1.5">
                Lưu toàn bộ thông số kích thước, mặt bằng 2D/3D, kiểu mái, màu sơn &amp; lịch sử trò chuyện.
              </p>
            </div>

            {hasAdvisoryWarnings && (
              <div className="rounded-xl bg-amber-50 border border-amber-300 p-3 space-y-1.5 text-xs text-amber-950">
                <div className="font-extrabold flex items-center gap-1.5 text-amber-900">
                  <span>⚠️ Khuyến cáo kiến trúc trước khi lưu</span>
                </div>
                <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-amber-900 leading-relaxed">
                  {saveAdvisory.errors.slice(0, 3).map((err, idx) => (
                    <li key={idx}>{err}</li>
                  ))}
                </ul>
                <p className="text-[11px] text-amber-800 pt-0.5">
                  Đây chỉ là khuyến cáo tối ưu — bạn vẫn có thể lưu bản thiết kế này để tiếp tục chỉnh sửa sau.
                </p>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              {hasAdvisoryWarnings && (
                <button
                  type="button"
                  onClick={() => setShowSaveModal(false)}
                  className="px-3.5 py-2 rounded-xl border border-stone-300 hover:bg-stone-50 text-stone-700 text-xs font-semibold cursor-pointer"
                >
                  Quay lại chỉnh sửa
                </button>
              )}
              {(currentDesignId || serverDesignId) && (
                <button
                  onClick={() => handleConfirmSave(true)}
                  className="px-3.5 py-2 rounded-xl border border-stone-300 hover:bg-stone-50 text-stone-700 text-xs font-semibold cursor-pointer"
                >
                  Lưu thành bản mới
                </button>
              )}
              <button
                onClick={() => handleConfirmSave(false)}
                className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                  hasAdvisoryWarnings
                    ? 'bg-amber-500 hover:bg-amber-600 text-stone-950'
                    : 'bg-stone-900 hover:bg-stone-800 text-white'
                }`}
              >
                {hasAdvisoryWarnings
                  ? 'Vẫn lưu bản thiết kế này'
                  : currentDesignId || serverDesignId
                  ? 'Cập nhật thiết kế này'
                  : 'Lưu ngay'}
              </button>
            </div>
          </div>
        </div>
        );
      })()}

      {/* ================= MOBILE FLOATING MESSENGER AI CHAT (FLYOUT DIALOG) ================= */}
      {step === 2 && !isPreviewFullscreen && (
        <div className="lg:hidden">
          {!isMobileChatOpen ? (
            <button
              type="button"
              onClick={() => {
                setIsMobileChatOpen(true);
                setUnreadMobileChatCount(0);
                setHighlightMobileChatFab(false);
              }}
              aria-label="Mở Trợ lý Kiến trúc AI"
              className={`fixed bottom-4 right-4 z-40 flex items-center gap-2 pl-3.5 pr-4 py-3 rounded-full shadow-2xl border-2 cursor-pointer active:scale-95 transition-all ${
                highlightMobileChatFab
                  ? 'bg-amber-400 text-stone-950 border-amber-200 ring-4 ring-amber-400/60 animate-pulse'
                  : 'bg-stone-900 hover:bg-stone-800 text-white border-amber-400/70'
              }`}
            >
              <span className="relative flex items-center justify-center">
                <MessageCircle className={`w-5 h-5 ${highlightMobileChatFab ? 'text-stone-950' : 'text-amber-400'}`} />
                <span
                  className={`absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ${
                    highlightMobileChatFab ? 'ring-amber-400' : 'ring-stone-900'
                  }`}
                />
              </span>
              <span className="text-xs font-extrabold tracking-tight">Chat AI</span>
              {unreadMobileChatCount > 0 && (
                <span className="ml-0.5 min-w-5 h-5 px-1.5 rounded-full bg-red-500 text-white text-[10px] font-extrabold flex items-center justify-center">
                  {unreadMobileChatCount}
                </span>
              )}
            </button>
          ) : (
            <div className="fixed inset-x-3 bottom-3 z-50 h-[74vh] max-h-[580px] bg-white rounded-3xl border border-stone-200 shadow-2xl flex flex-col overflow-hidden">
              {/* Flyout Header */}
              <div className="px-4 py-3 bg-stone-900 text-white flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-amber-400/20 border border-amber-400/40 text-amber-300 flex items-center justify-center shrink-0">
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-xs font-extrabold truncate">Trợ lý Kiến trúc AI</h3>
                    <p className="text-[10px] text-stone-300 truncate">
                      {isVoiceListening ? '🎙️ Đang nghe giọng nói...' : 'Chat hoặc bấm Micro để chỉnh 3D'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsMobileChatOpen(false)}
                  aria-label="Thu gọn khung chat"
                  className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Flyout Messages */}
              <div ref={chatScrollMobileRef} className="flex-1 overflow-y-auto p-3.5 space-y-3 bg-stone-50/40">
                {messages.map((m) => (
                  <div key={m.id} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
                    <div
                      className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed shadow-2xs ${
                        m.role === 'user'
                          ? 'bg-stone-900 text-white rounded-br-sm'
                          : 'bg-white border border-stone-200/80 text-stone-800 rounded-bl-sm'
                      }`}
                    >
                      {m.role === 'assistant' ? renderTextWithContactLink(m.content) : m.content}
                      {m.role === 'assistant' && /hạn mức|liên hệ\s*admin/i.test(m.content) && (
                        <div className="mt-2">
                          <a
                            href="/gioi-thieu"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-[11px] font-bold shadow-xs transition-colors"
                          >
                            📞 Liên hệ Admin để nâng cấp ↗
                          </a>
                        </div>
                      )}
                      {m.imageUrl && (
                        <div className="mt-2 space-y-1.5">
                          <button
                            type="button"
                            onClick={() => setLightboxImageUrl(m.imageUrl || null)}
                            title="Nhấn để phóng to ảnh phối cảnh"
                            className="group relative block w-full overflow-hidden rounded-xl border border-stone-200 bg-stone-900 shadow-sm cursor-zoom-in"
                          >
                            <img
                              src={m.imageUrl}
                              alt="Ảnh phối cảnh AI"
                              className="w-full max-h-48 object-cover"
                            />
                            <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded-full bg-stone-950/80 text-white text-[10px] font-bold">
                              🔍 Phóng to
                            </span>
                          </button>
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              disabled={savingChatCompositeUrl === m.imageUrl}
                              onClick={() => m.imageUrl && handleSaveChatCompositeToLibrary(m.imageUrl)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                                savedChatCompositeUrls[m.imageUrl]
                                  ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                  : 'bg-amber-100 hover:bg-amber-200 text-amber-950 border border-amber-300'
                              }`}
                            >
                              {savingChatCompositeUrl === m.imageUrl ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : savedChatCompositeUrls[m.imageUrl] ? (
                                <Check className="w-3 h-3" />
                              ) : (
                                <Save className="w-3 h-3" />
                              )}
                              {savedChatCompositeUrls[m.imageUrl]
                                ? 'Đã lưu vào thư viện'
                                : 'Lưu vào thư viện'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                    {m.appliedChanges && m.appliedChanges.length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-1.5 max-w-[88%]">
                        {m.appliedChanges.map((c, idx) => (
                          <span
                            key={idx}
                            className="text-[10px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded-full"
                          >
                            ✓ {c}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
                {isChatLoading && (
                  <div className="flex items-center gap-2 text-xs text-stone-500">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-600" />{' '}
                    {isChatGeneratingImage
                      ? 'AI đang dựng ảnh phối cảnh thực tế trên khu đất...'
                      : 'AI đang phân tích & cập nhật 3D...'}
                  </div>
                )}
              </div>

              {/* Compact Horizontal Quick Prompt Chips */}
              <div className="px-3 py-2 border-t border-stone-100 flex items-center gap-1.5 overflow-x-auto bg-stone-50 shrink-0">
                {quickPromptsStep2.map((q) => (
                  <button
                    key={q}
                    onClick={() => handleSendChat(q)}
                    className="text-[11px] px-2.5 py-1 rounded-full bg-white border border-stone-200 text-stone-700 hover:bg-stone-100 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {q}
                  </button>
                ))}
              </div>

              {/* Flyout Input + Voice Mic */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSendChat();
                }}
                className="p-2.5 border-t border-stone-200 flex items-center gap-1.5 bg-white shrink-0"
              >
                <button
                  type="button"
                  onClick={handleToggleVoiceInput}
                  title={isVoiceListening ? 'Dừng nhận giọng nói' : 'Nói yêu cầu bằng giọng nói (Tiếng Việt)'}
                  className={`p-2.5 rounded-xl border transition-all cursor-pointer shrink-0 ${
                    isVoiceListening
                      ? 'bg-red-500 text-white border-red-600 animate-pulse shadow-sm'
                      : 'bg-stone-100 hover:bg-amber-50 text-stone-700 border-stone-200'
                  }`}
                >
                  {isVoiceListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                </button>
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder={isVoiceListening ? '🎙️ Đang nghe giọng nói...' : 'Nhập hoặc bấm Mic để nói...'}
                  className="flex-1 min-w-0 text-xs px-3 py-2.5 rounded-xl bg-stone-100 focus:bg-white border border-transparent focus:border-stone-300 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={isChatLoading || !chatInput.trim()}
                  className="px-3 py-2.5 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:opacity-40 text-white cursor-pointer shrink-0"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </div>
          )}
        </div>
      )}

      {/* ================= SAVE SUCCESS & SHARE SUGGESTION DIALOG ================= */}
      {saveSuccessInfo && (
        <div className="fixed inset-0 z-50 bg-stone-950/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-stone-200 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-emerald-100 border border-emerald-200 flex items-center justify-center shrink-0">
                  <Check className="w-6 h-6 text-emerald-700" />
                </div>
                <div>
                  <h3 className="font-extrabold text-base text-stone-900">Đã lưu thiết kế thành công!</h3>
                  <p className="text-xs text-stone-500 mt-0.5 line-clamp-1">
                    {saveSuccessInfo.name} · {config.landWidth}×{config.landDepth}m · {config.floors} tầng
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSaveSuccessInfo(null)}
                className="p-1.5 rounded-xl hover:bg-stone-100 text-stone-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-2xl bg-amber-50/80 border border-amber-200 p-4 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-amber-950">
                <Share2 className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                Gợi ý: Chia sẻ cho bạn bè &amp; người thân cùng tham quan 3D
              </div>
              <p className="text-[11px] text-amber-900/90 leading-relaxed">
                Gửi đường dẫn bên dưới để mọi người mở xem trực tiếp ngôi nhà 3D của bạn ở <strong>chế độ tham quan an toàn</strong> (không lo bị xê dịch đồ đạc).
              </p>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={saveSuccessInfo.shareUrl}
                  onFocus={(e) => e.currentTarget.select()}
                  className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-white border border-amber-300 text-xs text-stone-700 font-mono focus:outline-none"
                />
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(saveSuccessInfo.shareUrl);
                      setCopiedSaveShareLink(true);
                      showToast('🔗 Đã sao chép link chia sẻ!');
                    } catch {
                      showToast('Hãy bôi đen và copy đường dẫn trong ô!');
                    }
                  }}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer shrink-0 ${
                    copiedSaveShareLink
                      ? 'bg-emerald-600 text-white'
                      : 'bg-stone-900 hover:bg-stone-800 text-white'
                  }`}
                >
                  {copiedSaveShareLink ? '✓ Đã copy' : 'Sao chép link'}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <a
                href={saveSuccessInfo.shareUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-stone-300 hover:bg-stone-50 text-stone-800 text-xs font-semibold transition-colors"
              >
                <Globe className="w-3.5 h-3.5 text-amber-600" />
                Mở xem thử ↗
              </a>
              <button
                type="button"
                onClick={() => setSaveSuccessInfo(null)}
                className="px-4 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold cursor-pointer"
              >
                Tiếp tục thiết kế
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= SAVED DESIGNS LIBRARY MODAL ================= */}
      {showLibraryModal && (
        <div className="fixed inset-0 z-50 bg-stone-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[85vh] flex flex-col shadow-xl border border-stone-200 overflow-hidden">
            <div className="px-6 py-4 border-b border-stone-100 flex items-center justify-between gap-3">
              <div>
                <h3 className="font-bold text-base flex items-center gap-2">
                  <FolderOpen className="w-4 h-4 text-amber-600" />
                  Thiết kế đã lưu ({savedDesigns.length})
                </h3>
                <p className="text-[11px] text-stone-500">
                  Chọn phương án để mở lại ngay, hoặc xuất/nhập file .json để sao lưu lâu dài
                </p>
              </div>
              <div className="flex items-center gap-2">
                <label className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-800 text-xs font-semibold cursor-pointer">
                  <FileUp className="w-3.5 h-3.5" />
                  Nhập .json
                  <input type="file" accept="application/json" onChange={handleImportJsonFile} className="hidden" />
                </label>
                <button
                  onClick={() => setShowLibraryModal(false)}
                  className="p-1.5 rounded-lg hover:bg-stone-100 text-stone-500 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              {savedDesigns.length === 0 ? (
                <div className="text-center py-12 text-stone-400 space-y-2">
                  <FolderOpen className="w-10 h-10 mx-auto opacity-40" />
                  <p className="text-sm font-medium text-stone-600">Chưa có thiết kế nào được lưu</p>
                  <p className="text-xs">Hãy bấm nút "Lưu" ở góc trên để lưu lại phương án ưng ý của bạn.</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {savedDesigns.map((d) => (
                    <div
                      key={d.id}
                      className={`rounded-xl border overflow-hidden bg-stone-50 flex flex-col transition-all ${
                        currentDesignId === d.id ? 'border-amber-400 ring-2 ring-amber-400/20' : 'border-stone-200'
                      }`}
                    >
                      <div className="h-32 bg-stone-200 relative overflow-hidden">
                        {d.thumbnail ? (
                          <img src={d.thumbnail} alt={d.name} className="w-full h-full object-cover" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-stone-400 text-xs">
                            Mô hình 3D {d.config.landWidth}×{d.config.landDepth}m
                          </div>
                        )}
                        <div className="absolute bottom-2 left-2 flex gap-1">
                          {[d.config.paint.mainWall.hex, d.config.paint.accentWall.hex, d.config.paint.roof.hex].map(
                            (hex, i) => (
                              <span
                                key={i}
                                className="w-4 h-4 rounded-full border border-white shadow-xs"
                                style={{ backgroundColor: hex }}
                              />
                            )
                          )}
                        </div>
                      </div>

                      <div className="p-3 flex-1 flex flex-col justify-between gap-2.5">
                        <div>
                          {renamingLocalId === d.id ? (
                            <div className="flex items-center gap-1">
                              <input
                                type="text"
                                value={renamingLocalDraft}
                                onChange={(e) => setRenamingLocalDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleRenameLocalDesign(d);
                                  } else if (e.key === 'Escape') {
                                    setRenamingLocalId(null);
                                  }
                                }}
                                autoFocus
                                maxLength={160}
                                className="flex-1 min-w-0 px-2 py-1 rounded-lg border border-amber-400 text-xs font-bold text-stone-900 bg-white focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => handleRenameLocalDesign(d)}
                                className="px-2 py-1 rounded-lg bg-emerald-600 text-white text-[10px] font-bold cursor-pointer"
                              >
                                Lưu
                              </button>
                              <button
                                type="button"
                                onClick={() => setRenamingLocalId(null)}
                                className="px-1.5 py-1 rounded-lg bg-stone-200 text-stone-700 text-[10px] cursor-pointer"
                              >
                                ✕
                              </button>
                            </div>
                          ) : (
                            <div className="font-semibold text-xs text-stone-900 line-clamp-1">{d.name}</div>
                          )}
                          <div className="text-[11px] text-stone-500 mt-0.5">
                            {d.config.landWidth}m × {d.config.landDepth}m • {d.config.floors} tầng •{' '}
                            {new Date(d.savedAt).toLocaleString('vi-VN', {
                              day: '2-digit',
                              month: '2-digit',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => handleLoadDesign(d)}
                            className="flex-1 py-1.5 px-2.5 rounded-lg bg-stone-900 hover:bg-stone-800 text-white text-xs font-semibold cursor-pointer"
                          >
                            Mở sửa
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingLocalId(d.id);
                              setRenamingLocalDraft(d.name);
                            }}
                            title="Đổi tên thiết kế"
                            className="py-1.5 px-2 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 text-xs font-semibold cursor-pointer"
                          >
                            ✏️
                          </button>
                          <button
                            onClick={() => exportDesignAsJson(d)}
                            title="Xuất file .json sao lưu"
                            className="p-1.5 rounded-lg bg-white hover:bg-stone-100 border border-stone-200 text-stone-700 cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleDeleteDesign(d.id)}
                            title="Xóa thiết kế này"
                            className="p-1.5 rounded-lg bg-white hover:bg-red-50 border border-stone-200 text-red-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================= AMAZING HOLOGRAPHIC AI DESIGNING LOADING OVERLAY ================= */}
      <AIDesigningOverlay visible={isStartingFromStep1} config={config} />

      {/* ================= NEW DESIGN / SAVE PREVIOUS DESIGN CONFIRMATION DIALOG ================= */}
      {newDesignConfirmMode && previousDesignSnapshot && (() => {
        const oldSaveCheck = validateDesignForSave(previousDesignSnapshot.config);
        const promptChanged =
          (config.userNotes || '').trim().toLowerCase() !==
          (previousDesignSnapshot.config.userNotes || '').trim().toLowerCase();
        const isResetMode = newDesignConfirmMode === 'reset';
        const isUnsaved = previousDesignSnapshot.hasUnsavedChanges;
        return (
          <div
            className="fixed inset-0 z-50 bg-stone-950/65 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => {
              if (!isSavingOldDesign) setNewDesignConfirmMode(null);
            }}
          >
            <div
              className="bg-white rounded-3xl max-w-lg w-full overflow-hidden shadow-2xl border border-stone-200 animate-in fade-in zoom-in-95 duration-200"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Executive Dark Gradient Header */}
              <div className="bg-gradient-to-r from-stone-900 via-stone-800 to-amber-950 px-6 py-5 text-white relative">
                <button
                  type="button"
                  disabled={isSavingOldDesign}
                  onClick={() => setNewDesignConfirmMode(null)}
                  aria-label="Đóng"
                  className="absolute top-4 right-4 p-1.5 rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-40 text-stone-200 cursor-pointer transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
                <div
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold mb-2.5 border ${
                    isUnsaved
                      ? 'bg-amber-400/20 border-amber-400/40 text-amber-300'
                      : 'bg-emerald-400/20 border-emerald-400/40 text-emerald-300'
                  }`}
                >
                  {isUnsaved ? (
                    <>
                      <AlertTriangle className="w-3.5 h-3.5" />
                      <span>Phát hiện thiết kế trước chưa lưu</span>
                    </>
                  ) : (
                    <>
                      <FilePlus2 className="w-3.5 h-3.5" />
                      <span>Tạo phương án thiết kế mới</span>
                    </>
                  )}
                </div>
                <h3 className="text-lg font-extrabold leading-snug pr-8">
                  {isResetMode
                    ? 'Lưu thiết kế cũ trước khi làm mới trang?'
                    : isUnsaved
                    ? 'Bạn muốn lưu lại thiết kế cũ trước khi AI thiết kế mới?'
                    : 'Giữ bản thiết kế cũ đã lưu & tạo thiết kế mới?'}
                </h3>
                <p className="text-xs text-stone-300 mt-1 leading-relaxed">
                  {isUnsaved
                    ? 'Studio hiện đang chứa bản thiết kế trước đó. Lưu lại giúp bạn mở xem hoặc chỉnh sửa tiếp bất cứ lúc nào mà không bị mất dữ liệu.'
                    : 'Thiết kế cũ đã được lưu an toàn. Bạn có thể tách ra thành một thiết kế mới hoàn toàn độc lập hoặc thiết kế lại đè lên bản hiện tại.'}
                </p>
              </div>

              {/* Body */}
              <div className="p-6 space-y-4">
                {/* Previous Design Preview Card */}
                <div className="rounded-2xl border border-stone-200 bg-stone-50/80 p-3.5 flex items-center gap-3.5">
                  <div className="w-20 h-16 rounded-xl overflow-hidden bg-stone-200 border border-stone-200/80 shrink-0 flex items-center justify-center">
                    {previousDesignSnapshot.thumbnail ? (
                      <img
                        src={previousDesignSnapshot.thumbnail}
                        alt={previousDesignSnapshot.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="text-center px-1">
                        <Building2 className="w-5 h-5 text-stone-500 mx-auto" />
                        <span className="text-[10px] font-bold text-stone-600 block mt-0.5">
                          {previousDesignSnapshot.config.landWidth}×{previousDesignSnapshot.config.landDepth}m
                        </span>
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-extrabold text-stone-900 truncate">
                        {previousDesignSnapshot.name}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                          isUnsaved
                            ? 'bg-amber-100 text-amber-900 border border-amber-300'
                            : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                        }`}
                      >
                        {isUnsaved ? 'Chưa lưu' : 'Đã lưu'}
                      </span>
                    </div>
                    <div className="text-[11px] text-stone-600 font-medium">
                      {previousDesignSnapshot.config.landWidth}m × {previousDesignSnapshot.config.landDepth}m •{' '}
                      {previousDesignSnapshot.config.floors} tầng • {previousDesignSnapshot.config.bedrooms} PN •{' '}
                      {previousDesignSnapshot.config.bathrooms} WC
                      {isIrregularLandPolygon(previousDesignSnapshot.config.landPolygon) && (
                        <span className="ml-1.5 text-amber-800 font-semibold">• Đất méo 2D</span>
                      )}
                    </div>
                    {!isResetMode && promptChanged && config.userNotes.trim() && (
                      <div className="text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200/80 rounded-lg px-2 py-1 line-clamp-1">
                        <strong className="font-semibold">Prompt mới:</strong> &ldquo;{config.userNotes.trim()}&rdquo;
                      </div>
                    )}
                  </div>
                </div>

                {/* Inline Save Name Input (when old design has unsaved changes) */}
                {isUnsaved && (
                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-stone-700">
                      Tên lưu cho thiết kế cũ
                    </label>
                    <input
                      type="text"
                      value={oldDesignSaveNameInput}
                      onChange={(e) => setOldDesignSaveNameInput(e.target.value)}
                      maxLength={160}
                      placeholder="VD: Nhà 3 tầng 5×16m phương án 1..."
                      className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 bg-white text-xs sm:text-sm font-medium text-stone-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-500"
                    />
                    {(!oldSaveCheck.canSave || oldDesignSaveError) && (
                      <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-[11px] text-amber-950 leading-relaxed space-y-1">
                        <div className="font-extrabold text-amber-900">⚠️ Khuyến cáo kiến trúc cho bản thiết kế cũ:</div>
                        <div>{oldDesignSaveError || oldSaveCheck.errors[0]}</div>
                        <div className="text-amber-800">
                          Bạn vẫn có thể bấm <strong>Vẫn lưu thiết kế cũ</strong> để giữ lại chỉnh sửa sau, hoặc bấm &ldquo;Xem lại 3D cũ&rdquo; để tinh chỉnh ngay.
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Primary & Secondary Action Buttons */}
                <div className="space-y-2 pt-1">
                  {isUnsaved ? (
                    <>
                      <button
                        type="button"
                        disabled={isSavingOldDesign}
                        onClick={handleConfirmSaveOldAndProceed}
                        className="w-full py-3 px-4 rounded-2xl bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-stone-950 text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 shadow-md shadow-amber-500/20 transition-all cursor-pointer"
                      >
                        {isSavingOldDesign ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Save className="w-4 h-4" />
                        )}
                        <span>
                          {isSavingOldDesign
                            ? 'Đang lưu thiết kế cũ...'
                            : !oldSaveCheck.canSave
                            ? isResetMode
                              ? 'Vẫn lưu thiết kế cũ & Làm mới trang'
                              : 'Vẫn lưu thiết kế cũ & Tạo thiết kế mới'
                            : isResetMode
                            ? 'Lưu thiết kế cũ & Làm mới trang'
                            : 'Lưu thiết kế cũ & Tạo thiết kế mới'}
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={isSavingOldDesign}
                        onClick={() => {
                          if (isResetMode) {
                            resetToFreshBlankStep1();
                            showToast('✨ Đã làm mới trang — sẵn sàng cho thiết kế mới!');
                          } else {
                            void executeStartFromStep1(true);
                          }
                        }}
                        className="w-full py-2.5 px-4 rounded-2xl bg-stone-100 hover:bg-stone-200 disabled:opacity-50 text-stone-800 border border-stone-200 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Wand2 className="w-3.5 h-3.5 text-stone-600" />
                        <span>
                          {isResetMode ? 'Không lưu, làm mới trang ngay' : 'Không lưu bản cũ, tạo thiết kế mới'}
                        </span>
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => void executeStartFromStep1(true)}
                        className="w-full py-3 px-4 rounded-2xl bg-stone-900 hover:bg-stone-800 text-white text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 shadow-md transition-all cursor-pointer"
                      >
                        <Sparkles className="w-4 h-4 text-amber-400" />
                        <span>Giữ bản đã lưu &amp; Tạo thiết kế mới</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void executeStartFromStep1(false)}
                        className="w-full py-2.5 px-4 rounded-2xl bg-stone-100 hover:bg-stone-200 text-stone-800 border border-stone-200 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5 text-stone-600" />
                        <span>Thiết kế lại đè lên bản hiện tại</span>
                      </button>
                    </>
                  )}
                </div>

                {/* Footer Utility Links */}
                <div className="pt-2 border-t border-stone-100 flex items-center justify-between gap-2 text-xs">
                  <button
                    type="button"
                    disabled={isSavingOldDesign}
                    onClick={handleReturnToPreviousDesign}
                    className="inline-flex items-center gap-1 font-semibold text-stone-600 hover:text-stone-900 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    Quay lại xem thiết kế cũ
                  </button>
                  <button
                    type="button"
                    disabled={isSavingOldDesign}
                    onClick={() => setNewDesignConfirmMode(null)}
                    className="font-semibold text-stone-500 hover:text-stone-800 px-2.5 py-1 rounded-lg hover:bg-stone-100 cursor-pointer"
                  >
                    Hủy
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ================= POST-AI DRAFT READY DIALOG ================= */}
      {showAiDraftReadyDialog && (
        <div
          className="fixed inset-0 z-50 bg-stone-950/65 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowAiDraftReadyDialog(false)}
        >
          <div
            className="bg-white rounded-3xl max-w-lg w-full overflow-hidden shadow-2xl border border-stone-200 animate-in fade-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="bg-gradient-to-r from-stone-900 via-stone-800 to-amber-950 px-6 py-5 text-white relative">
              <button
                type="button"
                onClick={() => setShowAiDraftReadyDialog(false)}
                aria-label="Đóng"
                className="absolute top-4 right-4 p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-stone-200 cursor-pointer transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-400/20 border border-amber-400/40 text-amber-300 text-[11px] font-bold mb-2.5">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Hoàn tất phác thảo 3D</span>
              </div>
              <h3 className="text-lg sm:text-xl font-extrabold leading-snug pr-8">
                Kiến trúc sư AI đã phác thảo xong ngôi nhà của bạn!
              </h3>
              <p className="text-xs text-stone-300 mt-1">
                {concept?.title ? `${concept.title} · ` : ''}
                {config.landWidth}m × {config.landDepth}m · {config.floors} tầng · {liveRoomCounts.bedrooms} PN · {liveRoomCounts.bathrooms} WC
              </p>
            </div>

            {/* Body */}
            <div className="p-6 space-y-4">
              <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200/90 text-xs text-amber-950 leading-relaxed">
                <strong>💡 Lưu ý nhỏ trước khi xem:</strong> Đây là <strong>bản phác thảo ý tưởng ban đầu</strong> do AI gợi ý theo kích thước đất — chưa phải bản thiết kế chốt cuối cùng. Bạn hoàn toàn có thể <strong>tham quan và tùy chỉnh lại mọi chi tiết</strong> theo đúng nhu cầu của gia đình mình!
              </div>

              <div className="space-y-2.5 text-xs text-stone-700">
                <div className="flex items-start gap-2.5">
                  <span className="w-6 h-6 rounded-lg bg-stone-100 flex items-center justify-center text-sm shrink-0">🧱</span>
                  <p>
                    <strong>Đổi bố cục &amp; diện tích phòng:</strong> Kéo thanh màu vàng trên tường để nới/thu phòng, đổi vị trí cầu thang hoặc thêm tầng.
                  </p>
                </div>
                <div className="flex items-start gap-2.5">
                  <span className="w-6 h-6 rounded-lg bg-stone-100 flex items-center justify-center text-sm shrink-0">🛋️</span>
                  <p>
                    <strong>Bố trí nội thất &amp; vật liệu:</strong> Mở <em>Thư viện đồ &amp; Vật liệu</em> để đặt nội thất 3D, đổi sàn gỗ/đá, giấy dán tường và phối màu sơn.
                  </p>
                </div>
                <div className="flex items-start gap-2.5">
                  <span className="w-6 h-6 rounded-lg bg-stone-100 flex items-center justify-center text-sm shrink-0">💬</span>
                  <p>
                    <strong>Nhắn trực tiếp cho AI:</strong> Gõ yêu cầu bằng tiếng Việt ở khung chat bên cạnh (VD: <em>&ldquo;đổi sang mái Nhật&rdquo;</em>, <em>&ldquo;thêm thang máy&rdquo;</em>...).
                  </p>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="pt-2 space-y-2">
                <button
                  type="button"
                  onClick={() => {
                    setViewMode('3d');
                    setCameraViewMode('cutaway');
                    setCutawayFloor(1);
                    setShowAiDraftReadyDialog(false);
                  }}
                  className="w-full py-3 px-4 rounded-2xl bg-amber-500 hover:bg-amber-600 text-white text-sm font-extrabold flex items-center justify-center gap-2 shadow-md shadow-amber-500/20 transition-all cursor-pointer"
                >
                  <Layers className="w-4 h-4" />
                  <span>Xem Mặt cắt 3D &amp; Tùy chỉnh phòng ngay</span>
                </button>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setViewMode('3d');
                      setCameraViewMode('exterior');
                      setShowAiDraftReadyDialog(false);
                    }}
                    className="py-2.5 px-3 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Box className="w-3.5 h-3.5 text-amber-400" />
                    <span>Xem Ngoại thất 3D</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setViewMode('3d');
                      setCameraViewMode('inside');
                      setShowAiDraftReadyDialog(false);
                    }}
                    className="py-2.5 px-3 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 border border-stone-200 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <DoorOpen className="w-3.5 h-3.5 text-amber-600" />
                    <span>Đi dạo vào trong nhà</span>
                  </button>
                </div>

                <div className="text-center pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setViewMode('2d');
                      setShowAiDraftReadyDialog(false);
                    }}
                    className="text-[11px] font-semibold text-stone-500 hover:text-stone-900 underline cursor-pointer"
                  >
                    Hoặc xem Mặt bằng 2D kỹ thuật
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {pendingRoofTradeoff && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-amber-200 overflow-hidden">
            <div className="bg-amber-50 border-b border-amber-200 px-5 py-3.5 flex items-center gap-2.5">
              <span className="text-xl">⚠️</span>
              <div>
                <h3 className="text-sm font-bold text-stone-900">Xác nhận đánh đổi khi đổi kiểu Mái / Tum</h3>
                <p className="text-[11px] text-amber-800 font-medium">{pendingRoofTradeoff.summary}</p>
              </div>
            </div>
            <div className="p-5 space-y-3 text-xs text-stone-700 leading-relaxed">
              <p>
                Chuyển tầng trên cùng sang cấu trúc mới sẽ thay đổi công năng từ{' '}
                <strong className="text-stone-900">
                  {pendingRoofTradeoff.beforeBeds} PN • {pendingRoofTradeoff.beforeWcs} WC
                </strong>{' '}
                thành{' '}
                <strong className="text-amber-700">
                  {pendingRoofTradeoff.afterBeds} PN • {pendingRoofTradeoff.afterWcs} WC
                </strong>
                .
              </p>
              {pendingRoofTradeoff.removedLabels.length > 0 && (
                <div className="bg-stone-50 border border-stone-200 rounded-xl p-3">
                  <div className="text-[11px] font-semibold text-stone-600 mb-1">Các phòng tầng trên sẽ bị thay thế:</div>
                  <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-stone-700">
                    {pendingRoofTradeoff.removedLabels.map((lbl, idx) => (
                      <li key={idx}>{lbl}</li>
                    ))}
                  </ul>
                </div>
              )}
              <p className="text-[11px] text-stone-500">
                Các tầng dưới vẫn giữ nguyên. Sau khi áp dụng anh/chị vẫn có thể bấm nút <strong>Hoàn tác (↩)</strong> bất cứ lúc nào.
              </p>
            </div>
            <div className="px-5 py-3.5 bg-stone-50 border-t border-stone-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingRoofTradeoff(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-stone-700 bg-white border border-stone-300 hover:bg-stone-100 cursor-pointer"
              >
                Hủy, giữ nguyên
              </button>
              <button
                type="button"
                onClick={() => {
                  const p = pendingRoofTradeoff.patch;
                  setPendingRoofTradeoff(null);
                  setConfig((prev) => ({ ...prev, ...p }));
                  showToast('✓ Đã đổi kiểu Mái / Tum (có thể bấm Hoàn tác ↩ để quay lại)');
                }}
                className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-amber-600 hover:bg-amber-700 shadow-xs cursor-pointer"
              >
                Xác nhận đổi
              </button>
            </div>
          </div>
        </div>
      )}

      {showLoginModal && (
        <LoginModal
          onClose={() => setShowLoginModal(false)}
          onSuccess={(u) => {
            setCurrentUser(u);
            setShowLoginModal(false);
            showToast(`👋 Chào mừng ${u.full_name}! Bạn có thể chia sẻ thiết kế ngay bây giờ.`);
          }}
        />
      )}

      {/* ================= FACADE ACCESS TIER MODAL ================= */}
      {facadeAccessModal && (
        <div
          onClick={() => setFacadeAccessModal(null)}
          className="fixed inset-0 z-[70] bg-stone-950/75 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white text-stone-900 rounded-2xl max-w-sm w-full p-5 shadow-2xl border border-stone-200 space-y-3"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  className={`w-9 h-9 rounded-xl flex items-center justify-center text-lg ${
                    facadeAccessModal.tier === 'paid' ? 'bg-amber-100' : 'bg-sky-100'
                  }`}
                >
                  {facadeAccessModal.tier === 'paid' ? '👑' : '🔒'}
                </span>
                <div>
                  <h4 className="font-extrabold text-sm text-stone-900">
                    {facadeAccessModal.tier === 'paid' ? 'Mẫu Mặt tiền cao cấp (PRO)' : 'Yêu cầu đăng nhập'}
                  </h4>
                  <p className="text-[11px] text-stone-500 truncate max-w-[220px]">{facadeAccessModal.label}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setFacadeAccessModal(null)}
                className="p-1 rounded-lg hover:bg-stone-100 text-stone-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-stone-600 leading-relaxed">
              {facadeAccessModal.tier === 'paid'
                ? 'Mẫu mặt tiền kiến trúc cao cấp này dành cho thành viên gói PRO. Anh/chị có thể nâng cấp tài khoản hoặc chọn các mẫu mặt tiền miễn phí có sẵn.'
                : 'Mẫu mặt tiền này miễn phí cho thành viên. Vui lòng đăng nhập tài khoản để mở khóa và áp dụng ngay lên mô hình 3D!'}
            </p>
            <div className="flex flex-col gap-2 pt-1">
              {!currentUser && (
                <button
                  type="button"
                  onClick={() => {
                    setFacadeAccessModal(null);
                    window.dispatchEvent(new CustomEvent('ngoinhaso:open-login'));
                  }}
                  className="w-full py-2.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold cursor-pointer transition-colors"
                >
                  {facadeAccessModal.tier === 'paid' ? 'Đăng nhập tài khoản PRO' : 'Đăng nhập / Đăng ký miễn phí'}
                </button>
              )}
              {facadeAccessModal.tier === 'paid' && (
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
                onClick={() => setFacadeAccessModal(null)}
                className="w-full py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-semibold cursor-pointer"
              >
                Để sau
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= CHAT IMAGE ZOOM LIGHTBOX ================= */}
      {lightboxImageUrl && (
        <div
          onClick={() => setLightboxImageUrl(null)}
          className="fixed inset-0 z-[70] bg-stone-950/88 backdrop-blur-sm flex items-center justify-center p-4 sm:p-8"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-5xl w-full max-h-[90vh] flex flex-col items-center gap-3"
          >
            <div className="w-full flex items-center justify-between gap-2 text-white">
              <span className="text-xs font-bold text-amber-300">
                ✨ Ảnh phối cảnh kiến trúc AI — Nhấn ra ngoài hoặc ✕ để đóng
              </span>
              <div className="flex items-center gap-2">
                <a
                  href={lightboxImageUrl}
                  download={`phoi-canh-${config.landWidth}x${config.landDepth}-${config.floors}tang.png`}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-stone-950 text-xs font-extrabold"
                >
                  <Download className="w-3.5 h-3.5" />
                  Tải ảnh về
                </a>
                <button
                  type="button"
                  onClick={() => setLightboxImageUrl(null)}
                  className="p-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <img
              src={lightboxImageUrl}
              alt="Ảnh phối cảnh AI phóng to"
              className="max-w-full max-h-[82vh] rounded-2xl shadow-2xl border border-white/15 object-contain bg-stone-900"
            />
          </div>
        </div>
      )}

      {/* ================= TOAST NOTIFICATION ================= */}
      {toastMsg && (
        <div className="fixed bottom-5 right-5 z-50 bg-stone-900 text-white text-xs font-medium px-4 py-2.5 rounded-xl shadow-lg flex items-center gap-2">
          <Check className="w-4 h-4 text-emerald-400" />
          <span>{toastMsg}</span>
        </div>
      )}
    </div>
  );
}
