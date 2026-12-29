import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Box, Loader2, RotateCcw, RotateCw, Sun, Moon, X } from 'lucide-react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { DEFAULT_PAINT_CONFIG } from '../data/paintPalettes';
import { PublicCatalogAssetRow } from '../services/backendApi';
import {
  CameraViewMode,
  CatalogItemKind,
  CeilingStyle,
  FacadeStyle,
  FloorTileType,
  HouseConfig,
  RoofType,
  TumStyle,
  WallpaperPattern,
} from '../types/house';
import { House3DViewer } from './House3DViewer';

export interface AdminPreviewableAsset {
  id?: string;
  slug?: string;
  asset_type: string;
  category?: string;
  kind?: string;
  name: string;
  description?: string;
  icon?: string;
  thumbnail_url?: string;
  default_color?: string | null;
  metadata_json?: Record<string, unknown>;
}

interface AdminAsset3DPreviewModalProps {
  asset: AdminPreviewableAsset;
  onClose: () => void;
}

/**
 * Isolated Three.js turntable studio for inspecting `.glb` / `.gltf` 3D furniture models
 * and framed `wall_art` canvases up close with 360° orbit & auto-rotate.
 */
const StandaloneObject3DStage: React.FC<{
  modelUrl?: string;
  artworkUrl?: string;
  defaultColor?: string;
  autoRotate: boolean;
}> = ({ modelUrl, artworkUrl, defaultColor = '#C8A680', autoRotate }) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const autoRotateRef = useRef(autoRotate);
  autoRotateRef.current = autoRotate;
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(modelUrl ? 'loading' : 'ready');
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [dimsLabel, setDimsLabel] = useState<string | null>(null);

  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    const w = Math.max(320, container.clientWidth);
    const h = Math.max(320, container.clientHeight);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#F3EFE6');

    const camera = new THREE.PerspectiveCamera(40, w / h, 0.05, 100);
    camera.position.set(2.4, 1.85, 2.8);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.65;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 0.8;
    controls.maxDistance = 12;
    controls.maxPolarAngle = Math.PI / 2 - 0.02;
    controls.target.set(0, 0.75, 0);

    // Studio lighting
    scene.add(new THREE.HemisphereLight('#FFFFFF', '#D6CFC2', 0.8));
    const sun = new THREE.DirectionalLight('#FFFBF2', 1.4);
    sun.position.set(4, 7, 5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    scene.add(sun);

    // Studio floor disc + subtle architectural grid
    const floorMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(2.6, 2.6, 0.06, 48),
      new THREE.MeshStandardMaterial({ color: '#EAE5DA', roughness: 0.85 })
    );
    floorMesh.position.y = -0.03;
    floorMesh.receiveShadow = true;
    scene.add(floorMesh);

    const grid = new THREE.GridHelper(4.4, 16, '#C8C0B2', '#DDD7CB');
    grid.position.y = 0.002;
    scene.add(grid);

    let disposed = false;

    if (modelUrl) {
      setStatus('loading');
      setErrMsg(null);
      const loader = new GLTFLoader();
      loader.load(
        modelUrl,
        (gltf) => {
          if (disposed) return;
          const root = gltf.scene;
          const rawBox = new THREE.Box3().setFromObject(root);
          const rawSize = new THREE.Vector3();
          const rawCenter = new THREE.Vector3();
          rawBox.getSize(rawSize);
          rawBox.getCenter(rawCenter);
          const maxDim = Math.max(rawSize.x, rawSize.y, rawSize.z, 0.001);
          const scale = 1.7 / maxDim;
          root.scale.setScalar(scale);

          const scaledBox = new THREE.Box3().setFromObject(root);
          const scaledCenter = new THREE.Vector3();
          const scaledSize = new THREE.Vector3();
          scaledBox.getCenter(scaledCenter);
          scaledBox.getSize(scaledSize);

          root.position.x -= scaledCenter.x;
          root.position.z -= scaledCenter.z;
          root.position.y -= scaledBox.min.y;
          root.traverse((obj) => {
            if (obj instanceof THREE.Mesh) {
              obj.castShadow = true;
              obj.receiveShadow = true;
            }
          });
          scene.add(root);
          controls.target.set(0, Math.max(0.35, scaledSize.y * 0.45), 0);
          controls.update();
          setDimsLabel(
            `Tỉ lệ gốc: ${rawSize.x.toFixed(2)}m × ${rawSize.z.toFixed(2)}m × ${rawSize.y.toFixed(2)}m`
          );
          setStatus('ready');
        },
        undefined,
        () => {
          if (disposed) return;
          setStatus('error');
          setErrMsg('Không tải được file 3D (.glb/.gltf). Hãy kiểm tra lại đường dẫn file hoặc định dạng GLB.');
        }
      );
    } else if (artworkUrl) {
      // Framed 3D gallery artwork wall preview
      const wall = new THREE.Mesh(
        new THREE.BoxGeometry(2.8, 2.1, 0.14),
        new THREE.MeshStandardMaterial({ color: '#F7F4EC', roughness: 0.9 })
      );
      wall.position.set(0, 1.05, -0.25);
      wall.receiveShadow = true;
      scene.add(wall);

      const frame = new THREE.Mesh(
        new THREE.BoxGeometry(1.48, 1.02, 0.07),
        new THREE.MeshStandardMaterial({ color: defaultColor || '#4A3728', roughness: 0.6 })
      );
      frame.position.set(0, 1.15, -0.15);
      frame.castShadow = true;
      scene.add(frame);

      const texLoader = new THREE.TextureLoader();
      texLoader.load(artworkUrl, (tex) => {
        if (disposed) return;
        tex.colorSpace = THREE.SRGBColorSpace;
        const canvasMesh = new THREE.Mesh(
          new THREE.PlaneGeometry(1.36, 0.9),
          new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45 })
        );
        canvasMesh.position.set(0, 1.15, -0.112);
        scene.add(canvasMesh);
      });
      camera.position.set(0.35, 1.25, 2.35);
      controls.target.set(0, 1.1, -0.15);
      controls.update();
      setStatus('ready');
    }

    let rafId = 0;
    const animate = () => {
      if (disposed) return;
      rafId = requestAnimationFrame(animate);
      controls.autoRotate = autoRotateRef.current;
      controls.autoRotateSpeed = 1.6;
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    const onResize = () => {
      if (!hostRef.current) return;
      const nw = Math.max(300, hostRef.current.clientWidth);
      const nh = Math.max(300, hostRef.current.clientHeight);
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
    };
    window.addEventListener('resize', onResize);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      controls.dispose();
      envRT.dispose();
      pmrem.dispose();
      renderer.dispose();
    };
  }, [modelUrl, artworkUrl, defaultColor]);

  return (
    <div className="relative w-full h-full">
      <div ref={hostRef} className="w-full h-full cursor-grab active:cursor-grabbing" />
      {status === 'loading' && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-stone-100/80 text-stone-700 gap-2 text-xs font-semibold">
          <Loader2 className="w-6 h-6 animate-spin text-amber-600" />
          Đang tải mô hình 3D (.glb)...
        </div>
      )}
      {status === 'error' && (
        <div className="absolute inset-0 flex items-center justify-center p-6 bg-stone-100/90 text-center">
          <div className="max-w-sm rounded-xl bg-red-50 border border-red-200 p-4 text-xs text-red-700 font-medium">
            ⚠️ {errMsg}
          </div>
        </div>
      )}
      {dimsLabel && (
        <span className="absolute bottom-3 left-3 px-2.5 py-1 rounded-lg bg-stone-900/80 text-white text-[11px] font-mono backdrop-blur-xs">
          {dimsLabel}
        </span>
      )}
    </div>
  );
};

