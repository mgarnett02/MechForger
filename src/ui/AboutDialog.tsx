import { useEffect } from 'react';
import { DISCLAIMER, DISCLAIMER_TITLE } from './legal';
import { APP_VERSION } from '../version';

/** About / Legal window with the full disclaimer. */
export function AboutDialog({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal about" role="dialog" aria-modal="true" aria-labelledby="about-title"
        onClick={(e) => e.stopPropagation()}>
        <h2 id="about-title">MechForger <span className="muted small">{APP_VERSION}</span></h2>
        <p className="muted">A free BattleMech and combat vehicle designer by Mark Garnett.</p>
        <h3>{DISCLAIMER_TITLE}</h3>
        {DISCLAIMER.map((p, i) => <p key={i}>{p}</p>)}
        <h3>Canon unit data</h3>
        <p>
          The bundled canon BattleMechs and vehicles are converted from <b>MegaMek Data</b> by the
          MegaMek Development Team (github.com/MegaMek/mm-data), licensed under Creative Commons
          Attribution-NonCommercial-ShareAlike 4.0. The converted data is shared under the same license.
        </p>
        <h3>Unit pictures</h3>
        <p>
          The unit pictures are MegaMek's top-down map icons, from <b>MegaMek Data</b> by the MegaMek Development Team
          (github.com/MegaMek/mm-data), licensed under Creative Commons Attribution-NonCommercial-ShareAlike 4.0, by the
          artists credited in MegaMek's mekset.txt (listed in unit-images/CREDITS.txt). A design with no picture of its
          own shows its chassis's picture, or a generic one for its kind of unit.
        </p>
        <div className="row" style={{ justifyContent: 'flex-end', marginTop: '1rem' }}>
          <button className="primary" onClick={onClose} autoFocus>Close</button>
        </div>
      </div>
    </div>
  );
}
