import type { Camera2D, Draft } from '../state/store';
import type { Column, Item, Project, Vec2, Wall, Zone } from '../types';
import type { CirculationReport } from '../lib/circulation';
import {
  add,
  fmtM,
  fmtM2,
  itemCorners,
  mul,
  norm,
  perp,
  pointOnWall,
  polygonArea,
  polygonBounds,
  polygonCentroid,
  sub,
  wallDir,
  wallLength,
  wallPolygon,
} from '../lib/geometry';

export interface Viewport {
  width: number;
  height: number;
}

export interface RenderOptions {
  viewport: Viewport;
  camera: Camera2D;
  project: Project;
  selection: Set<string>;
  hover: string | null;
  draft: Draft | null;
  circulation: CirculationReport | null;
  backgroundImage: HTMLImageElement | null;
  /** 'screen' : fond sombre neutre ; 'print' : fond blanc, traits noirs */
  theme: 'screen' | 'print';
  /** Affiche les poignees de selection (desactive a l'export) */
  showHandles: boolean;
  /** Rectangle de selection en cours (coordonnees monde) */
  marquee: { a: Vec2; b: Vec2 } | null;
  /**
   * Numero de repere par nom de modele. Rempli par `renderPlan` : les appelants
   * n'ont pas a le construire.
   */
  nomenclature?: Map<string, number>;
}

interface Palette {
  bg: string;
  grid: string;
  gridStrong: string;
  wall: string;
  wallStroke: string;
  wallExisting: string;
  partition: string;
  column: string;
  text: string;
  textMuted: string;
  dim: string;
  /** Cotes du mobilier : plus discretes que celles du gros oeuvre */
  dimItem: string;
  accent: string;
  danger: string;
  ok: string;
  floor: string;
}

const SCREEN: Palette = {
  bg: '#12161c',
  grid: 'rgba(255,255,255,0.045)',
  gridStrong: 'rgba(255,255,255,0.11)',
  wall: '#cdd4dc',
  wallStroke: '#eef2f6',
  wallExisting: '#8fbf7f',
  partition: '#9aa4af',
  column: '#b9c2cc',
  text: '#e8edf2',
  textMuted: '#93a0ad',
  dim: '#6fb3ff',
  dimItem: '#9ab0c4',
  accent: '#4c8bf5',
  danger: '#ff5f56',
  ok: '#38c172',
  floor: '#1b2029',
};

const PRINT: Palette = {
  bg: '#ffffff',
  grid: 'rgba(0,0,0,0.05)',
  gridStrong: 'rgba(0,0,0,0.12)',
  wall: '#2b2b2b',
  wallStroke: '#000000',
  wallExisting: '#2f6b34',
  partition: '#666666',
  column: '#2b2b2b',
  text: '#111111',
  textMuted: '#555555',
  dim: '#1a4f9c',
  dimItem: '#5a6b7d',
  accent: '#1a4f9c',
  danger: '#c0392b',
  ok: '#1e7e34',
  floor: '#ffffff',
};

// --------------------------------------------------------------- conversions

export function worldToScreen(p: Vec2, cam: Camera2D, vp: Viewport): Vec2 {
  return {
    x: (p.x - cam.x) * cam.zoom + vp.width / 2,
    y: (p.y - cam.y) * cam.zoom + vp.height / 2,
  };
}

export function screenToWorld(p: Vec2, cam: Camera2D, vp: Viewport): Vec2 {
  return {
    x: (p.x - vp.width / 2) / cam.zoom + cam.x,
    y: (p.y - vp.height / 2) / cam.zoom + cam.y,
  };
}

/** Fenetre du monde actuellement visible. */
export function visibleWorld(cam: Camera2D, vp: Viewport) {
  const tl = screenToWorld({ x: 0, y: 0 }, cam, vp);
  const br = screenToWorld({ x: vp.width, y: vp.height }, cam, vp);
  return { x0: tl.x, y0: tl.y, x1: br.x, y1: br.y };
}

// ------------------------------------------------------------------ helpers

/**
 * Emprises des etiquettes deja posees sur l'image courante. Un plan charge —
 * cotes de mobilier, largeurs d'allees, noms de zones — produit vite plus de
 * texte que la place disponible, surtout sur un ecran de telephone. Les
 * etiquettes secondaires sont donc supprimees quand elles recouvriraient une
 * etiquette deja placee, plutot que de se superposer et rendre tout illisible.
 */
let labelBoxes: Array<[number, number, number, number]> = [];

function resetLabels(): void {
  labelBoxes = [];
}

function label(
  ctx: CanvasRenderingContext2D,
  text: string,
  at: Vec2,
  pal: Palette,
  opts: {
    size?: number;
    bg?: string;
    color?: string;
    align?: CanvasTextAlign;
    /** Etiquette secondaire : escamotee si elle en recouvre une autre. */
    secondary?: boolean;
  } = {},
): boolean {
  const size = opts.size ?? 12;
  ctx.save();
  ctx.font = `${size}px "Segoe UI", system-ui, -apple-system, sans-serif`;
  ctx.textAlign = opts.align ?? 'center';
  ctx.textBaseline = 'middle';
  const w = ctx.measureText(text).width;
  const padX = 4;
  const padY = 3;
  const bx = opts.align === 'left' ? at.x - padX : at.x - w / 2 - padX;
  const by = at.y - size / 2 - padY;
  const bw = w + padX * 2;
  const bh = size + padY * 2;

  if (opts.secondary) {
    for (const [x0, y0, x1, y1] of labelBoxes) {
      if (bx < x1 && x0 < bx + bw && by < y1 && y0 < by + bh) {
        ctx.restore();
        return false;
      }
    }
  }
  labelBoxes.push([bx, by, bx + bw, by + bh]);

  ctx.fillStyle = opts.bg ?? (pal === SCREEN ? 'rgba(18,22,28,0.82)' : 'rgba(255,255,255,0.88)');
  ctx.fillRect(bx, by, bw, bh);
  ctx.fillStyle = opts.color ?? pal.text;
  ctx.fillText(text, at.x, at.y);
  ctx.restore();
  return true;
}

