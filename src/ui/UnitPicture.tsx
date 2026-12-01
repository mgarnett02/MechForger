import type { AnyDesign } from './storage';
import { UNIT_IMAGE_CREDIT, unitImage } from './unitImage';

const MATCH_NOTE = {
  exact: 'Picture of this model',
  chassis: 'Picture of this chassis',
  generic: 'Generic picture for this kind of unit (no picture of this design)',
} as const;

/** The unit's picture (MegaMek's top-down icon), on a paper-coloured tile so it reads in light and dark themes. */
export function UnitPicture({ design, className = '' }: { design: AnyDesign; className?: string }) {
  const img = unitImage(design);
  const name = `${design.chassis} ${design.model}`.trim() || 'Unit';
  return (
    <figure className={`unit-picture ${img.match} ${className}`} title={`${MATCH_NOTE[img.match]}. ${UNIT_IMAGE_CREDIT}`}>
      <img src={img.src} alt={`${name} (${MATCH_NOTE[img.match].toLowerCase()})`} width={84} height={72} />
    </figure>
  );
}

/** An editor's "Summary" heading with the unit's picture beside it. */
export function SummaryHeading({ design }: { design: AnyDesign }) {
  return (
    <div className="summary-head">
      <h2>Summary</h2>
      <UnitPicture design={design} />
    </div>
  );
}
