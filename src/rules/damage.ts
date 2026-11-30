import type { MechDesign } from './types';
import type { Equipment } from './equipment';
import { equipmentName, getEquipment, isDirectFire } from './equipment';
import { AERO_AV } from './aeroAV';
import type { MMItem } from './mmEquipment';
import { getMM, mmName } from './mmEquipment';
import type { VehicleDesign } from './vehicle';
import type { SupportVehicleDesign } from './support';
import type { StationaryDesign } from './stationary';
import type { FighterDesign } from './fighter';
import type { VesselDesign } from './vessel';
import type { ProtoMechDesign } from './protomech';
import type { BattleArmorDesign } from './battlearmor';
import type { InfantryDesign } from './infantry';
import { computeInfantry } from './infantry';

/**
 * Probable damage of a unit's weapons bearing on a target ahead, at every range, for the damage chart.
 *
 * Assumptions (Total Warfare): gunnery 4, no movement or terrain modifiers; range modifiers +0 / +2 / +4 at
 * short / medium / long (extreme range not used); +1 per hex inside a weapon's minimum range; pulse lasers −2
 * and a targeting computer −1 for direct-fire weapons. Missiles, cluster weapons and Ultra / Rotary autocannon
 * (at their highest rate of fire) land the average of the Cluster Hits Table; Streaks hit with every missile.
 * LB-X autocannon fire slugs; MMLs fire whichever ammunition does more. Rear-facing and unallocated weapons, melee
 * weapons and weapons that do no direct damage (artillery, Narc, TAG, AMS, machine gun arrays, …) are left out.
 */

/** Target number for the attack before range modifiers: gunnery skill 4. */
export const BASE_TO_HIT = 4;

/** Chance of rolling `target` or more on 2d6. */
export function hitChance(target: number): number {
  if (target <= 2) return 1;
  if (target > 12) return 0;
  let n = 0;
  for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) if (a + b >= target) n++;
  return n / 36;
}

/** Total Warfare's Cluster Hits Table: hits for each 2d6 roll (2 … 12), by weapon size. */
const CLUSTER_TABLE: Record<number, readonly number[]> = {
  2: [1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2],
  3: [1, 1, 1, 2, 2, 2, 2, 2, 3, 3, 3],
  4: [1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4],
  5: [1, 2, 2, 3, 3, 3, 3, 4, 4, 5, 5],
  6: [2, 2, 3, 3, 4, 4, 4, 5, 5, 6, 6],
  7: [2, 2, 3, 4, 4, 4, 4, 6, 6, 7, 7],
  8: [3, 3, 4, 4, 5, 5, 5, 6, 6, 8, 8],
  9: [3, 3, 4, 5, 5, 5, 5, 7, 7, 9, 9],
  10: [3, 3, 4, 6, 6, 6, 6, 8, 8, 10, 10],
  11: [4, 4, 5, 7, 7, 7, 7, 9, 9, 11, 11],
  12: [4, 4, 5, 8, 8, 8, 8, 10, 10, 12, 12],
  13: [4, 4, 5, 8, 8, 8, 8, 11, 11, 13, 13],
  14: [5, 5, 6, 9, 9, 9, 9, 11, 11, 14, 14],
  15: [5, 5, 6, 9, 9, 9, 9, 12, 12, 15, 15],
  16: [5, 5, 7, 10, 10, 10, 10, 13, 13, 16, 16],
  17: [5, 5, 7, 10, 10, 10, 10, 14, 14, 17, 17],
  18: [6, 6, 8, 11, 11, 11, 11, 14, 14, 18, 18],
  19: [6, 6, 8, 11, 11, 11, 11, 15, 15, 19, 19],
  20: [6, 6, 9, 12, 12, 12, 12, 16, 16, 20, 20],
  21: [7, 7, 9, 13, 13, 13, 13, 17, 17, 21, 21],
  22: [7, 7, 9, 14, 14, 14, 14, 18, 18, 22, 22],
  23: [7, 7, 10, 15, 15, 15, 15, 19, 19, 23, 23],
  24: [8, 8, 10, 16, 16, 16, 16, 20, 20, 24, 24],
  25: [8, 8, 10, 16, 16, 16, 16, 21, 21, 25, 25],
  26: [9, 9, 11, 17, 17, 17, 17, 21, 21, 26, 26],
  27: [9, 9, 11, 17, 17, 17, 17, 22, 22, 27, 27],
  28: [9, 9, 11, 17, 17, 17, 17, 23, 23, 28, 28],
  29: [10, 10, 12, 18, 18, 18, 18, 23, 23, 29, 29],
  30: [10, 10, 12, 18, 18, 18, 18, 24, 24, 30, 30],
  40: [12, 12, 18, 24, 24, 24, 24, 32, 32, 40, 40],
};
const ROLL_WAYS = [1, 2, 3, 4, 5, 6, 5, 4, 3, 2, 1];

