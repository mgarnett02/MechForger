import { useEffect, useState } from 'react';

export type Paper = 'letter' | 'a4';

/** A printer as the desktop app reports it. */
export interface PrinterChoice {
  name: string;
  displayName: string;
  isDefault: boolean;
}

/** Print settings for printing straight to a printer (no system dialog). */
export interface DirectPrint {
  deviceName: string;
  copies: number;
  color: boolean;
}

export interface DesktopPrint {
  /** Print in portrait on the paper size; with \`direct\`, straight to that printer, otherwise through the system dialog. */
  print: (paper: Paper, direct?: DirectPrint) => Promise<boolean | { ok: boolean; reason?: string }>;
  preview?: (paper: Paper, title: string) => Promise<boolean>;
  printers?: () => Promise<PrinterChoice[]>;
}

export const desktopPrint = () => (window as unknown as { mechforgerPrint?: DesktopPrint }).mechforgerPrint;

const PRINTER_KEY = 'mechforger.printer.v1';

function savedPrinter(): string | null {
  try {
    return localStorage.getItem(PRINTER_KEY);
  } catch {
    return null;
  }
}

interface Props {
  paper: Paper;
  onPaper: (paper: Paper) => void;
  /** Number of record sheets (pages) being printed, for the summary line. */
  sheets: number;
  onClose: () => void;
}

/**
 * MechForger's own print dialog (desktop app): printer, copies, paper and colour, in the app's light or dark theme,
 * printing straight to the printer. The system dialog stays one click away for anything else (duplex, trays, …).
 */
export function PrintDialog({ paper, onPaper, sheets, onClose }: Props) {
  const [printers, setPrinters] = useState<PrinterChoice[] | null>(null);
  const [printer, setPrinter] = useState('');
  const [copies, setCopies] = useState(1);
  const [color, setColor] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    const list = desktopPrint()?.printers;
    if (!list) { setPrinters([]); return; }
    list().then((found) => {
      if (!live) return;
      setPrinters(found);
      const remembered = savedPrinter();
      const pick = found.find((p) => p.name === remembered) ?? found.find((p) => p.isDefault) ?? found[0];
      if (pick) setPrinter(pick.name);
    }).catch(() => live && setPrinters([]));
    return () => { live = false; };
  }, []);

  const print = async () => {
    const desktop = desktopPrint();
    if (!desktop || !printer) return;
    setBusy(true);
    setError('');
    try {
      localStorage.setItem(PRINTER_KEY, printer);
    } catch {
      /* remembering the printer is a convenience only */
    }
    try {
      const result = await desktop.print(paper, { deviceName: printer, copies, color });
      const ok = typeof result === 'boolean' ? result : result.ok;
      if (ok) onClose();
      else setError(typeof result === 'boolean' || !result.reason || result.reason === 'cancelled' ? 'Printing did not start.' : `Printing failed: ${result.reason}.`);
    } finally {
      setBusy(false);
    }
  };

  const systemDialog = () => {
    onClose();
    void desktopPrint()?.print(paper);
  };

  return (
    <div className="modal-backdrop print-dialog-backdrop" onClick={onClose}>
      <div className="modal print-dialog" role="dialog" aria-modal="true" aria-labelledby="print-dialog-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="print-dialog-title">Print</h2>
        <p className="muted small">{sheets} record sheet{sheets === 1 ? '' : 's'}, portrait.</p>
        <div className="print-dialog-fields">
          <label htmlFor="print-printer">Printer</label>
          {printers === null ? (
            <span className="muted">Finding printers…</span>
          ) : printers.length === 0 ? (
            <span className="muted">No printers found. Try the system dialog.</span>
          ) : (
            <select id="print-printer" value={printer} onChange={(e) => setPrinter(e.target.value)}>
              {printers.map((p) => <option key={p.name} value={p.name}>{p.displayName}{p.isDefault ? ' (default)' : ''}</option>)}
            </select>
          )}
          <label htmlFor="print-copies">Copies</label>
          <input id="print-copies" type="number" min={1} max={99} value={copies}
            onChange={(e) => setCopies(Math.max(1, Math.min(99, Math.round(Number(e.target.value) || 1))))} />
          <label htmlFor="print-paper">Paper</label>
          <select id="print-paper" value={paper} onChange={(e) => onPaper(e.target.value as Paper)}>
            <option value="letter">US Letter</option>
            <option value="a4">A4</option>
          </select>
          <label htmlFor="print-color">Colour</label>
          <select id="print-color" value={color ? 'color' : 'mono'} onChange={(e) => setColor(e.target.value === 'color')}>
            <option value="color">Colour</option>
            <option value="mono">Black and white</option>
          </select>
        </div>
        {error && <p className="print-dialog-error" role="alert">{error}</p>}
        <div className="row print-dialog-buttons">
          <button onClick={systemDialog} title="Duplex, paper trays and other printer settings">System dialog…</button>
          <span className="spacer" />
          <button onClick={onClose}>Cancel</button>
          <button className="primary" onClick={() => void print()} disabled={busy || !printer}>{busy ? 'Printing…' : 'Print'}</button>
        </div>
      </div>
    </div>
  );
}
