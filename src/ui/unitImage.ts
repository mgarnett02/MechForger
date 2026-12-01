import index from '../data/unitImages.json';
import type { AnyDesign } from './storage';
import { unitTypeOf } from './storage';
import type { MechDesign } from '../rules/types';
import type { VehicleDesign } from '../rules/vehicle';
import type { SupportVehicleDesign } from '../rules/support';
import type { VesselDesign } from '../rules/vessel';
import type { ProtoMechDesign } from '../rules/protomech';
import type { StationaryDesign } from '../rules/stationary';

/**
 * Unit pictures: MegaMek's top-down map icons (public/unit-images, fetched by tools/fetch-unit-images.mjs),
 * "MegaMek Data" by the MegaMek Development Team, CC BY-NC-SA 4.0.
 */
export const UNIT_IMAGE_CREDIT = 'Unit pictures: MegaMek Data by the MegaMek Development Team, CC BY-NC-SA 4.0.';

const EXACT = index.exact as Record<string, string>;
const CHASSIS = index.chassis as Record<string, string>;

/** How the picture was found: the exact model, its chassis, or a generic picture for the unit type. */
export type ImageMatch = 'exact' | 'chassis' | 'generic';

/** The generic picture MegaMek shows for a unit with none of its own. */
function genericKey(d: AnyDesign): string {
  switch (unitTypeOf(d)) {
    case 'mech': {
      const m = d as MechDesign;
      if (m.lam) return 'default_lam';
      if (m.config === 'quadvee') return 'default_quadvee';
      if (m.config === 'quad') return 'default_quad';
      if (m.config === 'tripod') return 'default_tripod';
      const t = m.tonnage;
      return t <= 15 ? 'default_ultra_light' : t <= 35 ? 'default_light' : t <= 55 ? 'default_medium' : t <= 75 ? 'default_heavy' : t <= 100 ? 'default_assault' : 'default_super_heavy';
    }
    case 'vehicle': {
      const v = d as VehicleDesign;
      switch (v.motive) {
        case 'tracked': return v.tonnage > 75 ? 'default_tracked_assault' : v.tonnage > 50 ? 'default_tracked_heavy' : 'default_tracked';
        case 'wheeled': return v.tonnage > 50 ? 'default_wheeled_heavy' : 'default_wheeled';
        case 'hover': case 'wige': return 'default_hover';
        case 'vtol': return 'default_vtol';
        case 'naval': return 'default_naval';
        case 'hydrofoil': return 'default_hydrofoil';
        case 'submarine': return 'default_submarine';
      }
      return 'default_tracked';
    }
    case 'support': {
      const s = d as SupportVehicleDesign;
      switch (s.svType) {
        case 'tracked': return 'default_tracked';
        case 'wheeled': return 'default_wheeled';
        case 'hover': case 'wige': return 'default_hover';
        case 'vtol': return 'default_vtol';
        case 'naval': return s.chassisMods.includes('submersible') ? 'default_submarine' : s.chassisMods.includes('hydrofoil') ? 'default_hydrofoil' : 'default_naval';
        case 'rail': return 'default_rail';
        default: return 'asf';
      }
    }
    case 'fighter': return 'asf';
    case 'vessel': {
      const v = d as VesselDesign;
      return v.vesselType === 'small-craft' ? 'small_craft_spheroid' : v.vesselType === 'dropship' ? (v.shape === 'aerodyne' ? 'leopard' : 'dropship_spheroid') : v.vesselType === 'space-station' ? 'unknown' : 'jumpship';
    }
    case 'battlearmor': return 'default_ba';
    case 'infantry': return 'default_infantry_platoon';
    case 'protomech': return (d as ProtoMechDesign).motion === 'quad' ? 'default_proto_quad' : 'default_proto';
    case 'stationary': return (d as StationaryDesign).kind === 'handheld' ? 'default_hhw' : 'default_gun_emplacement';
  }
}

const GENERIC_FILES: Record<string, string> = {
  asf: 'defaults/asf.png', small_craft_spheroid: 'defaults/small_craft_spheroid.png', dropship_spheroid: 'defaults/dropship_spheroid.png',
  leopard: 'defaults/leopard.png', jumpship: 'defaults/jumpship.png', unknown: 'defaults/unknown.png',
};

/** The picture for a design, matched as MegaMek does: exact "chassis model", then the chassis, then a generic one. */
export function unitImage(d: AnyDesign): { src: string; match: ImageMatch } {
  const chassis = d.chassis.trim().toLowerCase();
  const full = `${d.chassis} ${d.model}`.trim().toLowerCase();
  let file = EXACT[full];
  let match: ImageMatch = 'exact';
  if (!file) { file = CHASSIS[chassis] ?? EXACT[chassis]; match = 'chassis'; }
  if (!file) {
    const key = genericKey(d);
    file = EXACT[key] ?? GENERIC_FILES[key] ?? 'defaults/unknown.png';
    match = 'generic';
  }
  return { src: `${import.meta.env.BASE_URL}unit-images/${file.split('/').map(encodeURIComponent).join('/')}`, match };
}