/** Average hits on the Cluster Hits Table for a weapon of `size` (larger sizes add up columns, as MegaMek). */
export function averageClusterHits(size: number): number {
  if (size <= 1) return size;
  if (size > 40) return averageClusterHits(40) + averageClusterHits(size - 40);
  const col = CLUSTER_TABLE[size] ?? (size > 30 ? CLUSTER_TABLE[40].map((h) => (h * size) / 40) : null);
  if (!col) return size;
  return col.reduce((a, h, i) => a + h * ROLL_WAYS[i], 0) / 36;
}


/** Range brackets; extreme is used only by aerospace units. */
export type Bracket = 'short' | 'medium' | 'long' | 'extreme';
const BRACKET_MOD: Record<Bracket, number> = { short: 0, medium: 2, long: 4, extreme: 6 };

interface Range { min: number; short: number; medium: number; long: number; extreme?: number }

/** How a weapon delivers damage when it hits. */
interface Profile {
  /** Damage per hit at each range bracket; a bracket without damage is out of reach. */
  damage: Partial<Record<Bracket, number>>;
  /** Missiles / shots per attack, 1 for a single hit; damage is per missile / shot. */
  cluster: number;
  /** Every missile hits (Streak launchers). */
  allHit?: boolean;
  range: Range;
  heat: number;
}

/** A weapon the chart counts: its firing modes and its fixed to-hit modifier (pulse, targeting computer). */
export interface WeaponSource { uid: string; name: string; profiles: Profile[]; toHit: number }

const same = (n: number): Record<Bracket, number> => ({ short: n, medium: n, long: n, extreme: 0 });
const lastNumber = (s: string) => Number(/(\d+)(?!.*\d)/.exec(s)?.[1] ?? 1);

/** Firing modes of a weapon (an MML has two); none for weapons the chart leaves out. */
export function damageProfiles(eq: Equipment): Profile[] {
  const dmg = eq.damage ?? '';
  const range = eq.range;
  // Weapons without a long range (heavy machine guns) still count at short and medium range.
  if (!eq.isWeapon || eq.melee || !range || !(range.long || range.medium || range.short) || eq.artillery) return [];
  const base = { range, heat: eq.heat };
  let m: RegExpExecArray | null;
  if ((m = /^(\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)$/.exec(dmg))) {
    return [{ ...base, damage: { short: +m[1], medium: +m[2], long: +m[3] }, cluster: 1 }];
  }
  if ((m = /^(\d+) or (\d+)\/missile$/.exec(dmg))) {
    // MML: LRM ammunition (1 per missile, the listed ranges) or SRM ammunition (2 per missile, 3 / 6 / 9).
    const n = lastNumber(eq.name);
    return [
      { ...base, damage: same(+m[1]), cluster: n },
      { ...base, damage: same(+m[2]), cluster: n, range: { min: 0, short: 3, medium: 6, long: 9 } },
    ];
  }
  if ((m = /^(\d+(?:\.\d+)?)\/missile$/.exec(dmg))) {
    return [{ ...base, damage: same(+m[1]), cluster: lastNumber(eq.name), allHit: /streak/.test(eq.id) }];
  }
  if ((m = /^(\d+) \(cluster\)$/.exec(dmg))) {
    // LB-X autocannon fire slugs; other cluster weapons scatter N one-point pieces (SRMs two points each).
    if (/(^|-)lb-\d+x(-prototype)?$/.test(eq.id)) return [{ ...base, damage: same(+m[1]), cluster: 1 }];
    const srm = /srm/.test(eq.id);
    return [{ ...base, damage: same(srm ? 2 : 1), cluster: +m[1], allHit: /streak/.test(eq.id) }];
  }
  if ((m = /^(\d+) \(×(\d+)\)$/.exec(dmg))) {
    // Ultra and Rotary autocannon at full rate: each shot is one hit of the listed damage, at that much heat.
    return [{ ...base, damage: same(+m[1]), cluster: +m[2], heat: eq.heat * +m[2] }];
  }
  if ((m = /^(\d+)[–-](\d+)$/.exec(dmg))) return [{ ...base, damage: same(+m[2]), cluster: 1 }];
  if ((m = /^(\d+(?:\.\d+)?)(?: \+ (?:heat|shutdown))?$/.exec(dmg))) return [{ ...base, damage: same(+m[1]), cluster: 1 }];
  return [];
}

