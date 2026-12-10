import crypto from 'node:crypto';
import path from 'node:path';
import { diffLines } from 'diff';
import { parseCodeFile } from './codeIntelligence.js';

const SOURCE_EXTENSIONS = new Set([
  '.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.py', '.go', '.rs', '.java',
  '.kt', '.swift', '.c', '.cc', '.cpp', '.h', '.hpp', '.cs', '.php', '.rb', '.vue', '.svelte'
]);
const BLOCK_TYPES = new Set(['function', 'class', 'method', 'interface', 'type', 'enum', 'constant', 'variable', 'property', 'accessor', 'enum-member', 'struct', 'trait', 'schema', 'logic']);

function sha(value) {
  return crypto.createHash('sha256').update(String(value || '')).digest('hex');
}

function fallbackSymbols(filePath, content) {
  const ext = path.extname(filePath).toLowerCase();
  const lines = String(content || '').split(/\r?\n/);
  let patterns = [];
  if (ext === '.py') {
    patterns = [
      { type: 'class', re: /^(\s*)class\s+([\w]+)/, nameIndex: 2 },
      { type: 'function', re: /^(\s*)(?:async\s+)?def\s+([\w]+)/, nameIndex: 2 }
    ];
  } else if (ext === '.rb') {
    patterns = [
      { type: 'class', re: /^\s*class\s+([\w:]+)/ },
      { type: 'module', re: /^\s*module\s+([\w:]+)/ },
      { type: 'function', re: /^\s*def\s+([\w!?=]+)/ }
    ];
  } else if (ext === '.go') {
    patterns = [
      { type: 'struct', re: /^\s*type\s+([A-Za-z_]\w*)\s+struct\b/ },
      { type: 'interface', re: /^\s*type\s+([A-Za-z_]\w*)\s+interface\b/ },
      { type: 'function', re: /^\s*func\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)\s*\(/ }
    ];
  } else if (ext === '.rs') {
    patterns = [
      { type: 'struct', re: /^\s*(?:pub(?:\([^)]*\))?\s+)?struct\s+([A-Za-z_]\w*)/ },
      { type: 'enum', re: /^\s*(?:pub(?:\([^)]*\))?\s+)?enum\s+([A-Za-z_]\w*)/ },
      { type: 'trait', re: /^\s*(?:pub(?:\([^)]*\))?\s+)?trait\s+([A-Za-z_]\w*)/ },
      { type: 'type', re: /^\s*(?:pub(?:\([^)]*\))?\s+)?type\s+([A-Za-z_]\w*)/ },
      { type: 'function', re: /^\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+([A-Za-z_]\w*)/ }
    ];
  } else {
    patterns = [
      { type: 'class', re: /^\s*(?:export\s+|public\s+|abstract\s+|final\s+|open\s+|internal\s+)*(?:class|record)\s+([\w$]+)/ },
      { type: 'interface', re: /^\s*(?:export\s+|public\s+|internal\s+)*(?:interface|protocol)\s+([\w$]+)/ },
      { type: 'type', re: /^\s*(?:export\s+|public\s+)*(?:type|typedef)\s+([\w$]+)/ },
      { type: 'enum', re: /^\s*(?:export\s+|public\s+)*(?:enum)\s+([\w$]+)/ },
      { type: 'struct', re: /^\s*(?:export\s+|public\s+)*(?:struct)\s+([\w$]+)/ },
      { type: 'trait', re: /^\s*(?:export\s+|public\s+)*(?:trait)\s+([\w$]+)/ },
      { type: 'function', re: /^\s*(?:export\s+|public\s+|private\s+|protected\s+)*(?:async\s+)?function\s+([\w$]+)/ },
      { type: 'function', re: /^\s*(?:export\s+)?(?:async\s+)?(?:const|let|var)\s+([\w$]+)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[\w$]+)\s*=>/ }
    ];
    if (['.java', '.kt', '.cs', '.swift', '.c', '.cc', '.cpp', '.h', '.hpp', '.php'].includes(ext)) {
      patterns.push({
        type: 'method',
        re: /^\s*(?:(?:public|protected|private|static|final|abstract|synchronized|override|async|extern|virtual|inline|constexpr|native|open|internal|pub|unsafe|default)\s+)*(?:[\w:<>,\[\]?*&.]+\s+)+([A-Za-z_$][\w$]*)\s*\(/,
        skipNames: new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'throw', 'new', 'sizeof', 'typeof'])
      });
    }
  }

  const found = [];
  for (let index = 0; index < lines.length; index += 1) {
    for (const pattern of patterns) {
      const match = lines[index].match(pattern.re);
      if (!match) continue;
      const name = match[pattern.nameIndex || 1];
      if (!name || pattern.skipNames?.has(name)) continue;
      const pythonIndent = ext === '.py' ? match[1].length : 0;
      let endLine = index + 1;
      if (ext === '.py' || ext === '.rb') {
        const indent = ext === '.py' ? pythonIndent : (lines[index].match(/^\s*/)?.[0].length || 0);
        for (let cursor = index + 1; cursor < lines.length; cursor += 1) {
          const candidate = lines[cursor];
          const nextDeclaration = ext === '.py' ? /^(?:\s*)(?:async\s+)?(?:def|class)\b/.test(candidate) : /^\s*(?:def|class|module)\b/.test(candidate);
          if (candidate.trim() && !candidate.trim().startsWith('#') && nextDeclaration && (candidate.match(/^\s*/)[0].length <= indent)) {
            endLine = cursor;
            break;
          }
          endLine = cursor + 1;
        }
      } else {
        let depth = 0;
        let opened = false;
        const scanLimit = Math.min(lines.length, index + 400);
        for (let cursor = index; cursor < scanLimit; cursor += 1) {
          for (const character of lines[cursor]) {
            if (character === '{') { depth += 1; opened = true; }
            else if (character === '}') depth -= 1;
          }
          if (opened && depth <= 0) { endLine = cursor + 1; break; }
          if (!opened && cursor > index + 8) break;
        }
      }
      const exported = (['.py', '.rb'].includes(ext) && !name.startsWith('_')) || /^\s*(?:export|pub|public)\b/.test(lines[index]) || (ext === '.go' && /^[A-Z]/.test(name));
      found.push({ name, qualifiedName: name, type: pattern.type, line: index + 1, endLine, exported });
      break;
    }
  }
  return found.slice(0, 500);
}