export const AdminAsset3DPreviewModal: React.FC<AdminAsset3DPreviewModalProps> = ({ asset, onClose }) => {
  const modelUrl =
    typeof asset.metadata_json?.model_url === 'string' && asset.metadata_json.model_url.trim()
      ? asset.metadata_json.model_url.trim()
      : undefined;
  const hasIsolatedMode = Boolean(modelUrl) || asset.asset_type === 'wall_art';
  const supportsEmptyStage = ['furniture', 'wall_art', 'wallpaper', 'floor_tile', 'ceiling'].includes(asset.asset_type);

  const [viewContext, setViewContext] = useState<'isolated' | 'empty-stage' | 'house'>(() => {
    if (hasIsolatedMode) return 'isolated';
    if (supportsEmptyStage) return 'empty-stage';
    return 'house';
  });
  const [autoRotate, setAutoRotate] = useState(
    ['facade', 'roof', 'tum'].includes(asset.asset_type) || hasIsolatedMode || supportsEmptyStage
  );
  const [lighting, setLighting] = useState<'day' | 'night'>('day');
  const [stairRailing, setStairRailing] = useState<'glass' | 'wood' | 'metal'>('glass');
  const [cameraMode, setCameraMode] = useState<CameraViewMode>(() => {
    if (['facade', 'roof', 'tum'].includes(asset.asset_type)) return 'exterior';
    if (['wallpaper', 'ceiling'].includes(asset.asset_type)) return 'inside';
    return 'cutaway';
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const previewCatalogRow: PublicCatalogAssetRow = useMemo(
    () => ({
      id: asset.id || `preview-${asset.slug || asset.kind || 'asset'}`,
      slug: asset.slug || `${asset.asset_type}-${asset.kind || 'preview'}`,
      asset_type: asset.asset_type,
      category: asset.category || 'living',
      kind: asset.kind || 'modern-box',
      name: asset.name || 'Xem trước 3D',
      description: asset.description || '',
      icon: asset.icon || '📦',
      thumbnail_url: asset.thumbnail_url || '',
      default_color: asset.default_color || '#C8A680',
      metadata_json: asset.metadata_json || {},
    }),
    [asset]
  );

  const sampleConfig: HouseConfig = useMemo(() => {
    const t = asset.asset_type;
    const k = asset.kind || '';
    const isEmptyStage = viewContext === 'empty-stage';
    const validRoofs: RoofType[] = ['flat', 'japanese', 'thai', 'half-terrace', 'tum-terrace'];
    const rawRoof = String(asset.metadata_json?.roof_style || k) as RoofType;
    const isWallMounted =
      Boolean(asset.metadata_json?.isWallMounted) ||
      ['tv-wall', 'wall-mirror', 'ac-unit', 'door-single', 'door-double', 'window-custom', 'curtain-fabric', 'curtain-blind'].includes(k) ||
      t === 'wall_art';

    const base: HouseConfig = {
      landWidth: isEmptyStage ? 5.5 : t === 'facade' ? 6.5 : 8,
      landDepth: isEmptyStage ? 8 : 15,
      frontSetback: isEmptyStage ? 1.5 : 2.5,
      floors: isEmptyStage ? 1 : t === 'facade' || t === 'tum' ? 3 : t === 'roof' || t === 'staircase' ? 2 : 1,
      floorHeight: 3.4,
      houseShape: 'rectangle',
      bedrooms: isEmptyStage ? 1 : t === 'facade' || t === 'tum' ? 3 : 2,
      bathrooms: isEmptyStage ? 1 : 2,
      style: 'modern',
      facadeStyle: t === 'facade' ? ((k || 'modern-box') as FacadeStyle) : 'modern-box',
      studioBackdrop: 'studio',
      roofType:
        isEmptyStage
          ? 'flat'
          : t === 'tum'
          ? 'tum-terrace'
          : t === 'roof' && validRoofs.includes(rawRoof)
          ? rawRoof
          : 'flat',
      tumStyle: t === 'tum' ? ((k || 'rear-open') as TumStyle) : 'rear-open',
      hasBalcony: !isEmptyStage,
      hasWoodSlats: !isEmptyStage && t === 'facade' && k === 'modern-box',
      hasGate: !isEmptyStage,
      hasGarden: !isEmptyStage,
      hasGarage: false,
      hasCar: false,
      hasPool: false,
      hasRooftopGarden: !isEmptyStage && t === 'tum',
      interiorWallColor: '#F5F2EB',
      interior: {
        tvOn: true,
        tvChannel: 'nature',
        tvMount: 'wall',
        tvSizeInch: 75,
        sofaStyle: 'l-shape',
        sofaColor: '#7A868E',
        bedStyle: 'modern',
        bedColor: '#A38F78',
        kitchenCabinetColor: '#F2EFE9',
        floorTile: (t === 'floor_tile' && k ? k : 'marble-white') as FloorTileType,
        wallpaper: (t === 'wallpaper' && k ? k : 'none') as WallpaperPattern,
        ceilingStyle: (t === 'ceiling' && k ? k : 'tray-led') as CeilingStyle,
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
        placedItems:
          (t === 'furniture' || t === 'wall_art') && k
            ? [
                {
                  id: 'admin-preview-item',
                  kind: k as CatalogItemKind,
                  label: asset.name || k,
                  floor: 1,
                  x: isEmptyStage ? 0 : -1.4,
                  z: isEmptyStage ? (isWallMounted ? -2.72 : -0.25) : 2.2,
                  rotY: 0,
                  color: asset.default_color || '#C8A680',
                },
              ]
            : [],
      },
      openPlanLiving: true,
      stairPosition: 'right',
      stairMaterial: (t === 'staircase' && k ? k : 'concrete') as HouseConfig['stairMaterial'],
      stairRailing,
      windowStyle: 'large',
      sideWindowCount: isEmptyStage ? 0 : 2,
      frontExtraWindows: false,
      paint: DEFAULT_PAINT_CONFIG,
      lighting,
      userNotes: '',
    };
    return base;
  }, [asset, lighting, stairRailing, viewContext]);

  const cutawayFloor = asset.asset_type === 'tum' ? 3 : 1;
  const tier =
    asset.metadata_json?.access_tier === 'paid'
      ? 'paid'
      : asset.metadata_json?.access_tier === 'login'
      ? 'login'
      : 'free';

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[80] bg-stone-950/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-2xl w-full max-w-4xl h-[84vh] max-h-[760px] flex flex-col overflow-hidden shadow-2xl border border-stone-200"
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-stone-200 flex flex-wrap items-center justify-between gap-2 bg-stone-50 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center text-lg shrink-0">
              {asset.icon || <Box className="w-4 h-4" />}
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-extrabold text-sm text-stone-900 truncate max-w-[320px]">
                  Xem trước 3D: {asset.name}
                </h3>
                <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-bold">
                  {asset.asset_type}
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                    tier === 'paid'
                      ? 'bg-amber-500 text-white'
                      : tier === 'login'
                      ? 'bg-sky-100 text-sky-800'
                      : 'bg-emerald-100 text-emerald-800'
                  }`}
                >
                  {tier === 'paid' ? '👑 PRO' : tier === 'login' ? '🔒 Đăng nhập' : '🟢 Miễn phí'}
                </span>
              </div>
              <p className="text-[11px] text-stone-500 truncate">
                kind: <code className="font-mono text-stone-700">{asset.kind || '-'}</code>
                {asset.description ? ` · ${asset.description}` : ''}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl bg-stone-200/80 hover:bg-stone-300 text-stone-700 cursor-pointer"
            title="Đóng (Esc)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Interactive Preview Controls Toolbar */}
        <div className="px-4 py-2 border-b border-stone-200 bg-white flex flex-wrap items-center justify-between gap-2 text-[11px] shrink-0">
          <div className="flex flex-wrap items-center gap-1.5">
            {(hasIsolatedMode || supportsEmptyStage) && (
              <div className="inline-flex rounded-lg bg-stone-100 p-0.5 border border-stone-200">
                {hasIsolatedMode && (
                  <button
                    type="button"
                    onClick={() => setViewContext('isolated')}
                    className={`px-2.5 py-1 rounded-md font-bold cursor-pointer ${
                      viewContext === 'isolated' ? 'bg-stone-900 text-white' : 'text-stone-600 hover:text-stone-900'
                    }`}
                  >
                    🧊 Mô hình riêng 360°
                  </button>
                )}
                {supportsEmptyStage && (
                  <button
                    type="button"
                    onClick={() => {
                      setViewContext('empty-stage');
                      setCameraMode(['wallpaper', 'ceiling'].includes(asset.asset_type) ? 'inside' : 'cutaway');
                    }}
                    className={`px-2.5 py-1 rounded-md font-bold cursor-pointer ${
                      viewContext === 'empty-stage' ? 'bg-stone-900 text-white' : 'text-stone-600 hover:text-stone-900'
                    }`}
                  >
                    ⬜ Mặt bằng trống riêng
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setViewContext('house')}
                  className={`px-2.5 py-1 rounded-md font-bold cursor-pointer ${
                    viewContext === 'house' ? 'bg-stone-900 text-white' : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  🏠 Trong nhà mẫu
                </button>
              </div>
            )}

            {viewContext !== 'isolated' && (
              <div className="inline-flex rounded-lg bg-stone-100 p-0.5 border border-stone-200">
                {(
                  viewContext === 'empty-stage'
                    ? ([
                        ['cutaway', '📐 Mặt cắt trống'],
                        ['inside', '🚶 Góc nhìn cận'],
                      ] as const)
                    : ([
                        ['exterior', '🏢 Ngoại thất'],
                        ['cutaway', '📐 Mặt cắt'],
                        ['inside', '🚶 Trong phòng'],
                      ] as const)
                ).map(([mode, lbl]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setCameraMode(mode)}
                    className={`px-2.5 py-1 rounded-md font-bold cursor-pointer ${
                      cameraMode === mode ? 'bg-amber-500 text-white' : 'text-stone-600 hover:text-stone-900'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            )}

            {asset.asset_type === 'staircase' && (
              <div className="inline-flex items-center gap-1 rounded-lg bg-stone-100 px-2 py-0.5 border border-stone-200">
                <span className="text-stone-500 font-semibold">Lan can:</span>
                {(
                  [
                    ['glass', 'Kính'],
                    ['wood', 'Gỗ'],
                    ['metal', 'Sắt'],
                  ] as const
                ).map(([rKey, rLbl]) => (
                  <button
                    key={rKey}
                    type="button"
                    onClick={() => setStairRailing(rKey)}
                    className={`px-2 py-0.5 rounded font-bold cursor-pointer ${
                      stairRailing === rKey ? 'bg-amber-500 text-white' : 'text-stone-600 hover:bg-stone-200'
                    }`}
                  >
                    {rLbl}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {viewContext === 'house' && (
              <button
                type="button"
                onClick={() => setLighting((l) => (l === 'day' ? 'night' : 'day'))}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-700 font-semibold cursor-pointer"
                title="Đổi ánh sáng Ngày / Đêm"
              >
                {lighting === 'day' ? <Sun className="w-3.5 h-3.5 text-amber-500" /> : <Moon className="w-3.5 h-3.5 text-indigo-500" />}
                {lighting === 'day' ? 'Ban ngày' : 'Buổi tối'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setAutoRotate((v) => !v)}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-semibold cursor-pointer ${
                autoRotate ? 'bg-amber-100 text-amber-900 border border-amber-300' : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
              }`}
            >
              {autoRotate ? <RotateCw className="w-3.5 h-3.5" /> : <RotateCcw className="w-3.5 h-3.5" />}
              {autoRotate ? 'Đang tự xoay' : 'Tự xoay 360°'}
            </button>
          </div>
        </div>

        {/* 3D Viewport */}
        <div className="flex-1 min-h-0 relative bg-stone-100">
          {viewContext === 'isolated' && hasIsolatedMode ? (
            <StandaloneObject3DStage
              modelUrl={modelUrl}
              artworkUrl={asset.asset_type === 'wall_art' ? asset.thumbnail_url : undefined}
              defaultColor={asset.default_color || '#C8A680'}
              autoRotate={autoRotate}
            />
          ) : (
            <>
              <House3DViewer
                config={sampleConfig}
                activePaintZone={null}
                autoRotate={autoRotate}
                cameraViewMode={cameraMode}
                cutawayFloor={cutawayFloor}
                readOnly={true}
                previewCatalogAsset={previewCatalogRow}
                previewEmptyShowcase={viewContext === 'empty-stage'}
                className="w-full h-full"
              />
              {viewContext === 'empty-stage' && (
                <span className="pointer-events-none absolute bottom-3 left-3 px-2.5 py-1 rounded-lg bg-stone-900/80 text-white text-[11px] font-medium backdrop-blur-xs">
                  ⬜ Mặt bằng trống riêng 5.5×5.5m — chỉ hiển thị vật phẩm / vật liệu này
                </span>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-2 border-t border-stone-200 bg-stone-50 flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-500 shrink-0">
          <span>🖱️ Kéo chuột để xoay 360° · Cuộn để phóng to / thu nhỏ · Giữ chuột phải để dịch góc nhìn</span>
          <span className="font-mono text-[10px] text-stone-600">
            {asset.slug || asset.kind}
            {asset.metadata_json?.texture_repeat_m ? ` • repeat ${asset.metadata_json.texture_repeat_m}m` : ''}
            {modelUrl ? ' • GLB 3D' : ''}
          </span>
        </div>
      </div>
    </div>
  );
};