function polyPath(ctx: CanvasRenderingContext2D, pts: Vec2[], cam: Camera2D, vp: Viewport): void {
  ctx.beginPath();
  pts.forEach((p, i) => {
    const s = worldToScreen(p, cam, vp);
    if (i === 0) ctx.moveTo(s.x, s.y);
    else ctx.lineTo(s.x, s.y);
  });
  ctx.closePath();
}

function line(ctx: CanvasRenderingContext2D, a: Vec2, b: Vec2, cam: Camera2D, vp: Viewport): void {
  const sa = worldToScreen(a, cam, vp);
  const sb = worldToScreen(b, cam, vp);
  ctx.beginPath();
  ctx.moveTo(sa.x, sa.y);
  ctx.lineTo(sb.x, sb.y);
  ctx.stroke();
}

// -------------------------------------------------------------------- layers

function drawGrid(ctx: CanvasRenderingContext2D, o: RenderOptions, pal: Palette): void {
  const { camera: cam, viewport: vp, project } = o;
  if (!project.settings.showGrid) return;
  let step = project.settings.gridSize;
  // On evite une grille illisible quand on dezoome fortement.
  while (step * cam.zoom < 8) step *= 2;
  const w = visibleWorld(cam, vp);
  ctx.lineWidth = 1;

  const startX = Math.floor(w.x0 / step) * step;
  const startY = Math.floor(w.y0 / step) * step;

  for (let x = startX; x <= w.x1; x += step) {
    const isMeter = Math.abs(x / 1 - Math.round(x / 1)) < 1e-6;
    ctx.strokeStyle = isMeter ? pal.gridStrong : pal.grid;
    const s = worldToScreen({ x, y: 0 }, cam, vp);
    ctx.beginPath();
    ctx.moveTo(Math.round(s.x) + 0.5, 0);
    ctx.lineTo(Math.round(s.x) + 0.5, vp.height);
    ctx.stroke();
  }
  for (let y = startY; y <= w.y1; y += step) {
    const isMeter = Math.abs(y / 1 - Math.round(y / 1)) < 1e-6;
    ctx.strokeStyle = isMeter ? pal.gridStrong : pal.grid;
    const s = worldToScreen({ x: 0, y }, cam, vp);
    ctx.beginPath();
    ctx.moveTo(0, Math.round(s.y) + 0.5);
    ctx.lineTo(vp.width, Math.round(s.y) + 0.5);
    ctx.stroke();
  }

  // Origine du repere
  const o0 = worldToScreen({ x: 0, y: 0 }, cam, vp);
  ctx.strokeStyle = pal.gridStrong;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(o0.x - 8, o0.y);
  ctx.lineTo(o0.x + 8, o0.y);
  ctx.moveTo(o0.x, o0.y - 8);
  ctx.lineTo(o0.x, o0.y + 8);
  ctx.stroke();
}

function drawBackground(ctx: CanvasRenderingContext2D, o: RenderOptions): void {
  const bg = o.project.background;
  if (!bg || !bg.visible || !o.backgroundImage) return;
  const { camera: cam, viewport: vp } = o;
  const tl = worldToScreen({ x: bg.x, y: bg.y }, cam, vp);
  const w = bg.pxWidth * bg.scale * cam.zoom;
  const h = bg.pxHeight * bg.scale * cam.zoom;
  ctx.save();
  ctx.globalAlpha = bg.opacity;
  ctx.translate(tl.x, tl.y);
  ctx.rotate((bg.rotation * Math.PI) / 180);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(o.backgroundImage, 0, 0, w, h);
  ctx.restore();
}

/** Carrelage existant conserve : trame de carreaux sous le plan. */
function drawTiles(ctx: CanvasRenderingContext2D, o: RenderOptions, pal: Palette): void {
  const ex = o.project.existing;
  if (!ex.carrelage) return;
  const walls = o.project.floor.walls;
  if (!walls.length) return;
  const pts: Vec2[] = [];
  walls.forEach((w) => wallPolygon(w).forEach((p) => pts.push(p)));
  const b = polygonBounds(pts);
  const size = Math.max(0.05, ex.carrelageTileSize);
  const { camera: cam, viewport: vp } = o;

  ctx.save();
  const tl = worldToScreen({ x: b.x, y: b.y }, cam, vp);
  ctx.beginPath();
  ctx.rect(tl.x, tl.y, b.width * cam.zoom, b.height * cam.zoom);
  ctx.clip();
  ctx.fillStyle = ex.carrelageColor;
  ctx.globalAlpha = o.theme === 'print' ? 0.12 : 0.16;
  ctx.fillRect(tl.x, tl.y, b.width * cam.zoom, b.height * cam.zoom);
  ctx.globalAlpha = o.theme === 'print' ? 0.35 : 0.3;
  ctx.strokeStyle = pal.textMuted;
  ctx.lineWidth = 0.6;
  for (let x = b.x; x <= b.x + b.width + size; x += size) {
    const s = worldToScreen({ x, y: 0 }, cam, vp);
    ctx.beginPath();
    ctx.moveTo(s.x, tl.y);
    ctx.lineTo(s.x, tl.y + b.height * cam.zoom);
    ctx.stroke();
  }
  for (let y = b.y; y <= b.y + b.height + size; y += size) {
    const s = worldToScreen({ x: 0, y }, cam, vp);
    ctx.beginPath();
    ctx.moveTo(tl.x, s.y);
    ctx.lineTo(tl.x + b.width * cam.zoom, s.y);
    ctx.stroke();
  }
  ctx.restore();
}