function fallbackSignature(lines, start, end) {
  let value = '';
  let depth = 0;
  let sawParen = false;
  for (let index = Math.max(0, start - 1); index < Math.min(lines.length, Math.max(start, end), start + 15); index += 1) {
    const line = lines[index] || '';
    value += ` ${line.trim()}`;
    for (const character of line) {
      if (character === '(') { depth += 1; sawParen = true; }
      else if (character === ')') depth = Math.max(0, depth - 1);
    }
    if (line.includes('{') || line.includes('=>') || (sawParen && depth === 0 && /[;:]\s*$/.test(line.trim()))) break;
    if (!sawParen && index >= start) break;
  }
  return value.replace(/\s+/g, ' ').trim().slice(0, 500);
}

function symbolIndex(filePath, content) {
  if (!content) return new Map();
  const ext = path.extname(filePath).toLowerCase();
  if (!SOURCE_EXTENSIONS.has(ext)) return new Map();
  const fallback = fallbackSymbols(filePath, content);
  const parsed = parseCodeFile(filePath, content, fallback, []);
  const symbols = parsed.symbols?.length ? parsed.symbols : fallback;
  const lines = String(content).split(/\r?\n/);
  return new Map(symbols.map((symbol) => {
    const start = Math.max(1, Number(symbol.line) || 1);
    const end = Math.max(start, Number(symbol.endLine) || Math.min(lines.length, start + 1));
    const body = lines.slice(start - 1, end).join('\n');
    const key = `${symbol.type || 'symbol'}:${symbol.qualifiedName || symbol.name}`;
    return [key, {
      key, name: symbol.name, qualifiedName: symbol.qualifiedName || symbol.name,
      type: symbol.type || 'symbol', exported: Boolean(symbol.exported),
      lineStart: start, lineEnd: end, signature: String(symbol.signature || fallbackSignature(lines, start, end)).trim().slice(0, 500),
      digest: sha(body)
    }];
  }));
}

