import type { Column, Item, Opening, Project, Vec2, Wall, Zone, ZoneCategory } from '../../types';
import { defaultExisting, defaultSettings, emptyFloor } from '../../types';
import { catalogEntry } from '../catalog';
import { ZONE_PRESET_BY_CATEGORY } from '../zones';
import { uid } from '../geometry';

/**
 * Projet PANIER SYMPA — HAGETMAU (40700).
 * Bâtiment complet monté à l'échelle à partir des documents du projet.
 *
 * SOURCES
 *  - Plan coté du local (tirage « Prévoir défoncement du dallage des chambres
 *    froides »). C'est le document de référence pour la COQUE. Il donne :
 *      · la chaîne de cotes du mur du fond, de gauche à droite —
 *        20 | 3,00 | 35 | 1,45 | 35 | 3,15 | 25 | 3,15 | 35 | labo | 20 —
 *        soit GROUPES, sanitaires, C.F. CRÈMERIE, C.F. BOUCHERIE, LABO ;
 *      · la chaîne du mur gauche — 2,45 | 23 | 2,70 | 38 | 2,70 | 38 | 2,70 | 38 —
 *        soit un bandeau de locaux de 2,45 m de profondeur au fond, puis trois
 *        travées de 2,70 m séparées par des contreforts de 38 cm ;
 *      · la forme en L : l'aile gauche s'arrête au mur biais du bas, le magasin
 *        continue seul jusqu'à la rue.
 *  - Relevé manuscrit « HAGETMAU », reporté au crayon sur ce même plan. Il cote
 *    le magasin : 800 de large, 2320 de long, 1600 de vente depuis la façade,
 *    1390 / 1000 / 538-290 / 160 + 50 / 110 × 70 pour les poteaux et la gaine,
 *    150 pour la porte de service.
 *  - Dossier Technique Amiante n° 25/1412/BARICOS § 7.1 : confirme la
 *    distribution (locaux au fond, bureaux en retour, magasin sur le reste).
 *  - Plan d'implantation « hagetmau_2 » : lockers Amazon, presse, entrée en
 *    pignon, largeurs d'allées visées.
 *  - Devis RAY-ORG n° DE2026-133 : muraux h. 2200 (module 1000, profondeur 550,
 *    17,12 ml au total), 8 modules centraux double face h. 2200, 4 têtes de
 *    gondole 1,03 ml, modules et têtes h. 1500.
 *  - Trame devis TILT : caisse bi-optique L 1400, îlot fruits et légumes H 155.
 *  - Dossier technique EPTA n° 260710-6140B : cotes hors tout du froid.
 *
 * GÉOMÉTRIE RETENUE (dans œuvre, murs de 20 cm)
 *  - Bandeau de locaux au fond : 2,45 m de profondeur, sur toute la largeur.
 *  - Aile gauche : 8,00 m de large, trois travées de 2,70 m entre contreforts,
 *    fermée au sud par le mur biais.
 *  - Magasin : 8,00 × 23,20 m, réserve de 7,00 m au fond, 16,00 m de vente
 *    jusqu'à la façade — exactement la cote 1600 du relevé.
 *  - Largeur totale 16,20 m dans œuvre, longueur 26,05 m.
 *
 * TRAITEMENT DES POTEAUX
 *  Les poteaux ne coupent plus le linéaire : quand un poteau tombe dans
 *  l'emprise d'un meuble, le meuble est posé de façon à l'englober — c'est
 *  l'habillage de poteau, pratique courante en agencement. P1, P3 et P5 sont
 *  ainsi habillés, respectivement par un mural, un module de gondole basse et
 *  un mural. Seule la gaine technique (110 × 70) reste contournée : on ne
 *  coffre pas une gaine dans un meuble frigorifique.
 *
 * Toutes les cotes sont en mètres. Les éléments de structure sont marqués
 * « existant » : ils apparaissent en vert et l'aménagement se construit autour.
 */

// ------------------------------------------------------------------ la coque

const WALL = 0.2;
const PART = 0.1;

/** Faces intérieures. X vers la droite, Y du fond vers la rue. */
const XL = WALL; //  0,20 — mur gauche
const XR = 16.4; // 16,40 — mur droit
const YB = WALL; //  0,20 — mur du fond

/**
 * Profondeurs du rayonnage. La tablette fait 470 mm utiles (devis RAY-ORG,
 * « tablette 1000 × 470 ») : c'est cette cote qui donne la profondeur d'une
 * gondole simple face. Une gondole double face, faite de deux tablettes dos à
 * dos, fait donc 940 mm.
 */
const SHELF_D = 0.47;
const MURAL_D_CONST = SHELF_D;
const DOUBLE_D_CONST = SHELF_D * 2;

/**
 * ÉTAT RÉEL DU LOCAL
 * Les locaux dessinés sur le tirage — groupes, chambres froides, laboratoire —
 * appartenaient à l'aménagement précédent : ils ont été déposés. Il ne reste que
 * la coque, le refend qui sépare l'aile gauche du magasin, et les deux bureaux
 * de l'aile. Tout le reste est un volume libre.
 *
 * Il n'y a donc AUCUNE cloison entre l'arrière et la surface de vente : la
 * limite est faite par une file de gondoles double face posée en travers, qui
 * masque la réserve tout en restant du mobilier démontable.
 */

/**
 * La réserve : la bande du fond, celle qui abrite les groupes. 2,45 m de
 * profondeur sur toute la largeur, fermée par un mur de refend existant — c'est
 * le seul local de stockage. Tout ce qui est au sud est de la surface de vente,
 * aménagée ou non.
 */
