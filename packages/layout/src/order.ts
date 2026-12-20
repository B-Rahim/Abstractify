import type { Sidecar } from './index.js';
import type { View, ViewNode } from './types.js';

/**
 * Draw order (draw.io's To Front / To Back / Bring Forward / Send Backward).
 * Once the user has changed it, a view's `order` lists every node back to
 * front, as it is painted: a container right before its contents, so a part
 * always stays above its own container and a container's contents stack with
 * it. The user only reorders siblings. A node added later goes on top of its
 * siblings, as in draw.io (`keepOrder` slots it in). The viewer draws by this
 * list and needs no rule of its own. Visual only: kept in the layout file,
 * never in the DSL.
 */
export type OrderChange = 'front' | 'back' | 'forward' | 'backward';

/** Siblings under each parent ('' for the top), back to front; nodes not in `order` come last, in text order. */
function siblingsByParent(view: View): Map<string, ViewNode[]> {
  const rank = new Map((view.order ?? []).map((id, i) => [id, i]));
  const groups = new Map<string, ViewNode[]>();
  view.nodes.forEach((n) => groups.set(n.parent ?? '', [...(groups.get(n.parent ?? '') ?? []), n]));
  const text = new Map(view.nodes.map((n, i) => [n.id, i]));
  const key = (n: ViewNode) => rank.get(n.id) ?? Number.MAX_SAFE_INTEGER;
  for (const g of groups.values()) g.sort((a, b) => key(a) - key(b) || text.get(a.id)! - text.get(b.id)!);
  return groups;
}

/** Every node of a view in the order it is drawn, back to front (a container right before its contents). */
export function paintOrder(view: View): string[] {
  const groups = siblingsByParent(view);
  const out: string[] = [];
  const walk = (parent: string) => {
    for (const n of groups.get(parent) ?? []) {
      out.push(n.id);
      walk(n.id);
    }
  };
  walk('');
  return out;
}

/**
 * Moves nodes in the draw order among their siblings. Several selected
 * siblings keep their order relative to each other. Returns the sidecar
 * unchanged when nothing moves (already at the front, say).
 */
export function reorderNodes(sidecar: Sidecar, viewId: string, ids: readonly string[], how: OrderChange): Sidecar {
  const entry = sidecar.views[viewId];
  if (!entry) throw new Error(`no layout for view \`${viewId}\``);
  const view = entry.view;
  const moving = new Set(ids);
  const groups = siblingsByParent(view);
  let changed = false;
  const placed = new Map<string, string[]>();
  for (const [parent, group] of groups) {
    const before = group.map((n) => n.id);
    if (!before.some((id) => moving.has(id))) continue;
    let after = [...before];
    if (how === 'front') after = [...after.filter((id) => !moving.has(id)), ...after.filter((id) => moving.has(id))];
    else if (how === 'back') after = [...after.filter((id) => moving.has(id)), ...after.filter((id) => !moving.has(id))];
    else if (how === 'forward') {
      // Each moving node passes the next sibling above it that is not moving.
      for (let i = after.length - 2; i >= 0; i--) if (moving.has(after[i]!) && !moving.has(after[i + 1]!)) [after[i], after[i + 1]] = [after[i + 1]!, after[i]!];
    } else {
      for (let i = 1; i < after.length; i++) if (moving.has(after[i]!) && !moving.has(after[i - 1]!)) [after[i], after[i - 1]] = [after[i - 1]!, after[i]!];
    }
    if (after.join('\n') !== before.join('\n')) changed = true;
    placed.set(parent, after);
  }
  if (!changed) return sidecar;
  // Ranks for the reordered groups, then the whole view painted with them.
  const rank = new Map<string, number>();
  for (const group of groups.values()) group.forEach((n, i) => rank.set(n.id, i));
  for (const after of placed.values()) after.forEach((id, i) => rank.set(id, i));
  const ranked = [...view.nodes].sort((a, b) => rank.get(a.id)! - rank.get(b.id)!).map((n) => n.id);
  return { ...sidecar, views: { ...sidecar.views, [viewId]: { ...entry, view: { ...view, order: paintOrder({ ...view, order: ranked }) } } } };
}

/** Keeps a view's draw order after a layout: gone nodes leave it, new ones go on top of their siblings. */
export function keepOrder(view: View, order: readonly string[] | undefined): View {
  if (!order?.length) return view;
  const ids = new Set(view.nodes.map((n) => n.id));
  const kept = order.filter((id) => ids.has(id));
  if (!kept.length) {
    const { order: _, ...rest } = view;
    return rest;
  }
  return { ...view, order: paintOrder({ ...view, order: kept }) };
}
