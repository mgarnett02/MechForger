import { useEffect, useMemo, useState } from 'react';
import type { AnyDesign, UnitType } from './storage';
import { unitTypeOf } from './storage';
import type { FolderListing } from './designFiles';
import { designFileName, designText, desktop, loadDesignFile, parseDesignText, saveDesignFile } from './designFiles';
import { getEra } from '../rules/eras';
import { TECH_BASE_NAMES } from '../rules/types';
import type { MechDesign } from '../rules/types';
import { mechBV, vehicleBV, supportBV, fighterBV, vesselBV } from '../rules/battleValue';
import { battleArmorBV } from '../rules/battlearmor';
import type { BattleArmorDesign } from '../rules/battlearmor';
import { infantryBV } from '../rules/infantry';
import type { InfantryDesign } from '../rules/infantry';
import { protoMechBV } from '../rules/protomech';
import type { ProtoMechDesign } from '../rules/protomech';
import { stationaryBV } from '../rules/stationary';
import type { StationaryDesign } from '../rules/stationary';
import type { VehicleDesign } from '../rules/vehicle';
import type { SupportVehicleDesign } from '../rules/support';
import type { FighterDesign } from '../rules/fighter';
import type { VesselDesign } from '../rules/vessel';

const TYPE_NAMES: Record<UnitType, string> = {
  mech: 'BattleMech', vehicle: 'Vehicle', support: 'Support vehicle', fighter: 'Fighter', vessel: 'Spacecraft',
  battlearmor: 'Battle armor', infantry: 'Infantry', protomech: 'ProtoMech', stationary: 'Emplacement / handheld',
};

/** One design file in the folder, read for the list (or the reason it is not a design). */
interface Entry {
  file: string;
  modified: number;
  design: AnyDesign | null;
  name: string;
  type: UnitType | null;
  tons: string;
  era: string;
  tech: string;
  bv: number | null;
}

function battleValue(d: AnyDesign, type: UnitType): number | null {
  try {
    switch (type) {
      case 'mech': return mechBV(d as MechDesign).total;
      case 'vehicle': return vehicleBV(d as VehicleDesign).total;
      case 'support': return supportBV(d as SupportVehicleDesign).total;
      case 'fighter': return fighterBV(d as FighterDesign).total;
      case 'vessel': return vesselBV(d as VesselDesign).total;
      case 'battlearmor': return battleArmorBV(d as BattleArmorDesign).total;
      case 'infantry': return infantryBV(d as InfantryDesign).total;
      case 'protomech': return protoMechBV(d as ProtoMechDesign).total;
      case 'stationary': return stationaryBV(d as StationaryDesign).total;
    }
  } catch {
    return null;
  }
}

function readEntry(f: FolderListing['files'][number]): Entry {
  const blank = { file: f.name, modified: f.modified, design: null, name: f.name.replace(/\.json$/i, ''), type: null, tons: '', era: '', tech: '', bv: null };
  if (f.text === null) return blank;
  try {
    const d = parseDesignText(f.name, f.text);
    const type = unitTypeOf(d);
    const tons = 'tonnage' in d && typeof d.tonnage === 'number' ? d.tonnage.toLocaleString('en-US') : '';
    return {
      ...blank, design: d, type, tons,
      name: `${d.chassis} ${d.model}`.trim() || blank.name,
      era: getEra(d.era)?.name ?? '',
      tech: d.mixedTech ? 'Mixed' : TECH_BASE_NAMES[d.techBase] ?? '',
      bv: battleValue(d, type),
    };
  } catch {
    return blank;
  }
}

interface Props {
  mode: 'save' | 'load';
  /** The design being edited (saved in save mode). */
  design: AnyDesign;
  onLoad: (design: AnyDesign, fileName: string) => void;
  onSaved: (fileName: string) => void;
  onClose: () => void;
}

/**
 * MechForger's own Save / Load dialog (desktop app), in the app's light or dark theme. It works on one folder
 * (Documents\MechForger to start, then the last one used), listing the designs with their details; the system
 * file dialog is one click away for anywhere else.
 */
