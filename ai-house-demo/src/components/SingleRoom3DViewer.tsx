import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Eye, Box, RotateCw, Trash2, Move } from 'lucide-react';
import { DecorFurnitureItem, DecorStyle, DecorWallSide, RoomDecorConfig } from '../types/roomDecor';

export interface SingleRoom3DViewerHandle {
  captureSnapshot: () => string | null;
}

interface SingleRoom3DViewerProps {
  config: RoomDecorConfig;
  selectedItemId: string | null;
  onSelectItem: (id: string | null) => void;
  onUpdateItem: (id: string, patch: Partial<DecorFurnitureItem>) => void;
  onDeleteItem: (id: string) => void;
}

function createFloorTex(tile: RoomDecorConfig['floorTile']): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  if (tile === 'wood-oak') {
    ctx.fillStyle = '#B8895A';
    ctx.fillRect(0, 0, 512, 512);
    const tones = ['#C49666', '#B38354', '#BC8D5E', '#A97A4B', '#C89B6C', '#B68657', '#C09162', '#AE7F50'];
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = tones[i % tones.length];
      ctx.fillRect(0, i * 64, 512, 62);
      // Subtle wood grain fibers
      ctx.strokeStyle = 'rgba(72,42,18,0.12)';
      ctx.lineWidth = 1;
      for (let g = 0; g < 6; g++) {
        ctx.beginPath();
        ctx.moveTo(0, i * 64 + 8 + g * 9);
        ctx.bezierCurveTo(170, i * 64 + 4 + g * 9, 340, i * 64 + 13 + g * 9, 512, i * 64 + 8 + g * 9);
        ctx.stroke();
      }
      // Plank seam + staggered butt joint
      ctx.fillStyle = 'rgba(65,38,16,0.38)';
      ctx.fillRect(0, i * 64 + 62, 512, 2);
      const jointX = ((i * 193 + 90) % 440) + 36;
      ctx.fillRect(jointX, i * 64, 2, 64);
    }
  } else if (tile === 'terrazzo') {
    ctx.fillStyle = '#DFD8CA';
    ctx.fillRect(0, 0, 512, 512);
    const specks = ['#64748B', '#9C6B43', '#334155', '#C7B8A1', '#F8FAFC', '#4F6D5A'];
    for (let i = 0; i < 320; i++) {
      ctx.fillStyle = specks[i % specks.length];
      const x = ((Math.sin(i * 17.3) * 43758.5) % 1 + 1) % 1 * 512;
      const y = ((Math.sin(i * 41.7) * 24634.6) % 1 + 1) % 1 * 512;
      ctx.beginPath();
      ctx.ellipse(x, y, 2 + (i % 5), 1.5 + ((i * 3) % 4), (i % 6) * 0.5, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    const bg = tile === 'marble-grey' ? '#C7CDD4' : tile === 'ceramic-cream' ? '#EAE1D0' : '#F2EFE9';
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 512, 512);
    // Soft marble veining
    if (tile === 'marble-white' || tile === 'marble-grey') {
      ctx.strokeStyle = tile === 'marble-grey' ? 'rgba(51,65,85,0.22)' : 'rgba(120,113,108,0.16)';
      ctx.lineWidth = 2.5;
      for (let v = 0; v < 5; v++) {
        ctx.beginPath();
        ctx.moveTo(0, 60 + v * 95);
        ctx.bezierCurveTo(160, 20 + v * 100, 320, 120 + v * 80, 512, 70 + v * 92);
        ctx.stroke();
      }
    }
    ctx.strokeStyle = 'rgba(120,113,108,0.24)';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, 254, 254);
    ctx.strokeRect(257, 1, 254, 254);
    ctx.strokeRect(1, 257, 254, 254);
    ctx.strokeRect(257, 257, 254, 254);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createArtTexture(style: DecorStyle, accentHex: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 192;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#F6F1E7';
  ctx.fillRect(0, 0, 256, 192);
  if (style === 'indochine') {
    ctx.fillStyle = '#E8DFCC';
    ctx.fillRect(0, 0, 256, 192);
    ctx.fillStyle = '#3F5E4D';
    ctx.beginPath();
    ctx.ellipse(90, 120, 55, 22, -0.45, 0, Math.PI * 2);
    ctx.ellipse(165, 95, 62, 24, 0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#C99B3B';
    ctx.beginPath();
    ctx.arc(130, 54, 20, 0, Math.PI * 2);
    ctx.fill();
  } else if (style === 'neoclassic') {
    const grad = ctx.createLinearGradient(0, 0, 256, 192);
    grad.addColorStop(0, '#F5EFE2');
    grad.addColorStop(1, '#DFC9A6');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 192);
    ctx.strokeStyle = '#C99B3B';
    ctx.lineWidth = 4;
    ctx.strokeRect(18, 18, 220, 156);
    ctx.beginPath();
    ctx.arc(128, 96, 48, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    // Modern / Japandi / Wabi-Sabi organic minimalist abstract gallery painting
    ctx.fillStyle = '#EFE9DD';
    ctx.fillRect(0, 0, 256, 192);
    ctx.fillStyle = accentHex || '#B89B7A';
    ctx.beginPath();
    ctx.arc(96, 112, 54, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#2B3038';
    ctx.globalAlpha = 0.78;
    ctx.beginPath();
    ctx.arc(166, 82, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = '#D4AF6A';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(42, 148);
    ctx.quadraticCurveTo(130, 55, 218, 134);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createRugTexture(baseHex: string, style: DecorStyle): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 192;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = baseHex || '#DDD4C6';
  ctx.fillRect(0, 0, 256, 192);
  // Subtle woven fabric texture
  ctx.strokeStyle = 'rgba(60,50,40,0.08)';
  ctx.lineWidth = 1;
  for (let y = 0; y < 192; y += 4) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }
  // Refined woven border frame
  ctx.strokeStyle = style === 'indochine' ? '#3F5E4D' : style === 'neoclassic' ? '#C99B3B' : 'rgba(90,75,60,0.28)';
  ctx.lineWidth = 5;
  ctx.strokeRect(14, 14, 228, 164);
  ctx.lineWidth = 1.5;
  ctx.strokeRect(23, 23, 210, 146);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createContactShadowTex(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 14, 64, 64, 62);
  grad.addColorStop(0, 'rgba(20, 16, 12, 0.38)');
  grad.addColorStop(0.65, 'rgba(20, 16, 12, 0.16)');
  grad.addColorStop(1, 'rgba(20, 16, 12, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

export const SingleRoom3DViewer = forwardRef<SingleRoom3DViewerHandle, SingleRoom3DViewerProps>(
  ({ config, selectedItemId, onSelectItem, onUpdateItem, onDeleteItem }, ref) => {
    const mountRef = useRef<HTMLDivElement>(null);
    const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
    const sceneRef = useRef<THREE.Scene | null>(null);
    const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
    const controlsRef = useRef<OrbitControls | null>(null);
    const roomGroupRef = useRef<THREE.Group | null>(null);
    const wallGroupsRef = useRef<Record<DecorWallSide, THREE.Group | null>>({
      back: null,
      front: null,
      left: null,
      right: null,
    });
    const ceilingGroupRef = useRef<THREE.Group | null>(null);

    const [viewMode, setViewMode] = useState<'dollhouse' | 'inside'>('dollhouse');
    const viewModeRef = useRef(viewMode);
    viewModeRef.current = viewMode;

    const configRef = useRef(config);
    configRef.current = config;
    const onSelectItemRef = useRef(onSelectItem);
    onSelectItemRef.current = onSelectItem;
    const onUpdateItemRef = useRef(onUpdateItem);
    onUpdateItemRef.current = onUpdateItem;

    useImperativeHandle(ref, () => ({
      captureSnapshot: () => {
        const renderer = rendererRef.current;
        const scene = sceneRef.current;
        const camera = cameraRef.current;
        if (!renderer || !scene || !camera) return null;
        renderer.render(scene, camera);
        return renderer.domElement.toDataURL('image/jpeg', 0.92);
      },
    }));

    // Initialize Three.js ArchViz Studio Scene
    useEffect(() => {
      const container = mountRef.current;
      if (!container) return;

      const scene = new THREE.Scene();
      scene.background = new THREE.Color('#DDD7CE');
      sceneRef.current = scene;

      const camera = new THREE.PerspectiveCamera(
        44,
        Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
        0.05,
        80
      );
      camera.position.set(5.4, 4.4, 5.8);
      cameraRef.current = camera;

      const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(container.clientWidth, container.clientHeight);
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 0.96;
      container.appendChild(renderer.domElement);
      rendererRef.current = renderer;

      const pmrem = new THREE.PMREMGenerator(renderer);
      const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environment = envTex;
      scene.environmentIntensity = 0.55;
      pmrem.dispose();

      // Balanced ArchViz 3-point lighting for genuine depth, crisp shadows & warm interior contrast!
      const hemi = new THREE.HemisphereLight('#FFF8EC', '#8B7D6B', 0.52);
      scene.add(hemi);

      const sunKey = new THREE.DirectionalLight('#FFF1DC', 1.35);
      sunKey.position.set(5.5, 9.5, 6.5);
      sunKey.castShadow = true;
      sunKey.shadow.mapSize.set(2048, 2048);
      sunKey.shadow.camera.near = 1;
      sunKey.shadow.camera.far = 28;
      sunKey.shadow.camera.left = -9;
      sunKey.shadow.camera.right = 9;
      sunKey.shadow.camera.top = 9;
      sunKey.shadow.camera.bottom = -9;
      sunKey.shadow.bias = -0.0004;
      scene.add(sunKey);

      const rimFill = new THREE.DirectionalLight('#CBE4FF', 0.42);
      rimFill.position.set(-6, 5, -5);
      scene.add(rimFill);

      const roomGroup = new THREE.Group();
      scene.add(roomGroup);
      roomGroupRef.current = roomGroup;

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;
      controls.dampingFactor = 0.08;
      controls.target.set(0, 1.1, 0);
      controlsRef.current = controls;

      // Pointer selection & floor-plane dragging for furniture items
      const raycaster = new THREE.Raycaster();
      const pointer = new THREE.Vector2();
      const dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
      const dragHit = new THREE.Vector3();
      let draggingId: string | null = null;
      let draggingObj: THREE.Object3D | null = null;
      let dragOffsetX = 0;
      let dragOffsetZ = 0;
      let downX = 0;
      let downY = 0;

      const setPointerFromEvent = (e: PointerEvent) => {
        const rect = renderer.domElement.getBoundingClientRect();
        pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      };

      const findItemRoot = (obj: THREE.Object3D | null): THREE.Object3D | null => {
        let cur: THREE.Object3D | null = obj;
        while (cur) {
          if (cur.userData?.decorItemId) return cur;
          cur = cur.parent;
        }
        return null;
      };

      const onPointerDown = (e: PointerEvent) => {
        if (e.button !== 0) return;
        downX = e.clientX;
        downY = e.clientY;
        setPointerFromEvent(e);
        raycaster.setFromCamera(pointer, camera);
        const hits = raycaster.intersectObjects(roomGroup.children, true);
        for (const h of hits) {
          const root = findItemRoot(h.object);
          if (root) {
            draggingId = root.userData.decorItemId as string;
            draggingObj = root;
            if (raycaster.ray.intersectPlane(dragPlane, dragHit)) {
              dragOffsetX = root.position.x - dragHit.x;
              dragOffsetZ = root.position.z - dragHit.z;
            }
            controls.enabled = false;
            onSelectItemRef.current(draggingId);
            return;
          }
        }
      };

      const onPointerMove = (e: PointerEvent) => {
        if (!draggingId || !draggingObj) return;
        setPointerFromEvent(e);
        raycaster.setFromCamera(pointer, camera);
        if (raycaster.ray.intersectPlane(dragPlane, dragHit)) {
          const cfg = configRef.current;
          const maxX = Math.max(0.3, cfg.width / 2 - 0.3);
          const maxZ = Math.max(0.3, cfg.depth / 2 - 0.3);
          draggingObj.position.x = Math.max(-maxX, Math.min(maxX, dragHit.x + dragOffsetX));
          draggingObj.position.z = Math.max(-maxZ, Math.min(maxZ, dragHit.z + dragOffsetZ));
        }
      };

      const onPointerUp = (e: PointerEvent) => {
        if (draggingId && draggingObj) {
          const moved = Math.hypot(e.clientX - downX, e.clientY - downY) > 4;
          if (moved) {
            onUpdateItemRef.current(draggingId, {
              x: Math.round(draggingObj.position.x * 20) / 20,
              z: Math.round(draggingObj.position.z * 20) / 20,
            });
          }
          draggingId = null;
          draggingObj = null;
          controls.enabled = true;
          return;
        }
        const clicked = Math.hypot(e.clientX - downX, e.clientY - downY) < 5;
        if (clicked) {
          setPointerFromEvent(e);
          raycaster.setFromCamera(pointer, camera);
          const hits = raycaster.intersectObjects(roomGroup.children, true);
          const hitRoot = hits.map((h) => findItemRoot(h.object)).find(Boolean);
          onSelectItemRef.current(hitRoot ? (hitRoot.userData.decorItemId as string) : null);
        }
      };

      renderer.domElement.addEventListener('pointerdown', onPointerDown, { capture: true });
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);

      const ro = new ResizeObserver(() => {
        if (!container) return;
        const w = container.clientWidth;
        const h = container.clientHeight;
        if (w <= 0 || h <= 0) return;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      });
      ro.observe(container);

      let raf = 0;
      const animate = () => {
        raf = requestAnimationFrame(animate);
        controls.update();

        const wg = wallGroupsRef.current;
        if (viewModeRef.current === 'dollhouse') {
          if (wg.front) wg.front.visible = camera.position.z < 0.2;
          if (wg.back) wg.back.visible = camera.position.z > -0.2;
          if (wg.right) wg.right.visible = camera.position.x < 0.2;
          if (wg.left) wg.left.visible = camera.position.x > -0.2;
          if (ceilingGroupRef.current) ceilingGroupRef.current.visible = false;
        } else {
          if (wg.front) wg.front.visible = true;
          if (wg.back) wg.back.visible = true;
          if (wg.right) wg.right.visible = true;
          if (wg.left) wg.left.visible = true;
          if (ceilingGroupRef.current) ceilingGroupRef.current.visible = true;
        }

        renderer.render(scene, camera);
      };
      animate();

      return () => {
        cancelAnimationFrame(raf);
        ro.disconnect();
        renderer.domElement.removeEventListener('pointerdown', onPointerDown, { capture: true });
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        controls.dispose();
        envTex.dispose();
        renderer.dispose();
        if (renderer.domElement.parentElement === container) {
          container.removeChild(renderer.domElement);
        }
      };
    }, []);

    // Switch camera preset on viewMode change
    useEffect(() => {
      const camera = cameraRef.current;
      const controls = controlsRef.current;
      if (!camera || !controls) return;
      const maxDim = Math.max(config.width, config.depth);
      if (viewMode === 'inside') {
        camera.fov = 64;
        camera.updateProjectionMatrix();
        camera.position.set(-config.width * 0.28, 1.56, config.depth * 0.34);
        controls.target.set(config.width * 0.08, 1.44, -config.depth * 0.16);
        controls.minDistance = 0.05;
        controls.maxDistance = Math.max(1.8, maxDim * 0.55);
        controls.maxPolarAngle = Math.PI * 0.78;
      } else {
        camera.fov = 42;
        camera.updateProjectionMatrix();
        camera.position.set(maxDim * 0.96, maxDim * 0.82, maxDim * 1.08);
        controls.target.set(0, config.height * 0.34, 0);
        controls.minDistance = 2.0;
        controls.maxDistance = maxDim * 3.0;
        controls.maxPolarAngle = Math.PI / 2 - 0.04;
      }
      controls.update();
    }, [viewMode, config.width, config.depth, config.height]);

    // Rebuild 3D ArchViz Room Geometry
    useEffect(() => {
      const roomGroup = roomGroupRef.current;
      if (!roomGroup) return;
      while (roomGroup.children.length > 0) {
        const ch = roomGroup.children[0];
        roomGroup.remove(ch);
        ch.traverse((obj) => {
          const m = obj as THREE.Mesh;
          if (m.geometry) m.geometry.dispose();
          if (m.material) {
            const mats = Array.isArray(m.material) ? m.material : [m.material];
            mats.forEach((mat) => mat.dispose());
          }
        });
      }

      const W = config.width;
      const D = config.depth;
      const H = config.height;
      const wallT = 0.16;

      const addBox = (
        parent: THREE.Object3D,
        w: number,
        h: number,
        d: number,
        x: number,
        y: number,
        z: number,
        mat: THREE.Material
      ) => {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
        mesh.position.set(x, y, z);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        parent.add(mesh);
        return mesh;
      };

      const addRBox = (
        parent: THREE.Object3D,
        w: number,
        h: number,
        d: number,
        x: number,
        y: number,
        z: number,
        mat: THREE.Material,
        radius = 0.035
      ) => {
        const safeR = Math.min(radius, w * 0.35, h * 0.35, d * 0.35);
        const mesh = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, safeR), mat);
        mesh.position.set(x, y, z);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        parent.add(mesh);
        return mesh;
      };

      const contactShadowTex = createContactShadowTex();
      const addContactShadow = (parent: THREE.Object3D, sw: number, sd: number, y = 0.008) => {
        const sh = new THREE.Mesh(
          new THREE.PlaneGeometry(sw, sd),
          new THREE.MeshBasicMaterial({ map: contactShadowTex, transparent: true, depthWrite: false, opacity: 0.72 })
        );
        sh.rotation.x = -Math.PI / 2;
        sh.position.y = y;
        parent.add(sh);
      };

      // Architectural studio plinth & floor slab
      const floorTex = createFloorTex(config.floorTile);
      floorTex.repeat.set(Math.max(1, W / 1.3), Math.max(1, D / 1.3));
      const floorMat = new THREE.MeshStandardMaterial({
        map: floorTex,
        roughness: config.floorTile === 'wood-oak' ? 0.58 : 0.28,
        metalness: 0.06,
      });
      const plinthMat = new THREE.MeshStandardMaterial({ color: '#44403C', roughness: 0.78 });
      const cutEdgeMat = new THREE.MeshStandardMaterial({ color: '#57534E', roughness: 0.85 });
      addBox(roomGroup, W + wallT * 2 + 0.08, 0.16, D + wallT * 2 + 0.08, 0, -0.08, 0, plinthMat);
      addBox(roomGroup, W, 0.02, D, 0, 0.01, 0, floorMat);

      // Style-aware architectural materials
      const mainWallMat = new THREE.MeshStandardMaterial({ color: config.wallColor, roughness: 0.88 });
      const accentWallMat = new THREE.MeshStandardMaterial({ color: config.accentWallColor, roughness: 0.8 });
      const skirtingMat = new THREE.MeshStandardMaterial({
        color: config.style === 'modern' || config.style === 'minimal' ? '#272A2E' : config.style === 'indochine' ? '#4A2E1E' : '#EAE4D8',
        roughness: 0.45,
      });
      const woodTone =
        config.style === 'indochine'
          ? '#4A2E1E'
          : config.style === 'japandi'
          ? '#C69B6D'
          : config.style === 'neoclassic'
          ? '#7B5335'
          : config.style === 'wabisabi'
          ? '#A4825E'
          : '#6E4C34';
      const woodMat = new THREE.MeshStandardMaterial({ color: woodTone, roughness: 0.56 });
      const slatWoodMat = new THREE.MeshStandardMaterial({ color: woodTone, roughness: 0.5 });
      const xingfaMat = new THREE.MeshStandardMaterial({ color: '#1C2128', roughness: 0.3, metalness: 0.7 });
      const glassMat = new THREE.MeshPhysicalMaterial({
        color: '#9FD3EE',
        transparent: true,
        opacity: 0.38,
        roughness: 0.06,
        metalness: 0.15,
        clearcoat: 1.0,
      });
      const smokedGlassMat = new THREE.MeshPhysicalMaterial({
        color: '#3B342E',
        transparent: true,
        opacity: 0.46,
        roughness: 0.08,
        clearcoat: 1.0,
      });
      const handleMat = new THREE.MeshStandardMaterial({ color: '#D4AF6A', roughness: 0.24, metalness: 0.88 });
      const whiteMat = new THREE.MeshStandardMaterial({ color: '#FAF8F5', roughness: 0.48 });
      const linenMat = new THREE.MeshStandardMaterial({ color: '#F3EEE5', roughness: 0.86 });
      const curtainVoileMat = new THREE.MeshStandardMaterial({
        color: '#FFFDF9',
        transparent: true,
        opacity: 0.55,
        roughness: 0.9,
      });
      const curtainDrapeMat = new THREE.MeshStandardMaterial({
        color: config.style === 'indochine' ? '#4F6D5A' : config.style === 'modern' ? '#646D78' : '#C9BCA9',
        roughness: 0.85,
      });
      const darkMat = new THREE.MeshStandardMaterial({ color: '#1E242D', roughness: 0.34, metalness: 0.65 });
      const champagneMat = new THREE.MeshStandardMaterial({ color: '#D4AF6A', roughness: 0.22, metalness: 0.88 });
      const warmGlowMat = new THREE.MeshStandardMaterial({
        color: '#FFF3D1',
        emissive: '#F59E0B',
        emissiveIntensity: config.lightsOn ? 1.8 : 0.2,
      });

      const bulbColor =
        config.bulbType === 'warm-3000k'
          ? '#FFD494'
          : config.bulbType === 'cool-6500k'
          ? '#F0F9FF'
          : config.bulbType === 'rgb-mood'
          ? '#C084FC'
          : '#FFF6E5';
      const bulbEmissiveMat = new THREE.MeshStandardMaterial({
        color: config.lightsOn ? bulbColor : '#94A3B8',
        emissive: config.lightsOn ? bulbColor : '#000000',
        emissiveIntensity: config.lightsOn ? 2.0 * config.lightIntensity : 0,
      });

      if (config.lightsOn) {
        const roomPt = new THREE.PointLight(bulbColor, 2.0 * config.lightIntensity, Math.max(W, D) * 2.4);
        roomPt.position.set(0, H - 0.55, 0);
        roomGroup.add(roomPt);
      }

      // Build 4 architectural walls with baseboards, crown caps, curtains on windows & style-specific Accent Feature Wall!
      const buildWall = (side: DecorWallSide) => {
        const wg = new THREE.Group();
        const isAccent = config.accentWallSide === side;
        const mat = isAccent ? accentWallMat : mainWallMat;
        const isX = side === 'back' || side === 'front';
        const span = isX ? W : D;
        const fixed =
          side === 'back'
            ? -D / 2 - wallT / 2
            : side === 'front'
            ? D / 2 + wallT / 2
            : side === 'left'
            ? -W / 2 - wallT / 2
            : W / 2 + wallT / 2;
        const inwardSign = side === 'back' || side === 'left' ? 1 : -1;
        const innerFace = fixed + inwardSign * (wallT / 2);

        const wallOpenings = config.openings.filter((o) => o.wall === side);
        if (wallOpenings.length === 0) {
          addBox(wg, isX ? span + wallT * 2 : wallT, H, isX ? wallT : span + wallT * 2, isX ? 0 : fixed, H / 2, isX ? fixed : 0, mat);
          // Crisp baseboard skirting along bottom + dark architectural top wall cap
          addBox(
            wg,
            isX ? span : 0.022,
            0.1,
            isX ? 0.022 : span,
            isX ? 0 : innerFace + inwardSign * 0.011,
            0.06,
            isX ? innerFace + inwardSign * 0.011 : 0,
            skirtingMat
          );
        } else {
          const op = wallOpenings[0];
          const opW = Math.min(span - 0.5, op.width);
          const opCenter = op.offset * ((span - opW) / 2);
          const leftLen = Math.max(0.15, span / 2 + opCenter - opW / 2);
          const rightLen = Math.max(0.15, span - leftLen - opW);

          if (isX) {
            addBox(wg, leftLen + wallT, H, wallT, -span / 2 - wallT / 2 + (leftLen + wallT) / 2, H / 2, fixed, mat);
            addBox(wg, rightLen + wallT, H, wallT, span / 2 + wallT / 2 - (rightLen + wallT) / 2, H / 2, fixed, mat);
          } else {
            addBox(wg, wallT, H, leftLen + wallT, fixed, H / 2, -span / 2 - wallT / 2 + (leftLen + wallT) / 2, mat);
            addBox(wg, wallT, H, rightLen + wallT, fixed, H / 2, span / 2 + wallT / 2 - (rightLen + wallT) / 2, mat);
          }

          if (op.kind === 'door') {
            const dH = Math.min(H - 0.2, op.height || 2.2);
            if (H - dH > 0.08) {
              addBox(wg, isX ? opW : wallT, H - dH, isX ? wallT : opW, isX ? opCenter : fixed, dH + (H - dH) / 2, isX ? fixed : opCenter, mat);
            }
            addBox(wg, isX ? opW - 0.04 : 0.03, dH - 0.04, isX ? 0.03 : opW - 0.04, isX ? opCenter : fixed, dH / 2, isX ? fixed : opCenter, glassMat);
            addBox(wg, isX ? opW : 0.055, 0.045, isX ? 0.055 : opW, isX ? opCenter : fixed, dH - 0.02, isX ? fixed : opCenter, xingfaMat);
            addBox(wg, isX ? 0.045 : 0.055, dH, isX ? 0.055 : 0.045, isX ? opCenter - opW / 2 + 0.02 : fixed, dH / 2, isX ? fixed : opCenter - opW / 2 + 0.02, xingfaMat);
            addBox(wg, isX ? 0.045 : 0.055, dH, isX ? 0.055 : 0.045, isX ? opCenter + opW / 2 - 0.02 : fixed, dH / 2, isX ? fixed : opCenter + opW / 2 - 0.02, xingfaMat);
            addBox(wg, isX ? 0.03 : 0.09, 0.22, isX ? 0.09 : 0.03, isX ? opCenter + opW / 2 - 0.14 : fixed, 1.05, isX ? fixed : opCenter + opW / 2 - 0.14, handleMat);
          } else {
            const sillH = 0.78;
            const winH = Math.min(H - sillH - 0.25, op.height || 1.55);
            addBox(wg, isX ? opW : wallT, sillH, isX ? wallT : opW, isX ? opCenter : fixed, sillH / 2, isX ? fixed : opCenter, mat);
            addBox(wg, isX ? opW : wallT, H - sillH - winH, isX ? wallT : opW, isX ? opCenter : fixed, sillH + winH + (H - sillH - winH) / 2, isX ? fixed : opCenter, mat);
            addBox(wg, isX ? opW - 0.06 : 0.03, winH - 0.06, isX ? 0.03 : opW - 0.06, isX ? opCenter : fixed, sillH + winH / 2, isX ? fixed : opCenter, glassMat);
            addBox(wg, isX ? opW : 0.06, 0.045, isX ? 0.06 : opW, isX ? opCenter : fixed, sillH + winH - 0.02, isX ? fixed : opCenter, xingfaMat);
            addBox(wg, isX ? opW : 0.06, 0.045, isX ? 0.06 : opW, isX ? opCenter : fixed, sillH + 0.02, isX ? fixed : opCenter, xingfaMat);
            addBox(wg, isX ? 0.04 : 0.06, winH, isX ? 0.06 : 0.04, isX ? opCenter : fixed, sillH + winH / 2, isX ? fixed : opCenter, xingfaMat);
            // Floor-to-ceiling sheer voile + pleated architectural side drapes!
            const rodPos = innerFace + inwardSign * 0.07;
            const cW = Math.min(span - 0.2, opW + 0.55);
            const cH = H - 0.14;
            addBox(wg, isX ? cW + 0.15 : 0.025, 0.025, isX ? 0.025 : cW + 0.15, isX ? opCenter : rodPos, H - 0.12, isX ? rodPos : opCenter, darkMat);
            addBox(wg, isX ? opW : 0.015, cH, isX ? 0.015 : opW, isX ? opCenter : rodPos - inwardSign * 0.01, cH / 2 + 0.02, isX ? rodPos - inwardSign * 0.01 : opCenter, curtainVoileMat);
            [-1, 1].forEach((dir) => {
              const drapeCenter = opCenter + dir * (cW / 2 - 0.16);
              addRBox(wg, isX ? 0.34 : 0.065, cH, isX ? 0.065 : 0.34, isX ? drapeCenter : rodPos + inwardSign * 0.015, cH / 2 + 0.02, isX ? rodPos + inwardSign * 0.015 : drapeCenter, curtainDrapeMat, 0.02);
            });
          }
        }

        // Top cut-edge cap for clean dollhouse architecture look
        addBox(wg, isX ? span + wallT * 2 : wallT, 0.025, isX ? wallT : span + wallT * 2, isX ? 0 : fixed, H + 0.012, isX ? fixed : 0, cutEdgeMat);

        // STYLE-SPECIFIC 3D FEATURE ACCENT WALL TREATMENT (gives instant unmistakable design identity & depth!)
        if (isAccent && wallOpenings.length === 0) {
          const fw = new THREE.Group();
          fw.position.set(isX ? 0 : innerFace + inwardSign * 0.018, 0, isX ? innerFace + inwardSign * 0.018 : 0);
          fw.rotation.y = side === 'back' ? 0 : side === 'front' ? Math.PI : side === 'left' ? Math.PI / 2 : -Math.PI / 2;

          if (config.style === 'modern' || config.style === 'japandi' || config.style === 'indochine') {
            // Vertical fluted wood slat panels flanking a clean central feature backdrop + warm vertical LED light strips!
            const sideBandW = Math.min(1.15, span * 0.24);
            const slatCount = Math.max(5, Math.round(sideBandW / 0.11));
            [-1, 1].forEach((sDir) => {
              const bandStart = sDir < 0 ? -span / 2 + 0.14 : span / 2 - 0.14 - sideBandW;
              for (let s = 0; s < slatCount; s++) {
                const sx = bandStart + (s + 0.5) * (sideBandW / slatCount);
                addBox(fw, 0.048, H - 0.22, 0.032, sx, H / 2 + 0.04, 0.016, slatWoodMat);
              }
              // Warm recessed vertical LED accent strip along inner edge of wood slats
              const ledX = sDir < 0 ? bandStart + sideBandW + 0.035 : bandStart - 0.035;
              addBox(fw, 0.022, H - 0.36, 0.018, ledX, H / 2 + 0.04, 0.01, warmGlowMat);
            });
            // Central contrasting upholstered/stone feature panel
            const midW = Math.max(1.2, span - sideBandW * 2 - 0.45);
            addRBox(fw, midW, H - 0.32, 0.028, 0, H / 2 + 0.04, 0.012, config.style === 'modern' ? linenMat : accentWallMat, 0.01);
          } else if (config.style === 'neoclassic') {
            // Classic raised neoclassical wainscot molding frames + brushed-gold inlay lines!
            const panels = Math.max(2, Math.min(4, Math.round(span / 1.4)));
            const pW = (span - 0.45) / panels - 0.16;
            for (let p = 0; p < panels; p++) {
              const px = -span / 2 + 0.22 + (p + 0.5) * ((span - 0.44) / panels);
              // Upper tall molding frame
              addBox(fw, pW, 0.038, 0.028, px, H - 0.32, 0.014, champagneMat);
              addBox(fw, pW, 0.038, 0.028, px, 1.08, 0.014, champagneMat);
              addBox(fw, 0.038, H - 1.4, 0.028, px - pW / 2, (H + 0.76) / 2, 0.014, champagneMat);
              addBox(fw, 0.038, H - 1.4, 0.028, px + pW / 2, (H + 0.76) / 2, 0.014, champagneMat);
              // Lower wainscot frame
              addBox(fw, pW, 0.035, 0.025, px, 0.88, 0.012, whiteMat);
              addBox(fw, pW, 0.035, 0.025, px, 0.22, 0.012, whiteMat);
              addBox(fw, 0.035, 0.66, 0.025, px - pW / 2, 0.55, 0.012, whiteMat);
              addBox(fw, 0.035, 0.66, 0.025, px + pW / 2, 0.55, 0.012, whiteMat);
            }
          } else if (config.style === 'wabisabi') {
            // Organic sculptural recessed illuminated arch + warm clay plaster depth
            const archW = Math.min(2.2, span * 0.52);
            const archMat = new THREE.MeshStandardMaterial({ color: '#BFA98E', roughness: 0.94 });
            addRBox(fw, archW, H - 0.45, 0.04, 0, (H - 0.45) / 2 + 0.1, 0.016, archMat, 0.03);
            addBox(fw, archW - 0.16, 0.024, 0.018, 0, H - 0.36, 0.036, warmGlowMat);
          } else {
            // Minimalist crisp architectural shadow-reveal horizontal band + warm wall-wash LED strip
            addBox(fw, span - 0.2, 0.024, 0.018, 0, H - 0.24, 0.01, warmGlowMat);
            addBox(fw, span - 0.2, 0.02, 0.022, 0, 1.15, 0.01, darkMat);
          }
          wg.add(fw);
        }

        roomGroup.add(wg);
        wallGroupsRef.current[side] = wg;
      };
      (['back', 'front', 'left', 'right'] as const).forEach(buildWall);

      // Ceiling + all 8 styles + 4 luxury light fixtures
      const ceilGrp = new THREE.Group();
      const ceilMat = new THREE.MeshStandardMaterial({ color: config.ceilingColor || '#FBFBF9', roughness: 0.84 });
      addBox(ceilGrp, W + wallT * 2, 0.08, D + wallT * 2, 0, H + 0.04, 0, ceilMat);

      const cs = config.ceilingStyle;
      if (cs === 'tray-led' || cs === 'gold-trim-neoclassic' || cs === 'starry-sky') {
        const bw = Math.min(0.55, W * 0.14);
        const dh = 0.11;
        addBox(ceilGrp, W, dh, bw, 0, H - dh / 2, D / 2 - bw / 2, ceilMat);
        addBox(ceilGrp, W, dh, bw, 0, H - dh / 2, -D / 2 + bw / 2, ceilMat);
        addBox(ceilGrp, bw, dh, D - bw * 2, -W / 2 + bw / 2, H - dh / 2, 0, ceilMat);
        addBox(ceilGrp, bw, dh, D - bw * 2, W / 2 - bw / 2, H - dh / 2, 0, ceilMat);
        const iw = Math.max(0.6, W - bw * 2);
        const id = Math.max(0.6, D - bw * 2);
        addBox(ceilGrp, iw, 0.02, 0.03, 0, H - 0.035, id / 2, bulbEmissiveMat);
        addBox(ceilGrp, iw, 0.02, 0.03, 0, H - 0.035, -id / 2, bulbEmissiveMat);
        addBox(ceilGrp, 0.03, 0.02, id, -iw / 2, H - 0.035, 0, bulbEmissiveMat);
        addBox(ceilGrp, 0.03, 0.02, id, iw / 2, H - 0.035, 0, bulbEmissiveMat);

        if (cs === 'gold-trim-neoclassic') {
          addBox(ceilGrp, iw + 0.1, 0.02, 0.032, 0, H - dh - 0.01, (id + 0.1) / 2, champagneMat);
          addBox(ceilGrp, iw + 0.1, 0.02, 0.032, 0, H - dh - 0.01, -(id + 0.1) / 2, champagneMat);
          addBox(ceilGrp, 0.032, 0.02, id + 0.1, -(iw + 0.1) / 2, H - dh - 0.01, 0, champagneMat);
          addBox(ceilGrp, 0.032, 0.02, id + 0.1, (iw + 0.1) / 2, H - dh - 0.01, 0, champagneMat);
        } else if (cs === 'starry-sky') {
          const skyMat = new THREE.MeshStandardMaterial({ color: '#0B1324', roughness: 0.72 });
          addBox(ceilGrp, iw - 0.04, 0.02, id - 0.04, 0, H - 0.012, 0, skyMat);
          const starGeo = new THREE.SphereGeometry(0.016, 8, 8);
          for (let s = 0; s < 36; s++) {
            const rx = ((Math.sin(s * 12.9898 + 1.3) * 43758.5) % 1 + 1) % 1;
            const rz = ((Math.sin(s * 78.233 + 4.7) * 24634.6) % 1 + 1) % 1;
            const st = new THREE.Mesh(starGeo, bulbEmissiveMat);
            st.position.set((rx - 0.5) * (iw - 0.2), H - 0.026, (rz - 0.5) * (id - 0.2));
            ceilGrp.add(st);
          }
        }
      } else if (cs === 'wood-slat') {
        const cnt = Math.max(5, Math.min(14, Math.round(W / 0.36)));
        for (let i = 0; i < cnt; i++) {
          addBox(ceilGrp, 0.07, 0.08, D - 0.1, -W / 2 + (W / cnt) * (i + 0.5), H - 0.04, 0, woodMat);
        }
      } else if (cs === 'coffered') {
        for (let ix = 1; ix < 3; ix++) addBox(ceilGrp, 0.12, 0.11, D, -W / 2 + (W / 3) * ix, H - 0.055, 0, ceilMat);
        for (let iz = 1; iz < 3; iz++) addBox(ceilGrp, W, 0.11, 0.12, 0, H - 0.055, -D / 2 + (D / 3) * iz, ceilMat);
      } else if (cs === 'linear-magnetic') {
        const iw = Math.max(0.8, W - 0.9);
        const id = Math.max(0.8, D - 0.9);
        addBox(ceilGrp, iw, 0.026, 0.05, 0, H - 0.015, id / 2, darkMat);
        addBox(ceilGrp, iw, 0.026, 0.05, 0, H - 0.015, -id / 2, darkMat);
        addBox(ceilGrp, 0.05, 0.026, id, -iw / 2, H - 0.015, 0, darkMat);
        addBox(ceilGrp, 0.05, 0.026, id, iw / 2, H - 0.015, 0, darkMat);
        addBox(ceilGrp, iw - 0.08, 0.012, 0.02, 0, H - 0.022, id / 2, bulbEmissiveMat);
        addBox(ceilGrp, iw - 0.08, 0.012, 0.02, 0, H - 0.022, -id / 2, bulbEmissiveMat);
      } else if (cs === 'curved-wave-led') {
        const rx = Math.max(0.65, W * 0.34);
        const scaleZ = Math.max(0.7, D * 0.34) / rx;
        const ring = new THREE.Mesh(new THREE.TorusGeometry(rx, 0.07, 12, 48), ceilMat);
        ring.rotation.x = Math.PI / 2;
        ring.scale.set(1, scaleZ, 0.65);
        ring.position.set(0, H - 0.045, 0);
        ceilGrp.add(ring);
        const led = new THREE.Mesh(new THREE.TorusGeometry(rx * 0.92, 0.016, 10, 48), bulbEmissiveMat);
        led.rotation.x = Math.PI / 2;
        led.scale.set(1, scaleZ, 1);
        led.position.set(0, H - 0.036, 0);
        ceilGrp.add(led);
        const gold = new THREE.Mesh(new THREE.TorusGeometry(rx * 0.6, 0.016, 10, 40), champagneMat);
        gold.rotation.x = Math.PI / 2;
        gold.scale.set(1, scaleZ, 1);
        gold.position.set(0, H - 0.022, 0);
        ceilGrp.add(gold);
      }

      if (config.lightFixtureStyle === 'modern-ring') {
        const r1 = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.02, 12, 40), champagneMat);
        r1.rotation.x = Math.PI / 2;
        r1.position.set(0, H - 0.32, 0);
        ceilGrp.add(r1);
        const d1 = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.016, 10, 40), bulbEmissiveMat);
        d1.rotation.x = Math.PI / 2;
        d1.position.set(0, H - 0.335, 0);
        ceilGrp.add(d1);
      } else if (config.lightFixtureStyle === 'chandelier') {
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.4, 10), champagneMat);
        stem.position.set(0, H - 0.2, 0);
        ceilGrp.add(stem);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.015, 10, 32), champagneMat);
        ring.rotation.x = Math.PI / 2;
        ring.position.set(0, H - 0.38, 0);
        ceilGrp.add(ring);
        for (let b = 0; b < 6; b++) {
          const a = (b * Math.PI * 2) / 6;
          const bulb = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.032, 0.1, 14), bulbEmissiveMat);
          bulb.position.set(Math.cos(a) * 0.4, H - 0.31, Math.sin(a) * 0.4);
          ceilGrp.add(bulb);
        }
      } else if (config.lightFixtureStyle === 'pendant') {
        addBox(ceilGrp, 0.95, 0.025, 0.09, 0, H - 0.015, 0, darkMat);
        [-0.36, 0, 0.36].forEach((ox, idx) => {
          const drop = idx === 1 ? 0.48 : 0.36;
          addBox(ceilGrp, 0.008, drop, 0.008, ox, H - drop / 2, 0, darkMat);
          const globe = new THREE.Mesh(new THREE.SphereGeometry(0.095, 16, 14), bulbEmissiveMat);
          globe.position.set(ox, H - drop - 0.08, 0);
          ceilGrp.add(globe);
        });
      } else {
        [-W * 0.24, W * 0.24].forEach((dx) => {
          [-D * 0.24, D * 0.24].forEach((dz) => {
            const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.012, 18), champagneMat);
            bezel.position.set(dx, H - 0.01, dz);
            ceilGrp.add(bezel);
            const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.014, 16), bulbEmissiveMat);
            lens.position.set(dx, H - 0.014, dz);
            ceilGrp.add(lens);
          });
        });
      }
      roomGroup.add(ceilGrp);
      ceilingGroupRef.current = ceilGrp;

      // Render High-Craft ArchViz 3D Furniture Items (RoundedBoxGeometry + Nightstands + Glowing Lamps + Art + Contact Shadows!)
      const artTex = createArtTexture(config.style, config.accentWallColor);
      const artMat = new THREE.MeshStandardMaterial({ map: artTex, roughness: 0.55 });

      config.items.forEach((item) => {
        const g = new THREE.Group();
        g.position.set(item.x, 0.02, item.z);
        g.rotation.y = item.rotY || 0;
        const sc = item.scaleW || 1;
        g.scale.set(sc, 1, sc);
        g.userData.decorItemId = item.id;

        const mat = new THREE.MeshStandardMaterial({ color: item.color || '#8B6F56', roughness: 0.62 });
        const accentPillowMat = new THREE.MeshStandardMaterial({ color: config.accentWallColor || '#C99B3B', roughness: 0.8 });
        const isSel = selectedItemId === item.id;

        if (item.kind === 'double-bed') {
          addContactShadow(g, 2.75, 2.35);
          // Upholstered plinth base + plush mattress + layered folded duvet + 4 pillows + tufted headboard
          addRBox(g, 1.88, 0.28, 2.08, 0, 0.16, 0, woodMat, 0.04);
          addRBox(g, 1.78, 0.24, 1.96, 0, 0.4, 0, whiteMat, 0.07);
          addRBox(g, 1.82, 0.14, 1.24, 0, 0.5, 0.32, mat, 0.06);
          addRBox(g, 1.84, 0.05, 0.42, 0, 0.56, 0.72, accentPillowMat, 0.025);
          // Upholstered tall headboard with vertical channel ribs
          addRBox(g, 2.02, 1.18, 0.14, 0, 0.62, -1.0, mat, 0.05);
          addBox(g, 1.94, 0.02, 0.02, 0, 1.18, -0.92, champagneMat);
          // 2 plump sleeping pillows + 2 decorative throw cushions
          [-0.42, 0.42].forEach((px) => {
            const p = addRBox(g, 0.62, 0.16, 0.38, px, 0.57, -0.68, linenMat, 0.07);
            p.rotation.x = 0.22;
            const c = addRBox(g, 0.38, 0.22, 0.16, px * 0.8, 0.62, -0.46, accentPillowMat, 0.06);
            c.rotation.x = -0.25;
          });
          // Matching left & right floating nightstands + warm glowing ceramic bedside lamps!
          [-1.22, 1.22].forEach((nx) => {
            addRBox(g, 0.46, 0.42, 0.4, nx, 0.23, -0.78, woodMat, 0.025);
            addBox(g, 0.14, 0.02, 0.03, nx, 0.32, -0.57, champagneMat);
            const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.075, 0.16, 14), champagneMat);
            lampBase.position.set(nx, 0.52, -0.78);
            g.add(lampBase);
            const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.135, 0.18, 16), warmGlowMat);
            shade.position.set(nx, 0.68, -0.78);
            g.add(shade);
          });
        } else if (item.kind === 'wardrobe-glass') {
          addContactShadow(g, 2.0, 0.8);
          addRBox(g, 1.84, 2.32, 0.6, 0, 1.16, 0, woodMat, 0.02);
          // Interior illuminated shelving visible behind smoked glass doors
          addBox(g, 1.72, 2.18, 0.04, 0, 1.16, -0.24, linenMat);
          for (let sh = 0; sh < 4; sh++) {
            addBox(g, 1.7, 0.03, 0.46, 0, 0.48 + sh * 0.46, -0.02, woodMat);
          }
          addBox(g, 0.025, 2.1, 0.025, -0.84, 1.16, 0.18, warmGlowMat);
          addBox(g, 0.025, 2.1, 0.025, 0.84, 1.16, 0.18, warmGlowMat);
          // Dark aluminum framed smoked glass doors
          [-0.44, 0.44].forEach((dx) => {
            addBox(g, 0.84, 2.2, 0.028, dx, 1.16, 0.295, smokedGlassMat);
            addBox(g, 0.86, 0.035, 0.04, dx, 2.25, 0.295, darkMat);
            addBox(g, 0.86, 0.035, 0.04, dx, 0.07, 0.295, darkMat);
            addBox(g, 0.035, 2.2, 0.04, dx - 0.42, 1.16, 0.295, darkMat);
            addBox(g, 0.035, 2.2, 0.04, dx + 0.42, 1.16, 0.295, darkMat);
          });
          addBox(g, 0.022, 0.52, 0.045, -0.08, 1.12, 0.325, champagneMat);
          addBox(g, 0.022, 0.52, 0.045, 0.08, 1.12, 0.325, champagneMat);
        } else if (item.kind === 'sofa-set') {
          addContactShadow(g, 2.4, 2.0);
          // Sculpted plinth + 3 plush rounded seat cushions + 3 back cushions + throw pillows
          addRBox(g, 2.26, 0.14, 0.92, 0, 0.12, -0.18, woodMat, 0.03);
          [-0.68, 0, 0.68].forEach((cx) => {
            addRBox(g, 0.66, 0.22, 0.8, cx, 0.29, -0.14, mat, 0.07);
            const bc = addRBox(g, 0.64, 0.44, 0.22, cx, 0.58, -0.46, mat, 0.07);
            bc.rotation.x = -0.14;
          });
          addRBox(g, 0.2, 0.44, 0.9, -1.04, 0.4, -0.18, mat, 0.06);
          addRBox(g, 0.2, 0.44, 0.9, 1.04, 0.4, -0.18, mat, 0.06);
          [-0.76, 0.76].forEach((px) => {
            const p = addRBox(g, 0.36, 0.32, 0.14, px, 0.52, -0.26, accentPillowMat, 0.06);
            p.rotation.z = px < 0 ? 0.18 : -0.18;
          });
          // Designer oval marble coffee table + ceramic decor vase
          const tableTop = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.045, 28), whiteMat);
          tableTop.scale.set(1.25, 1, 0.72);
          tableTop.position.set(0, 0.4, 0.88);
          tableTop.castShadow = true;
          g.add(tableTop);
          const tableBase = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.32, 0.38, 22), woodMat);
          tableBase.position.set(0, 0.19, 0.88);
          g.add(tableBase);
          const vase = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.08, 0.22, 16), champagneMat);
          vase.position.set(0.18, 0.53, 0.86);
          g.add(vase);
        } else if (item.kind === 'tv-set') {
          addContactShadow(g, 2.0, 0.55);
          addRBox(g, 1.92, 0.42, 0.42, 0, 0.22, 0, woodMat, 0.025);
          addBox(g, 1.94, 0.035, 0.44, 0, 0.44, 0, whiteMat);
          addBox(g, 1.84, 0.02, 0.02, 0, 0.06, 0.21, warmGlowMat);
          // Slim bezel 65" OLED TV
          addRBox(g, 1.5, 0.86, 0.045, 0, 1.18, -0.08, darkMat, 0.015);
          const screenMat = new THREE.MeshStandardMaterial({
            color: '#172030',
            emissive: '#38BDF8',
            emissiveIntensity: 0.22,
            roughness: 0.08,
            metalness: 0.3,
          });
          addBox(g, 1.44, 0.8, 0.015, 0, 1.18, -0.052, screenMat);
        } else if (item.kind === 'dining-set') {
          addContactShadow(g, 1.9, 1.75);
          addRBox(g, 1.7, 0.065, 0.94, 0, 0.75, 0, whiteMat, 0.025);
          addRBox(g, 1.25, 0.05, 0.65, 0, 0.7, 0, woodMat, 0.02);
          [-0.68, 0.68].forEach((lx) => {
            [-0.32, 0.32].forEach((lz) => {
              const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.02, 0.72, 10), darkMat);
              leg.position.set(lx, 0.36, lz);
              g.add(leg);
            });
          });
          [-0.44, 0.44].forEach((cx) => {
            [-0.62, 0.62].forEach((cz) => {
              addRBox(g, 0.44, 0.07, 0.44, cx, 0.46, cz, mat, 0.03);
              addRBox(g, 0.44, 0.42, 0.07, cx, 0.7, cz + (cz > 0 ? 0.2 : -0.2), mat, 0.03);
              [-0.17, 0.17].forEach((clx) => {
                [-0.17, 0.17].forEach((clz) => {
                  const cl = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.012, 0.44, 8), darkMat);
                  cl.position.set(cx + clx, 0.22, cz + clz);
                  g.add(cl);
                });
              });
            });
          });
        } else if (item.kind === 'kitchen-counter') {
          addContactShadow(g, 2.5, 0.78);
          addRBox(g, 2.38, 0.84, 0.62, 0, 0.42, 0, mat, 0.02);
          addRBox(g, 2.42, 0.05, 0.65, 0, 0.865, 0, whiteMat, 0.015);
          // Marble backsplash + upper cabinets + warm under-cabinet LED strip!
          addBox(g, 2.38, 0.68, 0.03, 0, 1.22, -0.29, whiteMat);
          addRBox(g, 2.38, 0.76, 0.36, 0, 1.94, -0.13, woodMat, 0.02);
          addBox(g, 2.28, 0.02, 0.025, 0, 1.55, -0.16, warmGlowMat);
          // Induction cooktop + sink
          addBox(g, 0.64, 0.025, 0.46, 0.56, 0.9, 0.02, darkMat);
          addBox(g, 0.58, 0.025, 0.42, -0.58, 0.895, 0.02, smokedGlassMat);
          const faucet = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.28, 10), champagneMat);
          faucet.position.set(-0.58, 1.02, -0.16);
          g.add(faucet);
        } else if (item.kind === 'fridge') {
          addContactShadow(g, 0.96, 0.86);
          const steelMat = new THREE.MeshStandardMaterial({ color: '#333A42', roughness: 0.26, metalness: 0.78 });
          addRBox(g, 0.86, 1.88, 0.74, 0, 0.94, 0, steelMat, 0.035);
          addBox(g, 0.012, 1.82, 0.02, 0, 0.94, 0.37, darkMat);
          addBox(g, 0.024, 0.56, 0.04, -0.06, 1.18, 0.385, champagneMat);
          addBox(g, 0.024, 0.56, 0.04, 0.06, 1.18, 0.385, champagneMat);
        } else if (item.kind === 'study-desk' || item.kind === 'vanity-desk') {
          addContactShadow(g, 1.38, 1.05);
          addRBox(g, 1.28, 0.055, 0.6, 0, 0.74, 0, woodMat, 0.02);
          addRBox(g, 0.36, 0.68, 0.52, -0.44, 0.36, 0, mat, 0.02);
          addBox(g, 0.045, 0.72, 0.52, 0.58, 0.36, 0, darkMat);
          if (item.kind === 'vanity-desk') {
            const mirHalo = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.018, 10, 32), warmGlowMat);
            mirHalo.position.set(0.08, 1.24, -0.24);
            g.add(mirHalo);
            const mir = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.025, 28), glassMat);
            mir.rotation.x = Math.PI / 2;
            mir.position.set(0.08, 1.24, -0.24);
            g.add(mir);
          } else {
            addRBox(g, 0.58, 0.35, 0.03, 0.08, 1.02, -0.14, darkMat, 0.01);
            addBox(g, 0.08, 0.14, 0.06, 0.08, 0.82, -0.14, darkMat);
          }
          addRBox(g, 0.46, 0.07, 0.44, 0.08, 0.46, 0.5, accentPillowMat, 0.03);
          addRBox(g, 0.46, 0.38, 0.07, 0.08, 0.68, 0.7, accentPillowMat, 0.035);
        } else if (item.kind === 'bookshelf') {
          addContactShadow(g, 1.5, 0.45);
          addRBox(g, 1.42, 2.08, 0.36, 0, 1.04, 0, woodMat, 0.02);
          for (let s = 0; s < 4; s++) {
            addBox(g, 1.32, 0.03, 0.34, 0, 0.42 + s * 0.44, 0.02, linenMat);
            addBox(g, 1.26, 0.015, 0.015, 0, 0.4 + s * 0.44, 0.12, warmGlowMat);
          }
        } else if (item.kind === 'bathtub') {
          addContactShadow(g, 1.85, 0.96);
          addRBox(g, 1.72, 0.58, 0.84, 0, 0.29, 0, whiteMat, 0.12);
          addRBox(g, 1.5, 0.08, 0.64, 0, 0.54, 0, glassMat, 0.06);
        } else if (item.kind === 'sink-vanity') {
          addContactShadow(g, 1.08, 0.62);
          addRBox(g, 0.96, 0.78, 0.5, 0, 0.39, 0, woodMat, 0.025);
          addRBox(g, 1.0, 0.055, 0.54, 0, 0.81, 0, whiteMat, 0.02);
          addBox(g, 0.84, 0.94, 0.03, 0, 1.56, -0.22, glassMat);
          addBox(g, 0.88, 0.98, 0.02, 0, 1.56, -0.235, warmGlowMat);
        } else if (item.kind === 'toilet') {
          addContactShadow(g, 0.56, 0.76);
          addRBox(g, 0.42, 0.42, 0.64, 0, 0.21, 0, whiteMat, 0.08);
          addRBox(g, 0.42, 0.42, 0.22, 0, 0.6, -0.22, whiteMat, 0.05);
        } else if (item.kind === 'plant-pot') {
          addContactShadow(g, 0.55, 0.55);
          const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.14, 0.36, 20), linenMat);
          pot.position.set(0, 0.18, 0);
          pot.castShadow = true;
          g.add(pot);
          const soil = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.165, 0.03, 16), woodMat);
          soil.position.set(0, 0.35, 0);
          g.add(soil);
          const leafMat = new THREE.MeshStandardMaterial({ color: '#3F6A44', roughness: 0.62 });
          const leafLightMat = new THREE.MeshStandardMaterial({ color: '#568557', roughness: 0.58 });
          // Multi-stem organic tropical foliage
          for (let k = 0; k < 7; k++) {
            const ang = (k * Math.PI * 2) / 7;
            const stemH = 0.42 + (k % 3) * 0.18;
            const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.012, stemH, 6), woodMat);
            stem.position.set(Math.cos(ang) * 0.06, 0.35 + stemH / 2, Math.sin(ang) * 0.06);
            stem.rotation.z = -Math.cos(ang) * 0.22;
            stem.rotation.x = Math.sin(ang) * 0.22;
            g.add(stem);
            const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.12 + (k % 2) * 0.04, 12, 10), k % 2 === 0 ? leafMat : leafLightMat);
            leaf.scale.set(1.25, 0.28, 0.85);
            leaf.position.set(Math.cos(ang) * 0.16, 0.36 + stemH, Math.sin(ang) * 0.16);
            leaf.rotation.y = -ang;
            leaf.rotation.z = -0.35;
            leaf.castShadow = true;
            g.add(leaf);
          }
        } else if (item.kind === 'rug') {
          const rugTex = createRugTexture(item.color || '#DDD4C6', config.style);
          const rugMat = new THREE.MeshStandardMaterial({ map: rugTex, roughness: 0.92 });
          addRBox(g, 2.35, 0.02, 1.72, 0, 0.012, 0, rugMat, 0.008);
        } else if (item.kind === 'wall-art') {
          addRBox(g, 1.24, 0.86, 0.045, 0, 1.62, 0, champagneMat, 0.01);
          addBox(g, 1.16, 0.78, 0.052, 0, 1.62, 0.006, artMat);
        } else if (item.kind === 'ac-unit') {
          addRBox(g, 0.96, 0.28, 0.22, 0, H - 0.36, 0, whiteMat, 0.04);
          addBox(g, 0.84, 0.04, 0.03, 0, H - 0.44, 0.1, darkMat);
        } else {
          addRBox(g, 0.8, 0.8, 0.8, 0, 0.4, 0, mat, 0.04);
        }

        if (isSel) {
          const ring = new THREE.Mesh(
            new THREE.RingGeometry(0.55, 0.65, 28),
            new THREE.MeshBasicMaterial({ color: '#F59E0B', side: THREE.DoubleSide })
          );
          ring.rotation.x = -Math.PI / 2;
          ring.position.y = 0.025;
          g.add(ring);
        }

        roomGroup.add(g);
      });
    }, [config, selectedItemId]);

    const selectedItem = config.items.find((i) => i.id === selectedItemId) || null;

    return (
      <div className="relative w-full h-full min-h-[440px] sm:min-h-[540px] rounded-2xl overflow-hidden bg-stone-200 border border-stone-200 shadow-inner">
        <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

        {/* Top-left Mode Toggle */}
        <div className="absolute top-3 left-3 flex items-center gap-1.5 bg-stone-900/80 backdrop-blur-md p-1 rounded-xl border border-white/15 shadow-lg">
          <button
            type="button"
            onClick={() => setViewMode('dollhouse')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
              viewMode === 'dollhouse' ? 'bg-amber-500 text-white' : 'text-stone-200 hover:bg-white/10'
            }`}
          >
            <Box className="w-3.5 h-3.5" />
            Mô hình 360°
          </button>
          <button
            type="button"
            onClick={() => setViewMode('inside')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
              viewMode === 'inside' ? 'bg-amber-500 text-white' : 'text-stone-200 hover:bg-white/10'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            Vào trong phòng (Xem trần)
          </button>
        </div>

        {/* Top-right Room Spec Pill */}
        <div className="absolute top-3 right-3 px-3 py-1.5 rounded-xl bg-stone-900/75 backdrop-blur-md text-[11px] font-semibold text-white border border-white/15">
          {config.width}m × {config.depth}m × {config.height}m ({(config.width * config.depth).toFixed(1)}m²)
        </div>

        {/* Bottom-left Selected Item Quick Inspector */}
        {selectedItem && (
          <div className="absolute bottom-3 left-3 right-3 sm:right-auto sm:w-80 p-3 rounded-2xl bg-stone-950/90 backdrop-blur-md text-white border border-amber-400/40 shadow-2xl space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <Move className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span className="text-xs font-bold truncate">{selectedItem.label}</span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  title="Xoay 45°"
                  onClick={() =>
                    onUpdateItem(selectedItem.id, { rotY: (selectedItem.rotY || 0) + Math.PI / 4 })
                  }
                  className="p-1.5 rounded-lg bg-white/10 hover:bg-amber-500 text-white cursor-pointer"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title="Xóa vật phẩm"
                  onClick={() => onDeleteItem(selectedItem.id)}
                  className="p-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-600 text-rose-200 hover:text-white cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[10px] text-stone-400 shrink-0">Màu sắc:</span>
              <input
                type="color"
                value={selectedItem.color || '#8B6F56'}
                onChange={(e) => onUpdateItem(selectedItem.id, { color: e.target.value.toUpperCase() })}
                className="w-7 h-6 rounded cursor-pointer bg-transparent"
              />
              {['#F5F3EE', '#C8B8A2', '#9C663B', '#5A3A28', '#4F6D5A', '#334155'].map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => onUpdateItem(selectedItem.id, { color: hex })}
                  className="w-5 h-5 rounded-full border border-white/40 cursor-pointer"
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
            <label className="block">
              <div className="flex justify-between text-[10px] text-stone-300 mb-0.5">
                <span>Tỷ lệ kích thước (kéo vật phẩm trực tiếp trên sàn)</span>
                <span className="font-mono text-amber-300">{Math.round((selectedItem.scaleW || 1) * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.65}
                max={1.5}
                step={0.05}
                value={selectedItem.scaleW || 1}
                onChange={(e) => onUpdateItem(selectedItem.id, { scaleW: parseFloat(e.target.value) })}
                className="w-full accent-amber-400 cursor-pointer"
              />
            </label>
          </div>
        )}
      </div>
    );
  }
);
SingleRoom3DViewer.displayName = 'SingleRoom3DViewer';