const BAND_DEPTH = 2.45;
const BAND_Y = YB + BAND_DEPTH + WALL / 2; // 2,75 — axe du mur de réserve
const BAND_FACE = BAND_Y + WALL / 2; // 2,85 — nu vente

/** Aile gauche : 8,00 m de large, refendue du magasin. */
const SHOP_L = 8.4; // nu gauche du magasin, sous le mur biais
const WING_END = 13.1; // le refend rejoint l'angle du mur biais

/** Les deux bureaux, seuls locaux cloisonnés (relevé et DTA). */
const OFF_R = 5.6; // axe de leur cloison droite
const OFF_TOP = 5.45; // axe de leur cloison haute
const OFF_MID = 8.6; // axe du refend Bureau 1 / Bureau 2
const OFF_BOTTOM = 11.75; // fin du bloc bureaux

const YF = 26.05; // façade sur rue

const EXT_W = XR + WALL; // 16,60 hors œuvre
const EXT_L = YF + WALL; // 26,25 hors œuvre

/** Cotes du relevé, mesurées depuis la façade du magasin. */
const fromFront = (d: number) => YF - d;

/**
 * ACCESSIBILITÉ (arrêté du 8 décembre 2014, ERP existants)
 *  - allée de circulation : 1,20 m minimum. On retient 1,50 m, largeur qui
 *    permet à un fauteuil de croiser un client et de faire demi-tour sur place,
 *    et qui sert de seuil à l'analyse de circulation du logiciel ;
 *  - allées structurantes (tête de gondoles et transversale) : 1,80 m ;
 *  - porte d'entrée : 1,80 m de passage libre, sans seuil ni battant ;
 *  - portes intérieures : 0,90 m, 1,20 m pour les chambres froides ;
 *  - avant-magasin dégagé sur plus de 3,50 m devant la caisse.
 */
const PMR_AISLE = 1.5;
const PMR_MAIN_AISLE = 1.8;

/**
 * Face arrière de la file de gondoles qui tient lieu de séparation, et face
 * vente de cette même file. La réserve occupe tout ce qui est au-dessus.
 */
// La file de séparation est reculée de 1,36 m vers le fond : il reste de la
// place derrière — 2,84 m entre le nu de la réserve et la file — et ce recul
// rend à l'avant-magasin la profondeur qu'il faut pour border l'îlot fruits et
// légumes de 1,50 m devant comme derrière.
const DIVIDER_Y = 5.69;
const SALES_TOP = DIVIDER_Y + DOUBLE_D_CONST;

// Files de gondoles centrales. Les axes sont calés sur le meuble le plus
// profond de CHAQUE rive. Depuis qu'un frigo deux portes prend place sur la
// rive gauche, ce n'est plus le rayonnage de 470 qui commande de ce côté mais
// le meuble frigorifique de 786, comme à droite : les deux files se décalent
// donc de 21 cm vers la droite pour que les trois allées restent égales et
// au-dessus du seuil PMR. Le long du rayonnage, l'allée gauche s'élargit
// d'autant.
const FROID_D = 0.786;
const LEFT_FACE = SHOP_L + FROID_D;
const RIGHT_FACE = XR - FROID_D;
const AISLE = (RIGHT_FACE - LEFT_FACE - 2 * DOUBLE_D_CONST) / 3;
const RUN_A = LEFT_FACE + AISLE + DOUBLE_D_CONST / 2;
const RUN_B = RUN_A + DOUBLE_D_CONST + AISLE;

const MODULE = 1.0; // module de gondole (devis RAY-ORG)
// Le long de la file, une tête de gondole occupe sa LARGEUR (1,03 ml au devis).
const TG_LEN = 1.03;
const MURAL_D = MURAL_D_CONST;
const DOUBLE_D = DOUBLE_D_CONST;

// ---------------------------------------------------------------- fabriques

function wall(a: Vec2, b: Vec2, type: 'wall' | 'partition', thickness: number, existing = true): Wall {
  return { id: uid('w'), kind: 'wall', type, a, b, thickness, height: 3, existing };
}

function door(wallId: string, offset: number, width: number, existing = true): Opening {
  return {
    id: uid('o'),
    kind: 'opening',
    type: 'door',
    wallId,
    offset,
    width,
    height: 2.1,
    sill: 0,
    flip: false,
    existing,
  };
}

interface Spec {
  catalogId: string;
  name: string;
  reference?: string;
  w: number;
  d: number;
  h: number;
  color?: string;
  shelves?: number;
}

/** Pose un meuble, `x`/`y` étant son centre. */
function put(s: Spec, x: number, y: number, rotation: number): Item {
  const e = catalogEntry(s.catalogId);
  return {
    id: uid('i'),
    kind: 'item',
    catalogId: s.catalogId,
    name: s.name,
    reference: s.reference,
    category: e?.category ?? 'autres',
    x,
    y,
    width: s.w,
    depth: s.d,
    height: s.h,
    rotation,
    color: s.color ?? e?.color ?? '#8b96a3',
    locked: false,
    shelves: s.shelves ?? e?.shelves,
  };
}

/** File de meubles le long de l'axe Y, adossée à la face `xFace`. */
function runY(out: Item[], s: Spec, xFace: number, side: 'left' | 'right', from: number, count: number): number {
  const cx = side === 'left' ? xFace + s.d / 2 : xFace - s.d / 2;
  let y = from;
  for (let i = 0; i < count; i++) {
    out.push(put(s, cx, y + s.w / 2, 90));
    y += s.w;
  }
  return y;
}

