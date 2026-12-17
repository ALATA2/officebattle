import type { AccessoryId, AvatarConfig, HairColorId, TeamId } from '@office-mayhem/shared';

export const HAIR_PALETTES: Record<HairColorId, { label: string; hex: string; rgb: [number, number, number] | null }> = {
  default: { label: 'Originale', hex: '#7c4a26', rgb: null },
  black: { label: 'Neri', hex: '#1f2937', rgb: [38, 42, 54] },
  brown: { label: 'Castani', hex: '#78350f', rgb: [130, 68, 30] },
  blonde: { label: 'Biondi', hex: '#facc15', rgb: [242, 200, 72] },
  red: { label: 'Rossi', hex: '#dc2626', rgb: [215, 62, 38] },
  blue: { label: 'Blu', hex: '#2563eb', rgb: [48, 128, 245] },
  pink: { label: 'Rosa', hex: '#ec4899', rgb: [236, 86, 168] },
  silver: { label: 'Argento', hex: '#cbd5e1', rgb: [208, 218, 232] },
};

export const ACCESSORIES: Array<{ id: AccessoryId; label: string; icon: string }> = [
  { id: 'none', label: 'Nessuno', icon: '✕' },
  { id: 'sunglasses', label: 'Occhiali', icon: '🕶️' },
  { id: 'cap', label: 'Cappello', icon: '🧢' },
  { id: 'crown', label: 'Corona', icon: '👑' },
  { id: 'headphones', label: 'Cuffie', icon: '🎧' },
  { id: 'tie', label: 'Cravatta', icon: '👔' },
];

export const DEFAULT_AVATAR: AvatarConfig = {
  gender: 'male',
  styleIndex: 0,
  hairColor: 'default',
  accessory: 'none',
};

const MALE_BASES = ['blue_0', 'blue_2', 'blue_3', 'red_2'] as const;
const FEMALE_BASES = ['blue_1', 'red_0'] as const;

class SpriteLibrary {
  private baseImages = new Map<string, HTMLImageElement>();
  private tintedCache = new Map<string, HTMLCanvasElement>();
  public bossImg: HTMLImageElement;

  constructor() {
    const keys = ['blue_0', 'blue_1', 'blue_2', 'blue_3', 'red_0', 'red_1', 'red_2'];
    for (const k of keys) {
      const img = new Image();
      img.src = `./assets/sprites/${k}.png`;
      this.baseImages.set(k, img);
    }
    this.bossImg = new Image();
    this.bossImg.src = './assets/sprites/boss.png';
  }

  public getBaseKey(team: TeamId, avatarIndex: number, avatar?: AvatarConfig): string {
    if (avatar) {
      if (avatar.gender === 'female') {
        return FEMALE_BASES[Math.abs(avatar.styleIndex) % FEMALE_BASES.length];
      }
      return MALE_BASES[Math.abs(avatar.styleIndex) % MALE_BASES.length];
    }
    if (team === 'blue') return `blue_${avatarIndex % 4}`;
    return `red_${avatarIndex % 3}`;
  }

