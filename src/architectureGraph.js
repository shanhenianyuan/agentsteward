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

// Keep the graph readable even for shared libraries with hundreds of importers.
export function fileFocus(architecture, path, page = 0, size = 20) {
  const files = new Map(architecture.files.map(f => [f.path, f]));
  const adjacent = (architecture.fileEdges || []).filter(e =>
    e.source !== e.target && (e.source === path || e.target === path) &&
    files.has(e.source) && files.has(e.target));
  const peers = [...new Set(adjacent.map(e => e.source === path ? e.target : e.source))].sort();
  const pages = Math.max(1, Math.ceil(peers.length / size));
  const index = Math.min(page, pages - 1);
  const paths = new Set([path, ...peers.slice(index * size, (index + 1) * size)]);
  const nodes = [...paths].map(name => {
    const file = files.get(name);
    return { id: 'file:' + name, name, title: file.name || name.split('/').pop(),
      module: file.module, lines: file.lines, symbolCount: file.symbols?.length || 0 };
  });
  return { nodes, pages, index, total: peers.length,
    edges: adjacent.filter(e => paths.has(e.source) && paths.has(e.target)) };
}

// A null prefix represents only the files immediately under the project root.
export function folderGraph(architecture, prefix = '') {
  const groups = new Map(), owner = new Map();
  for (const f of architecture.files || []) {
    if (prefix === null ? f.path.includes('/') : !f.path.startsWith(prefix)) continue;
    const rest = f.path.slice(prefix?.length || 0);
    const slash = rest.indexOf('/');
    const folder = slash >= 0 || prefix === '';
    const path = slash >= 0 ? prefix + rest.slice(0, slash + 1) : folder ? null : f.path;
    const name = JSON.stringify([folder, path]);
    if (!groups.has(name)) groups.set(name, {
      id: 'scope:' + name, name, path, folder, fileCount: 0, lines: 0, degree: 0,
      caption: slash >= 0 ? rest.slice(0, slash) : folder ? '根目录文件' : rest
    });
    const group = groups.get(name);
    group.fileCount++;
    group.lines += f.lines || 0;
    owner.set(f.path, name);
  }
  const edges = [];
  for (const edge of architecture.fileEdges || []) {
    const source = owner.get(edge.source), target = owner.get(edge.target);
    if (!source || !target || source === target) continue;
    edges.push({source, target});
    groups.get(source).degree++;
    groups.get(target).degree++;
  }
  const nodes = [...groups.values()].sort((a,b) => b.degree-a.degree || b.fileCount-a.fileCount || a.caption.localeCompare(b.caption));
  return {nodes, edges};
}

// Only explicit path fields can identify an indexed file. Descriptions, log
// bodies, symbol names and matching basenames must never imply a relationship.
export function evidencePaths(value, index) {
  const result = new Set();
  const fields = new Set(['path','file','filePath','sourceFile','targetFile','callerFile',
    'calleeFile','testFile','files','filePaths','affectedFiles','changedFiles','activeFiles',
    'sourceFiles','testFiles','impactedFiles','codeFiles','relatedFiles']);
  function visit(item, key) {
    if (typeof item === 'string' && fields.has(key)) {
      const path = item.replaceAll('\\','/').replace(/^\.\//,'');
      if (index.has(path)) result.add(path);
    } else if (Array.isArray(item)) {
      for (const v of item) visit(v,key);
    } else if (item && typeof item === 'object') {
      for (const k of Object.keys(item)) visit(item[k], k);
    }
  }
  visit(value,'');
  return [...result].sort();
}

export function linkGroups(graph, paths, scope) {
  const counts = new Map();
  const group = path => scope === null ? path : path.slice(scope.length).includes('/')
    ? path.slice(0, path.indexOf('/',scope.length)+1) : scope === '' ? null : path;
  for (const path of paths) {
    const key = group(path);
    counts.set(key, (counts.get(key)||0)+1);
  }
  return {
    nodes:graph.nodes.map(n => ({...n, hits:counts.get(n.path)||0})),
    selected:path => graph.nodes.find(n=>n.path===group(path))?.id
  };
}