export function DesignFileDialog({ mode, design, onLoad, onSaved, onClose }: Props) {
  const files = desktop();
  const [listing, setListing] = useState<FolderListing | null>(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [type, setType] = useState<UnitType | ''>('');
  const [fileName, setFileName] = useState(() => designFileName(design));
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [busy, setBusy] = useState(false);

  const open = async (folder?: string) => {
    if (!files?.list || !files.home) return;
    try {
      setError('');
      setListing(await files.list(folder ?? await files.home()));
    } catch (e) {
      setError((e as Error).message);
    }
  };
  useEffect(() => { void open(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const entries = useMemo(() => (listing?.files ?? []).map(readEntry), [listing]);
  const types = useMemo(() => [...new Set(entries.map((e) => e.type).filter((t): t is UnitType => !!t))], [entries]);
  const q = query.trim().toLowerCase();
  const shown = entries
    .filter((e) => (!type || e.type === type) && (!q || e.name.toLowerCase().includes(q) || e.file.toLowerCase().includes(q)))
    .sort((a, b) => a.name.localeCompare(b.name));

  const load = async (e: Entry) => {
    if (!e.design || !listing) return;
    await files?.used?.(listing.folder);
    onLoad(e.design, e.file);
    onClose();
  };

  const name = (fileName.trim() || 'Unnamed').replace(/[<>:"/\\|?*\x00-\x1f]+/g, '_').replace(/(\.json)?$/i, '.json');
  const save = async (overwrite: boolean) => {
    if (!files?.write || !listing) return;
    setBusy(true);
    try {
      const result = await files.write(listing.folder, name, designText(design), overwrite);
      if (result.exists) { setConfirmReplace(true); return; }
      onSaved(result.saved ?? name);
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const changeFolder = async () => {
    const picked = await files?.chooseFolder?.(listing?.folder ?? '');
    if (picked) void open(picked);
  };

  // The system file dialog, for anywhere this dialog does not reach.
  const systemDialog = async () => {
    onClose();
    if (mode === 'save') {
      const saved = await saveDesignFile(design);
      if (saved) onSaved(saved);
    } else {
      const picked = await loadDesignFile();
      if (picked) onLoad(picked.design, picked.name);
    }
  };

  const fmtDate = (ms: number) => new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal design-files" role="dialog" aria-modal="true" aria-labelledby="design-files-title" onClick={(e) => e.stopPropagation()}>
        <div className="row">
          <h2 id="design-files-title" style={{ margin: 0 }}>{mode === 'save' ? 'Save design' : 'Load design'}</h2>
          <span className="spacer" />
          <button onClick={onClose}>Close</button>
        </div>

        <div className="design-files-folder">
          <button onClick={() => listing?.parent && void open(listing.parent)} disabled={!listing?.parent} title="Up one folder" aria-label="Up one folder">↑</button>
          <span className="design-files-path" title={listing?.folder}>{listing?.folder ?? 'Opening…'}</span>
          <button onClick={() => void changeFolder()}>Change folder…</button>
        </div>

        {mode === 'load' && (
          <div className="design-files-filters">
            <input type="search" placeholder="Search designs" aria-label="Search designs" value={query} onChange={(e) => setQuery(e.target.value)} autoFocus />
            <select aria-label="Unit type" value={type} onChange={(e) => setType(e.target.value as UnitType | '')}>
              <option value="">All types</option>
              {types.map((t) => <option key={t} value={t}>{TYPE_NAMES[t]}</option>)}
            </select>
          </div>
        )}

        <div className="design-files-list">
          <table className="catalog">
            <thead>
              <tr><th className="left">Name</th><th className="left">Type</th><th>Tons</th><th className="left">Tech</th><th className="left">Era</th><th>BV</th><th className="left">Saved</th></tr>
            </thead>
            <tbody>
              {(listing?.folders ?? []).map((f) => (
                <tr key={`dir:${f}`} className="design-files-dir" onClick={() => listing && void open(`${listing.folder}${listing.folder.includes('\\') ? '\\' : '/'}${f}`)}>
                  <td className="left" colSpan={7}>📁 {f}</td>
                </tr>
              ))}
              {shown.map((e) => (
                <tr
                  key={e.file}
                  className={`${e.design ? '' : 'design-files-bad'} ${mode === 'save' && e.file.toLowerCase() === name.toLowerCase() ? 'selected' : ''}`}
                  onClick={() => (mode === 'load' ? void load(e) : (setFileName(e.file), setConfirmReplace(false)))}
                  title={e.design ? e.file : `${e.file} is not a MechForger design`}
                >
                  <td className="left">{e.name}</td>
                  <td className="left">{e.type ? TYPE_NAMES[e.type] : 'Not a design'}</td>
                  <td className="num">{e.tons}</td>
                  <td className="left">{e.tech}</td>
                  <td className="left">{e.era}</td>
                  <td className="num">{e.bv?.toLocaleString('en-US') ?? ''}</td>
                  <td className="left muted">{fmtDate(e.modified)}</td>
                </tr>
              ))}
              {listing && !shown.length && (
                <tr><td colSpan={7} className="muted">{entries.length ? 'No designs match.' : 'No designs in this folder yet.'}</td></tr>
              )}
            </tbody>
          </table>
        </div>

        {error && <p className="design-files-error" role="alert">{error}</p>}

        {mode === 'save' ? (
          <div className="design-files-save">
            <label htmlFor="design-file-name">File name</label>
            <input id="design-file-name" value={fileName} autoFocus
              onChange={(e) => { setFileName(e.target.value); setConfirmReplace(false); }}
              onKeyDown={(e) => e.key === 'Enter' && void save(false)} />
            {confirmReplace && <span className="design-files-warn">{name} already exists.</span>}
            <span className="spacer" />
            <button onClick={() => void systemDialog()}>System dialog…</button>
            {confirmReplace
              ? <button className="primary" onClick={() => void save(true)} disabled={busy}>Replace</button>
              : <button className="primary" onClick={() => void save(false)} disabled={busy || !listing}>Save</button>}
          </div>
        ) : (
          <div className="design-files-save">
            <span className="muted small">Click a design to load it.</span>
            <span className="spacer" />
            <button onClick={() => void systemDialog()}>System dialog…</button>
          </div>
        )}
      </div>
    </div>
  );
}