  public getSpriteCanvas(team: TeamId, avatarIndex: number, avatar?: AvatarConfig): HTMLCanvasElement | HTMLImageElement | null {
    const baseKey = this.getBaseKey(team, avatarIndex, avatar);
    const img = this.baseImages.get(baseKey);
    if (!img || !img.complete || img.naturalWidth === 0) return null;

    const hairColor = avatar?.hairColor ?? 'default';
    const baseIsBlue = baseKey.startsWith('blue_');
    const needsShirtSwap = (team === 'blue' && !baseIsBlue) || (team === 'orange' && baseIsBlue);

    if (hairColor === 'default' && !needsShirtSwap) {
      return img;
    }

    const cacheKey = `${baseKey}|${team}|${hairColor}`;
    const cached = this.tintedCache.get(cacheKey);
    if (cached) return cached;

    const w = img.naturalWidth;
    const h = img.naturalHeight;
    const off = document.createElement('canvas');
    off.width = w;
    off.height = h;
    const ctx = off.getContext('2d');
    if (!ctx) return img;
    ctx.drawImage(img, 0, 0);

    const imgData = ctx.getImageData(0, 0, w, h);
    const d = imgData.data;
    const targetHair = HAIR_PALETTES[hairColor]?.rgb ?? null;
    const hairYLimit = Math.floor(h * 0.54);
    const shirtYMin = Math.floor(h * 0.44);
    const shirtYMax = Math.floor(h * 0.78);

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        const a = d[idx + 3];
        if (a < 40) continue;
        const r = d[idx];
        const g = d[idx + 1];
        const b = d[idx + 2];
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;

        // Preserve crisp dark pixel outlines
        if (lum < 34) continue;

        // 1. Hair recolor in upper head region (exclude pale peach skin tones & white eyes)
        if (targetHair && y < hairYLimit) {
          const isSkin = r > 175 && g > 115 && b > 82 && r - b < 95 && g > b;
          const isWhite = r > 210 && g > 210 && b > 210;
          const isBlueHeadphone = b > r + 35 && b > g + 15;
          const isRedGlasses = baseKey === 'red_0' && r > 165 && g < 75 && b < 80;
          // Hair pixels are warm browns/blondes/dark grays in head region
          const isHair = !isSkin && !isWhite && !isBlueHeadphone && !isRedGlasses && lum < 218;
          if (isHair) {
            const shade = Math.min(1.45, Math.max(0.32, lum / 115));
            d[idx] = Math.min(255, Math.round(targetHair[0] * shade));
            d[idx + 1] = Math.min(255, Math.round(targetHair[1] * shade));
            d[idx + 2] = Math.min(255, Math.round(targetHair[2] * shade));
            continue;
          }
        }

        // 2. Shirt team swap so chosen gender/style always wears their team color (Blu vs Rosso)
        if (needsShirtSwap && y >= shirtYMin && y <= shirtYMax) {
          if (baseIsBlue && team === 'orange') {
            // Light blue shirt -> vibrant red shirt
            const isLightBlueShirt = b > r + 12 && b > 125 && g > 110;
            if (isLightBlueShirt) {
              const s = lum / 185;
              d[idx] = Math.min(255, Math.round(225 * s));
              d[idx + 1] = Math.min(255, Math.round(52 * s));
              d[idx + 2] = Math.min(255, Math.round(52 * s));
            }
          } else if (!baseIsBlue && team === 'blue') {
            // Red shirt -> sky blue shirt
            const isRedShirt = r > g + 45 && r > b + 45 && r > 110;
            if (isRedShirt) {
              const s = lum / 120;
              d[idx] = Math.min(255, Math.round(115 * s));
              d[idx + 1] = Math.min(255, Math.round(178 * s));
              d[idx + 2] = Math.min(255, Math.round(238 * s));
            }
          }
        }
      }
    }

    ctx.putImageData(imgData, 0, 0);
    this.tintedCache.set(cacheKey, off);
    return off;
  }

  public drawAccessory(
    ctx: CanvasRenderingContext2D,
    accessory: AccessoryId | undefined,
    cx: number,
    topY: number,
    targetH: number
  ) {
    if (!accessory || accessory === 'none') return;
    ctx.save();
    ctx.translate(cx, topY);
    const s = targetH / 44;
    ctx.scale(s, s);

    if (accessory === 'sunglasses') {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(-8.5, 13.5, 7, 4.5);
      ctx.fillRect(1.5, 13.5, 7, 4.5);
      ctx.fillRect(-1.5, 14.5, 3, 1.5);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(-7.5, 14.3, 2.5, 1.3);
      ctx.fillRect(2.5, 14.3, 2.5, 1.3);
    } else if (accessory === 'cap') {
      ctx.fillStyle = '#2563eb';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(0, 6, 10, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#1d4ed8';
      ctx.fillRect(-10, 4.5, 22, 3.2);
      ctx.strokeRect(-10, 4.5, 22, 3.2);
    } else if (accessory === 'crown') {
      ctx.fillStyle = '#facc15';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-8, 4);
      ctx.lineTo(-9, -4);
      ctx.lineTo(-3, 0);
      ctx.lineTo(0, -6);
      ctx.lineTo(3, 0);
      ctx.lineTo(9, -4);
      ctx.lineTo(8, 4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(-1.5, 0, 3, 2.5);
    } else if (accessory === 'headphones') {
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(0, 12, 11, Math.PI * 1.05, Math.PI * 1.95);
      ctx.stroke();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.fillStyle = '#1d4ed8';
      ctx.fillRect(-12.5, 11, 3.5, 7);
      ctx.fillRect(9, 11, 3.5, 7);
    } else if (accessory === 'tie') {
      ctx.fillStyle = '#dc2626';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-2.5, 25);
      ctx.lineTo(2.5, 25);
      ctx.lineTo(3.2, 32);
      ctx.lineTo(0, 35);
      ctx.lineTo(-3.2, 32);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
  }
}

export const spriteLib = new SpriteLibrary();
