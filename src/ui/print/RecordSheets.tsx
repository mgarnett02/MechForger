import type { ReactNode, RefObject } from 'react';
import type { AnyDesign } from '../storage';
import { unitImage } from '../unitImage';
import { useLayoutEffect, useRef, useState } from 'react';
import type { ArmorFacing, Location, MechDesign } from '../../rules/types';
import { LAM_TYPE_NAMES, TECH_BASE_NAMES, isIndustrial, isPatchwork, isQuad, isTripod, locationName } from '../../rules/types';
import { computeMech } from '../../rules/construction';
import { getEra } from '../../rules/eras';
import { ARMOR_NAMES, ENGINE_NAMES } from '../../rules/tables';
import { activeConfigName } from '../../rules/omni';
import { isActuatorId } from '../../rules/actuators';
import { mechBV, mechCost, supportBV, supportCost, vehicleBV, vehicleCost } from '../../rules/battleValue';
import type { SupportVehicleDesign } from '../../rules/support';
import {
  CHASSIS_MODS, SV_BAY_INFO, SV_ENGINE_NAMES, SV_LOCATION_NAMES, SV_TYPES, computeSupport, isLargeSupportTank, svItemWeight,
} from '../../rules/support';
import { COMPACT_LENGTH, getEquipment, shortEquipmentName } from '../../rules/equipment';
import type { FighterArc, FighterDesign } from '../../rules/fighter';
import { FIGHTER_ARMOR_NAMES, FIGHTER_ENGINE_LABELS, FIGHTER_LOCATION_NAMES, armorThreshold, computeFighter } from '../../rules/fighter';
import type { FighterWeaponRow } from '../../rules/recordSheet';
import { fighterSheetData } from '../../rules/recordSheet';
import { fighterBV, fighterCost } from '../../rules/battleValue';
import type { VesselArc, VesselDesign } from '../../rules/vessel';
import { BAY_INFO, VESSEL_ARMOR_NAMES, VESSEL_LOCATION_NAMES, VESSEL_TYPE_NAMES, armorThreshold as vesselThreshold, computeVessel, isLargeCraft, kfIntegrity } from '../../rules/vessel';
import { vesselSheetData } from '../../rules/recordSheet';
import { vesselBV, vesselCost } from '../../rules/battleValue';
import type { StationaryDesign } from '../../rules/stationary';
import { STATIONARY_KIND_NAMES, computeStationary, stationaryBV, stationaryCost, stationaryItemLabel } from '../../rules/stationary';
import type { ProtoItem, ProtoMechDesign } from '../../rules/protomech';
import { PROTO_ARMOR_LOCATIONS, PROTO_LOCATION_NAMES, PROTO_MOTION_NAMES, computeProtoMech, protoMaxArmor, protoMechBV, protoMechCost } from '../../rules/protomech';
import type { BAItem, BattleArmorDesign } from '../../rules/battlearmor';
import { BA_MOTION_NAMES, BA_WEIGHT_CLASS_NAMES, battleArmorBV, battleArmorCost, canMakeAntiMek, computeBattleArmor } from '../../rules/battlearmor';
import type { MMItem } from '../../rules/mmEquipment';
import { getMM, has, mmName } from '../../rules/mmEquipment';
import type { InfantryDesign } from '../../rules/infantry';
import { INFANTRY_MOTION_NAMES, SPECIALIZATION_NAMES, computeInfantry, damageTable, infantryBV, infantryCost } from '../../rules/infantry';
import type { AmmoRow, EquipmentRow, WeaponRow } from '../../rules/recordSheet';
import { AERO_HEAT_SCALE, CONSCIOUSNESS, HEAT_SCALE, ammoShots, mechSheetData, vehicleSheetData } from '../../rules/recordSheet';
import type { VehicleArmorLocation, VehicleDesign } from '../../rules/vehicle';
import { validate } from '../../rules/validation';
import { validateVehicle } from '../../rules/vehicle';
import { validateSupport } from '../../rules/support';
import { validateFighter } from '../../rules/fighter';
import { validateVessel } from '../../rules/vessel';
import { validateBattleArmor } from '../../rules/battlearmor';
import { validateStationary } from '../../rules/stationary';
import { validateProtoMech } from '../../rules/protomech';
import { validateInfantry } from '../../rules/infantry';
import {
  MOTIVE_TYPES, VEHICLE_ENGINE_LABELS, VEHICLE_LOCATION_NAMES, computeVehicle, hasSixFacings, turretName,
} from '../../rules/vehicle';

/*
 * Record sheets follow the familiar tabletop layout (data and weapons top left,
 * armor diagram top right, warrior data, critical hit table, heat data and heat
 * scale), drawn in MechForger's own style: no publisher artwork or logos.
 */

/** Tick boxes: circles for armor, squares for internal structure. */
function Pips({ count, kind }: { count: number; kind: 'armor' | 'structure' }) {
  return (
    <span className={`pips ${kind}`} aria-label={`${count} ${kind} points`}>
      {Array.from({ length: count }, (_, i) => <span key={i} />)}
    </span>
  );
}

/** Armor diagram plates: heavily armored locations print smaller dots so they pack inside the plate's shape. */
function plateDensity(armor: number): string {
  return armor > 60 ? 'denser' : armor > 30 ? 'dense' : '';
}

function Circles({ n }: { n: number }) {
  return <span className="rs-circles">{Array.from({ length: n }, (_, i) => <span key={i} />)}</span>;
}

/** A rounded, black-ruled panel with its title set into the top border. */
function Panel({ title, children, className = '' }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section className={`rs-panel ${className}`}>
      <h3 className="rs-panel-title">{title}</h3>
      {children}
    </section>
  );
}

/**
 * A labelled value. `wide`: a row of its own; `span`: a row of its own in an aligned data block, with the label in
 * the first label column and the value lined up under the values above.
 */
function Field({ label, value, wide, span }: { label: string; value?: ReactNode; wide?: boolean; span?: boolean }) {
  return (
    <div className={`rs-field ${wide ? 'wide' : ''} ${span ? 'span' : ''}`}>
      <span className="rs-label">{label}:</span>
      {/* A cost never breaks before "C-bills", so the aligned data columns keep it on one line. */}
      <span className="rs-value">{typeof value === 'string' ? value.replace(/ C-bills/g, ' C-bills') : value ?? ''}</span>
    </div>
  );
}

/** "Legal" or "Illegal" under the construction rules (the Illegal Design quirk is named when it applies). */
function Legality({ issues, quirk }: { issues: { severity: string }[]; quirk?: boolean }) {
  const legal = !issues.some((i) => i.severity === 'error');
  return <Field label="Construction" value={legal ? 'Legal' : quirk ? 'Illegal (Illegal Design quirk)' : 'Illegal'} />;
}

function rulesLevel(d: { era: MechDesign['era']; mixedTech: boolean; lam?: MechDesign['lam'] }): string {
  // Mixed tech and Land-Air 'Mechs are Advanced rules.
  return d.mixedTech || d.lam ? 'Advanced' : getEra(d.era)?.rulesLevel ?? '';
}

function techBase(d: { techBase: MechDesign['techBase']; mixedTech: boolean }): string {
  return d.mixedTech ? `Mixed (${TECH_BASE_NAMES[d.techBase]})` : TECH_BASE_NAMES[d.techBase];
}

function eraName(d: { era: MechDesign['era'] }): string {
  const e = getEra(d.era);
  return e ? `${e.name} (${e.year})` : d.era;
}