function normalizeBlockName(value) {
  return String(value || '').trim().replace(/\s+/g, '').replace(/\(.*$/, '').replace(/<.*$/, '').toLowerCase();
}

function plannedBlockFor(symbol, blocks = []) {
  const names = [symbol.name, symbol.qualifiedName].map(normalizeBlockName).filter(Boolean);
  return blocks.find((block) => {
    const candidate = normalizeBlockName(block.name);
    return candidate && names.some((name) => name === candidate || name.endsWith(`.${candidate}`) || candidate.endsWith(`.${name}`));
  }) || null;
}


function redactDiffLine(value) {
  return String(value || '')
    .replace(/((?:api[_-]?key|(?:access[_-]?)?token|authorization|secret|password|credential)\s*[:=]\s*)(["']?)[^\s"',;]+/gi, '$1$2[REDACTED]')
    .replace(/\bsk-[A-Za-z0-9_-]{12,}\b/g, '[REDACTED_KEY]')
    .replace(/\b(?:AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|npm_[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{10,})\b/g, '[REDACTED_TOKEN]')
    .replace(/(Bearer\s+)[A-Za-z0-9._~+\/-]{12,}/gi, '$1[REDACTED]')
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----/g, '[REDACTED_PRIVATE_KEY]')
    .slice(0, 300);
}

function diffPreview(beforeContent, afterContent, filePath, maxLines = 40) {
  if (!SOURCE_EXTENSIONS.has(path.extname(filePath).toLowerCase())) return [];
  if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(`${beforeContent}\n${afterContent}`)) return [];
  const result = [];
  let oldLine = 1;
  let newLine = 1;
  for (const part of diffLines(String(beforeContent || ''), String(afterContent || ''))) {
    const lines = part.value.split('\n');
    if (lines.at(-1) === '') lines.pop();
    if (part.added) {
      for (const line of lines) {
        if (result.length >= maxLines) break;
        result.push({ kind: 'added', oldLine: null, newLine, text: redactDiffLine(line) });
        newLine += 1;
      }
    } else if (part.removed) {
      for (const line of lines) {
        if (result.length >= maxLines) break;
        result.push({ kind: 'removed', oldLine, newLine: null, text: redactDiffLine(line) });
        oldLine += 1;
      }
    } else {
      oldLine += lines.length;
      newLine += lines.length;
    }
    if (result.length >= maxLines) break;
  }
  return result;
}

function lineDelta(beforeContent, afterContent) {
  let added = 0;
  let removed = 0;
  for (const part of diffLines(String(beforeContent || ''), String(afterContent || ''))) {
    if (part.added) added += (part.count ?? part.value.split('\n').length - 1);
    if (part.removed) removed += (part.count ?? part.value.split('\n').length - 1);
  }
  return { added: Math.max(0, added), removed: Math.max(0, removed) };
}

/**
 * Compare two observed file versions and produce a bounded, serializable record.
 * The function is deliberately conservative: unknown block-level changes are
 * surfaced as review findings instead of being treated as safe.
 */
export function analyzeLiveCodeChange({ filePath, beforeContent = '', afterContent = '', action = '修改', changePlan = [], baselineAvailable = true } = {}) {
  const before = String(beforeContent || '');
  const after = String(afterContent || '');
  const plan = Array.isArray(changePlan) ? changePlan.find((item) => item.filePath === filePath) || null : null;
  if (!baselineAvailable && action !== '新增') {
    return {
      version: 1, filePath, action, observedAt: new Date().toISOString(),
      fileStatus: action === '删除' ? 'deleted-baseline-unavailable' : 'modified-baseline-unavailable', lineDelta: null, symbolChanges: [],
      summary: action === '删除' ? '检测到文件删除，但没有可用的前序内容快照，暂不能可靠计算被删除的代码符号' : '检测到文件变化，但没有可用的前序内容快照，暂不能可靠计算行级和符号级差异',
      counts: { addedSymbols: 0, modifiedSymbols: 0, removedSymbols: 0, removedExports: 0, unplannedRemovedExports: 0, plannedRemovedExports: 0, exportSignatureChanges: 0, unplannedSymbols: 0, reviewSymbols: 0 },
      severity: 'medium', blocking: false, plannedFileDeletion: false,
      reasons: [action === '删除' ? '文件删除事件已捕获，但缺少前序内容快照；不能据此断言具体函数或接口已被删除' : '文件在监控基线快照之外；本次只确认文件发生变化，不推断函数删除或接口破坏'],
      recommendedActions: ['保留当前文件快照；后续写入将继续逐次对比', '对该文件补做 Git 基线差异和关联功能回归'],
      parser: 'baseline-unavailable'
    };
  }
  const plannedBlocks = (plan?.blocks || []).filter((block) => BLOCK_TYPES.has(String(block.type || '').toLowerCase()));
  const beforeSymbols = symbolIndex(filePath, before);
  const afterSymbols = symbolIndex(filePath, after);
  const changes = [];

  for (const [key, oldSymbol] of beforeSymbols) {
    const next = afterSymbols.get(key);
    const block = plannedBlockFor(oldSymbol, plannedBlocks);
    if (!next) {
      const explicitlyPlanned = plan?.changeType === 'delete' || block?.operation === 'remove';
      const planMatched = Boolean(explicitlyPlanned || block);
      changes.push({
        kind: 'removed', ...oldSymbol, planned: Boolean(explicitlyPlanned), planMatched,
        blockPlanStatus: explicitlyPlanned ? 'approved' : block ? 'operation-mismatch' : 'unplanned',
        planOperation: block?.operation || (plan?.changeType === 'delete' ? 'delete-file' : null)
      });
    } else if (oldSymbol.digest !== next.digest || oldSymbol.signature !== next.signature) {
      const explicitlyPlanned = Boolean(block && ['modify', 'refactor'].includes(block.operation));
      changes.push({
        kind: 'modified', ...next, previousLineStart: oldSymbol.lineStart, previousLineEnd: oldSymbol.lineEnd,
        previousSignature: oldSymbol.signature, planned: explicitlyPlanned, planMatched: Boolean(block),
        blockPlanStatus: explicitlyPlanned ? 'approved' : block ? 'candidate-review' : 'unplanned',
        planOperation: block?.operation || null, signatureChanged: oldSymbol.signature !== next.signature
      });
    }
  }
  for (const [key, next] of afterSymbols) {
    if (beforeSymbols.has(key)) continue;
    const block = plannedBlockFor(next, plannedBlocks);
    const explicitlyPlanned = Boolean(block && ['add', 'modify', 'refactor'].includes(block.operation));
    changes.push({
      kind: 'added', ...next, planned: explicitlyPlanned, planMatched: Boolean(block),
      blockPlanStatus: explicitlyPlanned ? 'approved' : block ? 'candidate-review' : 'unplanned',
      planOperation: block?.operation || null
    });
  }

  const lines = lineDelta(before, after);
  const removedSymbols = changes.filter((item) => item.kind === 'removed');
  const removedExports = removedSymbols.filter((item) => item.exported);
  const unplannedRemovedExports = removedExports.filter((item) => !item.planned);
  const plannedRemovedExports = removedExports.filter((item) => item.planned);
  const exportSignatureChanges = changes.filter((item) => item.kind === 'modified' && item.exported && item.signatureChanged);
  const unplannedSymbols = changes.filter((item) => !item.planMatched);
  const reviewSymbols = changes.filter((item) => item.blockPlanStatus === 'candidate-review' || item.blockPlanStatus === 'operation-mismatch');
  const plannedFileDeletion = action === '删除' && plan?.changeType === 'delete';
  const wholeFileDeletion = action === '删除' && before.length > 0;
  const reasons = [];
  let severity = 'low';

  if (wholeFileDeletion && !plannedFileDeletion) {
    severity = 'critical';
    reasons.push('删除了整个文件，且开发计划未声明删除该文件');
  } else if (wholeFileDeletion && plannedFileDeletion) {
    severity = 'high';
    reasons.push('计划内删除整个文件；仍须核对全部引用、替代实现和既有功能回归，不能仅凭计划批准直接放行');
  }
  if (unplannedRemovedExports.length && !plannedFileDeletion) {
    severity = 'critical';
    reasons.push(`移除了 ${unplannedRemovedExports.length} 个未在计划中声明删除的导出符号，可能破坏现有调用方或外部接口`);
  } else if (removedSymbols.some((item) => !item.planned) && !plannedFileDeletion && severity !== 'critical') {
    severity = 'high';
    reasons.push(`移除了 ${removedSymbols.filter((item) => !item.planned).length} 个未在计划中声明删除的代码符号，需要确认调用方与既有功能影响`);
  }
  if (plannedRemovedExports.length && severity !== 'critical') {
    severity = 'high';
    reasons.push(`计划内删除了 ${plannedRemovedExports.length} 个公共导出符号，仍需核对全部调用方、兼容层和既有功能回归`);
  }
  if (exportSignatureChanges.length && severity !== 'critical') {
    severity = 'high';
    reasons.push('修改了公共导出符号签名；即使属于任务计划，也必须先验证调用方兼容性');
  }
  if (unplannedSymbols.length && severity === 'low') {
    severity = 'medium';
    reasons.push(`${unplannedSymbols.length} 个代码符号变化没有对应的计划代码块`);
  }
  if (reviewSymbols.length && severity === 'low') {
    severity = 'medium';
    reasons.push(`${reviewSymbols.length} 个代码块仅列为候选审查点，尚未明确批准本次具体操作`);
  }
  if (lines.removed >= 40 && lines.removed > Math.max(20, lines.added * 2) && severity === 'low') {
    severity = 'medium';
    reasons.push(`本次删除 ${lines.removed} 行，明显多于新增 ${lines.added} 行，需要检查是否误删逻辑`);
  }
  if (plannedFileDeletion && severity === 'low') reasons.push('文件删除与批准计划一致，仍需验证其调用方迁移和回归结果');
  if (!reasons.length) reasons.push('未发现明显的代码块删除或接口破坏信号；这不代表功能已经通过回归验证');

  const blocking = severity === 'critical' || plannedFileDeletion || plannedRemovedExports.length > 0 || exportSignatureChanges.length > 0 || (severity === 'high' && changes.some((item) => !item.planned && item.kind === 'removed'));
  return {
    version: 1,
    filePath,
    action,
    observedAt: new Date().toISOString(),
    fileStatus: wholeFileDeletion ? 'deleted' : before.length === 0 && after.length > 0 ? 'created' : 'modified',
    lineDelta: lines,
    diffPreview: diffPreview(before, after, filePath),
    symbolChanges: changes.slice(0, 160),
    summary: `${changes.length} 个代码符号变化 · +${lines.added}/-${lines.removed} 行`,
    counts: {
      addedSymbols: changes.filter((item) => item.kind === 'added').length,
      modifiedSymbols: changes.filter((item) => item.kind === 'modified').length,
      removedSymbols: removedSymbols.length,
      removedExports: removedExports.length,
      unplannedRemovedExports: unplannedRemovedExports.length,
      plannedRemovedExports: plannedRemovedExports.length,
      exportSignatureChanges: exportSignatureChanges.length,
      unplannedSymbols: unplannedSymbols.length,
      reviewSymbols: reviewSymbols.length
    },
    severity,
    blocking,
    plannedFileDeletion,
    reasons,
    recommendedActions: [
      ...(blocking ? ['暂停该任务后续写入，检查实际 Diff 和被移除符号的调用方'] : []),
      ...(removedSymbols.length ? ['对被删除函数、方法、类和类型执行全仓引用检索，并运行关联历史回归用例'] : []),
      ...(plannedRemovedExports.length || exportSignatureChanges.length ? ['暂停任务，核对公共接口调用方、兼容层及受影响旧功能；通过后再人工解除冻结'] : []),
      ...(reviewSymbols.length ? ['将候选审查点补充为明确的 modify/add/remove/refactor 操作后再继续'] : []),
      ...(changes.some((item) => item.kind === 'modified' && item.exported && item.signatureChanged) ? ['检查 API/类型契约兼容性，必要时保留兼容包装或迁移层'] : []),
      '将本次变更与任务验收标准、功能清单和测试基线逐项核对'
    ],
    parser: SOURCE_EXTENSIONS.has(path.extname(filePath).toLowerCase()) ? (beforeSymbols.size || afterSymbols.size ? 'ast-or-fallback' : 'no-symbols') : 'not-source'
  };
}
