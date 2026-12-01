import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { unitImage } from './unitImage';
import { decodeMech, decodeVehicle, decodeSupport, decodeFighter, decodeVessel, decodeBattleArmor, decodeProtoMech, decodeInfantry, decodeStationary } from '../data/canonFormat';
import { newDesign } from '../rules/edit';

const DECODE: Record<string, (r: unknown) => Parameters<typeof unitImage>[0]> = {
  mechs: decodeMech, vehicles: decodeVehicle, support: decodeSupport, fighters: decodeFighter, vessels: decodeVessel,
  battlearmor: decodeBattleArmor, protomechs: decodeProtoMech, infantry: decodeInfantry, stationary: decodeStationary,
};
const fileOf = (src: string) => path.join(__dirname, '..', '..', 'public', 'unit-images', ...decodeURIComponent(src.replace(/^.*?unit-images\//, '')).split('/'));

describe('unit pictures', () => {
  it('every canon unit has a picture file (its own, its chassis or a generic one)', () => {
    const missing: string[] = [];
    let own = 0;
    let total = 0;
    for (const [file, decode] of Object.entries(DECODE)) {
      const units = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'canon', `${file}.json`), 'utf8')) as { n: string; d: unknown }[];
      for (const u of units) {
        const img = unitImage(decode(u.d));
        total++;
        if (img.match !== 'generic') own++;
        if (!fs.existsSync(fileOf(img.src))) missing.push(`${u.n}: ${img.src}`);
      }
    }
    expect(missing).toEqual([]);
    expect(own / total).toBeGreaterThan(0.9);
  });

  it('matches the exact model, then the chassis, then a generic picture', () => {
    const atlas = { ...newDesign(), chassis: 'Atlas', model: 'AS7-A', tonnage: 100 };
    expect(unitImage(atlas)).toMatchObject({ match: 'exact', src: expect.stringContaining('meks/Atlas_7A.png') });
    expect(unitImage({ ...atlas, model: 'AS7-ZZZ' })).toMatchObject({ match: 'chassis', src: expect.stringContaining('meks/Atlas.png') });
    expect(unitImage({ ...atlas, chassis: 'Brand New', model: 'BN-1' })).toMatchObject({ match: 'generic', src: expect.stringContaining('default_assault') });
  });
});