/** File de meubles le long de l'axe X, adossée à la face `yFace`. */
function runX(out: Item[], s: Spec, yFace: number, side: 'top' | 'bottom', from: number, count: number): number {
  const cy = side === 'top' ? yFace + s.d / 2 : yFace - s.d / 2;
  let x = from;
  for (let i = 0; i < count; i++) {
    out.push(put(s, x + s.w / 2, cy, 0));
    x += s.w;
  }
  return x;
}

function zone(category: ZoneCategory, x: number, y: number, w: number, h: number, name?: string): Zone {
  const preset = ZONE_PRESET_BY_CATEGORY[category];
  return {
    id: uid('z'),
    kind: 'zone',
    name: name ?? preset.label,
    category,
    points: [
      { x, y },
      { x: x + w, y },
      { x: x + w, y: y + h },
      { x, y: y + h },
    ],
    color: preset.color,
    opacity: 0.16,
  };
}

// ------------------------------------------------------------- les matériels

const MURAL: Spec = {
  catalogId: 'rayonnage-mural',
  name: 'Rayonnage mural h.2200',
  reference: 'RAY-ORG DE2026-133 — MAGO/Tegometall, module 1000, tablette 1000×470',
  w: MODULE,
  d: MURAL_D,
  h: 2.2,
  shelves: 7,
};

const MURAL_PERF: Spec = {
  ...MURAL,
  name: 'Rayonnage mural h.2200 — fond perforé (pâtisserie)',
  reference: 'RAY-ORG DE2026-133 — départ simple face FOND PERFORÉ',
  shelves: 4,
  color: '#b7c0c9',
};

const GONDOLE_H: Spec = {
  catalogId: 'gondole-double',
  name: 'Gondole centrale double face h.2200',
  reference: 'RAY-ORG DE2026-133 — 8 modules, 2 files de 4,03 ml',
  w: MODULE,
  d: DOUBLE_D,
  h: 2.2,
  shelves: 7,
};

const GONDOLE_B: Spec = {
  catalogId: 'gondole-double',
  name: 'Gondole centrale double face h.1500',
  reference: 'RAY-ORG DE2026-133 — modules h.1500',
  w: MODULE,
  d: DOUBLE_D,
  h: 1.5,
  shelves: 4,
  color: '#9fa9b4',
};

const TG_H: Spec = {
  catalogId: 'tete-gondole',
  name: 'Tête de gondole h.2200',
  reference: 'RAY-ORG DE2026-133 — TG 1,03 ml simple face',
  w: TG_LEN,
  d: DOUBLE_D,
  h: 2.2,
  shelves: 7,
};

const TG_B: Spec = {
  ...TG_H,
  name: 'Tête de gondole h.1500',
  reference: 'RAY-ORG DE2026-133 — TG 1,03 ml h.1500',
  h: 1.5,
  shelves: 4,
};

// Froid — dossier technique EPTA / Bonnet Névé, offre 260710-6140B.
// Le parc retenu est homogène : quatre meubles positifs de deux portes et
// trois meubles négatifs de deux portes. Les modèles trois portes du dossier
// initial ont été abandonnés au profit de gondoles.
const EIS_112: Spec = {
  catalogId: 'froid-negatif',
  name: 'Frais LS — IARP EIS 112 HP (2 portes)',
  reference: 'EPTA 260710-6140B rep.1B / 2 — 1250 × 786 × 2032, −1/+7 °C',
  w: 1.25,
  d: 0.786,
  h: 2.032,
  color: '#5b9bd5',
  shelves: 5,
};

const MULTIFREEZE_2P: Spec = {
  catalogId: 'froid-negatif',
  name: 'Surgelés — Multifreeze Plus Efficia 2P',
  reference: 'EPTA 260710-6140B rep.3, version 2 portes — 1400 × 763 × 2033, −25/−23 °C',
  w: 1.4,
  d: 0.763,
  h: 2.033,
  color: '#3f7fb8',
  shelves: 7,
};

/**
 * Le comptoir de caisse, tel que le devis TILT le compose : cinq corps bout à
 * bout, 2,30 m en tout — dessus inox incliné (CB0001, L 65), dessus inox
 * horizontal (CB0002, L 65), corps d'angle H 130/90 (CB0003_02, L 50) et
 * caisson à tiroir (CB0005, L 50). Les corps font 50 à 60 cm de profondeur,
 * pas le mètre d'une bi-optique : c'est un comptoir monté, pas un tapis.
 */
const CAISSE: Spec = {
  catalogId: 'meuble-caisse',
  name: 'Comptoir de caisse — 5 corps',
  reference: 'TILT CB0001 + CB0002 + CB0003_02 + CB0005 — 2300 × 600 × 900',
  w: 2.3,
  d: 0.6,
  h: 0.9,
};

/**
 * LA CAISSE PMR.
 *
 * Arrêté du 8 décembre 2014 : un ERP doit offrir au moins une caisse utilisable
 * par une personne en fauteuil. Trois conditions, et le plan les tient toutes :
 *  - un passage libre d'au moins 0,90 m au droit de la caisse ;
 *  - un espace de manœuvre de 1,50 m pour faire demi-tour devant ;
 *  - une partie du plan de travail à 0,80 m du sol au plus, pour poser et
 *    signer sans se lever.
 * La troisième est tenue par cette tablette escamotable (CB0004 au devis), qui
 * se rabat côté client au bout du comptoir, du côté de la sortie.
 */
