/**
 * Tactical Mecha Hangar Bay — Articulated Mech, Logistics Bot & Bay Props
 *
 * 100% continuous `sdf.*` authoring using the shared `MECHA_HANGAR_PALETTE`
 * and coordinate constants from `./palette`.
 *
 * Exported builders:
 *   1. buildMechLower()    — Heavy bipedal tactical mech legs, splayed feet clamped on pad,
 *                            hydraulic pistons, armored knees, hip joints, waist turntable ring.
 *                            Local origin (0,0,0) at pad center, Z in [0, 15.2].
 *   2. buildMechUpper()    — ANIMATED #2: Sculpted chamfered torso, glowing cyan T-visor head,
 *                            chest reactor core, missile-pod shoulder, radar-antenna shoulder,
 *                            triple-barrel rotary autocannon arm, 3-finger manipulator claw arm,
 *                            rear thruster backpack. Strictly centered on exact waist pivot (0,0,0)!
 *   3. buildCargoBot()     — ANIMATED #4: Low-slung yellow-and-steel autonomous flatbed bot
 *                            carrying 3 glowing cyan energy cells in rack brackets.
 *   4. buildPowerCrates()  — Industrial power-cell rack, stacked olive ammo crates, fuel drums.
 *   5. buildWorkStand()    — Mobile maintenance scaffold w/ yellow grating deck, tool chest,
 *                            and twin warm amber overhead work-lamps (EMISSIVE).
 */

import { createSceneBuilder, sdf, type SdfNode } from '../../packages/core/src';
import type { AuthoredVolumeIR, Vec2 } from '../../packages/core/src';
import { MECHA_HANGAR_PALETTE } from './palette';

// ---------------------------------------------------------------------------
// Exact Continuous Geometry Helpers
// ---------------------------------------------------------------------------

