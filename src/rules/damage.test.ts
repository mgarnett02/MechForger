import { describe, expect, it } from 'vitest';
import { addEquipment, newDesign } from './edit';
import { averageClusterHits, battleArmorDamage, damageByRange, damageProfiles, fighterDamage, hitChance, infantryDamage, protoMechDamage, vehicleDamage } from './damage';
import { addVehicleItem, newVehicle, setVehicleItemLocation } from './vehicle';
import { addFighterItem, newFighter } from './fighter';
import { addBAItem, newBattleArmor } from './battlearmor';
import { addProtoItem, newProtoMech } from './protomech';
import { computeInfantry, newInfantry } from './infantry';
import { AERO_AV } from './aeroAV';
import { getEquipment } from './equipment';
import type { MechDesign } from './types';

const withWeapons = (ids: string[], loc: 'CT' | 'LT' | 'RT' = 'LT', base: MechDesign = newDesign('3068')) =>
  ids.reduce((d, id) => addEquipment(d, id, loc), base);

describe('damage by range', () => {
  it('2d6 hit chances and cluster averages', () => {
    expect(hitChance(2)).toBe(1);
    expect(hitChance(4)).toBeCloseTo(33 / 36);
    expect(hitChance(8)).toBeCloseTo(15 / 36);
    expect(hitChance(13)).toBe(0);
    expect(averageClusterHits(20)).toBeCloseTo(457 / 36); // an LRM 20 lands about 12.7 missiles
    expect(averageClusterHits(2)).toBeCloseTo(51 / 36);
  });

  it('a medium laser at short, medium and long range', () => {
    const p = damageByRange(withWeapons(['medium-laser']), 10, false);
    expect(p.points).toHaveLength(9);
    expect(p.points[2].expected).toBeCloseTo(5 * 33 / 36); // 3 hexes: short, 4+
    expect(p.points[3].expected).toBeCloseTo(5 * 26 / 36); // 4 hexes: medium, 6+
    expect(p.points[8].expected).toBeCloseTo(5 * 15 / 36); // 9 hexes: long, 8+
    expect(p.points.every((x) => x.ideal === 5)).toBe(true);
  });

  it('minimum range, clusters, Streaks, rates of fire and slugs', () => {
    const lrm = damageByRange(withWeapons(['lrm-20']), 30, false).points;
    expect(lrm[0].expected).toBeCloseTo(hitChance(4 + 6) * 457 / 36); // 1 hex: 6 inside the minimum
    expect(lrm[6].expected).toBeCloseTo(hitChance(4) * 457 / 36);
    expect(lrm[6].ideal).toBe(20);
    const streak = damageByRange(withWeapons(['streak-srm-6']), 30, false).points;
    expect(streak[0].expected).toBeCloseTo(hitChance(4) * 12);
    expect(damageProfiles(getEquipment('uac-5')!)[0]).toMatchObject({ cluster: 2, heat: 2 });
    expect(damageProfiles(getEquipment('lb-10x')!)[0]).toMatchObject({ cluster: 1, damage: { short: 10 } });
    expect(damageProfiles(getEquipment('heavy-gauss-rifle')!)[0].damage).toEqual({ short: 25, medium: 20, long: 10 });
  });

  it('pulse lasers and a targeting computer hit more often', () => {
    const pulse = damageByRange(withWeapons(['medium-pulse-laser']), 10, false).points;
    expect(pulse[0].expected).toBeCloseTo(6 * hitChance(2));
    const tc = withWeapons(['large-laser', 'targeting-computer']);
    expect(damageByRange(tc, 10, false).points[0].expected).toBeCloseTo(8 * hitChance(3));
  });

  it('leaves out rear-facing, unallocated, melee and no-damage weapons', () => {
    let d = withWeapons(['medium-laser', 'tag', 'hatchet']);
    d = addEquipment(d, 'small-laser');
    d = { ...d, equipment: d.equipment.map((e) => (e.equipmentId === 'medium-laser' ? { ...e, rear: true } : e)) };
    const p = damageByRange(d, 10, false);
    expect(p.counted).toBe(0);
    expect(p.omitted.sort()).toEqual(['Medium Laser', 'Small Laser', 'TAG']);
  });

  it('heat-neutral fire picks the most damage the heat sinks can cool', () => {
    const d = withWeapons(['ppc', 'ppc', 'medium-laser', 'medium-laser']);
    const all = damageByRange(d, 13, false).points[2];
    const cool = damageByRange(d, 13, true).points[2];
    expect(all.heat).toBe(26);
    expect(cool.heat).toBeLessThanOrEqual(13);
    // 13 heat: one PPC (10) and one medium laser (3) beat two medium lasers (6).
    expect(cool.weapons.map((w) => w.name).sort()).toEqual(['Medium Laser', 'PPC']);
    expect(cool.heldBack).toBe(2);
    expect(cool.ideal).toBe(15);
  });
});