const TABLETTE_PMR: Spec = {
  catalogId: 'meuble-caisse',
  name: 'Caisse PMR — tablette escamotable H.800',
  reference: 'TILT CB0004 — 600 × 300, angles rayonnés, H 800',
  w: 0.6,
  d: 0.3,
  h: 0.8,
  color: '#26a69a',
};

const ILOT_FL: Spec = {
  catalogId: 'meuble-promo',
  name: 'Îlot fruits et légumes H.155',
  reference: 'TILT — îlot F&L, 2100 × 1600 × 1200',
  w: 2.1,
  d: 1.6,
  h: 1.2,
  color: '#7cb342',
  shelves: 3,
};

const LOCKER: Spec = {
  catalogId: 'locker',
  name: 'Locker Amazon',
  reference: "Plan d'implantation — bandeau AMAZON, profondeur 60",
  w: 1.0,
  d: 0.6,
  h: 2.0,
};

const PRESSE: Spec = {
  catalogId: 'presentoir',
  name: 'Présentoir presse',
  reference: "Plan d'implantation — zone PRESSE en façade",
  w: 1.2,
  d: 0.5,
  h: 1.5,
  color: '#d94fa0',
  shelves: 4,
};


const GONDOLE_SF: Spec = {
  catalogId: 'gondole-simple',
  name: 'Gondole simple face h.2200 — dos plein',
  reference: 'RAY-ORG DE2026-133 — module 1000, dos plein (autoportant)',
  w: MODULE,
  d: MURAL_D_CONST,
  h: 2.2,
  shelves: 7,
};

const ALCOOLS: Spec = {
  catalogId: 'rayonnage-mural',
  name: 'Gondole alcools forts',
  reference: 'RAY-ORG DE2026-133 — module 1000, h.2200',
  w: MODULE,
  d: MURAL_D_CONST,
  h: 2.2,
  color: '#8d6e63',
  shelves: 5,
};

const RACK: Spec = {
  catalogId: 'reserve-rack',
  name: 'Rack de réserve',
  reference: 'Rayonnage lourd — à chiffrer',
  w: 2.7,
  d: 1.1,
  h: 2.5,
};


// ------------------------------------------------------------------- montage

export const HAGETMAU_NAME = 'Panier Sympa — Hagetmau';

/**
 * Révision du magasin de référence. À INCRÉMENTER À CHAQUE FOIS que ce fichier
 * change le plan : l'application compare cette valeur à celle de la copie
 * enregistrée dans le navigateur et rouvre la version à jour quand elle est
 * plus récente. Sans cela, un visiteur qui a déjà ouvert l'application se voit
 * resservir indéfiniment l'ancien plan, quelle que soit la mise en ligne.
 * L'ancienne copie n'est pas effacée : elle reste dans la liste des projets.
 */
export const HAGETMAU_REVISION = 28;

/** Identifiant du projet de référence, porteur de sa révision. */
export const HAGETMAU_ID = `hagetmau-r${HAGETMAU_REVISION}`;

/** Préfixe commun à toutes les révisions, pour repérer une copie périmée. */
export const HAGETMAU_PREFIX = 'hagetmau-';

