import {synthesize} from './businessEngine.js';
import {uiFacts} from './uiFacts.js';
import {httpMap} from './httpMap.js';
import path from 'node:path';
import fs from 'node:fs';

let ts = null;
try { ts = await import('typescript'); } catch { /* regex parser remains available for minimal installs */ }

const JS_TS = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs']);

function isExported(node, api) {
  // A containing exported class exposes public members, but not declarations nested
  // inside a method/function body. Private/protected members are never public API.
  if (node.modifiers?.some((modifier) => modifier.kind === api.SyntaxKind.PrivateKeyword || modifier.kind === api.SyntaxKind.ProtectedKeyword)) return false;
  if (node.modifiers?.some((modifier) => modifier.kind === api.SyntaxKind.ExportKeyword)) return true;
  let current = node.parent;
  while (current && !api.isSourceFile(current)) {
    if (api.isFunctionLike(current)) return false;
    if (current.modifiers?.some((modifier) => modifier.kind === api.SyntaxKind.ExportKeyword)) return true;
    current = current.parent;
  }
  return false;
}

function lineOf(sourceFile, node) {
  return sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
}

function endLineOf(sourceFile, node) {
  return sourceFile.getLineAndCharacterOfPosition(Math.max(node.getStart(sourceFile), node.getEnd() - 1)).line + 1;
}

