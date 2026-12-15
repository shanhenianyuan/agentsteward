// Pure graph projection: retain source evidence, aggregate only display edges.
export function projectGraph(modules, edges) {
  const byName = new Map(modules.map(m => [m.name, m.id]));
  const pairs = new Map();
  for (const e of edges) {
    const source = byName.get(e.source), target = byName.get(e.target);
    if (!source || !target || source === target) continue;
    const id = JSON.stringify([source, target]);
    const existing = pairs.get(id);
    if (existing) existing.count++;
    else pairs.set(id, { id: `edge:${id}`, source, target, count: 1 });
  }
  return [...pairs.values()];
}
export function fileNeighborhood(architecture, moduleName, query = '') {
  const files = (architecture.files || []).filter(f => f.module === moduleName && f.path.toLowerCase().includes(query.toLowerCase()));
  const paths = new Set(files.map(f => f.path));
  const edges = (architecture.fileEdges || []).filter(e => paths.has(e.source) || paths.has(e.target));
  return { files, edges };
}