function drawZone(ctx: CanvasRenderingContext2D, z: Zone, o: RenderOptions, pal: Palette): void {
  if (z.points.length < 3) return;
  const { camera: cam, viewport: vp } = o;
  const selected = o.selection.has(z.id);
  polyPath(ctx, z.points, cam, vp);
  ctx.save();
  ctx.globalAlpha = o.theme === 'print' ? Math.min(0.18, z.opacity) : z.opacity;
  ctx.fillStyle = z.color;
  ctx.fill();
  ctx.restore();
  ctx.lineWidth = selected ? 2.5 : 1.4;
  ctx.setLineDash(selected ? [] : [7, 5]);
  ctx.strokeStyle = selected ? pal.accent : z.color;
  ctx.stroke();
  ctx.setLineDash([]);

  // Un volume sans acces se marque en hachures : c'est la convention du plan
  // d'agencement pour dire « ici, on n'entre pas ». Les traits sont a 45°, pas
  // de 10 px a l'ecran, et ne suivent pas le zoom : des hachures qui s'ecartent
  // en zoomant cessent de se lire comme des hachures.
  if (z.category === 'inaccessible') {
    const b = polygonBounds(z.points);
    const p0 = worldToScreen({ x: b.x, y: b.y }, cam, vp);
    const p1 = worldToScreen({ x: b.x + b.width, y: b.y + b.height }, cam, vp);
    const x0 = Math.min(p0.x, p1.x);
    const y0 = Math.min(p0.y, p1.y);
    const x1 = Math.max(p0.x, p1.x);
    const y1 = Math.max(p0.y, p1.y);
    ctx.save();
    polyPath(ctx, z.points, cam, vp);
    ctx.clip();
    ctx.strokeStyle = o.theme === 'print' ? 'rgba(0,0,0,0.45)' : 'rgba(255,255,255,0.4)';
    ctx.lineWidth = 1;
    const step = 10;
    ctx.beginPath();
    for (let d = y0 - (x1 - x0); d < y1; d += step) {
      ctx.moveTo(x0, d);
      ctx.lineTo(x1, d + (x1 - x0));
    }
    ctx.stroke();
    ctx.restore();
  }
}

/**
 * Etiquettes des zones, posees en une passe separee.
 *
 * Elles etaient ecrites avec le contour de chaque zone, dans l'ordre du tableau,
 * et sans jamais s'escamoter : sur un plan qui compte dix-huit zones, « Vente
 * non amenagee », « Passage de service » et « Allee de tete » finissaient
 * empilees les unes sur les autres. On les pose donc de la plus grande zone a la
 * plus petite, toutes escamotables : la grande zone garde son nom, la petite
 * cede la place plutot que de se superposer. Et une zone trop etroite a l'ecran
 * pour contenir son nom n'est pas etiquetee du tout.
 */
function drawZoneLabels(ctx: CanvasRenderingContext2D, o: RenderOptions, pal: Palette): void {
  const { camera: cam, viewport: vp } = o;
  const zones = o.project.floor.zones
    .filter((z) => z.points.length >= 3)
    .map((z) => ({ z, area: polygonArea(z.points) }))
    .sort((a, b) => b.area - a.area);

  ctx.save();
  for (const { z, area } of zones) {
    const b = polygonBounds(z.points);
    const wPx = b.width * cam.zoom;
    const hPx = b.height * cam.zoom;
    ctx.font = '13px "Segoe UI", system-ui, -apple-system, sans-serif';
    if (wPx < ctx.measureText(z.name).width + 10 || hPx < 26) continue;
    const c = worldToScreen(polygonCentroid(z.points), cam, vp);
    if (c.x < -50 || c.y < -50 || c.x > vp.width + 50 || c.y > vp.height + 50) continue;
    const placed = label(ctx, z.name, { x: c.x, y: c.y - 8 }, pal, {
      size: 13,
      color: pal.text,
      secondary: true,
    });
    if (placed && hPx > 44) {
      label(ctx, fmtM2(area), { x: c.x, y: c.y + 10 }, pal, {
        size: 11,
        color: pal.textMuted,
        secondary: true,
      });
    }
  }
  ctx.restore();
}

/**
 * Dessine un mur avec ses ouvertures reellement percees : le corps du mur est
 * peint par troncons pleins entre les baies, puis chaque baie recoit sa
 * symbolique (arc de porte, double trait de fenetre).
 */
