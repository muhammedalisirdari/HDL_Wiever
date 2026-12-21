/** Placement hints that ELK may refuse; stripping them gives a graph ELK always lays out. */
import type { ElkNode } from 'elkjs/lib/elk-api';

const HINTS = ['elk.layered.crossingMinimization.positionChoiceConstraint', 'elk.layered.crossingMinimization.inLayerSuccOf', 'elk.priority'];

/** a copy of the graph without FIRST / LAST layer constraints and ordering hints; undefined when it has none */
export function withoutPlacementHints(graph: ElkNode): ElkNode | undefined {
  const copy = structuredClone(graph);
  let changed = false;
  const walk = (n: ElkNode) => {
    const o = n.layoutOptions;
    if (o) {
      const lc = o['elk.layered.layering.layerConstraint'];
      if (lc === 'FIRST' || lc === 'LAST') {
        delete o['elk.layered.layering.layerConstraint'];
        changed = true;
      }
      for (const k of HINTS)
        if (k in o) {
          delete o[k];
          changed = true;
        }
    }
    n.children?.forEach(walk);
  };
  walk(copy);
  return changed ? copy : undefined;
}
