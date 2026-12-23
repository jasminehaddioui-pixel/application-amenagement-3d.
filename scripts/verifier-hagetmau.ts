/**
 * Contrôle géométrique du projet réel PANIER SYMPA — HAGETMAU.
 *
 *   npm run verifier:hagetmau
 *
 * Le magasin est monté à la cote depuis les documents du projet : il faut donc
 * vérifier mécaniquement qu'aucun meuble ne chevauche un poteau existant, ne
 * chevauche un autre meuble, ne sort de la coque, et qu'aucune allée client ne
 * descend sous la largeur réglementaire retenue.
 */
import { buildHagetmauProject } from '../src/lib/projects/hagetmau';
import { analyseCirculation } from '../src/lib/circulation';
import { polygonArea } from '../src/lib/geometry';

interface Box {
  label: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Emprise au sol alignée sur les axes (les meubles sont posés à 0 ou 90°). */
function box(
  label: string,
  x: number,
  y: number,
  width: number,
  depth: number,
  rotation: number,
): Box {
  const turned = Math.abs(((rotation % 180) + 180) % 180 - 90) < 45;
  const w = turned ? depth : width;
  const d = turned ? width : depth;
  return { label, x0: x - w / 2, y0: y - d / 2, x1: x + w / 2, y1: y + d / 2 };
}

const overlap = (a: Box, b: Box, tol = 0.005) =>
  a.x0 < b.x1 - tol && b.x0 < a.x1 - tol && a.y0 < b.y1 - tol && b.y0 < a.y1 - tol;

/**
 * Un poteau entièrement contenu dans l'emprise d'un meuble est habillé, pas
 * heurté : c'est la façon normale de traiter un poteau en agencement. Seul un
 * recouvrement partiel est un défaut d'implantation.
 */
const encloses = (furniture: Box, column: Box, tol = 0.005) =>
  furniture.x0 <= column.x0 + tol &&
  furniture.y0 <= column.y0 + tol &&
  furniture.x1 >= column.x1 - tol &&
  furniture.y1 >= column.y1 - tol;

const project = buildHagetmauProject();
const { items, columns, zones, walls, openings } = project.floor;

// Coque : rectangle englobant les axes des murs périphériques, ± demi-épaisseur.
const peripheral = walls.filter((w) => w.type === 'wall');
const xs = peripheral.flatMap((w) => [w.a.x, w.b.x]);
const ys = peripheral.flatMap((w) => [w.a.y, w.b.y]);
const thick = peripheral[0]?.thickness ?? 0.2;
const shell = {
  x0: Math.min(...xs) + thick / 2,
  y0: Math.min(...ys) + thick / 2,
  x1: Math.max(...xs) - thick / 2,
  y1: Math.max(...ys) - thick / 2,
};

const itemBoxes = items.map((i) => box(i.name, i.x, i.y, i.width, i.depth, i.rotation));
const colBoxes = columns.map((c) => box(c.name ?? 'Poteau', c.x, c.y, c.width, c.depth, c.rotation));

const problems: string[] = [];

const dressed: string[] = [];
for (const b of itemBoxes) {
  for (const c of colBoxes) {
    if (!overlap(b, c)) continue;
    if (encloses(b, c)) dressed.push(`${c.label}  habillé par  ${b.label}`);
    else problems.push(`poteau   ${c.label}  ✗  ${b.label}`);
  }
}
for (let i = 0; i < itemBoxes.length; i++) {
  for (let j = i + 1; j < itemBoxes.length; j++) {
    if (overlap(itemBoxes[i], itemBoxes[j])) {
      problems.push(`meubles  ${itemBoxes[i].label}  ✗  ${itemBoxes[j].label}`);
    }
  }
}
for (const b of itemBoxes) {
  if (b.x0 < shell.x0 - 0.005 || b.y0 < shell.y0 - 0.005 || b.x1 > shell.x1 + 0.005 || b.y1 > shell.y1 + 0.005) {
    problems.push(
      `hors coque  ${b.label}  (${b.x0.toFixed(2)}…${b.x1.toFixed(2)} ; ${b.y0.toFixed(2)}…${b.y1.toFixed(2)})`,
    );
  }
}
for (const o of openings) {
  const w = walls.find((x) => x.id === o.wallId);
  if (!w) {
    problems.push(`ouverture orpheline ${o.id}`);
    continue;
  }
  const len = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
  if (o.offset - o.width / 2 < -0.005 || o.offset + o.width / 2 > len + 0.005) {
    problems.push(
      `ouverture hors mur : offset ${o.offset.toFixed(2)} ± ${(o.width / 2).toFixed(2)} sur ${len.toFixed(2)} m`,
    );
  }
}

const area = (cat: string) =>
  zones.filter((z) => z.category === cat).reduce((s, z) => s + polygonArea(z.points), 0);
const linear = items
  .filter((i) => i.category === 'rayonnage' || i.category === 'froid')
  .reduce((s, i) => s + i.width * (i.catalogId === 'gondole-double' ? 2 : 1), 0);

// Récapitulatif du parc froid, par modèle : c'est le poste le plus cher et le
// plus souvent repris, il mérite d'être compté à chaque contrôle.
const froid = new Map<string, number>();
for (const i of items) {
  if (i.category !== 'froid') continue;
  froid.set(i.name, (froid.get(i.name) ?? 0) + 1);
}

const minAisle = project.settings.minAisleWidth;
const circ = analyseCirculation(project.floor, minAisle);

console.log(`coque              ${(shell.x1 - shell.x0).toFixed(2)} × ${(shell.y1 - shell.y0).toFixed(2)} m dans œuvre`);
console.log(`surface de vente   ${area('vente').toFixed(1)} m²`);
console.log(`réserve + locaux   ${area('reserve').toFixed(1)} m²`);
console.log(`mobilier           ${items.length} meubles`);
console.log(`linéaire de vente  ${linear.toFixed(2)} ml`);
console.log(`murs / ouvertures  ${walls.length} / ${openings.length}`);
console.log('parc froid :');
for (const [nom, n] of [...froid.entries()].sort()) console.log(`   ${n} × ${nom}`);
console.log(
  `allée mini         ${circ.minWidth !== null ? circ.minWidth.toFixed(2) + ' m' : '—'}   (seuil ${minAisle.toFixed(2)} m)`,
);
console.log(`passages étroits   ${circ.narrowCount}`);
console.log('');
console.log('les huit passages les plus serrés :');
for (const g of circ.gaps.slice(0, 8)) {
  const flag = g.narrow ? '✗' : '✓';
  console.log(
    `   ${flag} ${g.width.toFixed(2)} m   ${g.a.label} / ${g.b.label}` +
      `   (${g.from.x.toFixed(1)} ; ${g.from.y.toFixed(1)})`,
  );
}
for (const g of circ.gaps.filter((x) => x.narrow)) {
  console.log(
    `   ${g.width.toFixed(2)} m  entre ${g.a.label} et ${g.b.label}` +
      `  [(${g.from.x.toFixed(2)} ; ${g.from.y.toFixed(2)}) → (${g.to.x.toFixed(2)} ; ${g.to.y.toFixed(2)})]`,
  );
}

// ------------------------------------------------------------ accessibilité
// Arrêté du 8 décembre 2014 : une porte desservant un local doit offrir un
// passage utile d'au moins 0,83 m, ce que donne une largeur nominale de 0,90 m.
// L'entrée d'un ERP de 5e catégorie doit offrir 0,90 m de passage libre ; on
// vérifie en plus que la porte automatique de façade dépasse 1,20 m.
const MIN_DOOR = 0.9;
for (const o of openings) {
  if (o.type === 'window') continue;
  if (o.width < MIN_DOOR - 0.005) {
    problems.push(`porte trop étroite : ${o.width.toFixed(2)} m (minimum ${MIN_DOOR.toFixed(2)} m)`);
  }
}
const entrance = openings.find((o) => o.type === 'sliding');
if (!entrance) {
  problems.push('aucune porte automatique en façade');
} else if (entrance.width < 1.2 - 0.005) {
  problems.push(`entrée de ${entrance.width.toFixed(2)} m : moins de 1,20 m de passage libre`);
}
const doorWidths = openings.filter((o) => o.type !== 'window').map((o) => o.width);
console.log(
  `portes               ${doorWidths.length}, la plus étroite ${Math.min(...doorWidths).toFixed(2)} m` +
    `   entrée ${entrance ? entrance.width.toFixed(2) + ' m de passage libre' : '—'}`,
);

/**
 * Dégagement devant l'entrée.
 *
 * L'analyse des circulations ne voit pas ce défaut-là : elle ignore les écarts
 * de moins de 60 cm, qu'elle prend pour du jeu de pose. Un meuble posé à 10 cm
 * de la façade, en plein devant la porte, lui échappe donc complètement alors
 * qu'il barre l'entrée. On mesure ici la profondeur réellement libre devant la
 * porte, sur toute sa largeur : c'est le sas d'entrée, il lui faut au moins
 * 1,50 m pour qu'un fauteuil entre et tourne.
 */
const ENTRANCE_CLEARANCE = 1.5;
if (entrance) {
  const w = walls.find((x) => x.id === entrance.wallId);
  if (!w) {
    problems.push("l'entrée n'est rattachée à aucun mur");
  } else {
    const len = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) || 1;
    const ux = (w.b.x - w.a.x) / len;
    const uy = (w.b.y - w.a.y) / len;
    // Normale dirigée vers l'intérieur : celle qui rapproche du centre de la coque.
    const cx = (shell.x0 + shell.x1) / 2;
    const cy = (shell.y0 + shell.y1) / 2;
    const mx = w.a.x + ux * entrance.offset;
    const my = w.a.y + uy * entrance.offset;
    let nx = -uy;
    let ny = ux;
    if ((cx - mx) * nx + (cy - my) * ny < 0) {
      nx = -nx;
      ny = -ny;
    }
    // On sonde le rectangle devant la porte, pas à pas, sur toute sa largeur.
    const half = entrance.width / 2 - 0.05; // 5 cm de tolérance aux tableaux
    let free = ENTRANCE_CLEARANCE;
    let blocker = '';
    for (let d = w.thickness / 2 + 0.02; d <= ENTRANCE_CLEARANCE; d += 0.01) {
      for (let t = -half; t <= half + 1e-9; t += 0.05) {
        const px = mx + ux * t + nx * d;
        const py = my + uy * t + ny * d;
        const hit = itemBoxes.find((b) => px > b.x0 && px < b.x1 && py > b.y0 && py < b.y1);
        if (hit) {
          const reach = d - w.thickness / 2;
          if (reach < free) {
            free = reach;
            blocker = hit.label;
          }
        }
      }
    }
    console.log(
      `dégagement d'entrée  ${free >= ENTRANCE_CLEARANCE ? '≥ ' : ''}${free.toFixed(2)} m` +
        ` sur ${entrance.width.toFixed(2)} m de large   (minimum ${ENTRANCE_CLEARANCE.toFixed(2)} m)`,
    );
    if (free < ENTRANCE_CLEARANCE - 0.005) {
      problems.push(
        `entrée encombrée : ${free.toFixed(2)} m de dégagement seulement, ${blocker} est en travers`,
      );
    }
  }
}