function drawWall(ctx: CanvasRenderingContext2D, w: Wall, o: RenderOptions, pal: Palette): void {
  const { camera: cam, viewport: vp } = o;
  const selected = o.selection.has(w.id);
  const hovered = o.hover === w.id;
  const openings = o.project.floor.openings.filter((op) => op.wallId === w.id);

  const L = wallLength(w);
  const d = wallDir(w);
  const n = perp(d);
  const half = w.thickness / 2;

  // Le mur est peint par troncons pleins, entre les baies : le percement est
  // reellement ajoure, ce qui laisse voir le plan importe au travers.
  const holes = openings
    .map((op) => [Math.max(0, op.offset - op.width / 2), Math.min(L, op.offset + op.width / 2)] as const)
    .filter(([s, e]) => e > s)
    .sort((x, y) => x[0] - y[0]);
  const solids: Array<[number, number]> = [];
  let cursor = 0;
  for (const [s, e] of holes) {
    if (s > cursor) solids.push([cursor, s]);
    cursor = Math.max(cursor, e);
  }
  if (cursor < L) solids.push([cursor, L]);

  ctx.fillStyle = w.existing ? pal.wallExisting : w.type === 'partition' ? pal.partition : pal.wall;
  ctx.lineWidth = selected ? 2.5 : hovered ? 2 : 1.2;
  ctx.strokeStyle = selected ? pal.accent : pal.wallStroke;
  for (const [s, e] of solids) {
    const p1 = add(w.a, mul(d, s));
    const p2 = add(w.a, mul(d, e));
    polyPath(ctx, [add(p1, mul(n, half)), add(p2, mul(n, half)), sub(p2, mul(n, half)), sub(p1, mul(n, half))], cam, vp);
    ctx.globalAlpha = w.type === 'partition' ? 0.85 : 1;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.stroke();
  }

  for (const op of openings) {
    const c = pointOnWall(w, op.offset);
    const hw = op.width / 2;
    const p1 = add(c, mul(d, -hw));
    const p2 = add(c, mul(d, hw));

    if (op.type === 'door') {
      // Vantail + arc de debattement
      const hinge = op.flip ? p2 : p1;
      const dir = op.flip ? mul(d, -1) : d;
      const swing = add(hinge, mul(perp(dir), op.width));
      ctx.strokeStyle = o.selection.has(op.id) ? pal.accent : pal.wallStroke;
      ctx.lineWidth = o.selection.has(op.id) ? 2.2 : 1.4;
      line(ctx, hinge, swing, cam, vp);
      const sh = worldToScreen(hinge, cam, vp);
      const r = op.width * cam.zoom;
      const a0 = Math.atan2(dir.y, dir.x);
      ctx.beginPath();
      ctx.setLineDash([4, 3]);
      ctx.arc(sh.x, sh.y, r, a0, a0 + Math.PI / 2, false);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (op.type === 'sliding') {
      // Porte vitree automatique : rail continu, puis les deux vantaux
      // representes ouverts, effaces de part et d'autre de la baie.
      const sel = o.selection.has(op.id);
      ctx.strokeStyle = sel ? pal.accent : pal.dim;
      ctx.lineWidth = sel ? 2.2 : 1.2;
      ctx.setLineDash([5, 3]);
      line(ctx, add(p1, mul(n, half)), add(p2, mul(n, half)), cam, vp);
      ctx.setLineDash([]);
      // Chaque vantail fait la moitie de la baie et coulisse vers son cote.
      ctx.strokeStyle = sel ? pal.accent : pal.wallStroke;
      ctx.lineWidth = sel ? 3.2 : 2.6;
      const leaf = op.width / 2;
      const off = mul(n, half * 0.35);
      line(ctx, add(p1, off), add(add(p1, mul(d, leaf * 0.9)), off), cam, vp);
      line(ctx, sub(p2, mul(d, leaf * 0.9)), p2, cam, vp);
      // Le trait du second vantail est ramene sur l'autre face du mur.
      ctx.lineWidth = sel ? 3.2 : 2.6;
      line(ctx, sub(add(p2, mul(d, 0)), off), sub(sub(p2, mul(d, leaf * 0.9)), off), cam, vp);
    } else {
      // Fenetre / vitrine : double trait dans l'epaisseur
      ctx.strokeStyle = o.selection.has(op.id) ? pal.accent : pal.dim;
      ctx.lineWidth = o.selection.has(op.id) ? 2.2 : 1.5;
      line(ctx, add(p1, mul(n, half * 0.45)), add(p2, mul(n, half * 0.45)), cam, vp);
      line(ctx, sub(p1, mul(n, half * 0.45)), sub(p2, mul(n, half * 0.45)), cam, vp);
    }

    if (op.existing) {
      const sc = worldToScreen(c, cam, vp);
      label(ctx, 'existant', { x: sc.x, y: sc.y - 14 }, pal, {
        size: 9,
        color: pal.ok,
        secondary: true,
      });
    }
  }
}

function drawColumn(ctx: CanvasRenderingContext2D, c: Column, o: RenderOptions, pal: Palette): void {
  const { camera: cam, viewport: vp } = o;
  const selected = o.selection.has(c.id);
  ctx.fillStyle = c.existing ? pal.wallExisting : pal.column;
  ctx.strokeStyle = selected ? pal.accent : pal.wallStroke;
  ctx.lineWidth = selected ? 2.5 : 1.2;
  if (c.shape === 'round') {
    const s = worldToScreen({ x: c.x, y: c.y }, cam, vp);
    ctx.beginPath();
    ctx.arc(s.x, s.y, (c.width / 2) * cam.zoom, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else {
    polyPath(ctx, itemCorners({ x: c.x, y: c.y, width: c.width, depth: c.depth, rotation: c.rotation }), cam, vp);
    ctx.fill();
    ctx.stroke();
  }
}

/**
 * NOMENCLATURE
 *
 * Un plan d'agencement charge — ici 66 meubles — ne peut pas porter le nom de
 * chaque modele : « Gondole centrale double face h.2200 » fait quatre fois la
 * largeur du meuble qu'il designe, et les etiquettes finissent par se recouvrir
 * jusqu'a cacher le plan. La pratique du metier est le repere : un numero sur
 * le meuble, et une legende cotee qui le developpe. Les meubles identiques
 * partagent un numero, si bien que 66 meubles tiennent en une quinzaine de
 * lignes.
 *
 * La legende est dessinee SUR le plan, pas dans l'interface : elle suit ainsi
 * le plan a l'ecran, a l'impression et dans le PDF exporte, sans etre a
 * reconstruire trois fois.
 */
export interface NomenclatureEntry {
  n: number;
  name: string;
  w: number;
  d: number;
  h: number;
  count: number;
  color: string;
}

const CATEGORY_ORDER = [
  'rayonnage',
  'froid',
  'caisse',
  'promo',
  'presentoir',
  'reserve',
  'divers',
] as const;

export function buildNomenclature(items: Item[]): {
  entries: NomenclatureEntry[];
  numberOf: Map<string, number>;
} {
  const byName = new Map<string, NomenclatureEntry & { category: string }>();
  for (const it of items) {
    const e = byName.get(it.name);
    if (e) {
      e.count += 1;
      continue;
    }
    byName.set(it.name, {
      n: 0,
      name: it.name,
      w: it.width,
      d: it.depth,
      h: it.height,
      count: 1,
      color: it.color,
      category: it.category,
    });
  }
  const rank = (c: string) => {
    const i = (CATEGORY_ORDER as readonly string[]).indexOf(c);
    return i === -1 ? CATEGORY_ORDER.length : i;
  };
  const entries = [...byName.values()].sort(
    (a, b) => rank(a.category) - rank(b.category) || a.name.localeCompare(b.name, 'fr'),
  );
  const numberOf = new Map<string, number>();
  entries.forEach((e, i) => {
    e.n = i + 1;
    numberOf.set(e.name, e.n);
  });
  return { entries, numberOf };
}

/** Pastille numerotee posee sur un meuble. */
function badge(
  ctx: CanvasRenderingContext2D,
  n: number,
  at: Vec2,
  o: RenderOptions,
  pal: Palette,
): void {
  const r = 9;
  ctx.save();
  ctx.beginPath();
  ctx.arc(at.x, at.y, r, 0, Math.PI * 2);
  ctx.fillStyle = o.theme === 'print' ? '#ffffff' : 'rgba(12,16,22,0.9)';
  ctx.fill();
  ctx.lineWidth = 1.3;
  ctx.strokeStyle = o.theme === 'print' ? '#111' : 'rgba(255,255,255,0.8)';
  ctx.stroke();
  ctx.fillStyle = pal.text;
  ctx.font = 'bold 11px "Segoe UI", system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(n), at.x, at.y + 0.5);
  ctx.restore();
  labelBoxes.push([at.x - r, at.y - r, at.x + r, at.y + r]);
}

/** Symbolique 2D d'un objet du mobilier. */
function drawItem(ctx: CanvasRenderingContext2D, it: Item, o: RenderOptions, pal: Palette): void {
  const { camera: cam, viewport: vp } = o;
  const selected = o.selection.has(it.id);
  const hovered = o.hover === it.id;
  const corners = itemCorners(it);

  polyPath(ctx, corners, cam, vp);
  ctx.fillStyle = it.color;
  ctx.globalAlpha = o.theme === 'print' ? 0.45 : 0.85;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.lineWidth = selected ? 2.5 : hovered ? 2 : 1.2;
  ctx.strokeStyle = selected ? pal.accent : o.theme === 'print' ? '#333' : 'rgba(255,255,255,0.65)';
  ctx.stroke();

  // Trait sur la face avant (cote client) : oriente la lecture du plan.
  const front: [Vec2, Vec2] = [corners[3], corners[2]];
  ctx.strokeStyle = o.theme === 'print' ? '#000' : '#ffffff';
  ctx.lineWidth = 2;
  line(ctx, front[0], front[1], cam, vp);

  // Nervures d'etageres pour le rayonnage et le froid
  if ((it.category === 'rayonnage' || it.category === 'froid') && it.width * cam.zoom > 30) {
    const n = Math.max(2, Math.round(it.width / 0.45));
    ctx.strokeStyle = o.theme === 'print' ? 'rgba(0,0,0,0.35)' : 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 1;
    for (let i = 1; i < n; i++) {
      const t = i / n;
      const a = add(corners[0], mul(sub(corners[1], corners[0]), t));
      const b = add(corners[3], mul(sub(corners[2], corners[3]), t));
      line(ctx, a, b, cam, vp);
    }
  }

  const c = worldToScreen({ x: it.x, y: it.y }, cam, vp);
  const mode = o.project.settings.itemLabels ?? 'reperes';
  if (mode === 'noms') {
    if (it.width * cam.zoom > 46 && it.depth * cam.zoom > 18) {
      label(ctx, it.name, c, pal, { size: 10, color: pal.text, secondary: true });
    }
  } else if (mode === 'reperes') {
    // Une pastille tient dans bien moins de place qu'un nom : le seuil est
    // celui du cercle lui-meme, pas celui d'une ligne de texte.
    const n = o.nomenclature?.get(it.name);
    if (n !== undefined && it.width * cam.zoom > 22 && it.depth * cam.zoom > 14) {
      badge(ctx, n, c, o, pal);
    }
  }
}

/** Ligne de cote avec fleches et texte. */
function drawDimensionLine(
  ctx: CanvasRenderingContext2D,
  a: Vec2,
  b: Vec2,
  offset: number,
  o: RenderOptions,
  pal: Palette,
  color = pal.dim,
  text?: string,
  secondary = false,
): void {
  const { camera: cam, viewport: vp } = o;
  const d = norm(sub(b, a));
  if (!Number.isFinite(d.x) || (d.x === 0 && d.y === 0)) return;
  const n = perp(d);
  const oa = add(a, mul(n, offset));
  const ob = add(b, mul(n, offset));
  const sa = worldToScreen(oa, cam, vp);
  const sb = worldToScreen(ob, cam, vp);

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.1;
  // Lignes d'attache
  ctx.setLineDash([3, 3]);
  line(ctx, a, oa, cam, vp);
  line(ctx, b, ob, cam, vp);
  ctx.setLineDash([]);
  // Ligne de cote
  ctx.beginPath();
  ctx.moveTo(sa.x, sa.y);
  ctx.lineTo(sb.x, sb.y);
  ctx.stroke();

  // Fleches
  const ang = Math.atan2(sb.y - sa.y, sb.x - sa.x);
  const arrow = 6;
  for (const [pt, dir] of [
    [sa, ang],
    [sb, ang + Math.PI],
  ] as const) {
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    ctx.lineTo(pt.x + Math.cos(dir - 0.35) * arrow, pt.y + Math.sin(dir - 0.35) * arrow);
    ctx.lineTo(pt.x + Math.cos(dir + 0.35) * arrow, pt.y + Math.sin(dir + 0.35) * arrow);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }
  ctx.restore();

  const mid = { x: (sa.x + sb.x) / 2, y: (sa.y + sb.y) / 2 };
  label(ctx, text ?? fmtM(Math.hypot(b.x - a.x, b.y - a.y)), mid, pal, {
    size: 11,
    color,
    secondary,
  });
}

/**
 * Cotations automatiques de tout le plan : longueur de chaque mur, largeur et
 * position de chaque baie, section de chaque poteau, encombrement de chaque
 * meuble. Chaque famille n'apparait qu'a partir du zoom ou elle reste lisible,
 * sinon le plan d'ensemble serait illisible.
 */
function drawAutoDimensions(ctx: CanvasRenderingContext2D, o: RenderOptions, pal: Palette): void {
  if (!o.project.settings.showDimensions) return;
  const { floor } = o.project;
  const walls = floor.walls;
  if (!walls.length) return;
  const zoom = o.camera.zoom;

  // Le centre du plan sert a determiner de quel cote deporter la cote.
  const pts: Vec2[] = [];
  walls.forEach((w) => pts.push(w.a, w.b));
  const b = polygonBounds(pts);
  const center: Vec2 = { x: b.x + b.width / 2, y: b.y + b.height / 2 };

  // --- murs
  const outwardOf = (mid: Vec2, n: Vec2) =>
    (mid.x - center.x) * n.x + (mid.y - center.y) * n.y >= 0 ? 1 : -1;

  for (const w of walls) {
    const L = wallLength(w);
    if (L < 0.2 || L * zoom < 34) continue;
    const mid: Vec2 = { x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2 };
    const n = perp(wallDir(w));
    const off = outwardOf(mid, n) * (w.thickness / 2 + 0.45);
    drawDimensionLine(ctx, w.a, w.b, off, o, pal, pal.dim);
  }

  // --- baies : largeur cotee au droit du percement
  for (const op of floor.openings) {
    if (op.width * zoom < 30) continue;
    const w = walls.find((x) => x.id === op.wallId);
    if (!w) continue;
    const d = wallDir(w);
    const c = pointOnWall(w, op.offset);
    const p1 = add(c, mul(d, -op.width / 2));
    const p2 = add(c, mul(d, op.width / 2));
    const n = perp(d);
    const off = -outwardOf(c, n) * (w.thickness / 2 + 0.18);
    drawDimensionLine(ctx, p1, p2, off, o, pal, pal.accent, undefined, true);
  }

  // --- poteaux : section, ecrite au plus pres
  for (const c of floor.columns) {
    if (Math.max(c.width, c.depth) * zoom < 16) continue;
    const s = worldToScreen({ x: c.x, y: c.y }, o.camera, o.viewport);
    const txt =
      c.shape === 'round'
        ? `Ø ${fmtM(c.width)}`
        : `${fmtM(c.width)} × ${fmtM(c.depth)}`;
    label(ctx, txt, { x: s.x, y: s.y + (c.depth / 2) * zoom + 9 }, pal, {
      size: 9,
      color: pal.ok,
      secondary: true,
    });
  }

  // --- mobilier : largeur et profondeur, sur deux cotes adjacents
  for (const it of floor.items) {
    const k = itemCorners(it);
    if (k.length < 4) continue;
    if (it.width * zoom >= 44) {
      drawDimensionLine(ctx, k[0], k[1], -0.16, o, pal, pal.dimItem, undefined, true);
    }
    if (it.depth * zoom >= 44) {
      drawDimensionLine(ctx, k[1], k[2], -0.16, o, pal, pal.dimItem, undefined, true);
    }
  }
}

function drawCirculation(ctx: CanvasRenderingContext2D, o: RenderOptions, pal: Palette): void {
  const rep = o.circulation;
  if (!rep || !o.project.settings.showCirculation) return;
  // Une allee bordee de plusieurs modules produit autant de mesures identiques :
  // six « 1,52 m » le long de la meme allee n'apprennent rien de plus qu'un
  // seul, et noient le plan. On ne cote donc qu'une fois la meme valeur dans un
  // meme secteur — le trait de mesure, lui, reste trace partout.
  const posted: Array<{ x: number; y: number; w: number }> = [];
  const alreadyPosted = (x: number, y: number, w: number): boolean =>
    posted.some((q) => Math.abs(q.w - w) < 0.015 && Math.hypot(q.x - x, q.y - y) < 110);
  for (const g of rep.gaps) {
    const color = g.narrow ? pal.danger : pal.ok;
    const { camera: cam, viewport: vp } = o;
    const sa = worldToScreen(g.from, cam, vp);
    const sb = worldToScreen(g.to, cam, vp);
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = g.narrow ? 2.4 : 1.4;
    ctx.setLineDash(g.narrow ? [] : [5, 4]);
    ctx.beginPath();
    ctx.moveTo(sa.x, sa.y);
    ctx.lineTo(sb.x, sb.y);
    ctx.stroke();
    ctx.setLineDash([]);
    // Traits d'about
    const d = norm(sub(g.to, g.from));
    const n = perp(d);
    for (const p of [g.from, g.to]) {
      const s1 = worldToScreen(add(p, mul(n, 0.12)), cam, vp);
      const s2 = worldToScreen(sub(p, mul(n, 0.12)), cam, vp);
      ctx.beginPath();
      ctx.moveTo(s1.x, s1.y);
      ctx.lineTo(s2.x, s2.y);
      ctx.stroke();
    }
    ctx.restore();
    const mid = { x: (sa.x + sb.x) / 2, y: (sa.y + sb.y) / 2 };
    if (!g.narrow && alreadyPosted(mid.x, mid.y, g.width)) continue;
    // Un passage trop étroit est un avertissement : son étiquette passe avant
    // toutes les autres et ne s'escamote jamais.
    if (label(ctx, fmtM(g.width), mid, pal, { size: 11, color, secondary: !g.narrow })) {
      posted.push({ x: mid.x, y: mid.y, w: g.width });
    }
  }
}

function drawDraft(ctx: CanvasRenderingContext2D, o: RenderOptions, pal: Palette): void {
  const d = o.draft;
  if (!d || !d.cursor) return;
  const { camera: cam, viewport: vp } = o;
  ctx.save();
  ctx.strokeStyle = pal.accent;
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 4]);

  if ((d.tool === 'wall' || d.tool === 'partition') && d.points.length) {
    const a = d.points[d.points.length - 1];
    line(ctx, a, d.cursor, cam, vp);
    const mid = worldToScreen({ x: (a.x + d.cursor.x) / 2, y: (a.y + d.cursor.y) / 2 }, cam, vp);
    const L = Math.hypot(d.cursor.x - a.x, d.cursor.y - a.y);
    const ang = (Math.atan2(d.cursor.y - a.y, d.cursor.x - a.x) * 180) / Math.PI;
    label(ctx, `${fmtM(L)}  ·  ${ang.toFixed(0)}°`, { x: mid.x, y: mid.y - 14 }, pal, {
      size: 12,
      color: pal.accent,
    });
    // Segments deja poses de la polyligne
    ctx.setLineDash([]);
    for (let i = 0; i < d.points.length - 1; i++) line(ctx, d.points[i], d.points[i + 1], cam, vp);
  }

  if (d.tool === 'zone' && d.points.length) {
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    const pts = [...d.points, d.cursor];
    pts.forEach((p, i) => {
      const s = worldToScreen(p, cam, vp);
      if (i === 0) ctx.moveTo(s.x, s.y);
      else ctx.lineTo(s.x, s.y);
    });
    ctx.stroke();
    if (pts.length > 2) {
      ctx.globalAlpha = 0.15;
      ctx.fillStyle = pal.accent;
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  if ((d.tool === 'dimension' || d.tool === 'calibrate' || d.tool === 'measure') && d.points.length) {
    const a = d.points[0];
    ctx.setLineDash([]);
    line(ctx, a, d.cursor, cam, vp);
    const mid = worldToScreen({ x: (a.x + d.cursor.x) / 2, y: (a.y + d.cursor.y) / 2 }, cam, vp);
    const L = Math.hypot(d.cursor.x - a.x, d.cursor.y - a.y);
    const txt =
      d.tool === 'calibrate' ? `${L.toFixed(3)} m mesurés` : fmtM(L);
    label(ctx, txt, { x: mid.x, y: mid.y - 14 }, pal, { size: 12, color: pal.accent });
  }

  // Reticule
  const sc = worldToScreen(d.cursor, cam, vp);
  ctx.setLineDash([]);
  ctx.strokeStyle = pal.accent;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(sc.x, sc.y, 4, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawSelectionHandles(ctx: CanvasRenderingContext2D, o: RenderOptions, pal: Palette): void {
  if (!o.showHandles || !o.selection.size) return;
  const { camera: cam, viewport: vp, project } = o;
  const drawHandle = (p: Vec2, kind: 'square' | 'circle' = 'square') => {
    const s = worldToScreen(p, cam, vp);
    ctx.fillStyle = pal.bg;
    ctx.strokeStyle = pal.accent;
    ctx.lineWidth = 2;
    ctx.beginPath();
    if (kind === 'circle') ctx.arc(s.x, s.y, 5, 0, Math.PI * 2);
    else ctx.rect(s.x - 4.5, s.y - 4.5, 9, 9);
    ctx.fill();
    ctx.stroke();
  };

  for (const id of o.selection) {
    const w = project.floor.walls.find((x) => x.id === id);
    if (w) {
      drawHandle(w.a, 'circle');
      drawHandle(w.b, 'circle');
      continue;
    }
    const it = project.floor.items.find((x) => x.id === id);
    if (it) {
      itemCorners(it).forEach((c) => drawHandle(c));
      // Poignee de rotation, au-dessus de la face arriere
      const corners = itemCorners(it);
      const midTop = { x: (corners[0].x + corners[1].x) / 2, y: (corners[0].y + corners[1].y) / 2 };
      const dir = norm(sub(midTop, { x: it.x, y: it.y }));
      const handle = add(midTop, mul(dir, 0.45));
      ctx.strokeStyle = pal.accent;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      line(ctx, midTop, handle, cam, vp);
      ctx.setLineDash([]);
      drawHandle(handle, 'circle');
      continue;
    }
    const z = project.floor.zones.find((x) => x.id === id);
    if (z) {
      z.points.forEach((p) => drawHandle(p));
      continue;
    }
    const c = project.floor.columns.find((x) => x.id === id);
    if (c) {
      itemCorners({ x: c.x, y: c.y, width: c.width, depth: c.depth, rotation: c.rotation }).forEach((p) =>
        drawHandle(p),
      );
      continue;
    }
    const dm = project.floor.dimensions.find((x) => x.id === id);
    if (dm) {
      drawHandle(dm.a, 'circle');
      drawHandle(dm.b, 'circle');
    }
  }
}

function drawMarquee(ctx: CanvasRenderingContext2D, o: RenderOptions, pal: Palette): void {
  if (!o.marquee) return;
  const a = worldToScreen(o.marquee.a, o.camera, o.viewport);
  const b = worldToScreen(o.marquee.b, o.camera, o.viewport);
  ctx.save();
  ctx.fillStyle = 'rgba(76,139,245,0.14)';
  ctx.strokeStyle = pal.accent;
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 3]);
  ctx.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
  ctx.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
  ctx.restore();
}

/** Barre d'echelle graphique, en bas a gauche. */
function drawScaleBar(ctx: CanvasRenderingContext2D, o: RenderOptions, pal: Palette): void {
  const { camera: cam, viewport: vp } = o;
  const targetPx = 130;
  const candidates = [0.5, 1, 2, 5, 10, 20, 50, 100];
  let meters = candidates[candidates.length - 1];
  for (const c of candidates) {
    if (c * cam.zoom >= targetPx * 0.6) {
      meters = c;
      break;
    }
  }
  const px = meters * cam.zoom;
  const x = 18;
  const y = vp.height - 26;
  ctx.save();
  ctx.strokeStyle = pal.text;
  ctx.fillStyle = pal.text;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x, y - 5);
  ctx.lineTo(x, y + 5);
  ctx.moveTo(x, y);
  ctx.lineTo(x + px, y);
  ctx.moveTo(x + px, y - 5);
  ctx.lineTo(x + px, y + 5);
  ctx.stroke();
  ctx.font = '11px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillText(`${meters} m`, x + px + 8, y + 5);
  ctx.restore();
}

/**
 * Legende de la nomenclature, posee en bas a gauche au-dessus de l'echelle.
 *
 * Elle est calculee d'abord et peinte en dernier. Calculee d'abord parce que son
 * emprise doit entrer dans le registre des etiquettes, sans quoi les cotes
 * viennent s'ecrire dessous ; peinte en dernier parce qu'elle est opaque et
 * qu'autrement le plan lui passerait par-dessus.
 *
 * Sur un ecran etroit, elle se resserre : police plus petite, interligne plus
 * serre, et la colonne des cotes disparait — le plan est deja cote, et une
 * legende n'a pas a manger la moitie de l'ecran d'un telephone.
 */
interface LegendLayout {
  x: number;
  y: number;
  boxW: number;
  boxH: number;
  rows: Array<{ e: NomenclatureEntry; name: string; dim: string }>;
  nameW: number;
  size: number;
  lineH: number;
  padding: number;
  swatch: number;
  numW: number;
  headerH: number;
  perCol: number;
  colW: number;
  total: number;
  withDim: boolean;
}

function layoutLegend(
  ctx: CanvasRenderingContext2D,
  o: RenderOptions,
  entries: NomenclatureEntry[],
): LegendLayout | null {
  if (!entries.length) return null;
  const { viewport: vp } = o;
  const narrow = vp.width < 560;
  const withDim = !narrow;
  const size = narrow ? 9 : 10.5;
  const lineH = narrow ? 11.5 : 14.5;
  const padding = narrow ? 7 : 9;
  const swatch = narrow ? 7 : 9;
  const numW = narrow ? 16 : 19;
  const maxNameW = narrow ? 135 : 250;
  const font = `${size}px "Segoe UI", system-ui, -apple-system, sans-serif`;

  ctx.save();
  ctx.font = font;
  const cut = (t: string): string => {
    if (ctx.measureText(t).width <= maxNameW) return t;
    let r = t;
    while (r.length > 4 && ctx.measureText(r + '\u2026').width > maxNameW) r = r.slice(0, -1);
    return r + '\u2026';
  };
  // Dans une nomenclature les trois cotes se lisent en colonne : elles sont donc
  // toutes en metres, meme sous le metre, pour que les chiffres s'alignent.
  // `fmtM` bascule en centimetres et casserait la lecture.
  const m = (v: number) => v.toFixed(2).replace('.', ',');
  const rows = entries.map((e) => ({
    e,
    name: cut(e.count > 1 ? `${e.count} \u00d7 ${e.name}` : e.name),
    dim: `${m(e.w)} \u00d7 ${m(e.d)} \u00d7 ${m(e.h)} m`,
  }));
  const nameW = Math.max(...rows.map((r) => ctx.measureText(r.name).width));
  const dimW = withDim ? Math.max(...rows.map((r) => ctx.measureText(r.dim).width)) : 0;
  ctx.restore();

  const colW = numW + swatch + 6 + nameW + (withDim ? 12 + dimW : 0);
  const headerH = size + 10;
  const bottom = vp.height - 44;
  const avail = Math.max(60, bottom - 56) - headerH - padding * 2;
  let cols = 1;
  if (rows.length * lineH > avail && !narrow && colW * 2 + 14 < vp.width * 0.8) cols = 2;
  const perCol = Math.ceil(rows.length / cols);
  const boxW = colW * cols + (cols - 1) * 14 + padding * 2;
  const boxH = headerH + perCol * lineH + padding * 2;
  return {
    x: 18,
    y: bottom - boxH,
    boxW,
    boxH,
    rows,
    nameW,
    size,
    lineH,
    padding,
    swatch,
    numW,
    headerH,
    perCol,
    colW,
    total: entries.reduce((n, e) => n + e.count, 0),
    withDim,
  };
}

function paintLegend(
  ctx: CanvasRenderingContext2D,
  o: RenderOptions,
  pal: Palette,
  L: LegendLayout,
): void {
  const font = `${L.size}px "Segoe UI", system-ui, -apple-system, sans-serif`;
  ctx.save();
  ctx.fillStyle = o.theme === 'print' ? 'rgba(255,255,255,0.96)' : 'rgba(10,13,18,0.94)';
  ctx.strokeStyle = o.theme === 'print' ? '#333' : 'rgba(255,255,255,0.3)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.rect(L.x, L.y, L.boxW, L.boxH);
  ctx.fill();
  ctx.stroke();

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = pal.text;
  ctx.font = `bold ${L.size + 0.5}px "Segoe UI", system-ui, -apple-system, sans-serif`;
  ctx.fillText(
    `Nomenclature \u2014 ${L.total} meubles`,
    L.x + L.padding,
    L.y + L.padding + L.size / 2 + 1,
  );

  L.rows.forEach((r, i) => {
    const col = Math.floor(i / L.perCol);
    const row = i % L.perCol;
    const cx = L.x + L.padding + col * (L.colW + 14);
    const cy = L.y + L.padding + L.headerH + row * L.lineH + L.lineH / 2;
    ctx.font = `bold ${L.size}px "Segoe UI", system-ui, -apple-system, sans-serif`;
    ctx.fillStyle = pal.text;
    ctx.fillText(String(r.e.n), cx, cy);
    ctx.fillStyle = r.e.color;
    ctx.fillRect(cx + L.numW, cy - L.swatch / 2, L.swatch, L.swatch);
    ctx.strokeStyle = o.theme === 'print' ? '#555' : 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 0.8;
    ctx.strokeRect(cx + L.numW, cy - L.swatch / 2, L.swatch, L.swatch);
    ctx.font = font;
    ctx.fillStyle = pal.text;
    ctx.fillText(r.name, cx + L.numW + L.swatch + 6, cy);
    if (L.withDim) {
      ctx.fillStyle = pal.textMuted;
      ctx.fillText(r.dim, cx + L.numW + L.swatch + 6 + L.nameW + 12, cy);
    }
  });
  ctx.restore();
}

// ------------------------------------------------------------------ entree

export function renderPlan(ctx: CanvasRenderingContext2D, options: RenderOptions): void {
  const pal = options.theme === 'print' ? PRINT : SCREEN;
  const { viewport: vp, project } = options;
  const mode = project.settings.itemLabels ?? 'reperes';
  const { entries, numberOf } = buildNomenclature(project.floor.items);
  const o: RenderOptions = { ...options, nomenclature: numberOf };

  ctx.save();
  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, vp.width, vp.height);
  resetLabels();

  // La legende est MESUREE avant le plan, pour que son emprise entre dans le
  // registre des etiquettes, et PEINTE apres, parce qu'elle est opaque.
  const legend = mode === 'reperes' ? layoutLegend(ctx, o, entries) : null;
  if (legend) labelBoxes.push([legend.x, legend.y, legend.x + legend.boxW, legend.y + legend.boxH]);

  drawGrid(ctx, o, pal);
  drawBackground(ctx, o);
  drawTiles(ctx, o, pal);

  project.floor.zones.forEach((z) => drawZone(ctx, z, o, pal));
  project.floor.walls.forEach((w) => drawWall(ctx, w, o, pal));
  project.floor.columns.forEach((c) => drawColumn(ctx, c, o, pal));
  project.floor.items.forEach((i) => drawItem(ctx, i, o, pal));
  drawZoneLabels(ctx, o, pal);

  drawAutoDimensions(ctx, o, pal);
  project.floor.dimensions.forEach((d) =>
    drawDimensionLine(ctx, d.a, d.b, d.offset, o, pal, o.selection.has(d.id) ? pal.accent : pal.dim, d.label),
  );

  drawCirculation(ctx, o, pal);
  drawDraft(ctx, o, pal);
  drawMarquee(ctx, o, pal);
  drawSelectionHandles(ctx, o, pal);
  drawScaleBar(ctx, o, pal);
  if (legend) paintLegend(ctx, o, pal, legend);

  ctx.restore();
}

export { SCREEN as SCREEN_PALETTE, PRINT as PRINT_PALETTE };