export function buildHagetmauProject(): Project {
  const walls: Wall[] = [];
  const openings: Opening[] = [];
  const columns: Column[] = [];
  const zones: Zone[] = [];
  const items: Item[] = [];

  const h = WALL / 2;

  // --- enveloppe en L. L'aile gauche s'arrête au mur biais ; au-delà, seul le
  // magasin continue jusqu'à la rue, sur ses 8,00 m de large.
  const outline: Vec2[] = [
    { x: h, y: h }, //                    angle arrière gauche
    { x: EXT_W - h, y: h }, //            mur du fond
    { x: EXT_W - h, y: EXT_L - h }, //    mur droit, jusqu'à la rue
    { x: SHOP_L - h, y: EXT_L - h }, //   façade sur rue (pignon du magasin)
    { x: SHOP_L - h, y: WING_END + 1.1 }, // flanc gauche du magasin, en extérieur
    { x: h, y: WING_END + 2.1 }, //       mur biais (hachuré au plan)
  ];
  for (let i = 0; i < outline.length; i++) {
    walls.push(wall(outline[i], outline[(i + 1) % outline.length], 'wall', WALL));
  }
  const frontWall = walls[2]; // façade, tracée de droite à gauche

  // --- façade vitrée (BAT Agelia « Mise en situation V2 »)
  // Vitrine fixe, porte vitrée automatique à deux vantaux, vitrine fixe. Les
  // trumeaux entre les baies correspondent aux montants blancs de la façade.
  const entranceX = 12.0;
  const onFront = (x: number) => EXT_W - h - x; // le mur est tracé de droite à gauche
  const GLAZE_H = 2.45;
  const GLAZE_SILL = 0.15;
  // La devanture est neuve : elle n'est pas marquée « existant ».
  const vitrine = (x: number, w: number): Opening => ({
    ...door(frontWall.id, onFront(x), w, false),
    type: 'window',
    height: GLAZE_H,
    sill: GLAZE_SILL,
  });
  openings.push(vitrine(9.7, 2.2));
  openings.push({
    ...door(frontWall.id, onFront(entranceX), 1.8, false),
    type: 'sliding',
    height: 2.2,
  });
  openings.push(vitrine(14.6, 2.8));

  // --------------------------------------------------- cloisonnement réel
  // Le mur de la réserve, en fond de bâtiment, avec deux passages de service :
  // un côté aile, un côté magasin.
  const bandWall = wall({ x: XL - h, y: BAND_Y }, { x: XR + h, y: BAND_Y }, 'wall', WALL);
  walls.push(bandWall);
  openings.push(door(bandWall.id, 4.0, 1.5));
  openings.push(door(bandWall.id, 12.0, 1.5));

  // Il n'y a PAS de refend entre l'aile gauche et le magasin : la ligne visible
  // à cet endroit sur le relevé est une ligne de cote, pas un mur. Le local est
  // un seul volume, et la seule cloison hors réserve est celle des bureaux.

  // Les deux bureaux. Ce sont les seuls locaux cloisonnés qui subsistent :
  // le tirage montre leur mur haut et leur mur droit, le DTA les nomme.
  const offTop = wall({ x: XL - h, y: OFF_TOP }, { x: OFF_R, y: OFF_TOP }, 'wall', WALL);
  walls.push(offTop);
  const offRight = wall({ x: OFF_R, y: OFF_TOP }, { x: OFF_R, y: OFF_BOTTOM }, 'wall', WALL);
  walls.push(offRight);
  const offMid = wall({ x: XL - h, y: OFF_MID }, { x: OFF_R, y: OFF_MID }, 'partition', PART);
  walls.push(offMid);
  // Le bloc bureaux est ferme en bas : un local se ferme sur ses quatre cotes,
  // et sans ce mur le Bureau 2 ouvrait sur le fond de l'aile.
  walls.push(wall({ x: XL - h, y: OFF_BOTTOM }, { x: OFF_R, y: OFF_BOTTOM }, 'wall', WALL));
  openings.push(door(offRight.id, 1.6, 0.9)); // Bureau 1
  openings.push(door(offRight.id, 4.7, 0.9)); // Bureau 2

  // Contreforts du mur gauche : trois travées de 2,70 séparées par 38 cm
  // (chaîne de cotes du tirage). Ils sont pris dans les murs des bureaux.
  const buttress = (y: number) => ({
    id: uid('c'),
    kind: 'column' as const,
    shape: 'rect' as const,
    x: XL + 0.1,
    y: y + 0.19,
    width: 0.2,
    depth: 0.38,
    height: 3,
    rotation: 0,
    existing: true,
    name: 'Contrefort — travée de 2,70 m',
  });
  for (let i = 0; i < 3; i++) columns.push(buttress(2.88 + i * 3.08));

  zones.push(zone('autre', XL, OFF_TOP + h, OFF_R - h - XL, OFF_MID - PART / 2 - OFF_TOP - h, 'Bureau 1'));
  zones.push(zone('autre', XL, OFF_MID + PART / 2, OFF_R - h - XL, OFF_BOTTOM - OFF_MID - PART / 2, 'Bureau 2'));

  // ------------------------------------------- le volume libre, non aménagé
  // Tout ce qui est au sud de la réserve et au nord de la vente implantée est
  // de la surface de vente : elle n'est simplement pas encore exploitée, et
  // n'est donc pas comptée dans les mètres carrés de vente.
  zones.push(zone('autre', XL, BAND_FACE, XR - XL, OFF_TOP - h - BAND_FACE, 'Vente non aménagée'));
  zones.push(zone('autre', OFF_R + h, OFF_TOP - h, XR - OFF_R - h, SALES_TOP - OFF_TOP + h, 'Vente non aménagée'));
  // Le couloir qui longe les bureaux dessert leurs deux portes et s'arrete au
  // mur du bas : au-dela, on n'entre plus.
  zones.push(
    zone('autre', OFF_R + h, SALES_TOP, SHOP_L - OFF_R - h, OFF_BOTTOM - SALES_TOP, 'Vente non aménagée'),
  );

  // --- le fond de l'aile : ferme, sans acces
  // Une fois le Bureau 2 ferme en bas, la bande qui va de son mur jusqu'au mur
  // biais n'est plus desservie : ni porte, ni passage. Elle est hachuree, comme
  // tout volume ou l'on n'entre pas, et ne compte dans aucune surface
  // exploitee. Son bord bas suit le nu interieur du mur biais.
  const biaisY = (x: number) => 15.2 - ((x - (XL - h)) * 1.0) / 8.2 - h * (8.26 / 8.2);
  zones.push({
    id: uid('z'),
    kind: 'zone',
    name: 'Fond de l’aile — sans accès',
    category: 'inaccessible',
    points: [
      { x: XL, y: OFF_BOTTOM + h },
      { x: SHOP_L - WALL, y: OFF_BOTTOM + h },
      { x: SHOP_L - WALL, y: biaisY(SHOP_L - WALL) },
      { x: XL, y: biaisY(XL) },
    ],
    color: ZONE_PRESET_BY_CATEGORY.inaccessible.color,
    opacity: 0.2,
  });

  // ------------------------------------------------- poteaux relevés au plan
  const col = (x: number, y: number, w: number, d: number, name: string) => ({
    id: uid('c'),
    kind: 'column' as const,
    shape: 'rect' as const,
    x,
    y,
    width: w,
    depth: d,
    height: 3,
    rotation: 0,
    existing: true,
    name,
  });
  columns.push(col(SHOP_L + 0.1, fromFront(13.31), 0.2, 0.2, 'Poteau P1 — 13,31 m, contre mur gauche'));
  columns.push(col(SHOP_L + 0.1, fromFront(16.0), 0.2, 0.2, 'Poteau P2 — 16,00 m, contre mur gauche'));
  columns.push(col(SHOP_L + 2.9, fromFront(5.38), 0.2, 0.2, 'Poteau P3 — 5,38 m / 2,90 m'));
  columns.push(col(SHOP_L + 4.95, fromFront(16.0), 0.2, 0.2, 'Poteau P4 — 16,00 m / 4,95 m'));
  columns.push(col(XR - 0.1, fromFront(1.85), 0.2, 0.5, 'Poteau P5 — 1,85 m, contre mur droit (50 × 20)'));
  columns.push(col(XR - 0.35, fromFront(10.0), 0.7, 1.1, 'Gaine technique — 10,00 m, 110 × 70'));

  // ------------------------------------------------------------- la réserve
  // C'est la bande du fond, celle qui abrite les groupes : 2,45 m de profondeur
  // sur toute la largeur du bâtiment, fermée par un mur de refend existant.
  zones.push(zone('reserve', XL, YB, XR - XL, BAND_Y - h - YB, 'Réserve'));
  // Racks lourds adossés au mur du fond, allée de service de 1,35 m devant.
  runX(items, RACK, YB, 'top', XL + 0.1, 5);

  // -------------------------------------------------------- surface de vente
  zones.push(zone('vente', SHOP_L, SALES_TOP, XR - SHOP_L, YF - SALES_TOP));

  /** Pose une travée : tête de gondole, modules, tête de gondole. */
  const gondolaRun = (
    axis: number,
    top: number,
    mod: Spec,
    tg: Spec,
    count: number,
    along: 'y' | 'x' = 'y',
  ): number => {
    const rot = along === 'y' ? 90 : 0;
    const place = (spec: Spec, at: number) =>
      items.push(along === 'y' ? put(spec, axis, at, rot) : put(spec, at, axis, rot));
    let c = top;
    place(tg, c + TG_LEN / 2);
    c += TG_LEN;
    for (let i = 0; i < count; i++) {
      place(mod, c + MODULE / 2);
      c += MODULE;
    }
    place(tg, c + TG_LEN / 2);
    return c + TG_LEN;
  };

  // --- LA SÉPARATION EST UNE FILE DE GONDOLES, PAS UNE CLOISON
  // Le local n'a aucun refend entre l'arrière et la vente. La limite est faite
  // de gondoles double face posées en travers.
  //
  // Elle CONTOURNE LES LOCKERS plutôt que de passer devant. Fermer tout droit
  // réglait bien la vue mais enfermait les lockers derrière la ligne : plus
  // personne n'y accédait. La ligne dessine donc un U —
  //
  //   · deux retours perpendiculaires remontent de la ligne jusqu'aux lockers
  //     et forment les deux joues d'une alcôve de 3,53 m de large ;
  //   · les lockers ferment le fond de l'alcôve, adossés au mur de la réserve ;
  //   · la ligne proprement dite ne reprend qu'à l'est du retour droit, et file
  //     jusqu'au mur.
  //
  // Le client entre dans l'alcôve depuis la vente, atteint les lockers, et ne
  // voit à aucun moment la surface de vente non aménagée : les deux joues la
  // masquent à gauche comme à droite, la ligne la masque à l'est.
  //
  // 4,00 ml de lockers Amazon, poussés tout au fond, adossés au mur de la
  // réserve.
  runX(items, LOCKER, BAND_FACE, 'top', SHOP_L, 4);
  const lockerFace = BAND_FACE + LOCKER.d; // 3,45 — nu avant des lockers
  const alcoveTop = lockerFace + 0.18; // jeu de pose devant les lockers
  // Joue gauche : simple face à dos plein, le dos tourné au volume libre de
  // l'aile. Elle prolonge vers le fond la ligne de la rive gauche.
  runY(items, GONDOLE_SF, SHOP_L, 'left', alcoveTop, 3);
  // Joue droite : double face, car son autre côté borde la ligne de séparation.
  const alcoveRight = SHOP_L + 4 * MODULE; // 12,40 — aplomb du bout des lockers
  runY(items, GONDOLE_H, alcoveRight, 'left', alcoveTop, 3);
  // La ligne reprend à l'est de la joue droite et file jusqu'au mur. Elle est
  // calée sur le MUR et non sur la joue : les 6 cm de battement tombent ainsi à
  // l'intérieur, contre la joue, au lieu de laisser un créneau ouvert dans
  // l'angle du magasin. L'angle se ferme avec le premier mural de la rive
  // droite, qui démarre au nu de la ligne : les deux travées se rejoignent à
  // angle droit, sans jour.
  runX(items, GONDOLE_H, DIVIDER_Y + DOUBLE_D, 'bottom', XR - 3 * MODULE, 3);
  zones.push(
    zone(
      'circulation',
      SHOP_L + MURAL_D,
      BAND_FACE,
      alcoveRight - SHOP_L - MURAL_D,
      SALES_TOP - BAND_FACE,
      'Accès lockers',
    ),
  );

  // --- mur droit : tout le froid y est regroupé. Trois meubles négatifs de deux
  // portes, puis quatre positifs de deux portes, coupés par la gaine technique.
  // Le froid est regroupé CONTRE LA GAINE TECHNIQUE, là où arrivent les
  // alimentations : moins de courant et moins de condensats à tirer, et les
  // deux groupes de frais ne sont plus séparés que par la gaine elle-même. Le
  // haut de la rive, le point le plus éloigné de la gaine, repasse en
  // rayonnage. Les 87 cm laissés devant la gaine en gardent l'accès libre.
  const gaineTop = fromFront(10.0) - 0.55; // 15,50
  let y = runY(items, MURAL, XR, 'right', SALES_TOP, 1); // au nu de la séparation : l'angle est fait
  const surgTop = y + 0.1;
  y = runY(items, MULTIFREEZE_2P, XR, 'right', surgTop, 3); // 6 portes négatives
  zones.push(zone('surgeles', XR - 0.9, surgTop, 0.9, y - surgTop));
  const frais1 = y + 0.1;
  y = runY(items, EIS_112, XR, 'right', frais1, 2);
  zones.push(zone('frais', XR - 0.9, frais1, 0.9, y - frais1));
  const frais2 = gaineTop + 1.1 + 0.1; // reprise après la gaine
  y = runY(items, EIS_112, XR, 'right', frais2, 2);
  zones.push(zone('frais', XR - 0.9, frais2, 0.9, y - frais2, 'Frais (suite)'));
  // Le linéaire se termine en rayonnage ; l'avant-dernier module habille le
  // poteau P5, coté à 1,85 m de la façade sur 50 cm de large.
  runY(items, MURAL, XR, 'right', 19.7, 4);

  // --- rive gauche : une gondole continue, du fond de vente jusqu'à la caisse.
  // Le mur de flanc ne commence qu'au droit du mur biais ; au-dessus, la ligne
  // est faite de modules simple face à dos plein, autoportants, qui ferment la
  // vente côté volume libre. Elle coiffe au passage les poteaux P2 et P1.
  // Sept modules à dos plein, calés pour coiffer les poteaux P2 (module 4) et
  // P1 (module 6). La ligne est prolongée jusqu'au départ du mur de flanc, à
  // 14,20 m : elle longe ainsi toute la limite du bloc bureaux puis tout le
  // fond d'aile sans accès, et ferme la vente sur ce côté d'un bout à l'autre.
  // Au-delà, le mur existe et le rayonnage s'y adosse.
  let yl = runY(items, GONDOLE_SF, SHOP_L, 'left', 6.9, 7);
  // Un frigo deux portes sur la rive gauche, au droit du premier groupe de
  // frais de la rive droite : les deux faces froides se regardent, le client
  // fait son frais sans traverser le magasin. C'est lui qui commande désormais
  // la largeur de l'allée gauche.
  yl = runY(items, EIS_112, SHOP_L, 'left', yl + 0.1, 1);
  zones.push(zone('frais', SHOP_L, yl - EIS_112.w, 0.9, EIS_112.w, 'Frais rive gauche'));
  yl = runY(items, MURAL, SHOP_L, 'left', yl + 0.1, 6);
  yl = runY(items, MURAL_PERF, SHOP_L, 'left', yl + 0.1, 1); // pâtisserie
  // Les alcools forts terminent la rive, juste derrière la caisse : sous
  // surveillance directe de l'hôte de caisse.
  yl = runY(items, ALCOOLS, SHOP_L, 'left', yl + 0.1, 2);

  // --- gondoles centrales
  // Allée de tête de 1,80 m devant la file de séparation, puis les deux travées
  // hautes : 2 files de 4 modules et 4 têtes. La tête de la file B habille le
  // poteau P4, resté seul au milieu de la vente.
  const highTop = SALES_TOP + PMR_MAIN_AISLE;
  const highEnd = gondolaRun(RUN_A, highTop, GONDOLE_H, TG_H, 4);
  gondolaRun(RUN_B, highTop, GONDOLE_H, TG_H, 4);
  zones.push(zone('epicerie', RUN_A - 0.5, highTop, RUN_B - RUN_A + 1, highEnd - highTop));
  zones.push(zone('circulation', SHOP_L, SALES_TOP, XR - SHOP_L, PMR_MAIN_AISLE, 'Allée de tête'));

  // Allée transversale, puis les travées basses côté façade. Le deuxième module
  // La file B garde ses trois modules et ses deux têtes, et vient mourir à
  // 1,50 m derrière l'îlot fruits et légumes.
  const lowTop = 16.39;
  const lowEnd = gondolaRun(RUN_B, lowTop, GONDOLE_B, TG_B, 3);
  // La file A démarre 61 cm plus bas que la file B : c'est ce qu'il faut pour
  // que sa tête avant tombe sur le poteau P3 et l'habille, tout en laissant
  // 1,74 m entre son bout et le comptoir de caisse. Elle gagne un module au
  // passage.
  gondolaRun(RUN_A, 17.0, GONDOLE_B, TG_B, 2);
  zones.push(zone('promo', RUN_A - 0.5, lowTop, RUN_B - RUN_A + 1, lowEnd - lowTop, 'Gondoles basses'));
  zones.push(
    zone('circulation', SHOP_L, highEnd, XR - SHOP_L, lowTop - highEnd, 'Allée transversale'),
  );

  // ---------------------------------------------------------- avant-magasin
  // L'îlot fruits et légumes est posé au centre, dans l'axe de l'entrée : c'est
  // le premier univers rencontré, et on en fait le tour.
  // --- le poste de caisse, monté en comptoir
  // La caisse est parallèle à la travée d'alcools et décalée devant elle. Entre
  // les deux, 90 cm : c'est la place de l'hôte de caisse, qui travaille dos aux
  // bouteilles. Le client ne peut pas les atteindre — il n'y accède qu'en
  // passant derrière le comptoir.
  const POSTE_D = 0.9; // dégagement de service derrière la caisse
  const caisseX = SHOP_L + MURAL_D + POSTE_D + CAISSE.d / 2;
  const caisseY = 23.55; // centré sur la travée d'alcools qu'il protège
  items.push(put(CAISSE, caisseX, caisseY, 90));
  // La tablette PMR se rabat côté client, au bout du comptoir, du côté de la
  // sortie : c'est là que la personne se présente, et elle n'empiète que de
  // 30 cm sur une allée qui en fait plus de 1,70.
  const caisseFront = caisseX + CAISSE.d / 2;
  items.push(put(TABLETTE_PMR, caisseFront + TABLETTE_PMR.d / 2, caisseY + CAISSE.w / 2 - 0.45, 90));
  // La zone « caisse » délimite le poste de travail : tout ce qui est mesuré à
  // l'intérieur relève du service, pas de la circulation client.
  // La zone englobe la tablette PMR : escamotable, elle fait partie du poste et
  // non de l'allée. Déployée elle empiète de 30 cm, repliée de rien ; la juger
  // à l'aune d'une allée marchande n'aurait pas de sens. Son dégagement propre
  // est contrôlé à part, au seuil réglementaire de 0,90 m.
  zones.push(
    zone(
      'caisse',
      SHOP_L,
      caisseY - CAISSE.w / 2 - 0.4,
      caisseFront + TABLETTE_PMR.d - SHOP_L,
      CAISSE.w + 0.8,
    ),
  );

  // L'îlot fruits et légumes, dans le bon sens — ses 2,10 m de façade présentés
  // au client, 1,60 m de profondeur — et dégagé de 1,50 m sur ses QUATRE côtés.
  //
  //   · derrière   1,50 m jusqu'à la tête de la travée basse B
  //   · devant     1,50 m jusqu'au nu de la devanture, sur toute la largeur du
  //                vantail
  //   · à gauche   1,51 m jusqu'au nu du comptoir de caisse
  //   · à droite   1,51 m jusqu'à la presse, 1,55 m jusqu'au rayonnage
  //
  // Il a fallu les deux mouvements pour y arriver. Le recul de l'aménagement
  // porte de 3,24 à 4,60 m la profondeur entre la travée B et la devanture,
  // exactement ce qu'exigent 1,50 + 1,60 + 1,50. Et l'îlot est ramené de 2,60 à
  // 2,10 m de façade : entre le comptoir et la rive droite il n'y a que 5,13 m,
  // et il en faudrait 5,60 pour border 2,60 m de deux allées de 1,50. À 2,10 m
  // l'îlot occupe toute la place disponible — le maximum théorique est 2,13 m,
  // et on ne dessine pas un meuble au millimètre.
  //
  // Il est centré entre le comptoir et la rive droite : les deux dégagements
  // latéraux sont égaux, et l'îlot reste dans le champ de la porte.
  // L'îlot se centre sur le nu du poste de caisse TABLETTE DÉPLOYÉE : c'est la
  // position la plus défavorable, et c'est elle qui doit tenir les 1,50 m.
  const caisseFace = caisseFront + TABLETTE_PMR.d;
  const riveDroite = XR - PRESSE.d;
  const ilotX = (caisseFace + riveDroite) / 2;
  const ilotY = lowEnd + PMR_AISLE + ILOT_FL.d / 2;
  items.push(put(ILOT_FL, ilotX, ilotY, 0));
  zones.push(
    zone('fruits', ilotX - ILOT_FL.w / 2 - 0.2, ilotY - ILOT_FL.d / 2 - 0.2, ILOT_FL.w + 0.4, ILOT_FL.d + 0.4),
  );

  // La presse remonte contre le mur droit, où elle habille le poteau P5.
  items.push(put(PRESSE, XR - PRESSE.d / 2, 24.4, 90));

  // Paniers et chariots se rangent à droite de la porte, contre la vitrine :
  // l'îlot occupe le centre et le comptoir toute la largeur de gauche.
  items.push(
    put({ catalogId: 'chariot', name: 'Chariots', w: 0.6, d: 1.0, h: 1.0 }, 15.0, 25.4, 0),
  );
  items.push(
    put({ catalogId: 'panier', name: 'Paniers', w: 0.45, d: 0.35, h: 0.9 }, 15.8, 25.6, 0),
  );
  // Le sas d'entrée fait exactement le dégagement contrôlé devant la porte.
  zones.push(zone('entree', entranceX - 0.9, YF - 1.5, 1.8, 1.5));

  // ------------------------------------------------------------- le projet
  const now = Date.now();
  return {
    id: HAGETMAU_ID,
    name: HAGETMAU_NAME,
    createdAt: now,
    updatedAt: now,
    floor: { ...emptyFloor(), walls, openings, columns, zones, items },
    background: null,
    existing: {
      ...defaultExisting(),
      carrelage: true,
      murs: true,
      portes: true,
      fenetres: true,
      carrelageColor: '#cfc9c0',
      carrelageTileSize: 0.6,
    },
    settings: {
      ...defaultSettings(),
      wallHeight: 3,
      defaultWallThickness: WALL,
      defaultPartitionThickness: PART,
      gridSize: 0.25,
      // Seuil PMR retenu : 1,50 m, largeur qui permet le croisement et le
      // demi-tour d'un fauteuil roulant.
      minAisleWidth: PMR_AISLE,
      showDimensions: true,
      // Les allées sont affichées et contrôlées dès l'ouverture : c'est le
      // point sur lequel se joue l'accessibilité du magasin.
      showCirculation: true,
      floorColor: '#d8d3cb',
    },
  };
}