/** A catalog weapon as a source: pulse lasers −2, a targeting computer −1 for direct-fire weapons. */
function equipmentSource(uid: string, name: string, eq: Equipment, tc: boolean): WeaponSource {
  return { uid, name, profiles: damageProfiles(eq), toHit: (/pulse/.test(eq.id) ? -2 : 0) + (tc && isDirectFire(eq) ? -1 : 0) };
}

/** Aerospace ranges (space hexes): short 1–6, medium 7–12, long 13–20, extreme 21–25. */
const AERO_RANGE: Range = { min: 0, short: 6, medium: 12, long: 20, extreme: 25 };

/** A weapon fired by an aerospace unit: its attack value per bracket (already the average for cluster weapons). */
function aeroSource(uid: string, name: string, eq: Equipment): WeaponSource {
  const av = AERO_AV[eq.id];
  const profiles: Profile[] = av && av.some((v) => v > 0)
    ? [{ damage: { short: av[0], medium: av[1], long: av[2], extreme: av[3] }, cluster: 1, range: AERO_RANGE, heat: eq.heat }]
    : [];
  return { uid, name, profiles, toHit: /pulse/.test(eq.id) ? -2 : 0 };
}

/** Battle armor and ProtoMech weapons (MegaMek's definitions). `troopers` fire together (battle armor squads). */
function mmSource(uid: string, e: MMItem, troopers = 1): WeaponSource {
  const r = e.range;
  if (!r || !(r[3] || r[2] || r[1]) || e.flags.includes('F_NARC') || e.flags.includes('F_TAG')) return { uid, name: mmName(e), profiles: [], toHit: 0 };
  const range: Range = { min: r[0], short: r[1], medium: r[2], long: r[3] };
  const heat = e.heat ?? 0;
  let perHit = 0;
  let pieces = 1;
  let allHit = false;
  if (typeof e.damage === 'number') perHit = e.damage;
  else if (e.damage === 'by_cluster_table' && e.rackSize) {
    // Missiles: SRMs two points each, others one; Streaks hit with every missile.
    perHit = /srm|streak/i.test(e.name) ? 2 : 1;
    pieces = e.rackSize;
    allHit = /streak/i.test(e.name);
  }
  if (!perHit) return { uid, name: mmName(e), profiles: [], toHit: 0 };
  // A squad rolls on the Cluster Hits Table for its troopers (and their missiles); Streaks still hit fully per trooper.
  const profile: Profile = allHit
    ? { damage: same(perHit * pieces), cluster: troopers, range, heat }
    : { damage: same(perHit), cluster: troopers * pieces, range, heat };
  return { uid, name: mmName(e), profiles: [profile], toHit: /pulse/i.test(e.name) ? -2 : 0 };
}

/** The furthest hex a firing mode reaches: the end of its last bracket that does damage. */
function reach(p: Profile): number {
  const r = p.range;
  if (r.extreme && (p.damage.extreme ?? 0) > 0) return r.extreme;
  if (r.long && (p.damage.long ?? 0) > 0) return r.long;
  if (r.medium && (p.damage.medium ?? 0) > 0) return r.medium;
  return (p.damage.short ?? 0) > 0 ? r.short : 0;
}

function bracketAt(r: Range, hex: number): Bracket | null {
  if (hex <= r.short) return 'short';
  if (hex <= r.medium) return 'medium';
  if (r.long && hex <= r.long) return 'long';
  if (r.extreme && hex <= r.extreme) return 'extreme';
  return null;
}

export interface WeaponShot {
  uid: string;
  name: string;
  /** Expected damage, and damage if every shot and missile hits. */
  expected: number;
  ideal: number;
  heat: number;
  bracket: Bracket;
}

export interface RangePoint {
  hex: number;
  expected: number;
  ideal: number;
  /** Weapons fired at this range (in heat-neutral mode, the best set the heat sinks can cool). */
  weapons: WeaponShot[];
  /** Weapons in range that were held back to stay heat-neutral. */
  heldBack: number;
  heat: number;
}