export function parseCodeFile(filePath, content, fallbackSymbols = [], fallbackImports = []) {
  const ext = path.extname(filePath).toLowerCase();
  if (!ts || !JS_TS.has(ext)) {
    return {
      parser: 'heuristic', confidence: 'low', symbols: fallbackSymbols,
      imports: fallbackImports, diagnostics: []
    };
  }

  const scriptKind = ext === '.tsx' ? ts.ScriptKind.TSX : ext === '.jsx' ? ts.ScriptKind.JSX : ts.ScriptKind.TS;
  const sourceFile = ts.createSourceFile(filePath, content, ts.ScriptTarget.Latest, true, scriptKind);
  const symbols = [];
  const imports = [];
  const lexicalQualifiedName = (node, name) => {
    const owners = [];
    let current = node.parent;
    while (current && !ts.isSourceFile(current)) {
      if ((ts.isFunctionDeclaration(current) || ts.isClassDeclaration(current) || ts.isInterfaceDeclaration(current) || ts.isMethodDeclaration(current) || ts.isEnumDeclaration(current)) && current.name?.text) owners.unshift(current.name.text);
      current = current.parent;
    }
    return [...owners, name].join('.');
  };
  const pushSymbol = (node, nameNode, type, qualifiedName = '') => {
    if (!nameNode?.text) return;
    const name = nameNode.text;
    const memberKinds = [ts.isMethodDeclaration, ts.isMethodSignature, ts.isConstructorDeclaration, ts.isPropertyDeclaration, ts.isPropertySignature, ts.isGetAccessorDeclaration, ts.isSetAccessorDeclaration, ts.isEnumMember];
    const isMember = memberKinds.some((check) => check?.(node));
    const owner = isMember && node.parent?.name?.text ? `${node.parent.name.text}.` : '';
    const qualified = qualifiedName || `${owner}${name}`;
    const callable = node.parameters ? node : (ts.isVariableDeclaration(node) && node.initializer && (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer)) ? node.initializer : null);
    const signature = callable
      ? `${callable.typeParameters?.getText(sourceFile) || ''}(${(callable.parameters || []).map((parameter) => parameter.getText(sourceFile)).join(', ')})${callable.type ? `: ${callable.type.getText(sourceFile)}` : ''}`
      : node.getText(sourceFile).split(/\r?\n/, 1)[0].trim();
    symbols.push({
      id: `${filePath}#${qualified}`, name, qualifiedName: qualified, type,
      line: lineOf(sourceFile, node), endLine: endLineOf(sourceFile, node),
      exported: isExported(node, ts), signature: signature.replace(/\s+/g, ' ').trim().slice(0, 500)
    });
  };
  const visit = (node) => {
    if (ts.isFunctionDeclaration(node)) pushSymbol(node, node.name, 'function');
    else if (ts.isClassDeclaration(node)) pushSymbol(node, node.name, 'class');
    else if (ts.isInterfaceDeclaration(node)) pushSymbol(node, node.name, 'interface');
    else if (ts.isTypeAliasDeclaration(node)) pushSymbol(node, node.name, 'type');
    else if (ts.isEnumDeclaration(node)) pushSymbol(node, node.name, 'enum');
    else if (ts.isMethodDeclaration(node) || ts.isMethodSignature(node)) pushSymbol(node, node.name, 'method');
    else if (ts.isConstructorDeclaration(node)) pushSymbol(node, { text: 'constructor' }, 'method');
    else if (ts.isGetAccessorDeclaration(node) || ts.isSetAccessorDeclaration(node)) pushSymbol(node, node.name, 'accessor');
    else if (ts.isPropertyDeclaration(node) || ts.isPropertySignature(node)) pushSymbol(node, node.name, node.initializer && (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer)) ? 'function' : 'property');
    else if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      const isFunction = node.initializer && (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer));
      const isModuleScope = ts.isSourceFile(node.parent?.parent?.parent) || ts.isModuleBlock(node.parent?.parent?.parent);
      if (isFunction || isModuleScope) {
        const isConst = Boolean(node.parent?.flags & ts.NodeFlags.Const);
        pushSymbol(node, node.name, isFunction ? 'function' : isConst ? 'constant' : 'variable', lexicalQualifiedName(node, node.name.text));
      }
    }
    else if (ts.isEnumMember(node)) pushSymbol(node, node.name, 'enum-member');

    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) imports.push(node.moduleSpecifier.text);
    if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) imports.push(node.moduleSpecifier.text);
    if (ts.isCallExpression(node) && node.arguments.length === 1 && ts.isStringLiteral(node.arguments[0])) {
      const expression = node.expression;
      if ((ts.isIdentifier(expression) && expression.text === 'require') || expression.kind === ts.SyntaxKind.ImportKeyword) {
        imports.push(node.arguments[0].text);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return {
    parser: 'typescript-compiler-api', confidence: 'high',
    symbols: symbols.slice(0, 500), imports: [...new Set(imports)].slice(0, 200),
    diagnostics: (sourceFile.parseDiagnostics || []).slice(0, 30).map((diagnostic) => ({
      line: diagnostic.file?.getLineAndCharacterOfPosition(diagnostic.start || 0).line + 1,
      message: ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ')
    }))
  };
}

export function parserAvailability() {
  return {
    typescript: Boolean(ts),
    parsers: ts ? ['TypeScript Compiler API: JS/TS/JSX/TSX', 'Heuristic: Python/Go/Rust/Java/C/C++/其他'] : ['Heuristic: all supported source languages'],
    note: '未启用 AST 解析的语言使用轻量符号/导入提取，不应视为完整语义索引。'
  };
}


function sourceSymbolDescriptor(declaration, root, api) {
  const sourceFile = declaration.getSourceFile?.();
  if (!sourceFile) return null;
  const variable = api.isVariableDeclaration(declaration);
  const functionInitializer = variable && declaration.initializer && (api.isArrowFunction(declaration.initializer) || api.isFunctionExpression(declaration.initializer));
  const variableContainer = variable ? declaration.parent?.parent?.parent : null;
  const moduleScopedVariable = variable && (api.isSourceFile(variableContainer) || api.isModuleBlock(variableContainer));
  // Only index module-scope data declarations; local variables are not stable API symbols.
  // Local function-valued variables remain useful code-block symbols for precise Agent plans.
  const supported = (variable && (Boolean(functionInitializer) || moduleScopedVariable) && api.isIdentifier(declaration.name)) || api.isFunctionDeclaration(declaration) || api.isClassDeclaration(declaration) ||
    api.isInterfaceDeclaration(declaration) || api.isTypeAliasDeclaration(declaration) || api.isEnumDeclaration(declaration) ||
    api.isMethodDeclaration(declaration) || api.isMethodSignature(declaration) || api.isConstructorDeclaration(declaration) ||
    api.isPropertyDeclaration(declaration) || api.isPropertySignature(declaration) || api.isGetAccessorDeclaration(declaration) ||
    api.isSetAccessorDeclaration(declaration) || api.isEnumMember(declaration);
  if (!supported) return null;
  const filePath = path.relative(root, sourceFile.fileName).split(path.sep).join('/');
  const name = api.isConstructorDeclaration(declaration) ? 'constructor' : declaration.name?.text || declaration.name?.getText?.(sourceFile);
  if (!name) return null;
  const member = api.isMethodDeclaration(declaration) || api.isMethodSignature(declaration) || api.isConstructorDeclaration(declaration) ||
    api.isPropertyDeclaration(declaration) || api.isPropertySignature(declaration) || api.isGetAccessorDeclaration(declaration) ||
    api.isSetAccessorDeclaration(declaration) || api.isEnumMember(declaration);
  const owners = [];
  let ancestor = declaration.parent;
  while (ancestor && !api.isSourceFile(ancestor)) {
    if ((api.isFunctionDeclaration(ancestor) || api.isClassDeclaration(ancestor) || api.isInterfaceDeclaration(ancestor) || api.isMethodDeclaration(ancestor) || api.isEnumDeclaration(ancestor)) && ancestor.name?.text) owners.unshift(ancestor.name.text);
    ancestor = ancestor.parent;
  }
  if (member && declaration.parent?.name?.text && !owners.includes(declaration.parent.name.text)) owners.push(declaration.parent.name.text);
  const owner = owners.length ? `${owners.join('.')}.` : '';
  let type = 'symbol';
  if (functionInitializer || api.isFunctionDeclaration(declaration) || api.isMethodDeclaration(declaration) || api.isMethodSignature(declaration) || api.isConstructorDeclaration(declaration) || api.isGetAccessorDeclaration(declaration) || api.isSetAccessorDeclaration(declaration)) type = 'function';
  else if (api.isClassDeclaration(declaration)) type = 'class';
  else if (api.isInterfaceDeclaration(declaration)) type = 'interface';
  else if (api.isTypeAliasDeclaration(declaration)) type = 'type';
  else if (api.isEnumDeclaration(declaration)) type = 'enum';
  else if (api.isEnumMember(declaration)) type = 'enum-member';
  else if (api.isPropertyDeclaration(declaration) || api.isPropertySignature(declaration)) type = 'property';
  else if (variable && (declaration.parent?.flags & api.NodeFlags.Const)) type = 'constant';
  else if (variable) type = 'variable';
  return { filePath, name, qualifiedName: `${owner}${name}`, type, line: lineOf(sourceFile, declaration), endLine:endLineOf(sourceFile,declaration), exported: isExported(declaration, api) };
}

/**
 * Builds a best-effort TypeScript compiler-backed call and symbol-reference graph for JS/TS workspaces.
 * The function never executes project code. Dynamic dispatch and unresolved symbols
 * are counted explicitly rather than guessed.
 */
export async function buildTypeScriptCallGraph(root, filePaths = [], report) {
  if (!ts) return { available: false, parser: 'unavailable', nodes: [], edges: [], referenceEdges: [], fileEdges: [], unresolvedCalls: 0, reason: 'typescript dependency is not installed' };
  const absoluteRoot = path.resolve(root);
  const candidates = filePaths
    .filter((filePath) => JS_TS.has(path.extname(filePath).toLowerCase()))
    .slice(0, 1200)
    .map((filePath) => path.resolve(absoluteRoot, filePath));
  const candidateFiles = new Set(candidates);
  if (!candidates.length) return { available: false, parser: 'typescript-compiler-api', nodes: [], edges: [], referenceEdges: [], fileEdges: [], unresolvedCalls: 0, reason: 'no-js-ts-files' };
  if (filePaths.filter((filePath) => JS_TS.has(path.extname(filePath).toLowerCase())).length > 1200) {
    return { available: false, parser: 'typescript-compiler-api', nodes: [], edges: [], referenceEdges: [], fileEdges: [], unresolvedCalls: 0, reason: 'workspace-js-ts-file-limit-exceeded' };
  }
  try {
    // Respect tsconfig paths/moduleResolution so workspace aliases resolve correctly.
    // Parsing compiler options never executes configuration or project code.
    let configuredOptions = {};
    const tsconfigPath = path.join(absoluteRoot, 'tsconfig.json');
    if (fs.existsSync(tsconfigPath)) {
      try {
        const configFile = ts.readConfigFile(tsconfigPath, ts.sys.readFile);
        if (!configFile.error) {
          const parsed = ts.parseJsonConfigFileContent(configFile.config, ts.sys, absoluteRoot, {}, tsconfigPath);
          configuredOptions = parsed.options || {};
        }
      } catch { /* use safe defaults when tsconfig is malformed */ }
    }
    const options = {
      ...configuredOptions,
      allowJs: true, checkJs: false, noEmit: true, skipLibCheck: true,
      target: configuredOptions.target ?? ts.ScriptTarget.ESNext,
      module: configuredOptions.module ?? ts.ModuleKind.ESNext,
      moduleResolution: configuredOptions.moduleResolution ?? ts.ModuleResolutionKind.Node10,
      jsx: configuredOptions.jsx ?? ts.JsxEmit.ReactJSX,
      baseUrl: configuredOptions.baseUrl || absoluteRoot,
      allowSyntheticDefaultImports: true, esModuleInterop: true
    };
    const program = ts.createProgram({ rootNames: candidates, options });
    const checker = program.getTypeChecker();
    const nodes = new Map();
    const edges = new Map();
    const referenceEdges = new Map();
    const fileEdges = new Map();
    const http=httpMap(ts),ui=uiFacts(ts,checker),sites=[],signals=new Map();
    let unresolvedCalls = 0;
    let externalCalls = 0;
    const unresolvedCallSites = [];
    const descriptorFor = (declaration) => {
      let current = declaration;
      while (current && !ts.isSourceFile(current)) {
        const descriptor = sourceSymbolDescriptor(current, absoluteRoot, ts);
        if (descriptor) {
          const absolute = path.resolve(current.getSourceFile().fileName);
          if (!candidateFiles.has(absolute)) return null;
          descriptor.id = `${descriptor.filePath}#${descriptor.qualifiedName}`;
          return descriptor;
        }
        current = current.parent;
      }
      return null;
    };
    const addModuleEdge = (sourceFile, specifier, line = null) => {
      if (!specifier || typeof specifier !== 'string') return;
      try {
        const resolution = ts.resolveModuleName(specifier, sourceFile.fileName, options, ts.sys).resolvedModule;
        if (!resolution?.resolvedFileName) return;
        const resolvedAbsolute = path.resolve(resolution.resolvedFileName);
        if (!candidateFiles.has(resolvedAbsolute)) return;
        const sourcePath = path.relative(absoluteRoot, sourceFile.fileName).split(path.sep).join('/');
        const targetPath = path.relative(absoluteRoot, resolvedAbsolute).split(path.sep).join('/');
        if (sourcePath === targetPath || !JS_TS.has(path.extname(targetPath).toLowerCase())) return;
        const key = `${sourcePath}->${targetPath}`;
        fileEdges.set(key, { source: sourcePath, target: targetPath, kind: 'import', specifier, line, confidence: 'high', resolver: 'typescript-module-resolution' });
      } catch { /* unresolved module remains an explicit blind spot */ }
    };
    let visited = 0;
    let lastReport = 0;
    for (const sourceFile of program.getSourceFiles()) {
      const absolute = path.resolve(sourceFile.fileName);
      if (!candidateFiles.has(absolute)) continue;
      const relative = path.relative(absoluteRoot, absolute).split(path.sep).join('/');
      if (!JS_TS.has(path.extname(relative).toLowerCase())) continue;
      ui.scan(sourceFile,relative);
      const visit = (node, owner = null) => {
        let currentOwner = owner;
        const descriptor = sourceSymbolDescriptor(node, absoluteRoot, ts);
        if (descriptor) {
          descriptor.id = `${descriptor.filePath}#${descriptor.qualifiedName}`;
          nodes.set(descriptor.id, descriptor);
          currentOwner = descriptor;
          const body=node.body||node.initializer?.body;
          if(body&&ts.isBlock(body)){
            const statements=body.statements.filter(x=>!ts.isEmptyStatement(x));
            const kind=!statements.length?'空函数体':statements.length===1&&ts.isThrowStatement(statements[0])?'仅抛出异常':null;
            if(kind)signals.set(descriptor.id,[{kind,line:lineOf(sourceFile,body)}]);
          }
        }
        if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) addModuleEdge(sourceFile, node.moduleSpecifier.text, lineOf(sourceFile, node));
        if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) addModuleEdge(sourceFile, node.moduleSpecifier.text, lineOf(sourceFile, node));
        if(currentOwner&&signals.size<20000){
          const init=ts.isPropertyAssignment(node)&&ts.isIdentifier(node.name)&&ts.isStringLiteral(node.initializer);
          const compare=ts.isBinaryExpression(node)&&ts.isPropertyAccessExpression(node.left)&&ts.isStringLiteral(node.right)&&
            [ts.SyntaxKind.EqualsEqualsEqualsToken,ts.SyntaxKind.ExclamationEqualsEqualsToken].includes(node.operatorToken.kind);
          if(init||compare){
            const field=init?node.name.text:node.left.name.text,value=(init?node.initializer:node.right).text;
            const rows=signals.get(currentOwner.id)||[];
            if(rows.length<20&&value.length<=48&&/^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(value)){
              rows.push({kind:init?'字段初始化':'字段判断',field,value,line:lineOf(sourceFile,node)});
              signals.set(currentOwner.id,rows);
            }
          }
          const kind=ts.isThrowStatement(node)?'异常抛出':ts.isCatchClause(node)?'异常捕获':ts.isIfStatement(node)&&
            (ts.isThrowStatement(node.thenStatement)||(ts.isBlock(node.thenStatement)&&node.thenStatement.statements.some(ts.isThrowStatement)))?'条件拒绝':
            ts.isBinaryExpression(node)&&node.operatorToken.kind===ts.SyntaxKind.EqualsToken&&ts.isPropertyAccessExpression(node.left)?'属性赋值':null;
          if(kind){
            const rows=signals.get(currentOwner.id)||[];
            if(rows.length<12)rows.push({kind,line:lineOf(sourceFile,node)});
            signals.set(currentOwner.id,rows);
          }
        }
        if(ts.isCallExpression(node))http.collect(node,relative,lineOf(sourceFile,node));
        if (ts.isCallExpression(node) && node.arguments.length === 1 && ts.isStringLiteral(node.arguments[0])) {
          const expression = node.expression;
          if ((ts.isIdentifier(expression) && expression.text === 'require') || expression.kind === ts.SyntaxKind.ImportKeyword) {
            addModuleEdge(sourceFile, node.arguments[0].text, lineOf(sourceFile, node));
          }
        }
        if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
          const targetSymbol = checker.getSymbolAtLocation(node.expression);
          let resolved = targetSymbol;
          if (resolved && (resolved.flags & ts.SymbolFlags.Alias)) {
            try { resolved = checker.getAliasedSymbol(resolved); } catch { /* unresolved alias */ }
          }
          const targetDeclarations = resolved?.getDeclarations?.() || (resolved?.valueDeclaration ? [resolved.valueDeclaration] : []);
          // A reference to a parameter or an assigned callback is not a call to its enclosing constructor.
          const targetDescriptor = targetDeclarations.filter(d=>ts.isFunctionDeclaration(d)||ts.isMethodDeclaration(d)||
            ts.isMethodSignature(d)||ts.isConstructorDeclaration(d)||ts.isClassDeclaration(d)||
            ((ts.isVariableDeclaration(d)||ts.isPropertyDeclaration(d))&&d.initializer&&
              (ts.isArrowFunction(d.initializer)||ts.isFunctionExpression(d.initializer)))).map(descriptorFor).find(Boolean);
          if(targetDescriptor&&sites.length<60000&&ts.isCallExpression(node)){
            const t=targetDescriptor;
            sites.push({offset:node.getStart(sourceFile),caller:currentOwner?.id,source:relative,line:lineOf(sourceFile,node),target:{id:t.id,name:t.qualifiedName,file:t.filePath,line:t.line,start:t.line,end:t.endLine}});
          }
          if (currentOwner && targetDescriptor) {
            const id = `${currentOwner.id}->${targetDescriptor.id}`;
            edges.set(id, {
              id, callerId: currentOwner.id, calleeId: targetDescriptor.id,
              callerFile: currentOwner.filePath, calleeFile: targetDescriptor.filePath,
              caller: currentOwner.qualifiedName, callee: targetDescriptor.qualifiedName,
              line: lineOf(sourceFile, node), kind: ts.isNewExpression(node) ? 'constructs' : 'calls', confidence: 'high'
            });
          } else if (currentOwner && targetSymbol && !targetDescriptor) externalCalls += 1;
          else if (currentOwner && !targetSymbol) {
            unresolvedCalls += 1;
            if (unresolvedCallSites.length < 20_000) unresolvedCallSites.push({
              callerId: currentOwner.id,
              callerFile: currentOwner.filePath,
              line: lineOf(sourceFile, node),
              expression: node.expression.getText(sourceFile).slice(0, 180),
              kind: ts.isNewExpression(node) ? 'construct' : 'call'
            });
          }
        }
        // Track type, interface, enum, property and constant references separately from
        // executable calls. This catches contract changes that have no function-call edge.
        if (currentOwner && ts.isIdentifier(node)) {
          const parent = node.parent;
          const isDeclarationName = Boolean(parent?.name === node) && (
            ts.isVariableDeclaration(parent) || ts.isParameter(parent) || ts.isFunctionDeclaration(parent) ||
            ts.isClassDeclaration(parent) || ts.isInterfaceDeclaration(parent) || ts.isTypeAliasDeclaration(parent) ||
            ts.isEnumDeclaration(parent) || ts.isMethodDeclaration(parent) || ts.isMethodSignature(parent) ||
            ts.isPropertyDeclaration(parent) || ts.isPropertySignature(parent) || ts.isEnumMember(parent) ||
            ts.isImportClause(parent) || ts.isImportSpecifier(parent) || ts.isNamespaceImport(parent)
          );
          const isCallTarget = (ts.isCallExpression(parent) || ts.isNewExpression(parent)) && parent.expression === node ||
            (ts.isPropertyAccessExpression(parent) && parent.name === node && (ts.isCallExpression(parent.parent) || ts.isNewExpression(parent.parent)) && parent.parent.expression === parent);
          if (!isDeclarationName && !isCallTarget) {
            let referenced = checker.getSymbolAtLocation(node);
            if (referenced && (referenced.flags & ts.SymbolFlags.Alias)) {
              try { referenced = checker.getAliasedSymbol(referenced); } catch { /* unresolved alias */ }
            }
            const declarations = referenced?.getDeclarations?.() || (referenced?.valueDeclaration ? [referenced.valueDeclaration] : []);
            const referencedDescriptor = declarations.map(descriptorFor).find(Boolean);
            if (referencedDescriptor && referencedDescriptor.id !== currentOwner.id) {
              const id = `${currentOwner.id}=>${referencedDescriptor.id}`;
              referenceEdges.set(id, {
                id, callerId: currentOwner.id, calleeId: referencedDescriptor.id,
                callerFile: currentOwner.filePath, calleeFile: referencedDescriptor.filePath,
                caller: currentOwner.qualifiedName, callee: referencedDescriptor.qualifiedName,
                line: lineOf(sourceFile, node), kind: 'references', confidence: 'high'
              });
            }
          }
        }
        ts.forEachChild(node, (child) => visit(child, currentOwner));
      };
      visit(sourceFile, null);
      visited++;
      if (report && (visited === candidates.length || Date.now() - lastReport >= 80)) {
        lastReport = Date.now();
        report(visited, candidates.length);
        await new Promise(resolve => setImmediate(resolve));
      }
    }
    const maxNodes = 12_000, maxCalls = 40_000, maxReferences = 60_000, maxFiles = 20_000;
    const unresolvedCallSitesTruncated = unresolvedCalls > unresolvedCallSites.length;
    const truncated = nodes.size > maxNodes || edges.size > maxCalls || referenceEdges.size > maxReferences || fileEdges.size > maxFiles || unresolvedCallSitesTruncated;
    return {
      available: true, parser: 'typescript-compiler-api', nodes: [...nodes.values()].slice(0, maxNodes),
      edges: [...edges.values()].slice(0, maxCalls), referenceEdges: [...referenceEdges.values()].slice(0, maxReferences),
      uiFeatures:synthesize(ui.resolve(),sites,signals),httpEdges:http.resolve(), fileEdges: [...fileEdges.values()].slice(0, maxFiles), unresolvedCalls, unresolvedCallSites, unresolvedCallSitesTruncated, externalCalls, truncated,
      analyzedFiles: candidates.length, generatedAt: new Date().toISOString(),
      note: '静态调用与符号引用关系；动态分派、反射、依赖注入和字符串注册调用可能无法解析。'
    };
  } catch (error) {
    return { available: false, parser: 'typescript-compiler-api', nodes: [], edges: [], referenceEdges: [], fileEdges: [], unresolvedCalls: 0, unresolvedCallSites: [], reason: String(error?.message || error).slice(0, 500) };
  }
}