function Inventory({ rows, equipment, showHeat }: { rows: WeaponRow[]; equipment: EquipmentRow[]; showHeat: boolean }) {
  return (
    <div className="rs-inventory">
      <div className="rs-subtitle">Weapons &amp; Equipment Inventory <span>(hexes)</span></div>
      <table className={`rs-table ${rows.length + equipment.length > 12 ? 'dense denser' : rows.length + equipment.length > 8 ? 'dense' : ''}`}>
        <thead>
          <tr>
            <th>Qty</th><th className="left">Type</th><th>Loc</th>{showHeat && <th>Ht</th>}
            <th>Dmg</th><th>Min</th><th>Sht</th><th>Med</th><th>Lng</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td>{r.qty}</td><td className="left">{r.name}</td><td>{r.location}</td>{showHeat && <td>{r.heat}</td>}
              <td>{r.damage}</td><td>{r.min}</td><td>{r.short}</td><td>{r.medium}</td><td>{r.long}</td>
            </tr>
          ))}
          {equipment.map((r, i) => (
            <tr key={`e${i}`}>
              <td>{r.qty}</td><td className="left">{r.name}</td><td>{r.location}</td>{showHeat && <td>—</td>}
              <td>[E]</td><td>—</td><td>—</td><td>—</td><td>—</td>
            </tr>
          ))}
          {rows.length + equipment.length === 0 && (
            <tr><td colSpan={showHeat ? 9 : 8} className="rs-empty">No weapons or equipment</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

/** Shots up to which a bin prints a box per shot (machine gun bins: 100 per half ton, 200 per ton). */
const AMMO_BOXES_MAX = 200;

/**
 * Ammo bins: a small box per shot, in groups of ten lined up in columns; only bins over 200 shots get a write-in
 * counter. `groupsPerLine`: how many groups of ten fit across the sheet's ammunition panel.
 */
function AmmoTrack({ rows, groupsPerLine = 4 }: { rows: AmmoRow[]; groupsPerLine?: number }) {
  if (!rows.length) return <p className="rs-empty">No ammunition carried.</p>;
  const twoColumns = rows.length > 8;
  return (
    <ul className={`rs-ammo ${twoColumns ? 'two-columns' : ''}`}>
      {rows.map((r, i) => (
        <li key={i}>
          <span className="rs-ammo-name">{r.name} <span className="rs-muted">[{r.location}]</span></span>
          {r.shots <= AMMO_BOXES_MAX
            ? <AmmoBoxes shots={r.shots} groupsPerLine={twoColumns ? Math.max(1, Math.floor(groupsPerLine / 2)) : groupsPerLine} />
            : <span className="rs-write-in">Shots: ______ / {r.shots}</span>}
        </li>
      ))}
    </ul>
  );
}

/**
 * A box per shot in groups of ten, laid out in columns: a bin too long for one line is split over balanced lines
 * (100 shots, five groups a line: two lines of five) with its groups stacked in line.
 */
function AmmoBoxes({ shots, groupsPerLine }: { shots: number; groupsPerLine: number }) {
  const groups = Math.ceil(shots / 10);
  const lines = Math.ceil(groups / groupsPerLine);
  const perLine = Math.ceil(groups / lines);
  return (
    <span className="ammo-dots" aria-label={`${shots} shots`} style={{ gridTemplateColumns: `repeat(${perLine}, max-content)` }}>
      {Array.from({ length: groups }, (_, g) => (
        <span key={g} className="pips ammo-group">
          {Array.from({ length: Math.min(10, shots - g * 10) }, (_, j) => <span key={j} />)}
        </span>
      ))}
    </span>
  );
}

/**
 * Battle armor and ProtoMech ammunition: each bin is carried by every trooper (or ProtoMech) of the squad (or
 * Point), so each gets its own row of boxes, numbered like the armor rows.
 */
function UnitAmmoTrack({ bins, units }: { bins: { key: string; name: string; location: string; shots: number; only?: number }[]; units: number }) {
  if (!bins.length) return null;
  // Matching bins carried by single troopers (one Narc pod each, say) share an entry, a row per trooper.
  const merged: { key: string; name: string; location: string; shots: number; rows: number[] }[] = [];
  for (const b of bins) {
    const location = b.only ? b.location.replace(/ T\d+$/, '') : b.location;
    const same = b.only ? merged.find((m) => m.name === b.name && m.shots === b.shots && m.location === location && m.rows.length < units && m.key.startsWith('one:')) : undefined;
    if (same) same.rows.push(b.only!);
    else merged.push({ key: `${b.only ? 'one:' : ''}${b.key}`, name: b.name, location, shots: b.shots, rows: b.only ? [b.only] : Array.from({ length: units }, (_, u) => u + 1) });
  }
  return (
    <>
      <div className="rs-subtitle" style={{ marginTop: 4 }}>Ammunition <span>(per {units === 5 ? 'ProtoMech' : 'trooper'})</span></div>
      <ul className="rs-ammo rs-unit-ammo">
        {merged.map((b) => (
          <li key={b.key}>
            <span className="rs-ammo-name">{b.name} <span className="rs-muted">[{b.location}] · {b.shots} shot{b.shots === 1 ? '' : 's'}</span></span>
            <span className="rs-unit-ammo-rows">
              {/* Only the troopers carrying the bin get a row. */}
              {b.rows.map((n) => (
                <span key={n} className="rs-unit-ammo-row"><b>{n}</b><AmmoBoxes shots={b.shots} groupsPerLine={2} /></span>
              ))}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

/** Ground Combat Vehicle Critical Hits Table (Total Warfare), by the location hit. */
const VEHICLE_CRITS: [string, string, string, string, string][] = [
  ['2–5', 'No Critical Hit', 'No Critical Hit', 'No Critical Hit', 'No Critical Hit'],
  ['6', 'Driver Hit', 'Cargo/Infantry Hit', 'Weapon Malfunction', 'Stabilizer'],
  ['7', 'Weapon Malfunction', 'Weapon Malfunction', 'Cargo/Infantry Hit', 'Turret Jam'],
  ['8', 'Stabilizer', 'Crew Stunned', 'Stabilizer', 'Weapon Malfunction'],
  ['9', 'Sensors', 'Stabilizer', 'Weapon Destroyed', 'Turret Locks'],
  ['10', 'Commander Hit', 'Weapon Destroyed', 'Engine Hit', 'Weapon Destroyed'],
  ['11', 'Weapon Destroyed', 'Engine Hit', 'Ammunition**', 'Ammunition**'],
  ['12', 'Crew Killed', 'Fuel Tank*', 'Fuel Tank*', 'Turret Blown Off'],
];

/** VTOL Critical Hits Table (Total Warfare): the rotor column replaces the turret. */
const VTOL_CRITS: [string, string, string, string, string][] = [
  ['2–5', 'No Critical Hit', 'No Critical Hit', 'No Critical Hit', 'No Critical Hit'],
  ['6', 'Co-Pilot Hit', 'Weapon Malfunction', 'Weapon Malfunction', 'Rotor Damage'],
  ['7', 'Weapon Malfunction', 'Cargo/Infantry Hit', 'Cargo/Infantry Hit', 'Rotor Damage'],
  ['8', 'Stabilizer', 'Stabilizer', 'Stabilizer', 'Rotor Damage'],
  ['9', 'Sensors', 'Weapon Destroyed', 'Weapon Destroyed', 'Flight Stabilizer Hit'],
  ['10', 'Pilot Hit', 'Engine Hit', 'Engine Hit', 'Flight Stabilizer Hit'],
  ['11', 'Weapon Destroyed', 'Ammunition**', 'Ammunition**', 'Rotors Destroyed'],
  ['12', 'Crew Killed', 'Fuel Tank*', 'Fuel Tank*', 'Rotors Destroyed'],
];

function VehicleCritTable({ vtol }: { vtol?: boolean }) {
  return (
    <>
      <table className="rs-table rs-small-table">
        <thead><tr><th>2D6</th><th>Front</th><th>Side</th><th>Rear</th><th>{vtol ? 'Rotors' : 'Turret'}</th></tr></thead>
        <tbody>{(vtol ? VTOL_CRITS : VEHICLE_CRITS).map(([roll, ...cells]) => <tr key={roll}><td>{roll}</td>{cells.map((c, i) => <td key={i}>{c}</td>)}</tr>)}</tbody>
      </table>
      <p className="rs-note">*Engine Hit without an I.C.E. or fuel cell engine. **Weapon Destroyed if no ammunition.</p>
    </>
  );
}

/** Ground Combat Vehicle Hit Location Table (Total Warfare), one row per attack direction, rolls 2–12 across. */
const VEHICLE_HIT_LOCATIONS: [string, string[]][] = [
  ['Front', ['Front (crit)*', 'Front†', 'Front†', 'Right Side†', 'Front', 'Front', 'Front', 'Left Side†', 'Turret', 'Turret', 'Turret (crit)*']],
  ['Rear', ['Rear (crit)*', 'Rear†', 'Rear†', 'Left Side†', 'Rear', 'Rear', 'Rear', 'Right Side†', 'Turret', 'Turret', 'Turret (crit)*']],
  ['Side', ['Side (crit)*', 'Side†', 'Front†', 'Front†', 'Side', 'Side', 'Side (crit)*', 'Rear†', 'Turret', 'Turret', 'Turret (crit)*']],
];

/** VTOL Hit Location Table (Total Warfare): rotor hits in place of turret hits and motive damage. */
const VTOL_HIT_LOCATIONS: [string, string[]][] = [
  ['Front', ['Front (crit)*', 'Rotors', 'Rotors', 'Right Side', 'Front', 'Front', 'Front', 'Left Side', 'Rotors', 'Rotors', 'Rotors (crit)*']],
  ['Rear', ['Rear (crit)*', 'Rotors', 'Rotors', 'Left Side', 'Rear', 'Rear', 'Rear', 'Right Side', 'Rotors', 'Rotors', 'Rotors (crit)*']],
  ['Side', ['Side (crit)*', 'Rotors', 'Rotors', 'Front', 'Side', 'Side', 'Side (crit)*', 'Rear', 'Rotors', 'Rotors', 'Rotors (crit)*']],
];

function VehicleHitLocationTable({ vtol }: { vtol?: boolean }) {
  return (
    <>
      <table className="rs-table rs-small-table rs-hitloc-table">
        <thead><tr><th className="left">Attack</th>{[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => <th key={n}>{n}</th>)}</tr></thead>
        <tbody>{(vtol ? VTOL_HIT_LOCATIONS : VEHICLE_HIT_LOCATIONS).map(([dir, cells]) => <tr key={dir}><td className="left"><b>{dir}</b></td>{cells.map((c, i) => <td key={i}>{c}</td>)}</tr>)}</tbody>
      </table>
      <p className="rs-note">
        {vtol
          ? 'Side: the side attacked. *Roll on the Critical Hits Table. Rotor hits strike the rotor armor.'
          : 'Side: the side attacked. *Roll on the Critical Hits Table. †Roll on the Motive System Damage Table. No turret: hits go to the attacked side.'}
      </p>
    </>
  );
}

/**
 * Vehicle sheets: whether the rules tables must move to a page of their own because the sheet would not fit on one
 * page with them. Checked again whenever the paper size changes (not while printing, which uses the screen's choice).
 */
function useTablesApart(): [RefObject<HTMLElement>, boolean] {
  const ref = useRef<HTMLElement>(null);
  const [apart, setApart] = useState(false);
  const paperHeight = useRef(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => {
      if (window.matchMedia('print').matches) return;
      const min = parseFloat(getComputedStyle(el).minHeight) || 0;
      if (min !== paperHeight.current) {
        paperHeight.current = min;
        // A new paper size: try the tables on the sheet again.
        if (apart) { setApart(false); return; }
      }
      if (!apart && min > 0 && el.offsetHeight > min + 1) setApart(true);
    };
    check();
    const observer = new ResizeObserver(check);
    observer.observe(el);
    return () => observer.disconnect();
  }, [apart]);
  return [ref, apart];
}

/** The rules tables on a page of their own, for a vehicle sheet too full to hold them. */
function VehicleTablesPage({ kind, name, children }: { kind: string; name: string; children: ReactNode }) {
  return (
    <article className="record-sheet vehicle">
      <SheetHeader kind={`${kind} Tables`} name={name} />
      <div className="rs-tables-page">{children}</div>
      <Footer />
    </article>
  );
}

/**
 * The hit location, critical hits and (ground and naval) motive system damage tables for a vehicle sheet, as panels
 * in a `with-tables` grid. `motive`: the Motive System Damage Table's motive type, or null (VTOLs) for none.
 */
function VehicleTablePanels({ vtol, motive, motiveLabel }: { vtol: boolean; motive: string | null; motiveLabel: string }) {
  return (
    <>
      <Panel title="Hit Location Table" className="area-hitloc">
        <VehicleHitLocationTable vtol={vtol} />
      </Panel>
      <Panel title="Critical Hits Table" className="area-crittable">
        <VehicleCritTable vtol={vtol} />
      </Panel>
      {motive !== null && (
        <Panel title="Motive System Damage Table" className="area-motive">
          <MotiveDamageTable motive={motive} label={motiveLabel} />
        </Panel>
      )}
    </>
  );
}

/** Motive System Damage Table (Total Warfare): the roll's modifiers by the vehicle's motive type. */
const MOTIVE_MODIFIER: Partial<Record<string, number>> = { tracked: 0, naval: 0, submarine: 0, wheeled: 2, hover: 3, hydrofoil: 3, wige: 4 };

function MotiveDamageTable({ motive, label }: { motive: string; label: string }) {
  const mod = MOTIVE_MODIFIER[motive];
  return (
    <>
      <table className="rs-table rs-small-table">
        <thead><tr><th>2D6</th><th className="left">Effect</th></tr></thead>
        <tbody>
          <tr><td>2–5</td><td className="left">No effect</td></tr>
          <tr><td>6–7</td><td className="left">Minor damage: +1 to Driving Skill rolls</td></tr>
          <tr><td>8–9</td><td className="left">Moderate damage: −1 Cruising MP, +2 to Driving Skill rolls</td></tr>
          <tr><td>10–11</td><td className="left">Heavy damage: half Cruising MP (round up), +3 to Driving Skill rolls</td></tr>
          <tr><td>12+</td><td className="left">Major damage: no movement for the rest of the game</td></tr>
        </tbody>
      </table>
      <p className="rs-note">
        Modifiers: hit from the rear +1, from a side +2{mod !== undefined ? `; ${label} +${mod}` : ''}.
      </p>
    </>
  );
}

/**
 * The unit's picture (MegaMek's top-down icon) in the corner of its data panel, beside the Type and movement
 * lines. Sheets only show a picture of the unit itself (its model or chassis), not a generic one.
 */
function SheetPicture({ design }: { design: AnyDesign }) {
  const img = unitImage(design);
  if (img.match === 'generic') return null;
  return <img className="rs-unit-picture" src={img.src} alt="" />;
}

function SheetHeader({ kind, name }: { kind: string; name: string }) {
  return (
    <header className="rs-header">
      <div className="rs-title">{kind}</div>
      <div className="rs-name">{name}</div>
    </header>
  );
}

/** The heat level / effects table of a heat data panel. */
function HeatTable({ scale }: { scale: Record<number, string> }) {
  return (
    <table className="rs-heat-table">
      <thead><tr><th>Heat Level*</th><th className="left">Effects</th></tr></thead>
      <tbody>
        {Object.keys(scale).map(Number).sort((a, b) => b - a).map((h) => (
          <tr key={h}><td>{h}</td><td className="left">{scale[h]}</td></tr>
        ))}
      </tbody>
    </table>
  );
}

/** The 0–30 heat scale column beside the heat data (levels with an effect shaded). */
function HeatScale({ scale }: { scale: Record<number, string> }) {
  return (
    <div className="rs-heat-scale area-scale" aria-label="Heat scale">
      <div className="rs-scale-title">Heat Scale</div>
      <div className="rs-scale-overflow">Overflow</div>
      {Array.from({ length: 31 }, (_, i) => 30 - i).map((h) => (
        <div key={h} className={`rs-scale-cell ${scale[h] ? 'effect' : ''}`}>{h}</div>
      ))}
    </div>
  );
}

/** External stores: ten write-in boxes for the ordnance carried, with the codes to write in them. */
const STORE_CODES: [string, string][] = [['HE', 'High Explosive'], ['LG', 'Laser Guided'], ['C', 'Cluster'], ['RL', 'Rocket Launcher']];

function ExternalStores() {
  return (
    <>
      <div className="rs-stores">{Array.from({ length: 10 }, (_, i) => <span key={i} />)}</div>
      <div className="rs-stores-key">
        {STORE_CODES.map(([code, name]) => <span key={code}><b>{code}</b> – {name}</span>)}
      </div>
    </>
  );
}

/**
 * The advanced movement compass: a hex with its six directions A–F (A straight ahead, clockwise), each with a box
 * to write the velocity in that direction.
 */
function MovementCompass() {
  const r = 26;
  const cx = 60;
  const cy = 52;
  // Flat-topped hex (BattleTech map hexes): corners at 0°, 60°, … ; facing A is the top edge.
  const corners = Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 3) * i;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  });
  const faces = 'ABCDEF'.split('').map((letter, i) => {
    const a = -Math.PI / 2 + (Math.PI / 3) * i; // edge midpoints, from the top, clockwise
    return { letter, x: Math.cos(a), y: Math.sin(a) };
  });
  return (
    <svg className="rs-compass" viewBox="0 0 120 104" role="img" aria-label="Advanced movement compass, directions A to F">
      <polygon points={corners.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')} fill="#fff" stroke="#111" strokeWidth="1.5" />
      {faces.map(({ letter, x, y }) => (
        <line key={letter} x1={cx} y1={cy} x2={cx + x * r * 0.87} y2={cy + y * r * 0.87} stroke="#999" strokeWidth="0.8" />
      ))}
      <circle cx={cx} cy={cy} r="2" fill="#111" />
      {faces.map(({ letter, x, y }) => {
        const lx = cx + x * (r * 0.87 + 9);
        const ly = cy + y * (r * 0.87 + 9);
        const bx = cx + x * (r * 0.87 + 23);
        const by = cy + y * (r * 0.87 + 21);
        return (
          <g key={letter}>
            <text x={lx} y={ly} textAnchor="middle" dominantBaseline="central" fontSize="9" fontWeight="700">{letter}</text>
            <rect x={bx - 7} y={by - 6} width="14" height="12" fill="#fff" stroke="#111" strokeWidth="1" />
          </g>
        );
      })}
    </svg>
  );
}

/** A velocity record for ten turns, from `first`. */
function VelocityRecord({ first }: { first: number }) {
  const cells = () => Array.from({ length: 10 }, (_, i) => <td key={i} />);
  return (
    <table className="rs-velocity">
      <tbody>
        <tr><th>Turn #</th>{Array.from({ length: 10 }, (_, i) => <td key={i}>{first + i}</td>)}</tr>
        <tr><th>Thrust</th>{cells()}</tr>
        <tr><th>Velocity</th>{cells()}</tr>
        <tr><th>Effective Velocity</th>{cells()}</tr>
        <tr><th>Altitude</th>{cells()}</tr>
      </tbody>
    </table>
  );
}

function Footer() {
  return <footer className="rs-footer">Record sheet generated by MechForger · {new Date().toLocaleDateString()}</footer>;
}

// ---------------------------------------------------------------------------
// BattleMech
// ---------------------------------------------------------------------------

const BODY: { loc: Location; area: string }[] = [
  { loc: 'HD', area: 'hd' }, { loc: 'LA', area: 'la' }, { loc: 'LT', area: 'lt' }, { loc: 'CT', area: 'ct' },
  { loc: 'RT', area: 'rt' }, { loc: 'RA', area: 'ra' }, { loc: 'LL', area: 'll' }, { loc: 'RL', area: 'rl' },
  { loc: 'CL', area: 'cl' },
];

const REAR: [string, ArmorFacing][] = [['Left Torso Rear', 'LTR'], ['Center Torso Rear', 'CTR'], ['Right Torso Rear', 'RTR']];

/**
 * A humanoid (or four-legged) figure of pip clusters, one plate per location. With `rear` (the armor figure),
 * the rear torso plates sit directly under their torsos and the legs drop to the bottom row.
 */
function MechFigure({ design, values, kind, rear }: {
  design: MechDesign; values: Record<Location, number>; kind: 'armor' | 'structure'; rear?: Record<ArmorFacing, number>;
}) {
  return (
    <div className={`rs-mech-figure ${kind} ${isQuad(design) ? 'quad' : isTripod(design) ? 'tripod' : ''} ${rear ? 'with-rear' : ''} ${design.tonnage > 100 ? 'dense' : ''}`}>
      {/* The armor diagram's empty top-left cells, beside the head, hold the unit's picture, sized to fit them. */}
      {kind === 'armor' && <div className="rs-figure-picture"><SheetPicture design={design} /></div>}
      {BODY.filter(({ loc }) => loc !== 'CL' || isTripod(design)).map(({ loc, area }) => (
        <div key={loc} className={`rs-plate plate-${area}`} style={{ gridArea: area }}>
          <div className="rs-plate-label">{locationName(design, loc)} <b>({values[loc]})</b></div>
          <Pips count={values[loc]} kind={kind} />
        </div>
      ))}
      {rear && REAR.map(([label, f]) => (
        <div key={f} className={`rs-plate plate-${f.toLowerCase()}`} style={{ gridArea: f.toLowerCase() }}>
          <div className="rs-plate-label">{label} <b>({rear[f]})</b></div>
          <Pips count={rear[f]} kind="armor" />
        </div>
      ))}
    </div>
  );
}

/** BattleMech Hit Location Table (Total Warfare), 2D6: [left side, front / rear, right side]; * = critical chance. */
const MECH_HIT_LOCATIONS: [number, Location, Location, Location, boolean][] = [
  [2, 'LT', 'CT', 'RT', true], [3, 'LL', 'RA', 'RL', false], [4, 'LA', 'RA', 'RA', false], [5, 'LA', 'RL', 'RA', false],
  [6, 'LL', 'RT', 'RL', false], [7, 'LT', 'CT', 'RT', false], [8, 'CT', 'LT', 'CT', false], [9, 'RT', 'LL', 'LT', false],
  [10, 'RA', 'LA', 'LA', false], [11, 'RL', 'LA', 'LL', false], [12, 'HD', 'HD', 'HD', false],
];
/** Punch Location Table (Total Warfare), 1D6. */
const PUNCH_LOCATIONS: [string, Location, Location, Location][] = [
  ['1', 'LT', 'LA', 'RT'], ['2', 'LT', 'LT', 'RT'], ['3', 'CT', 'CT', 'CT'], ['4', 'LA', 'RT', 'RA'], ['5', 'LA', 'RA', 'RA'], ['6', 'HD', 'HD', 'HD'],
];
/** Kick Location Table (Total Warfare), 1D6. */
const KICK_LOCATIONS: [string, Location, Location, Location][] = [['1–3', 'LL', 'RL', 'RL'], ['4–6', 'LL', 'LL', 'RL']];

/** The hit location, punch and kick tables, side by side (location names as the sheet shows them, e.g. quad legs). */
/** Quad legs, shortened to fit the hit tables' columns. */
const QUAD_SHORT: Partial<Record<Location, string>> = { LA: 'Front L. Leg', RA: 'Front R. Leg', LL: 'Rear L. Leg', RL: 'Rear R. Leg' };

function MechHitTables({ design }: { design: MechDesign }) {
  const name = (l: Location) => (isQuad(design) && QUAD_SHORT[l]) || locationName(design, l);
  const head = (roll: string) => <thead><tr><th>{roll}</th><th>Left Side</th><th>Front / Rear</th><th>Right Side</th></tr></thead>;
  return (
    <div className="rs-mech-hit-tables">
      <div>
        <div className="rs-subtitle">Hit Location <span>(* critical chance)</span></div>
        <table className="rs-table rs-mech-hit-table">
          {head('2D6')}
          <tbody>
            {MECH_HIT_LOCATIONS.map(([roll, l, f, r, crit]) => (
              <tr key={roll}><td>{roll}{crit ? '*' : ''}</td>{[l, f, r].map((x, i) => <td key={i}>{name(x)}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
      <div>
        <div className="rs-subtitle">Punch Location</div>
        <table className="rs-table rs-mech-hit-table">
          {head('1D6')}
          <tbody>{PUNCH_LOCATIONS.map(([roll, ...ls]) => <tr key={roll}><td>{roll}</td>{ls.map((x, i) => <td key={i}>{name(x)}</td>)}</tr>)}</tbody>
        </table>
        <div className="rs-subtitle" style={{ marginTop: 5 }}>Kick Location</div>
        <table className="rs-table rs-mech-hit-table">
          {head('1D6')}
          <tbody>{KICK_LOCATIONS.map(([roll, ...ls]) => <tr key={roll}><td>{roll}</td>{ls.map((x, i) => <td key={i}>{name(x)}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </div>
  );
}

const CRIT_ORDER: Location[][] = [['LA', 'HD', 'RA'], ['LT', 'CT', 'RT'], ['LL', '' as Location, 'RL']];
/** Tripods: the center leg takes the middle of the bottom row; the damage boxes move under the head. */
const TRIPOD_CRIT_ORDER: Location[][] = [['LA', 'HD', 'RA'], ['LT', 'CT', 'RT'], ['LL', 'CL', 'RL']];

export function MechRecordSheet({ design }: { design: MechDesign }) {
  const s = computeMech(design);
  const data = mechSheetData(design);
  const config = activeConfigName(design);
  const hsType = design.heatSinkType === 'double' ? (design.laserHeatSinks ? 'Laser' : 'Double') : design.compactHeatSinks ? 'Compact' : 'Single';
  const engine = ENGINE_NAMES[design.engineType];
  const name = `${design.chassis} ${design.model}`.trim() || 'Unnamed';
  const structure = s.structure ?? { HD: 0, CT: 0, LT: 0, RT: 0, LA: 0, RA: 0, LL: 0, RL: 0, CL: 0 };

  const critOrder = isTripod(design) ? TRIPOD_CRIT_ORDER : CRIT_ORDER;
  const [sheetRef, tablesApart] = useTablesApart();
  const kind = design.lam ? "Land-Air 'Mech Record Sheet" : isIndustrial(design) ? 'IndustrialMech Record Sheet' : 'BattleMech Record Sheet';
  const damageBoxes = (
    <div className="rs-crit-damage">
      <div><span>Engine Hits</span><Circles n={3} /></div>
      <div><span>Gyro Hits</span><Circles n={design.gyroType === 'heavy-duty' || design.gyroType === 'superheavy' ? 3 : 2} /></div>
      <div><span>Sensor Hits</span><Circles n={2} /></div>
      <div><span>Life Support</span><Circles n={1} /></div>
      {design.lam && <div><span>Avionics</span><Circles n={3} /></div>}
      {design.lam && <div><span>Landing Gear</span><Circles n={3} /></div>}
      {s.weights.armored > 0 && <div className="rs-muted">◆ armored component</div>}
    </div>
  );

  // Lower arm and hand actuators are items, but print like the other actuators (system slots, not equipment).
  const slotKind = (slot: (typeof s.slots)[Location]['slots'][number]) =>
    slot.kind === 'item' && design.equipment.some((e) => e.uid === slot.uid && isActuatorId(e.equipmentId)) ? 'fixed' : slot.kind;
  const critGroups = (loc: Location) => (s.slots[loc].slots.length > 6 ? 2 : 1);
  /** `rowGroups`: the most 6-slot groups in this location's row; shorter locations pad to it so their lines match. */
  const crit = (loc: Location, rowGroups: number) => {
    const slots = s.slots[loc].slots;
    const groups = slots.length > 6 ? [slots.slice(0, 6), slots.slice(6)] : [slots];
    return (
      <div className="rs-crit-loc">
        <h4>{locationName(design, loc)}</h4>
        {groups.map((g, gi) => (
          <div key={gi} className="rs-crit-group">
            {/* Every location gets the margin line; only 12-slot locations need the 1-3 / 4-6 labels. */}
            <span className="rs-crit-roll" aria-hidden={groups.length === 1}>
              {groups.length > 1 ? (gi === 0 ? '1-3' : '4-6') : ''}
            </span>
            <ol>
              {g.map((slot, i) => (
                <li key={i} className={`${slotKind(slot)} ${slot.label.length > COMPACT_LENGTH - (slot.armored ? 2 : 0) ? 'long' : ''}`}>
                  <span className="rs-slot-no">{i + 1}.</span>
                  {slot.armored ? '◆ ' : ''}{slot.kind === 'empty' ? 'Roll Again' : slot.label}
                </li>
              ))}
            </ol>
          </div>
        ))}
        {groups.length < rowGroups && <div className="rs-crit-pad" style={{ flexGrow: rowGroups - groups.length }} />}
      </div>
    );
  };

  return (
    <>
    <article className="record-sheet mech" ref={sheetRef}>
      <SheetHeader kind={kind} name={config ? `${name} (${config})` : name} />
      <div className={`rs-grid-mech ${tablesApart ? 'tables-apart' : ''}`}>
        <Panel title="'Mech Data" className="area-data">
          <div className="rs-fields aligned">
            <Field label="Type" value={config ? `${name} ${config}` : name} wide />
            <div className="rs-move">
              <span className="rs-label">Movement Points:</span>
              <Field label="Walking" value={design.walkMP} />
              <Field label="Running" value={s.mascRunMP ? `${s.runMP} [${s.mascRunMP}]` : s.runMP} />
              <Field label="Jumping" value={s.totalJumpMP} />
            </div>
            <Field label="Tonnage" value={design.tonnage} />
            <Field label="Tech Base" value={techBase(design)} />
            <Field label="Rules Level" value={rulesLevel(design)} />
            <Field label="Era" value={eraName(design)} />
            <Field label="Battle Value" value={mechBV(design).total.toLocaleString('en-US')} />
            <Legality issues={validate({ ...design, illegalDesign: undefined })} quirk={!!design.illegalDesign} />
            <Field label="Cost" value={`${mechCost(design).total.toLocaleString('en-US')} C-bills`} />
            <Field label="Engine" value={`${s.rating} ${engine}`} />
            {isQuad(design) && <Field label="Configuration" value="Quad" />}
            {design.lam && <Field label="Configuration" value={`LAM (${LAM_TYPE_NAMES[design.lam]})`} />}
            {s.lam?.airMech && (
              <Field label="AirMech MP" wide
                value={`Walk ${s.lam.airMech.walk} · Run ${s.lam.airMech.run} · Flight ${s.lam.airMech.cruise}/${s.lam.airMech.flank}`} />
            )}
            {s.lam && <Field label="Fighter Thrust" value={`${s.lam.fighter.safe} safe / ${s.lam.fighter.max} max`} />}
            {design.omni && <Field label="Config" value={`OmniMech — ${config}`} />}
          </div>
          {s.tsmMP && <p className="rs-note">Triple-Strength Myomer: {s.tsmMP.walk}/{s.tsmMP.run} at 9+ heat</p>}
          <Inventory rows={data.weapons} equipment={data.equipment} showHeat />
        </Panel>

        <Panel title="Armor Diagram" className="area-armor">
          <MechFigure design={design} values={design.armor as unknown as Record<Location, number>} kind="armor" rear={design.armor} />
          <div className="rs-armor-total">
            Armor: <b>{s.armorTotal}</b>
            {isPatchwork(design) ? ' (Patchwork)' : design.armorType !== 'standard' && ` (${ARMOR_NAMES[design.armorType]})`}
          </div>
        </Panel>

        <Panel title="Warrior Data" className="area-warrior">
          <div className="rs-fields">
            <Field label="Name" wide />
            <Field label="Gunnery Skill" />
            <Field label="Piloting Skill" />
          </div>
          <table className="rs-hits">
            <tbody>
              <tr><th>Hits Taken</th>{CONSCIOUSNESS.map((_, i) => <td key={i}>{i + 1}</td>)}</tr>
              <tr><th>Consciousness #</th>{CONSCIOUSNESS.map((c) => <td key={c}>{c}</td>)}</tr>
            </tbody>
          </table>
        </Panel>

        <Panel title="Internal Structure Diagram" className="area-structure">
          <MechFigure design={design} values={structure} kind="structure" />
        </Panel>

        {!tablesApart && (
          <Panel title="Hit Location Tables" className="area-hitloc-mech">
            <MechHitTables design={design} />
          </Panel>
        )}

        <Panel title="Critical Hit Table" className="area-crits">
          {/* Rows share the panel's spare height by their slot groups (flex grow), so the lines spread out evenly. */}
          <div className="rs-crit-grid">
            {critOrder.map((row, r) => {
              const rowGroups = Math.max(...row.map((l) => (l ? critGroups(l) : 1)));
              return (
                <div key={r} className="rs-crit-row" style={{ flexGrow: rowGroups }}>
                  {row.map((loc, i) =>
                    loc ? (
                      <div key={loc}>
                        {crit(loc, rowGroups)}
                        {/* Tripods: the damage boxes sit under the (6-slot) head; the center leg takes their place. */}
                        {loc === 'HD' && isTripod(design) && damageBoxes}
                      </div>
                    ) : <div key={`dmg${i}`}>{damageBoxes}</div>,
                  )}
                </div>
              );
            })}
          </div>
        </Panel>

        <Panel title="Heat Data" className="area-heat">
          <HeatTable scale={HEAT_SCALE} />
          <div className="rs-heat-sinks">
            <div className="rs-hs-label">Heat Sinks: <b>{s.heatSinks.total}</b> ({hsType})</div>
            <div className="rs-hs-label">Dissipation: <b>{s.heatSinks.dissipation}</b></div>
            <Circles n={s.heatSinks.total} />
          </div>
          <p className="rs-note">* All weapons: {s.heat.weapons} heat · {isIndustrial(design) ? 'no movement heat' : `${design.engineType === 'xxl' ? 'stand +2 · walk +4' : 'walk +1'} · run +${s.heat.running}`}{s.jumpMP ? ` · jump +${s.heat.jumping}` : ''}{design.armorType === 'stealth' ? ' · stealth +10' : ''}{design.equipment.some((e) => e.equipmentId === 'null-signature-system') ? ' · null-sig +10' : ''}{design.equipment.some((e) => e.equipmentId === 'void-signature-system') ? ' · void-sig +10' : ''}{design.equipment.some((e) => e.equipmentId === 'chameleon-lps') ? ' · chameleon +6' : ''}</p>
        </Panel>

        <HeatScale scale={HEAT_SCALE} />

        <Panel title="Ammunition" className="area-ammo">
          <AmmoTrack rows={data.ammo} />
        </Panel>
      </div>
      <Footer />
    </article>
    {tablesApart && (
      <article className="record-sheet mech">
        <SheetHeader kind={`${kind} Tables`} name={config ? `${name} (${config})` : name} />
        <div className="rs-tables-page">
          <Panel title="Hit Location Tables"><MechHitTables design={design} /></Panel>
        </div>
        <Footer />
      </article>
    )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Vehicles
// ---------------------------------------------------------------------------

/** A critical damage line: its checkboxes sit in fixed columns so they line up with the lines above and below. */
function CritRow({ label, marks }: { label: string; marks: string[] }) {
  return (
    <div className="rs-crit-row">
      <span>{label}</span>
      {marks.map((m, i) => <span key={i} className="rs-crit-cell"><span className="rs-check" /><i>{m}</i></span>)}
    </div>
  );
}

export function VehicleRecordSheet({ design }: { design: VehicleDesign }) {
  const s = computeVehicle(design);
  const data = vehicleSheetData(design);
  const motive = MOTIVE_TYPES[design.motive];
  const isVtol = design.motive === 'vtol';
  const naval = ['naval', 'hydrofoil', 'submarine'].includes(design.motive);
  const locName = (l: VehicleArmorLocation) => (l === 'TU' ? turretName(design) : VEHICLE_LOCATION_NAMES[l]);
  const kind = isVtol ? 'VTOL Record Sheet' : naval ? 'Naval Vehicle Record Sheet' : 'Ground Vehicle Record Sheet';
  const name = `${design.chassis} ${design.model}`.trim() || 'Unnamed';
  const sides = s.armorLocations.filter((l) => l !== 'RO' && l !== 'TU');

  const [sheetRef, tablesApart] = useTablesApart();
  const tables = <VehicleTablePanels vtol={isVtol} motive={isVtol ? null : design.motive} motiveLabel={motive.name.toLowerCase()} />;
  return (
    <>
    <article className="record-sheet vehicle" ref={sheetRef}>
      <SheetHeader kind={kind} name={name} />
      <div className={`rs-grid-vehicle ${tablesApart ? '' : 'with-tables'} ${isVtol ? 'no-motive' : ''}`}>
        <Panel title="Vehicle Data" className="area-data">
          <div className="rs-fields aligned">
            <SheetPicture design={design} />
            <Field label="Type" value={name} wide />
            <div className="rs-move">
              <span className="rs-label">Movement Points:</span>
              <Field label="Cruising" value={design.cruiseMP} />
              <Field label="Flanking" value={s.boostedFlankMP ? `${s.flankMP} [${s.boostedFlankMP}]` : s.flankMP} />
              {s.jumpMP > 0 && <Field label="Jumping" value={s.jumpMP} />}
            </div>
            <Field label="Movement Type" value={motive.name} />
            <Field label="Engine Type" value={`${s.rating} ${VEHICLE_ENGINE_LABELS[design.engineType]}`} />
            <Field label="Tonnage" value={design.tonnage} />
            <Field label="Tech Base" value={techBase(design)} />
            <Field label="Rules Level" value={rulesLevel(design)} />
            <Field label="Era" value={eraName(design)} />
            <Field label="Battle Value" value={`≈${vehicleBV(design).total.toLocaleString('en-US')}`} />
            <Legality issues={validateVehicle(design)} />
            <Field label="Cost" value={`≈${vehicleCost(design).total.toLocaleString('en-US')} C-bills`} />
            {design.heatSinks > 0 && <Field label="Heat Sinks" value={`${design.heatSinks} (energy weapons)`} />}
            {(design.cargo ?? 0) > 0 && <Field label="Troop / Cargo" value={`${design.cargo} tons`} />}
          </div>
          <Inventory rows={data.weapons} equipment={data.equipment} showHeat={false} />
        </Panel>

        <Panel title="Armor Diagram" className="area-armor">
          <div className={`rs-vehicle-figure motive-${design.motive} ${design.turret ? 'with-turret' : ''} ${isVtol ? 'vtol' : ''} ${hasSixFacings(design) ? 'large' : ''} ${design.dualTurret ? 'dual' : ''}`}>
            {s.armorLocations.map((l) => (
              <div key={l} className={`rs-plate vplate-${l.toLowerCase()} ${plateDensity(design.armor[l])}`} style={{ gridArea: l.toLowerCase() }}>
                <div className="rs-plate-label">{locName(l)} <b>({design.armor[l]})</b></div>
                <Pips count={design.armor[l]} kind="armor" />
                <div className="rs-plate-is">
                  <span>IS</span> <Pips count={s.structurePoints} kind="structure" />
                </div>
              </div>
            ))}
            {!design.turret && <div className="rs-vehicle-body" style={{ gridArea: 'body' }}>{motive.name}</div>}
          </div>
          <div className="rs-armor-total">Armor: <b>{s.armorTotal}</b> · Internal structure: <b>{s.structurePoints}</b> per location</div>
        </Panel>

        <Panel title="Crew Data" className="area-crew">
          <div className="rs-fields">
            <Field label="Crew" wide />
            <Field label="Gunnery Skill" />
            <Field label={isVtol ? 'Piloting Skill' : 'Driving Skill'} />
          </div>
          <table className="rs-hits rs-crew-hits">
            <tbody>
              <tr>
                <th>Commander Hit</th><td><span className="rs-check" /></td><td>+1</td>
                <th>{isVtol ? 'Pilot' : 'Driver'} Hit</th><td><span className="rs-check" /></td><td>+2</td>
              </tr>
              <tr><td colSpan={6} className="rs-note left">Modifier to all skill rolls</td></tr>
            </tbody>
          </table>
        </Panel>

        <Panel title="Critical Damage" className="area-crit">
          <div className="rs-crit-boxes">
            {design.turret && <CritRow label={`${turretName(design)} Locked`} marks={['']} />}
            <CritRow label="Engine Hit" marks={['']} />
            <CritRow label="Sensor Hits" marks={['+1', '+2', '+3', 'D']} />
            {!isVtol && <CritRow label={naval ? 'Propulsion Hits' : 'Motive System Hits'} marks={['+1', '+2', '+3']} />}
            {isVtol && <CritRow label="Rotor Hits" marks={['', '', '']} />}
            <div className="rs-stabilizers">
              <span>Stabilizers</span>
              {sides.map((l) => <label key={l}>{VEHICLE_LOCATION_NAMES[l]} <span className="rs-check" /></label>)}
              {design.turret && <label>{turretName(design)} <span className="rs-check" /></label>}
            </div>
          </div>
        </Panel>

        <Panel title="Ammunition" className="area-ammo">
          <AmmoTrack rows={data.ammo} groupsPerLine={5} />
        </Panel>

        {!tablesApart && tables}

        <Panel title="Notes" className="area-notes">
          <div className="rs-lines" />
        </Panel>
      </div>
      <Footer />
    </article>
    {tablesApart && <VehicleTablesPage kind={kind} name={name}>{tables}</VehicleTablesPage>}
    </>
  );
}

// ---------------------------------------------------------------------------
// Support vehicles
// ---------------------------------------------------------------------------

/** A support vehicle's motive type for the Motive System Damage Table (hydrofoil and submersible naval chassis apart). */
function svMotive(d: SupportVehicleDesign): string {
  if (d.svType === 'naval' && d.chassisMods.includes('hydrofoil')) return 'hydrofoil';
  if (d.svType === 'naval' && d.chassisMods.includes('submersible')) return 'submarine';
  return d.svType;
}

export function SupportRecordSheet({ design }: { design: SupportVehicleDesign }) {
  const s = computeSupport(design);
  const info = SV_TYPES[design.svType];
  const name = `${design.chassis} ${design.model}`.trim() || 'Unnamed';
  const weapons: WeaponRow[] = [];
  const equipment: EquipmentRow[] = [];
  const ammo: AmmoRow[] = [];
  const groups = new Map<string, { qty: number; loc: string; id: string }>();
  for (const item of design.equipment) {
    const k = `${item.equipmentId}|${item.location}`;
    const g = groups.get(k);
    if (g) g.qty++; else groups.set(k, { qty: 1, loc: item.location ? SV_LOCATION_NAMES[item.location] : '—', id: item.equipmentId });
  }
  for (const g of groups.values()) {
    const eq = getEquipment(g.id);
    if (!eq) continue;
    if (eq.category === 'Ammo') {
      const shots = Number(/\((\d+)\)\s*$/.exec(eq.name)?.[1] ?? 0);
      for (let i = 0; i < g.qty; i++) ammo.push({ name: shortEquipmentName(eq, design), location: g.loc, shots });
    } else if (eq.isWeapon) {
      const r = eq.range;
      weapons.push({
        qty: g.qty, name: shortEquipmentName(eq, design), location: g.loc, heat: '', damage: eq.damage ?? '—',
        min: r?.min ? String(r.min) : '—', short: r ? String(r.short) : '—', medium: r ? String(r.medium) : '—', long: r?.long ? String(r.long) : '—',
      });
    } else {
      equipment.push({ qty: g.qty, name: shortEquipmentName(eq, design), location: g.loc, tons: svItemWeight(eq, design) * g.qty });
    }
  }
  const tr = design.transport;
  const seats = tr.seats + tr.pillionSeats + tr.ejectionSeats;
  const quarters = Math.floor(tr.steerage / 5) + Math.floor((tr.secondClass + tr.crewQuarters) / 7) + Math.floor(tr.firstClass / 10);
  const kind = `${info.name} Support Vehicle Record Sheet`;
  const flies = info.aero || design.svType === 'vtol';
  const fmt = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 1000) / 1000));
  const [sheetRef, tablesApart] = useTablesApart();
  const withTables = !info.aero;
  const tables = (
    <VehicleTablePanels vtol={design.svType === 'vtol'} motive={design.svType === 'vtol' ? null : svMotive(design)}
      motiveLabel={svMotive(design) === design.svType ? info.name.toLowerCase() : svMotive(design)} />
  );
  return (
    <>
    <article className="record-sheet vehicle" ref={sheetRef}>
      <SheetHeader kind={kind} name={name} />
      <div className={`rs-grid-vehicle ${withTables && !tablesApart ? 'with-tables' : ''} ${design.svType === 'vtol' ? 'no-motive' : ''}`}>
        <Panel title="Vehicle Data" className="area-data">
          <div className="rs-fields aligned">
            <SheetPicture design={design} />
            <Field label="Type" value={name} wide />
            <div className="rs-move">
              <span className="rs-label">{info.aero ? 'Thrust:' : 'Movement Points:'}</span>
              <Field label={info.aero ? 'Safe' : 'Cruising'} value={design.cruiseMP} />
              <Field label={info.aero ? 'Max' : 'Flanking'} value={s.flankMP} />
            </div>
            <Field label="Tonnage" value={`${fmt(design.tonnage)} (${s.size})`} />
            <Field label="Engine" value={SV_ENGINE_NAMES[design.engineType]} />
            <Field label="Tech Ratings" value={`Str ${design.structureTech} / Eng ${design.engineTech} / Arm ${design.armorTech}`} />
            <Field label="Tech Base" value={techBase(design)} />
            <Field label="Era" value={eraName(design)} />
            <Field label="Armor" value={`BAR ${design.bar}`} />
            <Field label="Battle Value" value={supportBV(design).total.toLocaleString('en-US')} />
            <Legality issues={validateSupport(design)} />
            <Field label="Cost" value={`${supportCost(design).total.toLocaleString('en-US')} C-bills`} />
            {design.fuel > 0 && <Field label="Fuel" value={`${fmt(design.fuel)} t`} />}
            {design.fireControl !== 'none' && <Field label="Fire Control" value={design.fireControl === 'basic' ? 'Basic' : 'Advanced'} />}
            {design.chassisMods.length > 0 && (
              <Field label="Chassis Mods" value={design.chassisMods.map((id) => CHASSIS_MODS.find((m) => m.id === id)?.name ?? id).join(', ')} span />
            )}
          </div>
          <Inventory rows={weapons} equipment={equipment} showHeat={false} />
        </Panel>

        <Panel title="Armor Diagram" className="area-armor">
          <div className={`rs-vehicle-figure ${info.aero ? 'aero' : ''} ${design.turret ? 'with-turret' : ''} ${design.svType === 'vtol' ? 'vtol' : ''} ${isLargeSupportTank(design) ? 'large' : ''}`}>
            {s.armorLocations.map((l) => (
              <div key={l} className={`rs-plate vplate-${l.toLowerCase()} ${plateDensity(design.armor[l] ?? 0)}`} style={{ gridArea: l.toLowerCase() }}>
                <div className="rs-plate-label">{SV_LOCATION_NAMES[l]} <b>({design.armor[l] ?? 0})</b></div>
                <Pips count={design.armor[l] ?? 0} kind="armor" />
              </div>
            ))}
            {!design.turret && <div className="rs-vehicle-body" style={{ gridArea: 'body' }}>{info.name}</div>}
          </div>
          <div className="rs-armor-total">Armor: <b>{s.armorTotal}</b> (BAR {design.bar})</div>
        </Panel>

        <Panel title="Crew & Cargo" className="area-crew">
          <div className="rs-fields">
            <Field label="Crew" wide />
            <Field label="Gunnery Skill" />
            <Field label={flies ? 'Piloting Skill' : 'Driving Skill'} />
          </div>
          <div className="rs-fields">
            {seats > 0 && <Field label="Seats" value={seats} />}
            {quarters > 0 && <Field label="Quarters" value={`${quarters} people`} />}
            {tr.cargo > 0 && <Field label="Cargo" value={`${fmt(tr.cargo)} t`} />}
            {tr.troops > 0 && <Field label="Troops" value={`${fmt(tr.troops)} t`} />}
            {(tr.bays ?? []).map((b, i) => (
              <Field key={i} label={SV_BAY_INFO[b.kind].name} value={`${fmt(b.size)} ${SV_BAY_INFO[b.kind].unit} (${b.doors} door${b.doors === 1 ? '' : 's'})`} wide />
            ))}
          </div>
          <div className="rs-crit-boxes">
            <div><span>Commander Hit</span><span className="rs-check" /><i>+1</i></div>
            <div><span>{flies ? 'Pilot' : 'Driver'} Hit</span><span className="rs-check" /><i>+2</i></div>
          </div>
        </Panel>

        <Panel title="Critical Damage" className="area-crit">
          <div className="rs-crit-boxes">
            <div><span>Engine Hit</span><span className="rs-check" /></div>
            <div><span>Sensor Hits</span><span className="rs-check" /><i>+1</i><span className="rs-check" /><i>+2</i><span className="rs-check" /><i>+3</i><span className="rs-check" /><i>D</i></div>
            {design.svType === 'vtol' && <div><span>Rotor Hits</span><span className="rs-check" /><span className="rs-check" /><span className="rs-check" /></div>}
            {!flies && <div><span>Motive System Hits</span><span className="rs-check" /><i>+1</i><span className="rs-check" /><i>+2</i><span className="rs-check" /><i>+3</i></div>}
            {info.aero && <div><span>Avionics / Thrust</span><span className="rs-check" /><span className="rs-check" /><span className="rs-check" /></div>}
            {design.turret && <div><span>Turret Locked</span><span className="rs-check" /></div>}
          </div>
        </Panel>

        <Panel title="Ammunition" className="area-ammo">
          <AmmoTrack rows={ammo} groupsPerLine={5} />
        </Panel>

        {withTables && !tablesApart && tables}

        <Panel title="Notes" className="area-notes">
          <div className="rs-lines" />
        </Panel>
      </div>
      <Footer />
    </article>
    {withTables && tablesApart && <VehicleTablesPage kind={kind} name={name}>{tables}</VehicleTablesPage>}
    </>
  );
}

// ---------------------------------------------------------------------------
// Aerospace and conventional fighters
// ---------------------------------------------------------------------------

function FighterInventory({ rows, equipment }: { rows: FighterWeaponRow[]; equipment: EquipmentRow[] }) {
  return (
    <div className="rs-inventory">
      <div className="rs-subtitle">Weapons &amp; Equipment Inventory <span>(attack values by range bracket)</span></div>
      <table className={`rs-table ${rows.length + equipment.length > 10 ? 'dense' : ''}`}>
        <thead>
          <tr><th>Qty</th><th className="left">Type</th><th>Loc</th><th>Ht</th><th>SRV</th><th>MRV</th><th>LRV</th><th>ERV</th></tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td>{r.qty}</td><td className="left">{r.name}</td><td>{r.location}</td><td>{r.heat}</td>
              {r.av.map((v, j) => <td key={j}>{v}</td>)}
            </tr>
          ))}
          {equipment.map((r, i) => (
            <tr key={`e${i}`}>
              <td>{r.qty}</td><td className="left">{r.name}</td><td>{r.location}</td><td>—</td>
              <td>[E]</td><td>—</td><td>—</td><td>—</td>
            </tr>
          ))}
          {rows.length + equipment.length === 0 && <tr><td colSpan={8} className="rs-empty">No weapons or equipment</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

const FIGHTER_PLATES: [FighterArc, string][] = [['NOS', 'no'], ['LWG', 'lw'], ['RWG', 'rw'], ['AFT', 'af']];

export function FighterRecordSheet({ design }: { design: FighterDesign }) {
  const s = computeFighter(design);
  const data = fighterSheetData(design);
  const conventional = design.fighterType === 'conventional';
  const name = `${design.chassis} ${design.model}`.trim() || 'Unnamed';
  const kind = conventional ? 'Conventional Fighter Record Sheet' : 'Aerospace Fighter Record Sheet';
  return (
    <article className="record-sheet vehicle fighter">
      <SheetHeader kind={kind} name={name} />
      <div className={`rs-grid-fighter ${conventional ? '' : 'with-heat'}`}>
        <Panel title="Fighter Data" className="area-data">
          <div className="rs-fields aligned">
            <SheetPicture design={design} />
            <Field label="Type" value={`${name}${design.omni ? ' (OmniFighter)' : ''}`} wide />
            <div className="rs-move">
              <span className="rs-label">Thrust:</span>
              <Field label="Safe" value={design.safeThrust} />
              <Field label="Maximum" value={s.maxThrust} />
            </div>
            <Field label="Tonnage" value={design.tonnage} />
            <Field label="Tech Base" value={techBase(design)} />
            <Field label="Rules Level" value={rulesLevel(design)} />
            <Field label="Era" value={eraName(design)} />
            <Field label="Battle Value" value={fighterBV(design).total.toLocaleString('en-US')} />
            <Legality issues={validateFighter(design)} />
            <Field label="Cost" value={`${fighterCost(design).total.toLocaleString('en-US')} C-bills`} />
            <Field label="Engine" value={`${s.rating} ${FIGHTER_ENGINE_LABELS[design.engineType]}`} />
            <Field label="Fuel" value={`${s.fuelPoints} points`} />
            {(design.cargo ?? 0) > 0 && <Field label="Troop / Cargo" value={`${design.cargo} tons`} />}
          </div>
          <FighterInventory rows={data.weapons} equipment={data.equipment} />
        </Panel>

        <Panel title="Armor Diagram" className="area-armor">
          <div className="rs-vehicle-figure aero">
            {FIGHTER_PLATES.map(([arc, area]) => (
              <div key={arc} className={`rs-plate vplate-${area} ${plateDensity(design.armor[arc])}`} style={{ gridArea: area }}>
                <div className="rs-plate-label">
                  {FIGHTER_LOCATION_NAMES[arc]} <b>({design.armor[arc]})</b> · TH {armorThreshold(design.armor[arc])}
                </div>
                <Pips count={design.armor[arc]} kind="armor" />
              </div>
            ))}
            <div className="rs-vehicle-body rs-fighter-si" style={{ gridArea: 'body' }}>
              <span>Structural Integrity ({s.si})</span>
              <Pips count={s.si} kind="structure" />
            </div>
          </div>
          <div className="rs-armor-total">
            Armor: <b>{s.armorTotal}</b>{design.armorType !== 'standard' && ` (${FIGHTER_ARMOR_NAMES[design.armorType]})`} · SI: <b>{s.si}</b>
          </div>
        </Panel>

        <Panel title="Pilot Data" className="area-crew">
          <div className="rs-fields">
            <Field label="Name" wide />
            <Field label="Gunnery Skill" />
            <Field label="Piloting Skill" />
          </div>
          <table className="rs-hits">
            <tbody>
              <tr><th>Hits Taken</th>{CONSCIOUSNESS.map((_, i) => <td key={i}>{i + 1}</td>)}</tr>
              <tr><th>Consciousness #</th>{CONSCIOUSNESS.map((c) => <td key={c}>{c}</td>)}</tr>
            </tbody>
          </table>
        </Panel>

        <Panel title="Critical Damage" className="area-crit">
          <div className="rs-crit-boxes">
            <div><span>Avionics</span><span className="rs-check" /><i>+1</i><span className="rs-check" /><i>+2</i><span className="rs-check" /><i>+5</i></div>
            <div><span>FCS</span><span className="rs-check" /><i>+2</i><span className="rs-check" /><i>+4</i><span className="rs-check" /><i>D</i></div>
            <div><span>Sensors</span><span className="rs-check" /><i>+1</i><span className="rs-check" /><i>+2</i><span className="rs-check" /><i>+5</i></div>
            <div><span>Engine</span><span className="rs-check" /><i>−2</i><span className="rs-check" /><i>−4</i><span className="rs-check" /><i>D</i></div>
            <div><span>Fuel Tank</span><span className="rs-check" /></div>
            <div><span>Landing Gear</span><span className="rs-check" /><i>+5</i></div>
            {!conventional && <div><span>Life Support</span><span className="rs-check" /></div>}
            <div><span>Crew</span><span className="rs-check" /><i>+1</i><span className="rs-check" /><i>+2</i></div>
          </div>
        </Panel>

        <Panel title="Heat Data" className="area-heat">
          {conventional ? (
            <p className="rs-note left">Conventional fighters are heat-neutral: {s.heatSinks.required} heat sinks for their energy weapons{design.armorType === 'stealth' ? ' and stealth armor' : ''}.</p>
          ) : (
            <>
              <HeatTable scale={AERO_HEAT_SCALE} />
              <div className="rs-heat-sinks">
                <div className="rs-hs-label">
                  Heat Sinks: <b>{s.heatSinks.total}</b> ({design.heatSinkType === 'double' ? 'Double' : 'Single'}) · Dissipation: <b>{s.heatSinks.dissipation}</b>
                </div>
                <Circles n={s.heatSinks.total} />
              </div>
              <p className="rs-note">* All weapons: {s.weaponHeat} heat</p>
            </>
          )}
        </Panel>

        {!conventional && <HeatScale scale={AERO_HEAT_SCALE} />}

        <Panel title="Ammunition" className="area-ammo">
          <AmmoTrack rows={data.ammo} />
        </Panel>

        <div className="rs-fighter-bottom area-notes">
          <Panel title="Velocity Record" className="rs-velocity-panel">
            <div className="rs-velocity-records">
              <VelocityRecord first={1} />
              <VelocityRecord first={11} />
            </div>
          </Panel>
          <Panel title="External Stores" className="rs-stores-panel">
            <ExternalStores />
          </Panel>
          <Panel title="Advanced Movement" className="rs-compass-panel">
            <MovementCompass />
          </Panel>
        </div>
      </div>
      <Footer />
    </article>
  );
}

// ---------------------------------------------------------------------------
// Small craft and DropShips
// ---------------------------------------------------------------------------

const VESSEL_PLATES: [VesselArc, string][] = [['NOS', 'no'], ['LS', 'lw'], ['RS', 'rw'], ['AFT', 'af']];
const LARGE_PLATES: [VesselArc, string][] = [['NOS', 'no'], ['FLS', 'fl'], ['FRS', 'fr'], ['ALS', 'al'], ['ARS', 'ar'], ['AFT', 'af']];
const DRIVE_NAMES = { standard: 'Standard', compact: 'Compact', subcompact: 'Sub-compact', none: 'None', primitive: 'Primitive' } as const;

export function VesselRecordSheet({ design }: { design: VesselDesign }) {
  const s = computeVessel(design);
  const data = vesselSheetData(design);
  const dropship = design.vesselType === 'dropship';
  const large = isLargeCraft(design);
  const name = `${design.chassis} ${design.model}`.trim() || 'Unnamed';
  const kind = `${VESSEL_TYPE_NAMES[design.vesselType]} Record Sheet`;
  const hasCapital = data.bays.some((b) => b.capital);
  const capped = (n: number) => Math.min(n, 120);
  return (
    <article className="record-sheet vehicle fighter vessel">
      <SheetHeader kind={kind} name={name} />
      <div className="rs-grid-fighter rs-grid-vessel">
        <Panel title="Craft Data" className="area-data">
          <div className="rs-fields aligned">
            <SheetPicture design={design} />
            <Field label="Type" value={large ? name : `${name} (${design.military ? 'military' : 'civilian'} ${design.shape})`} wide />
            <div className="rs-move">
              <span className="rs-label">Thrust:</span>
              <Field label="Safe" value={design.safeThrust} />
              <Field label="Maximum" value={s.maxThrust} />
            </div>
            <Field label="Tonnage" value={design.tonnage.toLocaleString('en-US')} />
            <Field label="Tech Base" value={techBase(design)} />
            <Field label="Era" value={eraName(design)} />
            <Field label="Rules Level" value={rulesLevel(design)} />
            <Field label="Battle Value" value={vesselBV(design).total.toLocaleString('en-US')} />
            <Legality issues={validateVessel(design)} />
            <Field label="Cost" value={`${vesselCost(design).total.toLocaleString('en-US')} C-bills`} />
            <Field label="Fuel" value={`${s.fuelPoints.toLocaleString('en-US')} points`} />
            <Field label="Crew" value={`${design.crew.crew} (${design.crew.officers} off., ${design.crew.gunners} gun.)`} />
            {large && <Field label="K-F Drive" value={`${DRIVE_NAMES[design.driveCore]}${design.driveCore === 'primitive' ? `, ${design.jumpRange ?? 30} LY` : ''}${design.driveCore !== 'none' ? ` (integrity ${kfIntegrity(design)})` : ''}${design.lfBattery ? ', L-F battery' : ''}`} />}
            {large && <Field label="Fittings" value={[design.sail && 'jump sail', design.hpg && 'HPG', design.dockingCollars && `${design.dockingCollars} docking collar${design.dockingCollars === 1 ? '' : 's'}`, design.gravDecks.length && `${design.gravDecks.length} grav deck${design.gravDecks.length === 1 ? '' : 's'}`].filter(Boolean).join(', ') || '—'} span />}
          </div>
          <div className="rs-inventory">
            <div className="rs-subtitle">{dropship || large ? 'Weapon Bays' : 'Weapons'} <span>(attack values by range bracket{hasCapital ? '; [C] = capital scale' : ''})</span></div>
            <table className="rs-table">
              <thead><tr><th className="left">{dropship || large ? 'Bay' : 'Type'}</th><th>Loc</th><th>Ht</th><th>SRV</th><th>MRV</th><th>LRV</th><th>ERV</th></tr></thead>
              <tbody>
                {data.bays.map((r, i) => (
                  <tr key={i}><td className="left">{r.name}{r.capital ? ' [C]' : ''}</td><td>{r.location}</td><td>{r.heat}</td>{r.av.map((v, j) => <td key={j}>{v}</td>)}</tr>
                ))}
                {data.equipment.map((r, i) => (
                  <tr key={`e${i}`}><td className="left">{r.qty > 1 ? `${r.qty} ${r.name}` : r.name}</td><td>{r.location}</td><td>—</td><td>[E]</td><td>—</td><td>—</td><td>—</td></tr>
                ))}
                {data.bays.length + data.equipment.length === 0 && <tr><td colSpan={7} className="rs-empty">No weapons or equipment</td></tr>}
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel title="Armor Diagram" className="area-armor">
          {large ? (
            <div className="rs-large-armor">
              {LARGE_PLATES.map(([arc, area]) => (
                <div key={arc} className="rs-plate" style={{ gridArea: area }}>
                  <div className="rs-plate-label">{VESSEL_LOCATION_NAMES[arc]}</div>
                  <div className="rs-large-armor-value"><b>{design.armor[arc].toLocaleString('en-US')}</b> · TH {vesselThreshold(design.armor[arc])}</div>
                  <div className="rs-large-armor-damage">Damage: ____________</div>
                </div>
              ))}
              <div className="rs-vehicle-body rs-fighter-si" style={{ gridArea: 'body' }}>
                <span>Structural Integrity ({design.si})</span>
                <Pips count={capped(design.si)} kind="structure" />
              </div>
            </div>
          ) : (
          <div className="rs-vehicle-figure aero">
            {VESSEL_PLATES.map(([arc, area]) => (
              <div key={arc} className={`rs-plate vplate-${area}`} style={{ gridArea: area }}>
                <div className="rs-plate-label">{VESSEL_LOCATION_NAMES[arc]} <b>({design.armor[arc]})</b> · TH {vesselThreshold(design.armor[arc])}</div>
                <Pips count={capped(design.armor[arc])} kind="armor" />
                {design.armor[arc] > 120 && <div className="rs-plate-label">+ {design.armor[arc] - 120} more (write in)</div>}
              </div>
            ))}
            <div className="rs-vehicle-body rs-fighter-si" style={{ gridArea: 'body' }}>
              <span>Structural Integrity ({design.si})</span>
              <Pips count={capped(design.si)} kind="structure" />
            </div>
          </div>
          )}
          <div className="rs-armor-total">Armor: <b>{s.armorTotal.toLocaleString('en-US')}</b> ({VESSEL_ARMOR_NAMES[design.armorType]}) · SI: <b>{design.si}</b></div>
        </Panel>

        <Panel title="Crew & Cargo" className="area-crew">
          <table className="rs-table rs-cargo">
            <tbody>
              {design.bays.map((b, i) => (
                <tr key={i}><td className="left">{BAY_INFO[b.kind].name}</td><td>{b.size} {BAY_INFO[b.kind].unit}</td><td>{b.doors} door{b.doors === 1 ? '' : 's'}</td></tr>
              ))}
              <tr><td className="left">Passengers / marines / BA</td><td colSpan={2}>{design.crew.passengers} / {design.crew.marines} / {design.crew.battleArmor}</td></tr>
              <tr><td className="left">Life boats / escape pods</td><td colSpan={2}>{design.lifeboats} / {design.escapePods}</td></tr>
            </tbody>
          </table>
          <div className="rs-fields" style={{ marginTop: 12 }}>
            <Field label="Gunnery Skill" /><Field label="Piloting Skill" />
          </div>
        </Panel>

        <Panel title="Critical Damage" className="area-crit">
          <div className="rs-crit-boxes">
            <div><span>Avionics</span><span className="rs-check" /><i>+1</i><span className="rs-check" /><i>+2</i><span className="rs-check" /><i>+5</i></div>
            <div><span>FCS</span><span className="rs-check" /><i>+2</i><span className="rs-check" /><i>+4</i><span className="rs-check" /><i>D</i></div>
            <div><span>Sensors</span><span className="rs-check" /><i>+1</i><span className="rs-check" /><i>+2</i><span className="rs-check" /><i>+5</i></div>
            <div><span>Engine</span><span className="rs-check" /><span className="rs-check" /><span className="rs-check" /><span className="rs-check" /><span className="rs-check" /><span className="rs-check" /></div>
            <div><span>Crew</span><span className="rs-check" /><i>+1</i><span className="rs-check" /><i>+2</i><span className="rs-check" /><i>+3</i><span className="rs-check" /><i>+4</i></div>
            {!large && <div><span>Thrusters</span><label>Left <span className="rs-check" /></label><label>Right <span className="rs-check" /></label></div>}
            <div><span>Life Support</span><span className="rs-check" /></div>
            {!large && <div><span>Landing Gear</span><span className="rs-check" /></div>}
            {large && design.driveCore !== 'none' && <div><span>K-F Drive</span><span className="rs-check" /><span className="rs-check" /><span className="rs-check" /><span className="rs-check" /></div>}
            {large && design.dockingCollars > 0 && <div><span>Docking Collars</span>{Array.from({ length: Math.min(design.dockingCollars, 8) }, (_, i) => <span key={i} className="rs-check" />)}</div>}
            {large && design.gravDecks.length > 0 && <div><span>Grav Decks</span>{design.gravDecks.map((_, i) => <span key={i} className="rs-check" />)}</div>}
            {large && <div><span>Bay Doors</span><span className="rs-check" /></div>}
            {dropship && <div><span>Docking Collar</span><span className="rs-check" /></div>}
            {dropship && <div><span>K-F Boom</span><span className="rs-check" /></div>}
          </div>
        </Panel>

        <Panel title="Heat Data" className="area-heat">
          <div className="rs-heat-sinks">
            <div className="rs-hs-label">Heat Sinks: <b>{design.heatSinks}</b> ({design.heatSinkType === 'double' ? 'Double' : 'Single'})</div>
            <div className="rs-hs-label">Dissipation: <b>{s.heatSinks.dissipation}</b></div>
          </div>
          <p className="rs-note">* All weapons: {s.weaponHeat} heat</p>
          <h4 className="rs-subtitle" style={{ marginTop: 6 }}>Ammunition</h4>
          {data.ammo.length === 0 && <p className="rs-note left">None</p>}
          {data.ammo.map((a, i) => (
            <div key={i} className="rs-ammo-line"><span>{a.name} [{a.location}]</span><span>Shots: ____ /</span><span className="num">{a.shots}</span></div>
          ))}
        </Panel>

        <Panel title="Velocity Record" className="area-notes rs-velocity-panel">
          <table className="rs-velocity">
            <tbody>
              <tr><th>Turn #</th>{Array.from({ length: 10 }, (_, i) => <td key={i}>{i + 1}</td>)}</tr>
              <tr><th>Thrust</th>{Array.from({ length: 10 }, (_, i) => <td key={i} />)}</tr>
              <tr><th>Velocity</th>{Array.from({ length: 10 }, (_, i) => <td key={i} />)}</tr>
              <tr><th>Altitude</th>{Array.from({ length: 10 }, (_, i) => <td key={i} />)}</tr>
            </tbody>
          </table>
        </Panel>
      </div>
      <Footer />
    </article>
  );
}

// ---------------------------------------------------------------------------
// Battle armor
// ---------------------------------------------------------------------------

export function BattleArmorRecordSheet({ design }: { design: BattleArmorDesign }) {
  const s = computeBattleArmor(design);
  const name = `${design.chassis} ${design.model}`.trim() || 'Unnamed';
  const bv = battleArmorBV(design);
  const items = design.equipment.map((i) => ({ i, e: getMM(i.equipmentId) })).filter((x): x is { i: BAItem; e: MMItem } => !!x.e && x.e.kind !== 'baArmor');
  const weapons = items.filter(({ e }) => e.kind === 'baWeapon' || e.kind === 'infantryWeapon');
  const other = items.filter(({ e }) => e.kind !== 'baWeapon' && e.kind !== 'infantryWeapon' && e.kind !== 'ammo');
  const ammoBins = items.filter(({ e }) => e.kind === 'ammo');
  const loc = (i: BAItem) => (i.mount ? { body: 'Body', LA: 'LA', RA: 'RA', turret: 'Tur' }[i.mount] : i.dwp ? 'DWP' : '—') + (i.trooper ? ` T${i.trooper}` : '');
  const dmg = (e: MMItem) => {
    if (e.kind === 'infantryWeapon') return `${e.infantryDamage ?? '—'} (AP)`;
    if (e.damageShort) return `${e.damageShort}/${e.damageMedium}/${e.damageLong}`;
    if (typeof e.damage === 'number') return String(e.damage);
    if (e.rackSize && /cluster/.test(String(e.damage))) return `${/SRM/.test(e.ammoType ?? '') ? 2 : 1}/Msl [${e.rackSize}]`;
    return 'special';
  };
  const range = (e: MMItem) => (e.range ? e.range : e.infantryRange ? [0, e.infantryRange, e.infantryRange * 2, e.infantryRange * 3] : [0, 0, 0, 0]);
  const armorType = getMM(design.armorId);
  const antiMek = canMakeAntiMek(design);
  return (
    <article className="record-sheet vehicle battlearmor">
      <SheetHeader kind="Battle Armor Record Sheet" name={name} />
      <div className="rs-grid-ba">
        <Panel title="Squad Data" className="area-data">
          <div className="rs-fields aligned">
            <SheetPicture design={design} />
            <Field label="Type" value={`${name} — ${BA_WEIGHT_CLASS_NAMES[design.weightClass]} ${design.chassisType}${design.exoskeleton ? ' exoskeleton' : ''}`} wide />
            <div className="rs-move">
              <span className="rs-label">Movement:</span>
              <Field label="Ground" value={design.walkMP} />
              {design.motion !== 'leg' && <Field label={BA_MOTION_NAMES[design.motion]} value={design.jumpMP} />}
            </div>
            <Field label="Squad" value={`${design.squadSize} troopers`} />
            <Field label="Tech Base" value={techBase(design)} />
            <Field label="Era" value={eraName(design)} />
            <Field label="Rules Level" value={rulesLevel(design)} />
            <Field label="Battle Value" value={bv.total.toLocaleString('en-US')} />
            <Legality issues={validateBattleArmor(design)} />
            <Field label="Cost" value={`${battleArmorCost(design).total.toLocaleString('en-US')} C-bills`} />
            <Field label="Armor" value={`${mmName(armorType ?? ({ name: design.armorId } as MMItem))}`} />
            <Field label="Anti-'Mech" value={antiMek ? 'Swarm / leg attacks' : 'No'} />
          </div>
          <div className="rs-inventory">
            <div className="rs-subtitle">Weapons <span>(per trooper)</span></div>
            <table className="rs-table">
              <thead><tr><th className="left">Type</th><th>Loc</th><th>Dmg</th><th>Min</th><th>Sht</th><th>Med</th><th>Lng</th></tr></thead>
              <tbody>
                {weapons.map(({ i, e }) => {
                  const r = range(e);
                  return (
                    <tr key={i.uid}>
                      <td className="left">{mmName(e)}{i.ssw ? ' (SSW)' : ''}{i.apm ? ' (AP mount)' : ''}</td>
                      <td>{loc(i)}</td><td>{dmg(e)}</td><td>{r[0] || '—'}</td><td>{r[1] || '—'}</td><td>{r[2] || '—'}</td><td>{r[3] || '—'}</td>
                    </tr>
                  );
                })}
                {weapons.length === 0 && <tr><td colSpan={7} className="rs-empty">No weapons</td></tr>}
              </tbody>
            </table>
            <div className="rs-subtitle" style={{ marginTop: 4 }}>Equipment</div>
            <table className="rs-table">
              <tbody>
                {other.map(({ i, e }) => (
                  <tr key={i.uid}><td className="left">{mmName(e)}</td><td>{loc(i)}</td></tr>
                ))}
                {other.length === 0 && <tr><td colSpan={2} className="rs-empty">None</td></tr>}
              </tbody>
            </table>
            <UnitAmmoTrack units={design.squadSize} bins={ammoBins.map(({ i, e }) => ({ key: i.uid, name: mmName(e), location: loc(i), shots: i.shots ?? 1, only: i.trooper }))} />
          </div>
        </Panel>

        <Panel title="Troopers" className="area-armor">
          <table className="rs-table rs-troopers">
            <thead><tr><th>#</th><th className="left">Armor ({design.armor}) and structure (1)</th></tr></thead>
            <tbody>
              {Array.from({ length: design.squadSize }, (_, t) => (
                <tr key={t}>
                  <td>{t + 1}</td>
                  <td className="left"><span className="rs-trooper-track"><Pips count={design.armor} kind="armor" /><Pips count={1} kind="structure" /></span></td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="rs-fields" style={{ marginTop: 6 }}>
            <Field label="Gunnery Skill" /><Field label="Anti-'Mech Skill" />
          </div>
          <p className="rs-note left">BV per trooper {Math.round(bv.perTrooper)} · each trooper weighs {Math.round(s.weights.total * 1000)} kg (limit {Math.round(s.trooperLimit * 1000)} kg).</p>
        </Panel>
      </div>
      <Footer />
    </article>
  );
}

// ---------------------------------------------------------------------------
// Gun emplacements and handheld weapons
// ---------------------------------------------------------------------------

export function StationaryRecordSheet({ design }: { design: StationaryDesign }) {
  const s = computeStationary(design);
  const name = `${design.chassis} ${design.model}`.trim() || 'Unnamed';
  const handheld = design.kind === 'handheld';
  const items = design.equipment.map((i) => ({ i, e: getEquipment(i.equipmentId) })).filter((x) => !!x.e);
  const weapons = items.filter(({ e }) => e!.isWeapon);
  const other = items.filter(({ e }) => !e!.isWeapon && e!.category !== 'Ammo');
  // Ammunition: a handheld weapon's bins hold the shots set in the design; an emplacement's, a standard ton's worth.
  const ammo: AmmoRow[] = items.filter(({ e }) => e!.category === 'Ammo').map(({ i, e }) => ({
    name: e!.name.replace(/\s*\(\d+\)$/, ''), location: handheld ? 'Weapon' : 'Emplacement', shots: handheld ? i.shots ?? 0 : ammoShots(e!),
  }));
  return (
    <article className="record-sheet vehicle battlearmor stationary">
      <SheetHeader kind={`${STATIONARY_KIND_NAMES[design.kind]} Record Sheet`} name={name} />
      <div className="rs-grid-ba">
        <Panel title={handheld ? 'Weapon Data' : 'Emplacement Data'} className="area-data">
          <div className="rs-fields aligned">
            <SheetPicture design={design} />
            <Field label="Type" value={`${name} — ${handheld ? `${design.tonnage}-ton handheld weapon` : `gun emplacement${design.turret ? ' (turret)' : ''}`}`} wide />
            <Field label="Tech Base" value={techBase(design)} />
            <Field label="Era" value={eraName(design)} />
            <Field label="Rules Level" value={rulesLevel(design)} />
            <Field label="Battle Value" value={stationaryBV(design).total.toLocaleString('en-US')} />
            <Legality issues={validateStationary(design)} />
            <Field label="Cost" value={`${stationaryCost(design).total.toLocaleString('en-US')} C-bills`} />
          </div>
          <div className="rs-inventory">
            <div className="rs-subtitle">Weapons</div>
            <table className="rs-table">
              <thead><tr><th className="left">Type</th><th>Ht</th><th>Dmg</th><th>Min</th><th>Sht</th><th>Med</th><th>Lng</th></tr></thead>
              <tbody>
                {weapons.map(({ i, e }) => (
                  <tr key={i.uid}>
                    <td className="left">{e!.name}</td><td>{e!.heat}</td><td>{e!.damage ?? '—'}</td>
                    <td>{e!.range?.min || '—'}</td><td>{e!.range?.short ?? '—'}</td><td>{e!.range?.medium ?? '—'}</td><td>{e!.range?.long || '—'}</td>
                  </tr>
                ))}
                {weapons.length === 0 && <tr><td colSpan={7} className="rs-empty">No weapons</td></tr>}
              </tbody>
            </table>
            <div className="rs-subtitle" style={{ marginTop: 4 }}>Equipment</div>
            <table className="rs-table">
              <tbody>
                {other.map(({ i }) => <tr key={i.uid}><td className="left">{stationaryItemLabel(design, i)}</td></tr>)}
                {other.length === 0 && <tr><td className="rs-empty">None</td></tr>}
              </tbody>
            </table>
            <div className="rs-subtitle" style={{ marginTop: 4 }}>Ammunition</div>
            <AmmoTrack rows={ammo} groupsPerLine={5} />
          </div>
        </Panel>
        <Panel title={handheld ? 'Armor' : 'Crew'} className="area-armor">
          {handheld ? (
            <>
              <div className="rs-trooper-track" style={{ flexWrap: 'wrap' }}><Pips count={design.armor} kind="armor" /></div>
              <p className="rs-note left">{design.armor} armor points{s.heatSinks ? ` · ${s.heatSinks} heat sinks` : ''}. Carried in a 'Mech's hand; the 'Mech fires its weapons.</p>
            </>
          ) : (
            <>
              <div className="rs-fields"><Field label="Gunnery Skill" /><Field label="Building CF" /></div>
              <p className="rs-note left">The emplacement takes damage through the building it is fitted in.</p>
            </>
          )}
        </Panel>
      </div>
      <Footer />
    </article>
  );
}

// ---------------------------------------------------------------------------
// ProtoMechs
// ---------------------------------------------------------------------------

/** A ProtoMech point: the unit's data once, then five copies of the damage tracks. */
export function ProtoMechRecordSheet({ design }: { design: ProtoMechDesign }) {
  const s = computeProtoMech(design);
  const name = `${design.chassis} ${design.model}`.trim() || 'Unnamed';
  const bv = protoMechBV(design, s);
  const items = design.equipment.map((i) => ({ i, e: getMM(i.equipmentId) }))
    .filter((x): x is { i: ProtoItem; e: MMItem } => !!x.e && !has(x.e, 'F_JUMP_JET') && !has(x.e, 'F_EI_INTERFACE'));
  const weapons = items.filter(({ e }) => e.kind !== 'misc' && e.kind !== 'ammo');
  const other = items.filter(({ e }) => e.kind === 'misc');
  const ammoBins = items.filter(({ e }) => e.kind === 'ammo');
  const dmg = (e: MMItem) => {
    if (typeof e.damage === 'number') return String(e.damage);
    if (e.rackSize) return `${/SRM/.test(e.ammoType ?? '') ? 2 : 1}/Msl [${e.rackSize}]`;
    return 'special';
  };
  const locs = PROTO_ARMOR_LOCATIONS.filter((l) => protoMaxArmor(design, l) > 0 || s.structure[l] > 0);
  return (
    <article className="record-sheet vehicle battlearmor protomech">
      <SheetHeader kind="ProtoMech Record Sheet" name={name} />
      <div className="rs-grid-ba">
        <Panel title="ProtoMech Data" className="area-data">
          <div className="rs-fields aligned">
            <SheetPicture design={design} />
            <Field label="Type" value={`${name} — ${design.tonnage}-ton ${PROTO_MOTION_NAMES[design.motion].toLowerCase()}${s.ultraheavy ? ' (ultraheavy)' : ''}`} wide />
            <div className="rs-move">
              <span className="rs-label">Movement:</span>
              <Field label="Walk" value={design.walkMP} />
              <Field label="Run" value={s.boostedRunMP ? `${s.runMP} [${s.boostedRunMP}]` : s.runMP} />
              {s.jumpMP > 0 && <Field label="Jump" value={s.jumpMP} />}
              {s.umuMP > 0 && <Field label="UMU" value={s.umuMP} />}
            </div>
            <Field label="Tech Base" value={techBase(design)} />
            <Field label="Era" value={eraName(design)} />
            <Field label="Rules Level" value={rulesLevel(design)} />
            <Field label="Battle Value" value={bv.total.toLocaleString('en-US')} />
            <Legality issues={validateProtoMech(design)} />
            <Field label="Cost" value={`${protoMechCost(design, s).total.toLocaleString('en-US')} C-bills`} />
            <Field label="Armor" value={mmName(getMM(design.armorId) ?? ({ name: design.armorId } as MMItem))} />
          </div>
          <div className="rs-inventory">
            <div className="rs-subtitle">Weapons</div>
            <table className="rs-table">
              <thead><tr><th className="left">Type</th><th>Loc</th><th>Ht</th><th>Dmg</th><th>Min</th><th>Sht</th><th>Med</th><th>Lng</th></tr></thead>
              <tbody>
                {weapons.map(({ i, e }) => {
                  const r = e.range ?? [0, 0, 0, 0];
                  return (
                    <tr key={i.uid}>
                      <td className="left">{mmName(e)}{i.rear ? ' (R)' : ''}</td>
                      <td>{i.location ?? '—'}</td><td>{e.heat ?? 0}</td><td>{dmg(e)}</td><td>{r[0] || '—'}</td><td>{r[1] || '—'}</td><td>{r[2] || '—'}</td><td>{r[3] || '—'}</td>
                    </tr>
                  );
                })}
                {weapons.length === 0 && <tr><td colSpan={8} className="rs-empty">No weapons</td></tr>}
              </tbody>
            </table>
            <div className="rs-subtitle" style={{ marginTop: 4 }}>Equipment</div>
            <table className="rs-table">
              <tbody>
                {other.map(({ i, e }) => (
                  <tr key={i.uid}><td className="left">{mmName(e)}</td><td>{i.location === 'BD' ? 'Body' : i.location ?? '—'}</td></tr>
                ))}
                {other.length === 0 && <tr><td colSpan={2} className="rs-empty">None</td></tr>}
              </tbody>
            </table>
            <UnitAmmoTrack units={5} bins={ammoBins.map(({ i, e }) => ({ key: i.uid, name: mmName(e), location: i.location === 'BD' ? 'Body' : i.location ?? '—', shots: i.shots ?? 0 }))} />
          </div>
        </Panel>

        <Panel title="Point (5 ProtoMechs)" className="area-armor">
          <table className="rs-table rs-troopers">
            <thead><tr><th>#</th><th className="left">Location: armor and structure</th></tr></thead>
            <tbody>
              {[1, 2, 3, 4, 5].map((n) => (
                <tr key={n}>
                  <td>{n}</td>
                  <td className="left">
                    {locs.map((l) => (
                      <div key={l} style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                        <span className="rs-label" style={{ width: '5.5em', flex: 'none' }}>{PROTO_LOCATION_NAMES[l]}</span>
                        <Pips count={design.armor[l]} kind="armor" /><Pips count={s.structure[l]} kind="structure" />
                      </div>
                    ))}
                    <div className="rs-fields"><Field label="Pilot" /><Field label="Gunnery" /></div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      </div>
      <Footer />
    </article>
  );
}

// ---------------------------------------------------------------------------
// Conventional infantry
// ---------------------------------------------------------------------------

export function InfantryRecordSheet({ design }: { design: InfantryDesign }) {
  const s = computeInfantry(design);
  const name = `${design.chassis} ${design.model}`.trim() || 'Unnamed';
  const p = getMM(design.primary);
  const sec = design.secondary ? getMM(design.secondary) : null;
  const kit = design.armorKit ? getMM(design.armorKit) : null;
  const table = damageTable(design);
  const rows = Math.ceil(table.length / 15);
  const range = Math.max(p?.infantryRange ?? 0, sec?.infantryRange ?? 0);
  const weaponRow = (e: MMItem, n: number, label: string) => (
    <tr key={label}><td className="left">{label}: {mmName(e)}</td><td>{n}</td><td>{e.infantryDamage}</td><td>{e.infantryRange ? `${e.infantryRange}/${e.infantryRange * 2}/${e.infantryRange * 3}` : '0'}</td></tr>
  );
  return (
    <article className="record-sheet vehicle infantry">
      <SheetHeader kind="Infantry Record Sheet" name={name} />
      <div className="rs-grid-inf">
        <Panel title="Platoon Data" className="area-data">
          <div className="rs-fields aligned">
            <SheetPicture design={design} />
            <Field label="Type" value={`${INFANTRY_MOTION_NAMES[design.motion]}${design.beast ? ` (${design.beast})` : ''}`} wide />
            <div className="rs-move">
              <span className="rs-label">Movement:</span>
              <Field label="Ground" value={s.mp.walk} />
              {s.mp.jump > 0 && <Field label={design.motion === 'jump' ? 'Jump' : 'VTOL'} value={s.mp.jump} />}
              {s.mp.umu > 0 && <Field label="UMU" value={s.mp.umu} />}
            </div>
            <Field label="Troopers" value={`${s.troopers} (${design.squads} × ${design.squadSize})`} />
            <Field label="Tech Base" value={techBase(design)} />
            <Field label="Era" value={eraName(design)} />
            <Field label="Rules Level" value={rulesLevel(design)} />
            <Field label="Battle Value" value={infantryBV(design).total.toLocaleString('en-US')} />
            <Legality issues={validateInfantry(design)} />
            <Field label="Cost" value={`${infantryCost(design).total.toLocaleString('en-US')} C-bills`} />
            <Field label="Armor" value={`${kit ? mmName(kit) : design.customArmor ? 'Custom' : 'None'} (divisor ${s.damageDivisor})`} wide />
            <Field label="Anti-'Mech" value={s.canAntiMek ? (design.antiMek ? 'Trained' : 'Untrained (+4)') : 'No'} />
            <Field label="Transport" value={`${s.weight} t`} />
          </div>
          <div className="rs-inventory">
            <div className="rs-subtitle">Weapons</div>
            <table className="rs-table">
              <thead><tr><th className="left">Weapon</th><th>Qty</th><th>Dmg</th><th>Range</th></tr></thead>
              <tbody>
                {p && weaponRow(p, s.troopers - (sec ? design.secondaryPerSquad * design.squads : 0), 'Primary')}
                {sec && weaponRow(sec, design.secondaryPerSquad * design.squads, 'Secondary')}
                {design.fieldGuns.length > 0 && (
                  <tr><td className="left">Field gun: {getEquipment(design.fieldGuns[0].equipmentId)?.name}</td><td>{design.fieldGuns.length}</td><td>{getEquipment(design.fieldGuns[0].equipmentId)?.damage}</td><td>crew {s.fieldGunCrew}</td></tr>
                )}
              </tbody>
            </table>
            {design.specializations.length > 0 && <p className="rs-note left">Specializations: {design.specializations.map((x) => SPECIALIZATION_NAMES[x]).join(', ')}</p>}
          </div>
        </Panel>
        <Panel title="Crew" className="area-crew">
          <div className="rs-fields">
            <Field label="Gunnery Skill" /><Field label="Anti-'Mech Skill" />
          </div>
          <p className="rs-note left">Range brackets: short ≤ {range}, medium ≤ {range * 2}, long ≤ {range * 3} hexes.</p>
        </Panel>
        <Panel title="Troopers and Damage" className="area-dmg">
          <table className="rs-inf-damage">
            <tbody>
              {Array.from({ length: rows }, (_, r) => {
                const slice = table.slice(r * 15, r * 15 + 15);
                return [
                  <tr key={`t${r}`} className="rs-inf-troopers"><th>Troopers</th>{slice.map((_, i) => <td key={i}>{r * 15 + i + 1}</td>)}</tr>,
                  <tr key={`d${r}`}><th>Damage</th>{slice.map((v, i) => <td key={i}>{v}</td>)}</tr>,
                ];
              })}
            </tbody>
          </table>
          <p className="rs-note left">Cross off troopers from the right as they fall; the damage under the last one standing is the platoon&apos;s attack.</p>
        </Panel>
      </div>
      <Footer />
    </article>
  );
}
