import { useEffect, useRef, useState } from 'react';
import type { Paper } from './PrintDialog';
import { PrintDialog, desktopPrint } from './PrintDialog';
import type { MechDesign } from '../../rules/types';
import { configurationDesigns } from '../../rules/omni';
import type { VehicleDesign } from '../../rules/vehicle';
import { isVehicle } from '../../rules/vehicle';
import type { SupportVehicleDesign } from '../../rules/support';
import { isSupport } from '../../rules/support';
import { StationaryRecordSheet, ProtoMechRecordSheet, BattleArmorRecordSheet, InfantryRecordSheet, FighterRecordSheet, MechRecordSheet, SupportRecordSheet, VehicleRecordSheet, VesselRecordSheet } from './RecordSheets';
import type { VesselDesign } from '../../rules/vessel';
import { isVessel } from '../../rules/vessel';
import type { FighterDesign } from '../../rules/fighter';
import { isFighter } from '../../rules/fighter';
import type { BattleArmorDesign } from '../../rules/battlearmor';
import { isBattleArmor } from '../../rules/battlearmor';
import type { InfantryDesign } from '../../rules/infantry';
import type { ProtoMechDesign } from '../../rules/protomech';
import { isProtoMech } from '../../rules/protomech';
import type { StationaryDesign } from '../../rules/stationary';
import { isStationary } from '../../rules/stationary';
import { isInfantry } from '../../rules/infantry';

interface Props {
  design: MechDesign | VehicleDesign | SupportVehicleDesign | FighterDesign | VesselDesign | BattleArmorDesign | InfantryDesign | ProtoMechDesign | StationaryDesign;
  onClose: () => void;
}



/** Full-screen preview of the record sheet(s), printed with the browser / app print dialog. */
export function PrintPreview({ design, onClose }: Props) {
  const isMech = !isVehicle(design) && !isSupport(design) && !isFighter(design) && !isVessel(design) && !isBattleArmor(design) && !isInfantry(design) && !isProtoMech(design) && !isStationary(design);
  const mech = isMech ? (design as MechDesign) : null;
  const [allConfigs, setAllConfigs] = useState(false);
  const [paper, setPaper] = useState<Paper>(() => (navigator.language === 'en-US' ? 'letter' : 'a4'));

  // The desktop app prints through MechForger's own (themed) print dialog; a browser uses its own.
  const [dialogOpen, setDialogOpen] = useState(false);
  const dialogOpenRef = useRef(false);
  dialogOpenRef.current = dialogOpen;
  const print = () => (desktopPrint() ? setDialogOpen(true) : window.print());

  useEffect(() => {
    // Escape closes the print dialog first, then the preview.
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && (dialogOpenRef.current ? setDialogOpen(false) : onClose());
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Paper size has to be set on @page, which only a stylesheet can do.
  useEffect(() => {
    const style = document.createElement('style');
    style.textContent = `@page { size: ${paper === 'a4' ? 'A4' : 'letter'} portrait; margin: 8mm; }`;
    document.head.appendChild(style);
    return () => style.remove();
  }, [paper]);

  // The desktop app's print dialog has no preview of its own, so it gets a Print preview button; a browser's
  // print dialog already shows one.
  const canPreview = !!desktopPrint()?.preview;
  const [previewing, setPreviewing] = useState(false);
  const preview = async () => {
    setPreviewing(true);
    try {
      await desktopPrint()?.preview?.(paper, `${design.chassis} ${design.model}`.trim() || 'Record sheet');
    } finally {
      setPreviewing(false);
    }
  };

  const mechs: MechDesign[] = mech
    ? mech.omni && allConfigs
      ? configurationDesigns(mech).map((c) => c.design)
      : [mech]
    : [];

  return (
    <div className="print-overlay" role="dialog" aria-modal="true" aria-label="Print record sheet">
      <div className="print-controls">
        <strong>Record sheet</strong>
        {mech?.omni && (
          <label className="check">
            <input type="checkbox" checked={allConfigs} onChange={(e) => setAllConfigs(e.target.checked)} />
            All {mech.omni.configurations.length} configurations
          </label>
        )}
        <label className="check">
          Paper{' '}
          <select aria-label="Paper size" value={paper} onChange={(e) => setPaper(e.target.value as Paper)}>
            <option value="letter">US Letter</option>
            <option value="a4">A4</option>
          </select>
        </label>
        <span className="spacer" />
        <span className="muted small">
          {canPreview ? 'Print preview shows the pages as they will print, and can save them as a PDF.' : 'Choose “Save as PDF” in the print dialog for a PDF.'}
        </span>
        {canPreview && <button onClick={() => void preview()} disabled={previewing}>{previewing ? 'Preparing…' : 'Print preview…'}</button>}
        <button className="primary" onClick={print}>Print…</button>
        <button onClick={onClose}>Close</button>
      </div>
      {dialogOpen && <PrintDialog paper={paper} onPaper={setPaper} sheets={isMech ? mechs.length : 1} onClose={() => setDialogOpen(false)} />}
      <div className={`print-pages paper-${paper}`}>
        {isMech
          ? mechs.map((m, i) => <MechRecordSheet key={i} design={m} />)
          : isStationary(design) ? <StationaryRecordSheet design={design} />
          : isProtoMech(design) ? <ProtoMechRecordSheet design={design} />
          : isBattleArmor(design) ? <BattleArmorRecordSheet design={design} />
          : isInfantry(design) ? <InfantryRecordSheet design={design} />
          : isVessel(design) ? <VesselRecordSheet design={design} />
          : isFighter(design) ? <FighterRecordSheet design={design} />
          : isSupport(design) ? <SupportRecordSheet design={design} />
          : <VehicleRecordSheet design={design as VehicleDesign} />}
      </div>
    </div>
  );
}