// ------------------------------------------------------------- caisse PMR
// Arrêté du 8 décembre 2014 : au moins une caisse doit être utilisable par une
// personne en fauteuil. Le passage libre au droit de cette caisse doit faire
// 0,90 m au minimum, et il faut 1,50 m devant pour faire demi-tour. L'analyse
// des circulations ne peut pas le dire : elle écarte le poste de caisse, qui
// n'est pas une allée marchande. On le mesure donc ici.
const MIN_CAISSE_PMR = 0.9;
const MIN_MANOEUVRE = 1.5;
const pmr = itemBoxes.find((b) => b.label.startsWith('Caisse PMR'));
if (!pmr) {
  problems.push('aucune caisse PMR : la tablette escamotable est absente du plan');
} else {
  // Largeur libre à l'est de la tablette déployée, dans sa bande.
  let libre = shell.x1 - pmr.x1;
  let obstacle = 'mur';
  for (const b of itemBoxes) {
    if (b === pmr) continue;
    if (b.y1 <= pmr.y0 + 0.005 || b.y0 >= pmr.y1 - 0.005) continue;
    if (b.x0 < pmr.x1) continue;
    if (b.x0 - pmr.x1 < libre) {
      libre = b.x0 - pmr.x1;
      obstacle = b.label;
    }
  }
  console.log(
    `caisse PMR           ${libre.toFixed(2)} m de passage libre, tablette déployée` +
      `   (minimum ${MIN_CAISSE_PMR.toFixed(2)} m ; face : ${obstacle})`,
  );
  if (libre < MIN_CAISSE_PMR - 0.005) {
    problems.push(
      `caisse PMR : ${libre.toFixed(2)} m de passage seulement, ${obstacle} en face`,
    );
  }
  // Espace de manœuvre devant le comptoir, tablette repliée.
  const comptoir = itemBoxes.find((b) => b.label.startsWith('Comptoir de caisse'));
  if (comptoir) {
    let devant = shell.x1 - comptoir.x1;
    for (const b of itemBoxes) {
      if (b === comptoir || b === pmr) continue;
      if (b.y1 <= comptoir.y0 + 0.005 || b.y0 >= comptoir.y1 - 0.005) continue;
      if (b.x0 < comptoir.x1) continue;
      devant = Math.min(devant, b.x0 - comptoir.x1);
    }
    console.log(`  manœuvre devant    ${devant.toFixed(2)} m   (minimum ${MIN_MANOEUVRE.toFixed(2)} m)`);
    if (devant < MIN_MANOEUVRE - 0.005) {
      problems.push(`caisse PMR : ${devant.toFixed(2)} m devant le comptoir, demi-tour impossible`);
    }
  }
}

if (dressed.length) {
  console.log('');
  console.log(`poteaux habillés   ${dressed.length}`);
  dressed.forEach((d) => console.log('   ' + d));
}

console.log('');
if (problems.length === 0) {
  console.log('✅ aucun conflit : poteaux, meubles, coque et ouvertures sont cohérents');
} else {
  console.log(`❌ ${problems.length} conflit(s) :`);
  problems.forEach((p) => console.log('   ' + p));
}
process.exit(problems.length === 0 && circ.narrowCount === 0 ? 0 : 1);