describe('damage by range for other unit types', () => {
  it('weapons without a long range (heavy machine guns) still count', () => {
    const p = damageByRange(withWeapons(['heavy-machine-gun'], 'LT', newDesign('3062')), 10, false).points;
    expect(p.map((x) => x.expected)).toEqual([3 * hitChance(4), 3 * hitChance(6)]);
  });

  it('combat vehicles count the front and turrets, not the sides or rear', () => {
    let v = newVehicle('3062');
    for (const [id, loc] of [['ac-20', 'TU'], ['medium-laser', 'FR'], ['large-laser', 'RR'], ['machine-gun', 'LS']] as const) {
      v = addVehicleItem(v, id);
      v = setVehicleItemLocation(v, v.equipment.at(-1)!.uid, loc);
    }
    const p = vehicleDamage(v);
    expect(p.points[2].expected).toBeCloseTo((20 + 5) * hitChance(4));
    expect(p.omitted.sort()).toEqual(['Large Laser', 'Machine Gun']);
    expect(p.heatBudget).toBeNull();
  });

  it('fighters fire by attack value on the space map, out to extreme range', () => {
    let f = newFighter('3062');
    for (const [id, loc] of [['large-laser', 'NOS'], ['medium-laser', 'AFT']] as const) {
      f = addFighterItem(f, id);
      f = { ...f, equipment: f.equipment.map((e, i) => (i === f.equipment.length - 1 ? { ...e, location: loc } : e)) };
    }
    const p = fighterDamage(f, 10, false);
    const av = AERO_AV['large-laser'];
    expect(p.points).toHaveLength(av[3] ? 25 : av[2] ? 20 : 12);
    expect(p.points[0].expected).toBeCloseTo(av[0] * hitChance(4));
    expect(p.points[7].expected).toBeCloseTo(av[1] * hitChance(6));
    expect(p.omitted).toEqual(['Medium Laser']);
  });

  it('battle armor squads roll on the Cluster Hits Table for their troopers', () => {
    let b = { ...newBattleArmor('3050'), squadSize: 4 };
    b = addBAItem(b, 'ISBAMediumLaser', 'RA');
    b = addBAItem(b, 'ISBASRM2', 'body');
    const p = battleArmorDamage(b).points;
    // 3 hexes: four lasers (cluster of 4 troopers) and eight SRM missiles (4 troopers × 2), all at 4+.
    expect(p[2].expected).toBeCloseTo(hitChance(4) * (averageClusterHits(4) * 5 + averageClusterHits(8) * 2));
    expect(p[2].ideal).toBe(4 * 5 + 8 * 2);
  });

  it('ProtoMechs and conventional infantry', () => {
    let pm = newProtoMech('3062');
    pm = addProtoItem(pm, 'CLStreakSRM4', 'TO');
    expect(protoMechDamage(pm).points[0].expected).toBeCloseTo(hitChance(4) * 8);
    const inf = newInfantry('3025');
    const s = computeInfantry(inf);
    const p = infantryDamage(inf).points;
    expect(p).toHaveLength(3); // assault rifle: range 1
    expect(p[0].ideal).toBe(Math.round(s.damagePerTrooper * s.troopers));
    expect(p[2].expected).toBeCloseTo(p[0].ideal * hitChance(8));
  });
});