export interface DamageProfile {
  points: RangePoint[];
  /** Weapons the chart counts, and those it leaves out (no direct damage, facing away or unallocated). */
  counted: number;
  omitted: string[];
  /** Heat the unit can dissipate per turn; null for units that do not track heat. */
  heatBudget: number | null;
}

/** The best expected damage within the heat budget (0/1 knapsack over whole heat points). */
function bestWithinHeat(shots: WeaponShot[], budget: number): WeaponShot[] {
  const cap = Math.max(0, Math.floor(budget));
  const free = shots.filter((s) => s.heat <= 0);
  const hot = shots.filter((s) => s.heat > 0);
  const best: { value: number; picks: number[] }[] = Array.from({ length: cap + 1 }, () => ({ value: 0, picks: [] }));
  hot.forEach((s, i) => {
    const h = Math.ceil(s.heat);
    for (let c = cap; c >= h; c--) {
      const v = best[c - h].value + s.expected;
      if (v > best[c].value + 1e-9) best[c] = { value: v, picks: [...best[c - h].picks, i] };
    }
  });
  return [...free, ...best[cap].picks.map((i) => hot[i])];
}

/**
 * Expected and ideal damage of the given weapons at every hex from 1 to the longest reach. With `heatNeutral`
 * (and a heat budget), each range fires only the weapons the heat sinks can dissipate, picked for the most damage.
 */
export function rangeDamage(sources: WeaponSource[], omitted: string[], heatBudget: number | null, heatNeutral: boolean): DamageProfile {
  const weapons = sources.filter((w) => w.profiles.length);
  omitted.push(...sources.filter((w) => !w.profiles.length).map((w) => w.name));
  const maxRange = Math.max(0, ...weapons.flatMap((w) => w.profiles.map(reach)));
  const points: RangePoint[] = [];
  for (let hex = 1; hex <= maxRange; hex++) {
    const shots: WeaponShot[] = [];
    for (const w of weapons) {
      let pick: WeaponShot | null = null;
      for (const p of w.profiles) {
        const bracket = bracketAt(p.range, hex);
        const perHit = bracket ? p.damage[bracket] ?? 0 : 0;
        if (!bracket || perHit <= 0) continue;
        const mod = BRACKET_MOD[bracket] + Math.max(0, p.range.min - hex + 1) + w.toHit;
        const chance = hitChance(BASE_TO_HIT + mod);
        const hits = p.cluster > 1 && !p.allHit ? averageClusterHits(p.cluster) : p.cluster;
        const shot = { uid: w.uid, name: w.name, expected: chance * hits * perHit, ideal: p.cluster * perHit, heat: p.heat, bracket };
        if (!pick || shot.expected > pick.expected) pick = shot;
      }
      if (pick) shots.push(pick);
    }
    const fired = heatNeutral && heatBudget !== null ? bestWithinHeat(shots, heatBudget) : shots;
    const sum = (k: 'expected' | 'ideal' | 'heat') => fired.reduce((a, s) => a + s[k], 0);
    points.push({
      hex, expected: sum('expected'), ideal: sum('ideal'), heat: sum('heat'),
      weapons: [...fired].sort((a, b) => b.expected - a.expected), heldBack: shots.length - fired.length,
    });
  }
  return { points, counted: weapons.length, omitted, heatBudget };
}

/** Catalog weapons of a unit: those mounted where `forward` says they bear on a target ahead. */
function catalogSources<T extends { uid: string; equipmentId: string }>(
  items: T[], forward: (item: T) => boolean, d: { mixedTech?: boolean }, aero = false,
): { sources: WeaponSource[]; omitted: string[] } {
  const tc = !aero && items.some((e) => getEquipment(e.equipmentId)?.variableWeight === 'targetingComputer' && forward(e));
  const sources: WeaponSource[] = [];
  const omitted: string[] = [];
  for (const item of items) {
    const eq = getEquipment(item.equipmentId);
    if (!eq?.isWeapon || eq.melee) continue;
    const name = equipmentName(eq, d as { mixedTech: boolean });
    if (!forward(item)) omitted.push(name);
    else sources.push(aero ? aeroSource(item.uid, name, eq) : equipmentSource(item.uid, name, eq, tc));
  }
  return { sources, omitted };
}

/** BattleMechs: forward-firing weapons (rear-facing and unallocated ones are left out). */
export function damageByRange(d: MechDesign, heatBudget: number, heatNeutral: boolean): DamageProfile {
  const { sources, omitted } = catalogSources(d.equipment, (e) => !!e.location && !e.rear, d);
  return rangeDamage(sources, omitted, heatBudget, heatNeutral);
}