function slab(
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  minZ: number,
  maxZ: number,
  opts?: { radius?: number; chamfer?: number; mat?: string },
): SdfNode {
  return sdf.transform(
    sdf.box([maxX - minX, maxY - minY, maxZ - minZ], opts),
    { pos: [(minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5] },
  );
}

function cylZ(
  cx: number,
  cy: number,
  z0: number,
  z1: number,
  rBot: number,
  rTop = rBot,
  mat?: string,
): SdfNode {
  return sdf.transform(sdf.cylinder(z1 - z0, rBot, rTop, { axis: 'Z', mat }), {
    pos: [cx, cy, (z0 + z1) * 0.5],
  });
}

function cylX(
  x0: number,
  x1: number,
  cy: number,
  cz: number,
  rBot: number,
  rTop = rBot,
  mat?: string,
): SdfNode {
  return sdf.transform(sdf.cylinder(x1 - x0, rBot, rTop, { axis: 'X', mat }), {
    pos: [(x0 + x1) * 0.5, cy, cz],
  });
}

function cylY(
  cx: number,
  y0: number,
  y1: number,
  cz: number,
  rBot: number,
  rTop = rBot,
  mat?: string,
): SdfNode {
  return sdf.transform(sdf.cylinder(y1 - y0, rBot, rTop, { axis: 'Y', mat }), {
    pos: [cx, (y0 + y1) * 0.5, cz],
  });
}

// ---------------------------------------------------------------------------
// Asset 1: Mech Lower Body (Legs + Feet + Hip Joints + Waist Turntable)
// Local origin (0, 0, 0) on pad surface, Z in [0, 15.2]
// ---------------------------------------------------------------------------

function makeMechLeg(side: -1 | 1): SdfNode {
  const lx = side * 5.2;
  const parts: SdfNode[] = [];

  // Heavy splayed armored foot clamped on pad (z = 0..2.2)
  parts.push(
    // Foot sole core
    slab(lx - 2.6, lx + 2.6, -3.5, 4.0, 0.0, 1.5, { chamfer: 0.5, mat: 'steelDark' }),
    // Twin splayed front toes
    slab(lx - 2.8, lx - 0.6, 2.0, 6.2, 0.0, 1.4, { chamfer: 0.5, mat: 'mechTeal' }),
    slab(lx + 0.6, lx + 2.8, 2.0, 6.2, 0.0, 1.4, { chamfer: 0.5, mat: 'mechTeal' }),
    // Yellow toe clamp bumper pads
    slab(lx - 2.5, lx - 0.9, 5.2, 6.2, 0.0, 1.0, { mat: 'hazardYellow' }),
    slab(lx + 0.9, lx + 2.5, 5.2, 6.2, 0.0, 1.0, { mat: 'hazardYellow' }),
    // Rear stabilizer heel spur
    slab(lx - 1.6, lx + 1.6, -5.5, -2.5, 0.0, 1.3, { chamfer: 0.5, mat: 'steelMid' }),
    // Ankle armored collar & pivot cylinder
    cylX(lx - 2.5, lx + 2.5, -0.5, 2.5, 1.6, 1.6, 'steelDark'),
    slab(lx - 2.2, lx + 2.2, -2.0, 2.0, 1.2, 3.4, { chamfer: 0.5, mat: 'mechTeal' }),
  );

  // Chunky armored lower leg / shin tilted slightly forward
  const shinOuter = slab(lx - 2.6, lx + 2.6, -2.8, 2.8, 2.8, 8.8, {
    chamfer: 0.6,
    mat: 'mechTeal',
  });
  const shinWithStripe = sdf.paint(shinOuter, {
    kind: 'inlay',
    mask: slab(lx - 3.0, lx + 3.0, 1.8, 3.2, 4.2, 5.4),
    mat: 'hazardYellow',
  });
  parts.push(
    shinWithStripe,
    // Front chamfered armored knee guard shield
    slab(lx - 2.4, lx + 2.4, 1.5, 4.2, 6.8, 10.6, { chamfer: 0.6, mat: 'mechTealLight' }),
    // Crimson knee decal band
    slab(lx - 1.8, lx + 1.8, 3.5, 4.3, 8.2, 9.2, { mat: 'crimson' }),
    // Exposed brushed titanium hydraulic knee pistons flanking inner/outer shin
    cylZ(lx + side * 2.5, 0.5, 2.8, 8.5, 0.65, 0.65, 'steelBright'),
    cylZ(lx - side * 2.2, -2.0, 3.0, 9.5, 0.7, 0.7, 'steelBright'),
    // Rear calf dark thruster vent pack
    slab(lx - 1.8, lx + 1.8, -4.2, -2.2, 4.5, 8.2, { chamfer: 0.5, mat: 'steelDark' }),
  );

  // Massive armored thigh block + outer hip pivot plate
  parts.push(
    // Knee ball-hinge drum
    cylX(lx - 2.8, lx + 2.8, 0.0, 9.0, 1.8, 1.8, 'steelDark'),
    // Thigh core angled inward cleanly to pelvis
    slab(lx - 2.5, lx + 2.5, -2.5, 2.5, 8.5, 13.8, { chamfer: 0.6, mat: 'mechTeal' }),
    slab(lx - 2.2, lx + 2.2, 1.2, 3.0, 10.0, 12.8, { mat: 'steelMid' }),
    // Steel hip axle connecting thigh to central pelvis
    cylX(side > 0 ? 1.5 : -5.5, side > 0 ? 5.5 : -1.5, -0.5, 12.2, 1.7, 1.7, 'steelDark'),
    // Outer hip armor disk cap
    cylX(
      side > 0 ? lx + 2.0 : lx - 3.0,
      side > 0 ? lx + 3.0 : lx - 2.0,
      -0.5,
      12.2,
      2.0,
      1.8,
      'steelMid',
    ),
  );

  return sdf.union(parts, 'hard');
}

function makeMechLowerNode(): SdfNode {
  const leftLeg = makeMechLeg(-1);
  const rightLeg = makeMechLeg(1);

  // Heavy pelvis/hip core + front armored codpiece + rear stabilizer + waist turntable ring
  const pelvis = sdf.union(
    [
      slab(-4.2, 4.2, -3.5, 3.5, 10.8, 14.2, { chamfer: 0.6, mat: 'steelDark' }),
      // Front angled olive-teal pelvis skirt plate w/ yellow caution stripe
      sdf.paint(
        slab(-3.0, 3.0, 1.5, 4.8, 9.5, 14.0, { chamfer: 0.6, mat: 'mechTeal' }),
        {
          kind: 'inlay',
          mask: slab(-3.5, 3.5, 4.0, 5.2, 12.0, 13.0),
          mat: 'hazardYellow',
        },
      ),
      // Side hip armor skirts
      slab(-6.5, -3.5, -2.8, 2.8, 12.2, 14.5, { chamfer: 0.5, mat: 'mechTealLight' }),
      slab(3.5, 6.5, -2.8, 2.8, 12.2, 14.5, { chamfer: 0.5, mat: 'mechTealLight' }),
      // Rear pelvis armor block
      slab(-3.8, 3.8, -5.0, -2.5, 10.5, 14.0, { chamfer: 0.5, mat: 'mechTeal' }),
      // Circular machined waist turntable ring (top strictly at local z = 15.2)
      cylZ(0, 0, 13.8, 15.2, 4.2, 4.0, 'steelMid'),
      cylZ(0, 0, 14.4, 15.2, 3.0, 3.0, 'steelDark'),
    ],
    'hard',
  );

  return sdf.union([leftLeg, rightLeg, pelvis], 'hard');
}

export function buildMechLower(): AuthoredVolumeIR {
  const b = createSceneBuilder(MECHA_HANGAR_PALETTE);
  const lowerPart = b.definePart('mech-lower', 'mechTeal', makeMechLowerNode());
  b.place(lowerPart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// Asset 2: Mech Upper Torso + Head + Shoulders + Arms + Backpack (ANIMATED #2)
// Strictly centered on exact waist pivot (0, 0, 0), local Z in [0.0, 18.5]
// ---------------------------------------------------------------------------

function makeMechUpperNode(): SdfNode {
  const parts: SdfNode[] = [];

  // 1. Armored abdomen / waist core column (sits cleanly on lower turntable ring!)
  parts.push(
    cylZ(0, 0, 0.0, 2.8, 3.4, 3.6, 'steelDark'),
    // Exposed vertical waist hydraulic pistons on flanks
    cylZ(-3.2, 0.8, 0.4, 3.4, 0.65, 0.65, 'steelBright'),
    cylZ(3.2, 0.8, 0.4, 3.4, 0.65, 0.65, 'steelBright'),
    cylZ(-2.8, -1.8, 0.4, 3.4, 0.65, 0.65, 'steelBright'),
    cylZ(2.8, -1.8, 0.4, 3.4, 0.65, 0.65, 'steelBright'),
  );

  // 2. Sculpted broad chamfered armored torso hull (+Y front!)
  const torsoBase = slab(-6.8, 6.8, -4.5, 5.2, 2.5, 10.6, {
    chamfer: 0.9,
    mat: 'mechTeal',
  });
  const torsoPainted = sdf.paint(torsoBase, {
    kind: 'inlay',
    mask: slab(-7.2, 7.2, 3.8, 5.8, 8.2, 9.4),
    mat: 'mechTealLight',
  });
  parts.push(
    torsoPainted,
    // Projecting armored chest breastplate
    slab(-4.8, 4.8, 3.5, 6.8, 4.2, 9.6, { chamfer: 0.8, mat: 'mechTeal' }),
    // Dark cockpit access hatch inset + glass upper viewport
    slab(-3.2, 3.2, 5.8, 7.0, 6.8, 8.8, { chamfer: 0.5, mat: 'glass' }),
    // Central recessed **glowing cyan reactor core** (bold iconic focal point!)
    slab(-2.5, 2.5, 5.5, 7.0, 4.0, 7.0, { chamfer: 0.5, mat: 'steelDark' }),
    cylY(0, 6.0, 7.5, 5.5, 1.8, 1.8, 'cyanGlow'),
    // Twin chest intake vent grilles w/ crimson warning accents
    slab(-5.8, -3.6, 4.2, 6.0, 4.6, 7.8, { chamfer: 0.5, mat: 'steelDark' }),
    slab(3.6, 5.8, 4.2, 6.0, 4.6, 7.8, { chamfer: 0.5, mat: 'steelDark' }),
    slab(-5.4, -4.0, 5.6, 6.4, 8.0, 9.0, { mat: 'crimson' }),
    slab(4.0, 5.4, 5.6, 6.4, 8.0, 9.0, { mat: 'crimson' }),
    // Heavy protective raised dorsal neck collar
    slab(-4.2, 4.2, -3.8, 2.8, 10.0, 11.6, { chamfer: 0.5, mat: 'steelDark' }),
  );

  // 3. Compact dark-shrouded armored head sensor unit with high-contrast glowing cyan T-visor!
  parts.push(
    slab(-2.5, 2.5, -1.5, 3.5, 11.0, 14.0, { chamfer: 0.5, mat: 'steelDark' }),
    // Upper olive-teal brow armor plate overhanging visor for intense contrast
    slab(-2.5, 2.5, -1.0, 4.0, 13.5, 14.5, { chamfer: 0.5, mat: 'mechTeal' }),
    // Iconic blazing glowing cyan T-visor!
    slab(-2.0, 2.0, 3.0, 4.0, 12.5, 13.5, { mat: 'cyanGlow' }),
    slab(-0.5, 0.5, 3.0, 4.0, 11.5, 12.5, { mat: 'cyanGlow' }),
    // Top crest ridge & side ear sensor stubs
    slab(-1.0, 1.0, -1.0, 2.5, 14.5, 15.5, { mat: 'hazardYellow' }),
    cylX(-3.5, 3.5, 0.5, 12.5, 0.9, 0.9, 'steelMid'),
  );

  // 4. Bulky asymmetric shoulder armor pods + missile rack + radar antenna
  // Left shoulder (-X): oversized chamfered pauldron w/ bold flat-wall hazard band (zero narrow-stripe flicker)
  const leftPauldron = sdf.paint(
    slab(-12.2, -6.2, -4.2, 4.2, 6.8, 12.6, { chamfer: 0.8, mat: 'mechTeal' }),
    {
      kind: 'inlay',
      mask: slab(-12.8, -5.8, -4.8, 4.8, 9.4, 11.2),
      mat: 'hazardYellow',
    },
  );
  parts.push(
    // Shoulder dark axle drum
    cylX(-8.5, -5.5, 0.0, 8.8, 2.0, 2.0, 'steelDark'),
    leftPauldron,
    // Mounted armored missile rack pod above left shoulder
    slab(-11.5, -6.5, -3.0, 3.0, 12.0, 16.0, { chamfer: 0.5, mat: 'steelDark' }),
    // Front 2x2 crimson warhead tips protruding cleanly from pod!
    cylY(-10.0, 2.0, 3.5, 15.0, 0.7, 0.6, 'crimsonGlow'),
    cylY(-8.0, 2.0, 3.5, 15.0, 0.7, 0.6, 'crimsonGlow'),
    cylY(-10.0, 2.0, 3.5, 13.0, 0.7, 0.6, 'crimsonGlow'),
    cylY(-8.0, 2.0, 3.5, 13.0, 0.7, 0.6, 'crimsonGlow'),
  );

  // Right shoulder (+X): layered chamfered pauldron + tall tactical radar antenna mast
  const rightPauldron = sdf.paint(
    slab(6.2, 12.2, -4.2, 4.2, 6.8, 12.6, { chamfer: 0.8, mat: 'mechTeal' }),
    {
      kind: 'inlay',
      mask: slab(6.0, 12.8, -4.8, 4.8, 9.8, 11.2),
      mat: 'hazardYellow',
    },
  );
  parts.push(
    cylX(5.5, 8.5, 0.0, 8.8, 2.0, 2.0, 'steelDark'),
    rightPauldron,
    // Shoulder comms mount & tall brushed steel whip antenna (reaches z = 18.2 -> clears crane at 39.0!)
    slab(7.8, 10.6, -3.2, -0.6, 12.2, 13.5, { mat: 'steelMid' }),
    cylZ(9.2, -1.9, 13.0, 17.6, 0.55, 0.5, 'steelBright'),
    sdf.transform(sdf.ellipsoid(0.68, 'amberGlow'), { pos: [9.2, -1.9, 18.0] }),
  );

  // 5. Left arm (-X): heavy rotary triple-barrel autocannon!
  parts.push(
    // Upper arm armor & hydraulic elbow drum
    slab(-11.0, -7.8, -1.8, 1.8, 3.2, 7.6, { chamfer: 0.5, mat: 'steelDark' }),
    cylX(-11.6, -7.2, 0.0, 3.4, 1.6, 1.6, 'steelMid'),
    // Bulky olive-teal forearm weapon housing + ammo drum
    slab(-12.2, -7.0, -2.5, 6.8, 1.8, 5.4, { chamfer: 0.6, mat: 'steelDark' }),
    slab(-12.6, -10.5, -1.0, 4.2, 2.5, 5.6, { chamfer: 0.5, mat: 'hazardYellow' }),
    // Perforated steel barrel shroud + twin/triple heavy rotary barrels protruding forward (+Y)!
    slab(-11.5, -7.5, 6.0, 8.5, 2.0, 5.0, { chamfer: 0.5, mat: 'steelMid' }),
    cylY(-10.5, 8.0, 12.0, 4.0, 0.7, 0.7, 'steelBright'),
    cylY(-8.5, 8.0, 12.0, 4.0, 0.7, 0.7, 'steelBright'),
    cylY(-9.5, 8.0, 12.0, 2.5, 0.7, 0.7, 'steelBright'),
    // Muzzle clamp ring
    slab(-11.5, -7.5, 10.5, 11.5, 2.0, 5.0, { mat: 'steelDark' }),
  );

  // 6. Right arm (+X): heavy industrial hydraulic manipulator claw!
  parts.push(
    slab(7.8, 11.0, -1.8, 1.8, 3.2, 7.6, { chamfer: 0.5, mat: 'steelDark' }),
    cylX(7.2, 11.6, 0.0, 3.4, 1.6, 1.6, 'steelMid'),
    // Forearm armored gauntlet w/ yellow safety stripe
    sdf.paint(
      slab(7.4, 11.8, -1.6, 5.8, 1.8, 5.4, { chamfer: 0.6, mat: 'mechTealLight' }),
      {
        kind: 'inlay',
        mask: slab(7.0, 12.2, 3.6, 4.8, 1.5, 5.8),
        mat: 'hazardYellow',
      },
    ),
    // Wrist rotary cuff
    cylY(9.6, 5.4, 7.0, 3.6, 1.8, 1.8, 'steelDark'),
    // Three chunky articulated hazard-yellow manipulator pincers
    slab(7.8, 9.0, 6.8, 10.0, 3.8, 5.0, { chamfer: 0.5, mat: 'hazardYellow' }),
    slab(10.2, 11.4, 6.8, 10.0, 3.8, 5.0, { chamfer: 0.5, mat: 'hazardYellow' }),
    slab(9.0, 10.2, 6.8, 10.0, 2.0, 3.2, { chamfer: 0.5, mat: 'hazardYellow' }),
  );

  // 7. Rear reactor thruster backpack (looks AWESOME from rear/angles too!)
  parts.push(
    slab(-5.6, 5.6, -7.8, -3.8, 3.6, 10.6, { chamfer: 0.7, mat: 'steelDark' }),
    slab(-5.2, -1.2, -8.5, -5.0, 4.6, 10.0, { chamfer: 0.5, mat: 'mechTeal' }),
    slab(1.2, 5.2, -8.5, -5.0, 4.6, 10.0, { chamfer: 0.5, mat: 'mechTeal' }),
    // Twin dorsal cooling exhaust stacks
    cylZ(-3.2, -6.5, 9.8, 12.8, 1.0, 0.9, 'steelMid'),
    cylZ(3.2, -6.5, 9.8, 12.8, 1.0, 0.9, 'steelMid'),
    // Recessed thruster exhaust bells with cyan reactor glow!
    cylY(-3.2, -9.2, -7.8, 5.8, 1.3, 1.0, 'steelDark'),
    cylY(3.2, -9.2, -7.8, 5.8, 1.3, 1.0, 'steelDark'),
    cylY(-3.2, -9.4, -8.4, 5.8, 0.85, 0.85, 'cyanGlow'),
    cylY(3.2, -9.4, -8.4, 5.8, 0.85, 0.85, 'cyanGlow'),
    // Yellow hazard bar across center backpack
    slab(-2.0, 2.0, -8.4, -7.2, 7.0, 8.2, { mat: 'hazardYellow' }),
  );

  return sdf.union(parts, 'hard');
}

export function buildMechUpper(): AuthoredVolumeIR {
  const b = createSceneBuilder(MECHA_HANGAR_PALETTE);
  const upperPart = b.definePart('mech-upper', 'mechTeal', makeMechUpperNode());
  b.place(upperPart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// Asset 3: Autonomous Logistics Cargo Bot (ANIMATED #4)
// Carries 3 glowing cyan energy cells in gunmetal racks; local Z in [0, 7.6]
// ---------------------------------------------------------------------------

function makeCargoBotNode(): SdfNode {
  const parts: SdfNode[] = [];

  // 4 chunky dark rubber/steel industrial wheels (bottom exact z = 0)
  for (const wx of [-4.6, 4.6]) {
    for (const wy of [-3.2, 3.2]) {
      parts.push(
        cylY(wx, wy - 0.8, wy + 0.8, 1.6, 1.6, 1.6, 'steelDark'),
        cylY(wx, wy - 1.0, wy + 1.0, 1.6, 0.8, 0.8, 'steelBright'),
      );
    }
  }

  // Low-slung industrial yellow-and-black hazard flatbed chassis (sharp edges + 4.0u stripes = zero shimmer)
  const chassis = sdf.paint(
    slab(-7.0, 7.0, -3.2, 3.2, 1.4, 3.6, { mat: 'hazardYellow' }),
    {
      kind: 'stripes',
      coord: 'x',
      width: 4.0,
      mats: ['hazardYellow', 'hazardBlack'],
    },
  );
  parts.push(
    chassis,
    // Steel flatbed deck plate
    slab(-6.5, 6.5, -3.5, 3.5, 3.0, 4.0, { mat: 'steelMid' }),
    // Front (+X) autonomous sensor nose cab + glass lidar + amber headlights
    slab(4.8, 7.4, -3.0, 3.0, 3.2, 5.8, { chamfer: 0.5, mat: 'steelDark' }),
    slab(6.4, 7.6, -2.2, 2.2, 4.2, 5.3, { mat: 'glass' }),
    slab(6.9, 7.7, -1.6, 1.6, 4.5, 5.1, { mat: 'cyanGlow' }),
    slab(6.9, 7.6, -2.6, -1.6, 2.2, 3.0, { mat: 'amberGlow' }),
    slab(6.9, 7.6, 1.6, 2.6, 2.2, 3.0, { mat: 'amberGlow' }),
    // Rear tail light bar
    slab(-7.3, -6.7, -2.4, 2.4, 2.4, 3.1, { mat: 'crimsonGlow' }),
  );

  // 3 glowing cyan cylindrical energy cells standing PROUD on flatbed inside low steel collars!
  for (const cx of [-4.2, -0.8, 2.6]) {
    parts.push(
      // Lower steel rack collar
      cylZ(cx, 0, 3.8, 5.0, 1.8, 1.8, 'steelDark'),
      // Bold glowing cyan plasma cell core towering above rack!
      cylZ(cx, 0, 4.6, 8.2, 1.5, 1.5, 'cyanGlow'),
      // Slim dark steel protective top cap ring (leaving glowing cyan top disk visible!)
      cylZ(cx, 0, 7.4, 8.0, 1.7, 1.7, 'steelDark'),
      cylZ(cx, 0, 7.8, 8.4, 1.35, 1.35, 'cyanGlow'),
    );
  }
  // Low side hazard bumper rails flanking the energy cells (doesn't occlude them!)
  parts.push(
    slab(-6.5, 4.8, -3.5, -2.5, 3.4, 4.4, { mat: 'hazardYellow' }),
    slab(-6.5, 4.8, 2.5, 3.5, 3.4, 4.4, { mat: 'hazardYellow' }),
  );

  return sdf.union(parts, 'hard');
}

export function buildCargoBot(): AuthoredVolumeIR {
  const b = createSceneBuilder(MECHA_HANGAR_PALETTE);
  const botPart = b.definePart('cargo-bot', 'hazardYellow', makeCargoBotNode());
  b.place(botPart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// Asset 4: Power Crates, Capacitor Rack & Fuel Drums (Reusable corner cluster)
// Local Z in [0, 10.2]
// ---------------------------------------------------------------------------

function makePowerCratesNode(): SdfNode {
  const parts: SdfNode[] = [];

  // 1. Heavy steel pallet base + olive-drab stacked armored supply crates
  parts.push(
    slab(-5.5, 5.5, -4.5, 4.5, 0.0, 0.8, { mat: 'steelDark' }),
    // Large lower supply crate w/ yellow hazard corners
    sdf.paint(
      slab(-5.0, 0.5, -3.5, 1.5, 0.8, 5.2, { chamfer: 0.5, mat: 'crateOlive' }),
      {
        kind: 'inlay',
        mask: slab(-5.5, 1.0, -4.0, 2.0, 2.5, 3.3),
        mat: 'hazardYellow',
      },
    ),
    // Stacked upper smaller ammo case
    slab(-4.5, 0.0, -3.0, 1.0, 5.2, 8.2, { chamfer: 0.5, mat: 'steelMid' }),
    slab(-3.8, -0.7, 0.5, 1.3, 6.2, 7.2, { mat: 'crimson' }),
  );

  // 2. Vertical power-cell capacitor rack with twin glowing cyan tubes!
  parts.push(
    slab(1.2, 5.2, -3.8, 0.2, 0.8, 9.6, { chamfer: 0.5, mat: 'steelDark' }),
    cylZ(2.2, 0.0, 2.0, 8.6, 0.9, 0.9, 'cyanGlow'),
    cylZ(4.2, 0.0, 2.0, 8.6, 0.9, 0.9, 'cyanGlow'),
    slab(1.0, 5.4, -4.0, 0.8, 9.0, 10.0, { chamfer: 0.5, mat: 'hazardYellow' }),
  );

  // 3. Two industrial fuel drums (one crimson, one yellow) in front
  const drum1 = sdf.paint(
    cylZ(-2.6, 2.8, 0.8, 5.6, 1.6, 1.6, 'crimson'),
    {
      kind: 'inlay',
      mask: cylZ(-2.6, 2.8, 2.6, 3.6, 2.0, 2.0),
      mat: 'steelBright',
    },
  );
  const drum2 = sdf.paint(
    cylZ(2.0, 2.8, 0.8, 5.6, 1.6, 1.6, 'hazardYellow'),
    {
      kind: 'inlay',
      mask: cylZ(2.0, 2.8, 2.6, 3.6, 2.0, 2.0),
      mat: 'hazardBlack',
    },
  );
  parts.push(drum1, drum2);

  return sdf.union(parts, 'hard');
}

export function buildPowerCrates(): AuthoredVolumeIR {
  const b = createSceneBuilder(MECHA_HANGAR_PALETTE);
  const cratesPart = b.definePart('power-crates', 'crateOlive', makePowerCratesNode());
  b.place(cratesPart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// Asset 5: Mobile Maintenance Work Stand w/ Warm Amber Work Lamps (EMISSIVE)
// Local Z in [0, 16.5]
// ---------------------------------------------------------------------------

function makeWorkStandNode(): SdfNode {
  const parts: SdfNode[] = [];

  // 4 locking caster wheels (bottom exact z = 0)
  for (const wx of [-4.0, 4.0]) {
    for (const wy of [-2.5, 2.5]) {
      parts.push(cylZ(wx, wy, 0.0, 1.2, 0.9, 0.9, 'steelDark'));
    }
  }

  // Steel base chassis frame & vertical scaffold legs
  parts.push(
    slab(-4.5, 4.5, -3.0, 3.0, 1.0, 2.0, { mat: 'steelDark' }),
    slab(-4.5, -3.5, -3.0, -2.0, 1.5, 11.5, { mat: 'steelMid' }),
    slab(3.5, 4.5, -3.0, -2.0, 1.5, 11.5, { mat: 'steelMid' }),
    slab(-4.5, -3.5, 2.0, 3.0, 1.5, 11.5, { mat: 'steelMid' }),
    slab(3.5, 4.5, 2.0, 3.0, 1.5, 11.5, { mat: 'steelMid' }),
  );

  // Rolling crimson tool chest tucked underneath the work platform
  parts.push(
    slab(-3.0, 2.2, -2.0, 2.0, 2.0, 6.2, { chamfer: 0.5, mat: 'crimson' }),
    slab(-2.4, 1.6, 1.6, 2.3, 4.8, 5.4, { mat: 'steelBright' }),
    slab(-2.4, 1.6, 1.6, 2.3, 3.4, 4.0, { mat: 'steelBright' }),
  );

  // Elevated yellow-bordered grating work platform (Z = 7.5..8.5)
  parts.push(
    sdf.paint(
      slab(-4.8, 4.8, -3.2, 3.2, 7.5, 8.6, { mat: 'steelMid' }),
      {
        kind: 'inlay',
        mask: sdf.subtract(
          slab(-5.2, 5.2, -3.6, 3.6, 7.5, 9.0),
          slab(-3.8, 3.8, -2.2, 2.2, 7.0, 9.5),
        ),
        mat: 'hazardYellow',
      },
    ),
    // Top safety guardrail
    slab(-4.8, 4.8, 2.2, 3.0, 11.0, 11.8, { mat: 'hazardYellow' }),
    slab(3.8, 4.6, -3.0, 3.0, 11.0, 11.8, { mat: 'hazardYellow' }),
  );

  // Twin tall floodlight masts with bold **warm amber work lamps** visible from camera (+Y & -X)!
  for (const wy of [-2.4, 2.4]) {
    parts.push(
      cylZ(-4.0, wy, 11.0, 15.6, 0.6, 0.55, 'steelDark'),
      // Angled floodlight bezel housing + warm amber glowing lenses facing both mech (-X) & camera (+Y)
      slab(-5.0, -2.6, wy - 1.4, wy + 1.4, 14.0, 16.6, { chamfer: 0.5, mat: 'steelDark' }),
      slab(-5.4, -4.4, wy - 1.0, wy + 1.0, 14.4, 16.2, { mat: 'amberGlow' }),
      slab(-4.6, -3.0, wy + 0.8, wy + 1.7, 14.4, 16.2, { mat: 'amberGlow' }),
      slab(-4.6, -3.0, wy - 1.0, wy + 1.0, 16.0, 16.9, { mat: 'amberGlow' }),
    );
  }

  return sdf.union(parts, 'hard');
}

export function buildWorkStand(): AuthoredVolumeIR {
  const b = createSceneBuilder(MECHA_HANGAR_PALETTE);
  const standPart = b.definePart('work-stand', 'steelMid', makeWorkStandNode());
  b.place(standPart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

/** Convenience helper returning the angled ladder/wedge type check import usage. */
export const _unusedVec2Ref: Vec2 | null = null;
