import * as THREE from 'three';
import { FloorTileType, TVChannel, WallpaperPattern } from '../types/house';

export function createFloorTileTexture(type: FloorTileType, repeatX = 6, repeatY = 10): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    if (type === 'ceramic-cream') {
      ctx.fillStyle = '#F2EFE8';
      ctx.fillRect(0, 0, 512, 512);
      // Subtle glossy sheen variation per tile
      const tiles = 2;
      const step = 512 / tiles;
      for (let r = 0; r < tiles; r++) {
        for (let c = 0; c < tiles; c++) {
          ctx.fillStyle = (r + c) % 2 === 0 ? '#F4F1EA' : '#EEEAE2';
          ctx.fillRect(c * step + 2, r * step + 2, step - 4, step - 4);
        }
      }
      // Crisp grout lines (60x60cm tile grid clearly readable in 3D)
      ctx.strokeStyle = '#BDB7AC';
      ctx.lineWidth = 6;
      for (let i = 0; i <= tiles; i++) {
        ctx.beginPath();
        ctx.moveTo(i * step, 0);
        ctx.lineTo(i * step, 512);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, i * step);
        ctx.lineTo(512, i * step);
        ctx.stroke();
      }
    } else if (type === 'marble-white' || type === 'marble-grey') {
      const isWhite = type === 'marble-white';
      ctx.fillStyle = isWhite ? '#F7F7F5' : '#9DA3A8';
      ctx.fillRect(0, 0, 512, 512);

      // Realistic diagonal marble veins
      ctx.strokeStyle = isWhite ? 'rgba(155, 160, 166, 0.34)' : 'rgba(245, 245, 244, 0.32)';
      for (let v = 0; v < 14; v++) {
        ctx.lineWidth = 1.5 + (v % 3) * 1.4;
        ctx.beginPath();
        let x = (v * 67) % 512;
        let y = 0;
        ctx.moveTo(x, y);
        for (let s = 1; s <= 8; s++) {
          x += 22 + ((v * 19 + s * 13) % 35) - 10;
          y = s * 64;
          ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      // Tile seams (large 80x80 stone slabs)
      ctx.strokeStyle = isWhite ? 'rgba(180, 180, 178, 0.45)' : 'rgba(70, 75, 80, 0.45)';
      ctx.lineWidth = 3;
      ctx.strokeRect(1.5, 1.5, 509, 509);
      ctx.beginPath();
      ctx.moveTo(256, 0);
      ctx.lineTo(256, 512);
      ctx.moveTo(0, 256);
      ctx.lineTo(512, 256);
      ctx.stroke();
    } else if (type === 'terrazzo') {
      ctx.fillStyle = '#EAE6DF';
      ctx.fillRect(0, 0, 512, 512);
      const chipColors = ['#57534E', '#A8A29E', '#C48F65', '#64748B', '#D6D3D1', '#8C5E4A'];
      for (let i = 0; i < 240; i++) {
        const cx = (i * 97 + 23) % 512;
        const cy = (i * 131 + 41) % 512;
        const rx = 5 + (i % 11);
        const ry = 4 + ((i * 3) % 8);
        ctx.fillStyle = chipColors[i % chipColors.length];
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx, ry, (i * 0.7) % Math.PI, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = 'rgba(168, 162, 158, 0.5)';
      ctx.lineWidth = 3;
      ctx.strokeRect(1.5, 1.5, 509, 509);
    } else {
      // wood-oak planks
      ctx.fillStyle = '#C79B6E';
      ctx.fillRect(0, 0, 512, 512);
      const planks = 6;
      const pH = 512 / planks;
      const shades = ['#C99D70', '#BE9164', '#CE9F72', '#B88B5E'];
      for (let p = 0; p < planks; p++) {
        ctx.fillStyle = shades[p % shades.length];
        ctx.fillRect(0, p * pH, 512, pH - 2);
        // Subtle wood grain lines
        ctx.strokeStyle = 'rgba(120, 75, 38, 0.16)';
        ctx.lineWidth = 1.5;
        for (let g = 0; g < 4; g++) {
          ctx.beginPath();
          ctx.moveTo(0, p * pH + 12 + g * 18);
          ctx.bezierCurveTo(170, p * pH + 6 + g * 18, 340, p * pH + 18 + g * 18, 512, p * pH + 12 + g * 18);
          ctx.stroke();
        }
        // Plank divider
        ctx.fillStyle = '#8C6239';
        ctx.fillRect(0, (p + 1) * pH - 2, 512, 2);
        const jointX = ((p * 173 + 90) % 420) + 40;
        ctx.fillRect(jointX, p * pH, 2, pH);
      }
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeatX, repeatY);
  texture.needsUpdate = true;
  return texture;
}

export function createTVScreenTexture(channel: TVChannel): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 288;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    if (channel === 'nature') {
      // Vibrant sunset mountain lake broadcast
      const sky = ctx.createLinearGradient(0, 0, 0, 170);
      sky.addColorStop(0, '#1E3A8A');
      sky.addColorStop(0.55, '#F97316');
      sky.addColorStop(1, '#FDE047');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, 512, 175);

      // Sun
      ctx.fillStyle = '#FEF9C3';
      ctx.beginPath();
      ctx.arc(340, 118, 34, 0, Math.PI * 2);
      ctx.fill();

      // Mountains
      ctx.fillStyle = '#312E81';
      ctx.beginPath();
      ctx.moveTo(0, 175);
      ctx.lineTo(130, 75);
      ctx.lineTo(255, 175);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#4338CA';
      ctx.beginPath();
      ctx.moveTo(190, 175);
      ctx.lineTo(360, 88);
      ctx.lineTo(512, 175);
      ctx.closePath();
      ctx.fill();

      // Lake reflection
      const water = ctx.createLinearGradient(0, 175, 0, 288);
      water.addColorStop(0, '#EA580C');
      water.addColorStop(1, '#0F172A');
      ctx.fillStyle = water;
      ctx.fillRect(0, 175, 512, 113);

      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillRect(16, 16, 170, 30);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 14px Inter, sans-serif';
      ctx.fillText('● LIVE 4K • THIÊN NHIÊN', 26, 36);
    } else if (channel === 'cinema') {
      // Sleek cinema / sports night stadium vibe
      const bg = ctx.createLinearGradient(0, 0, 512, 288);
      bg.addColorStop(0, '#09090B');
      bg.addColorStop(0.5, '#1E1B4B');
      bg.addColorStop(1, '#701A75');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, 512, 288);

      ctx.fillStyle = 'rgba(251, 191, 36, 0.22)';
      ctx.beginPath();
      ctx.arc(256, 144, 110, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#FDE68A';
      ctx.font = 'bold 34px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('HOME CINEMA 4K', 256, 145);
      ctx.fillStyle = '#E4E4E7';
      ctx.font = '500 16px Inter, sans-serif';
      ctx.fillText('Dolby Vision • Đang phát phim', 256, 180);
    } else {
      // Minimalist gallery art mode (Samsung Frame style)
      ctx.fillStyle = '#F5F0E6';
      ctx.fillRect(0, 0, 512, 288);
      ctx.fillStyle = '#C2785C';
      ctx.beginPath();
      ctx.arc(170, 144, 78, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#2F4858';
      ctx.fillRect(220, 62, 150, 164);
      ctx.fillStyle = '#EAB308';
      ctx.beginPath();
      ctx.arc(370, 200, 42, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

export function createWallpaperTexture(pattern: WallpaperPattern, baseHex: string): THREE.CanvasTexture | null {
  if (pattern === 'none') return null;

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  if (pattern === 'vertical-wood') {
    // Modern fluted oak vertical wood slats
    ctx.fillStyle = '#3B2C22';
    ctx.fillRect(0, 0, 512, 512);
    const slats = 16;
    const sw = 512 / slats;
    for (let i = 0; i < slats; i++) {
      const grad = ctx.createLinearGradient(i * sw, 0, (i + 1) * sw, 0);
      grad.addColorStop(0, '#A47148');
      grad.addColorStop(0.35, '#C89666');
      grad.addColorStop(0.85, '#B07D52');
      grad.addColorStop(1, '#6E4A2E');
      ctx.fillStyle = grad;
      ctx.fillRect(i * sw + 2, 0, sw - 5, 512);
    }
  } else if (pattern === 'botanical') {
    // Elegant tropical botanical leaves wallpaper
    ctx.fillStyle = '#F3F6F1';
    ctx.fillRect(0, 0, 512, 512);
    const leaves = [
      [90, 110, 0.4, '#6B8E70'],
      [250, 80, -0.5, '#8FA88C'],
      [410, 150, 0.7, '#587A5D'],
      [150, 290, -0.3, '#84A081'],
      [330, 310, 0.5, '#6B8E70'],
      [80, 430, -0.6, '#587A5D'],
      [430, 420, 0.2, '#8FA88C'],
    ] as const;
    leaves.forEach(([cx, cy, ang, col]) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(ang);
      ctx.fillStyle = col;
      ctx.globalAlpha = 0.42;
      ctx.beginPath();
      ctx.ellipse(0, 0, 28, 66, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#4B6B50';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -60);
      ctx.lineTo(0, 62);
      ctx.stroke();
      ctx.restore();
    });
  } else if (pattern === 'geometric-gold') {
    // Luxury art-deco diamond gold-line wallpaper
    ctx.fillStyle = baseHex || '#F5F2EB';
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = 'rgba(196, 154, 70, 0.55)';
    ctx.lineWidth = 2.5;
    const step = 128;
    for (let y = 0; y < 512; y += step) {
      for (let x = 0; x < 512; x += step) {
        ctx.beginPath();
        ctx.moveTo(x + step / 2, y);
        ctx.lineTo(x + step, y + step / 2);
        ctx.lineTo(x + step / 2, y + step);
        ctx.lineTo(x, y + step / 2);
        ctx.closePath();
        ctx.stroke();
      }
    }
  } else if (pattern === 'linen-weave') {
    // Soft woven warm linen texture
    ctx.fillStyle = '#EAE4DB';
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = 'rgba(130, 120, 108, 0.14)';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 512; i += 8) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 512);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(512, i);
      ctx.stroke();
    }
  } else if (pattern === 'brick-white') {
    // Crisp Scandinavian white subway brick wall
    ctx.fillStyle = '#E5E2DC';
    ctx.fillRect(0, 0, 512, 512);
    const rows = 8;
    const cols = 4;
    const bh = 512 / rows;
    const bw = 512 / cols;
    for (let r = 0; r < rows; r++) {
      const offset = (r % 2) * (bw / 2);
      for (let c = -1; c <= cols; c++) {
        ctx.fillStyle = (r + c) % 2 === 0 ? '#FAF9F6' : '#F4F2ED';
        ctx.fillRect(c * bw + offset + 3, r * bh + 3, bw - 6, bh - 6);
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 1.5);
  tex.needsUpdate = true;
  return tex;
}