/** Combat vehicles: the front, turrets and sponson turrets. */
export function vehicleDamage(d: VehicleDesign): DamageProfile {
  const { sources, omitted } = catalogSources(d.equipment, (e) => e.location === 'FR' || e.location === 'TU' || e.location === 'TU2' || !!e.sponson, d);
  return rangeDamage(sources, omitted, null, false);
}

/** Support vehicles: the front (or nose and wings), the turret and pintle mounts. */
export function supportDamage(d: SupportVehicleDesign): DamageProfile {
  const fwd = ['FR', 'TU', 'NO', 'LW', 'RW'];
  const { sources, omitted } = catalogSources(d.equipment, (e) => (!!e.location && fwd.includes(e.location)) || !!e.pintle, d);
  return rangeDamage(sources, omitted, null, false);
}

/** Gun emplacements and handheld weapons: every weapon. */
export function stationaryDamage(d: StationaryDesign): DamageProfile {
  const { sources, omitted } = catalogSources(d.equipment, () => true, d);
  return rangeDamage(sources, omitted, null, false);
}

/** Aerospace and conventional fighters: nose and forward-firing wing weapons, by attack value. */
export function fighterDamage(d: FighterDesign, heatBudget: number | null, heatNeutral: boolean): DamageProfile {
  const { sources, omitted } = catalogSources(d.equipment, (e) => (e.location === 'NOS' || e.location === 'LWG' || e.location === 'RWG') && !e.rear, d, true);
  return rangeDamage(sources, omitted, heatBudget, heatNeutral);
}

/** Small craft, DropShips and large craft: the nose and forward side arcs, by attack value (standard scale). */
export function vesselDamage(d: VesselDesign, heatBudget: number, heatNeutral: boolean): DamageProfile {
  const fwd = ['NOS', 'LS', 'RS', 'FLS', 'FRS'];
  const { sources, omitted } = catalogSources(d.equipment, (e) => !!e.location && fwd.includes(e.location) && !e.rear, d, true);
  return rangeDamage(sources, omitted, heatBudget, heatNeutral);
}

/** ProtoMechs: every forward-firing weapon. */
export function protoMechDamage(d: ProtoMechDesign): DamageProfile {
  const sources: WeaponSource[] = [];
  const omitted: string[] = [];
  for (const item of d.equipment) {
    const e = getMM(item.equipmentId);
    if (!e || (e.kind !== 'protoWeapon' && e.kind !== 'baWeapon')) continue;
    if (!item.location || item.rear) omitted.push(mmName(e));
    else sources.push(mmSource(item.uid, e));
  }
  return rangeDamage(sources, omitted, null, false);
}

/** Battle armor: each weapon fired by every trooper carrying it, the squad rolling on the Cluster Hits Table. */
export function battleArmorDamage(d: BattleArmorDesign): DamageProfile {
  const sources: WeaponSource[] = [];
  const omitted: string[] = [];
  for (const item of d.equipment) {
    const e = getMM(item.equipmentId);
    if (!e || (e.kind !== 'baWeapon' && e.kind !== 'infantryWeapon')) continue;
    if (!item.mount && !item.apm) omitted.push(mmName(e));
    else sources.push(mmSource(item.uid, e, item.trooper ? 1 : Math.max(1, d.squadSize)));
  }
  return rangeDamage(sources, omitted, null, false);
}

/**
 * Conventional infantry: the platoon's damage (troopers × damage per trooper) at its primary weapon's range
 * (short up to the weapon's range, medium to twice, long to three times), plus any field guns.
 */
export function infantryDamage(d: InfantryDesign): DamageProfile {
  const s = computeInfantry(d);
  const primary = getMM(d.primary);
  const r = primary?.infantryRange ?? 0;
  const sources: WeaponSource[] = [];
  const platoon = Math.round(s.damagePerTrooper * s.troopers);
  if (r > 0 && platoon > 0) {
    sources.push({
      uid: 'platoon', name: `Platoon (${s.troopers} troopers)`, toHit: 0,
      profiles: [{ damage: same(platoon), cluster: 1, range: { min: 0, short: r, medium: 2 * r, long: 3 * r }, heat: 0 }],
    });
  }
  for (const g of d.fieldGuns) {
    const eq = getEquipment(g.equipmentId);
    if (eq) sources.push(equipmentSource(g.uid, `${eq.name} (field gun)`, eq, false));
  }
  return rangeDamage(sources, [], null, false);
}
