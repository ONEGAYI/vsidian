// 架构与编码红线静态契约测试（对应 CODING_STANDARDS.md）：
// 1. package.json 依赖精确锁版（禁 ^ / ~）且禁 codemirror 聚合包
// 2. src/ 禁引入 codemirror 聚合包或 basicSetup；主编辑器禁 CM6 history()
// 3. src/shared/ 纯逻辑隔离：禁 import/require vscode，禁运行时访问 window/document
// 4. src/webview/ 与 src/shared/ 悬停提示唯一载体 data-tooltip：禁写入原生 DOM title 属性（合并原 noNativeHoverTitle）
// 5. src/extension.ts、src/host/、src/pdfExecutor/ 宿主端按 Node 18 API 面编码：拦截已知 Node 20+/22+ 专属模块与 API
// 6. src/webview/ 全程 LF 坐标：禁引入 os/process.platform/os.EOL，禁字面量产出 \r\n
import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const REPO_ROOT = path.resolve(__dirname, '../..')

// 独立 YAML Popover 弹窗小编辑器（非正文主编辑器，不走宿主 TextDocument 撤销栈）
const CM6_HISTORY_ALLOWLIST = new Set(['src/webview/frontmatterPopover.ts'])

// 宿主代码（Node 18.15 运行时下界）禁止引入的 Node 20+/22+ 专属内置模块
const NODE_POST18_MODULES = new Set([
  'sqlite',
  'node:sqlite',
  'sea',
  'node:sea',
  'test',
  'node:test',
  'test/reporters',
  'node:test/reporters',
])

// Node 20+/22+ 新增的常见全局/内置模块静态 API（receiver.member 形态）
const NODE_POST18_STATIC_APIS: Readonly<Record<string, ReadonlySet<string>>> = {
  fs: new Set(['glob', 'globSync', 'openAsBlob']),
  fsPromises: new Set(['glob']),
  promises: new Set(['glob']),
  path: new Set(['matchesGlob']),
  URL: new Set(['canParse', 'parse']),
  AbortSignal: new Set(['any']),
  crypto: new Set(['hash']),
  process: new Set(['loadEnvFile']),
  util: new Set(['styleText']),
  Object: new Set(['groupBy']),
  Map: new Set(['groupBy']),
  Array: new Set(['fromAsync']),
  Promise: new Set(['withResolvers']),
}

// 从 node:fs / node:fs/promises / node:path / node:crypto / node:util 具名导入的 Node 20+/22+ 函数
const NODE_POST18_NAMED_IMPORTS: Readonly<Record<string, ReadonlySet<string>>> = {
  fs: new Set(['glob', 'globSync', 'openAsBlob']),
  'node:fs': new Set(['glob', 'globSync', 'openAsBlob']),
  'fs/promises': new Set(['glob']),
  'node:fs/promises': new Set(['glob']),
  path: new Set(['matchesGlob']),
  'node:path': new Set(['matchesGlob']),
  crypto: new Set(['hash']),
  'node:crypto': new Set(['hash']),
  util: new Set(['styleText']),
  'node:util': new Set(['styleText']),
}

function walkTsFiles(dir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'out' || entry.name === '.git') continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walkTsFiles(full, out)
    else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) out.push(full)
  }
  return out
}

function toRelPosix(absPath: string): string {
  return path.relative(REPO_ROOT, absPath).replace(/\\/g, '/')
}

function lineOf(sf: ts.SourceFile, pos: number): number {
  return sf.getLineAndCharacterOfPosition(pos).line + 1
}

function isInsideTypeNode(node: ts.Node): boolean {
  let cur: ts.Node | undefined = node.parent
  while (cur) {
    if (
      ts.isTypeNode(cur) ||
      ts.isInterfaceDeclaration(cur) ||
      ts.isTypeAliasDeclaration(cur) ||
      ts.isTypeParameterDeclaration(cur) ||
      ts.isImportTypeNode(cur)
    ) {
      return true
    }
    cur = cur.parent
  }
  return false
}

function isNonValueIdentifierPosition(node: ts.Identifier): boolean {
  const p = node.parent
  if (!p) return false
  if (ts.isPropertyAccessExpression(p) && p.name === node) return true
  if (ts.isPropertyAssignment(p) && p.name === node) return true
  if (ts.isPropertyDeclaration(p) && p.name === node) return true
  if (ts.isMethodDeclaration(p) && p.name === node) return true
  if (ts.isGetAccessorDeclaration(p) && p.name === node) return true
  if (ts.isSetAccessorDeclaration(p) && p.name === node) return true
  if (ts.isParameter(p) && p.name === node) return true
  if (ts.isVariableDeclaration(p) && p.name === node) return true
  if (ts.isFunctionDeclaration(p) && p.name === node) return true
  if (ts.isClassDeclaration(p) && p.name === node) return true
  if (ts.isEnumDeclaration(p) && p.name === node) return true
  if (ts.isEnumMember(p) && p.name === node) return true
  if (ts.isBindingElement(p) && p.name === node) return true
  if (ts.isImportSpecifier(p) || ts.isImportClause(p) || ts.isNamespaceImport(p)) return true
  if (ts.isExportSpecifier(p)) return true
  if (ts.isLabeledStatement(p) && p.label === node) return true
  if (ts.isBreakOrContinueStatement(p) && p.label === node) return true
  return isInsideTypeNode(node)
}

function collectDeclaredNames(sf: ts.SourceFile): Set<string> {
  const names = new Set<string>()
  const visit = (node: ts.Node) => {
    if (
      (ts.isParameter(node) || ts.isVariableDeclaration(node) || ts.isBindingElement(node)) &&
      ts.isIdentifier(node.name)
    ) {
      names.add(node.name.text)
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return names
}

/** 检查单文件是否违反 CodeMirror 6 单包与主编辑器历史红线 */
export function checkCodeMirrorViolations(relPath: string, code: string): string[] {
  const sf = ts.createSourceFile(relPath, code, ts.ScriptTarget.Latest, true)
  const violations: string[] = []
  const allowHistory = CM6_HISTORY_ALLOWLIST.has(relPath)

  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const mod = node.moduleSpecifier.text
      const ln = lineOf(sf, node.getStart(sf))
      if (mod === 'codemirror') {
        violations.push(`${relPath}:${ln} 禁止引入 codemirror 聚合包`)
      }
      const bindings = node.importClause?.namedBindings
      if (bindings && ts.isNamedImports(bindings)) {
        for (const el of bindings.elements) {
          const imported = (el.propertyName ?? el.name).text
          if (imported === 'basicSetup') {
            violations.push(`${relPath}:${ln} 禁止引入 basicSetup`)
          }
          if (!allowHistory && mod === '@codemirror/commands' && imported === 'history') {
            violations.push(`${relPath}:${ln} 主编辑器禁止引入 @codemirror/commands 的 history`)
          }
        }
      }
    } else if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'require' &&
      node.arguments.length === 1 &&
      ts.isStringLiteral(node.arguments[0]) &&
      node.arguments[0].text === 'codemirror'
    ) {
      violations.push(`${relPath}:${lineOf(sf, node.getStart(sf))} 禁止 require('codemirror')`)
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return violations
}

/** 检查 src/shared/ 文件是否引入 vscode 或在运行时访问 window / document 全局对象 */
export function checkSharedIsolationViolations(relPath: string, code: string): string[] {
  const sf = ts.createSourceFile(relPath, code, ts.ScriptTarget.Latest, true)
  const violations: string[] = []
  const declared = collectDeclaredNames(sf)

  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      if (node.moduleSpecifier.text === 'vscode') {
        violations.push(`${relPath}:${lineOf(sf, node.getStart(sf))} src/shared 禁止 import 'vscode'`)
      }
    } else if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'require' &&
      node.arguments.length === 1 &&
      ts.isStringLiteral(node.arguments[0]) &&
      node.arguments[0].text === 'vscode'
    ) {
      violations.push(`${relPath}:${lineOf(sf, node.getStart(sf))} src/shared 禁止 require('vscode')`)
    } else if (ts.isIdentifier(node) && (node.text === 'window' || node.text === 'document')) {
      if (!isNonValueIdentifierPosition(node) && !declared.has(node.text)) {
        violations.push(`${relPath}:${lineOf(sf, node.getStart(sf))} src/shared 禁止运行时引用全局 ${node.text}`)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return violations
}

// 匹配 HTML/模板片段中的原生 title 属性（含 <button title="..."> 与独立拼接片段 ' title="..."' / ` title=${...}`），
// 要求前导为空白或 `<`，避免误伤 data-title="..." 等自定义属性。
const HTML_NATIVE_TITLE_ATTR_RE = /(?:^|[\s<])title\s*=\s*(?:["']|\$\{)/

// 显式豁免清单：仅收已核实的非悬停类字段 `this.title`（如 DOM 引用字段），新增豁免须注明理由。
const NATIVE_TITLE_THIS_EXEMPT_FILES = new Set<string>([
  // readingFindSource 的 this.title 是 DOM 元素引用字段（存 <span>），非悬停属性写入
  'src/webview/readingFindSource.ts',
])

/** 检查 src/webview/ 与 src/shared/ 文件是否写入原生 DOM title 属性（应统一使用 data-tooltip） */
export function checkWebviewNativeTitleViolations(relPath: string, code: string): string[] {
  const normPath = relPath.replace(/\\/g, '/')
  const sf = ts.createSourceFile(normPath, code, ts.ScriptTarget.Latest, true)
  const violations: string[] = []

  const visit = (node: ts.Node) => {
    // 1. el.setAttribute('title', ...)
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === 'setAttribute' &&
      node.arguments.length >= 1 &&
      ts.isStringLiteralLike(node.arguments[0]) &&
      node.arguments[0].text.toLowerCase() === 'title'
    ) {
      violations.push(`${normPath}:${lineOf(sf, node.getStart(sf))} 禁止 setAttribute('title', ...)，请改用 data-tooltip`)
    }

    // 2. 任意目标的 .title = ... 或 ['title'] = ...（与旧 noNativeHoverTitle 保持同覆盖，
    //    不依赖变量名猜测；AST 天生放行对象字面量 { title: '...' }、读取与比较；
    //    仅对已登记非悬停类字段文件的 this.title 赋值豁免）
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      let targetExpr: ts.Expression | null = null
      let memberAccessDesc = ''
      if (ts.isPropertyAccessExpression(node.left) && node.left.name.text === 'title') {
        targetExpr = node.left.expression
        memberAccessDesc = `${targetExpr.getText(sf)}.title`
      } else if (
        ts.isElementAccessExpression(node.left) &&
        ts.isStringLiteralLike(node.left.argumentExpression) &&
        node.left.argumentExpression.text === 'title'
      ) {
        targetExpr = node.left.expression
        memberAccessDesc = `${targetExpr.getText(sf)}['title']`
      }

      if (targetExpr) {
        const isExemptThisField =
          targetExpr.kind === ts.SyntaxKind.ThisKeyword && NATIVE_TITLE_THIS_EXEMPT_FILES.has(normPath)
        if (!isExemptThisField) {
          violations.push(`${normPath}:${lineOf(sf, node.getStart(sf))} 禁止写入原生 title 属性（${memberAccessDesc}），请改用 data-tooltip`)
        }
      }
    }

    // 3. HTML 字符串字面量或模板片段中的原生 title="..." / title='...' / title=${...}
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      if (HTML_NATIVE_TITLE_ATTR_RE.test(node.text)) {
        violations.push(`${normPath}:${lineOf(sf, node.getStart(sf))} HTML 字符串中禁止使用原生 title 属性，请改用 data-tooltip`)
      }
    } else if (ts.isTemplateExpression(node)) {
      const joined = node.head.text + node.templateSpans.map((s) => '${}' + s.literal.text).join('')
      if (HTML_NATIVE_TITLE_ATTR_RE.test(joined)) {
        violations.push(`${normPath}:${lineOf(sf, node.getStart(sf))} HTML 模板中禁止使用原生 title 属性，请改用 data-tooltip`)
      }
    }

    ts.forEachChild(node, visit)
  }
  visit(sf)
  return violations
}

/** 检查宿主端代码（Node 18.15 下界）是否引入已知 Node 20+/22+ 专属模块或 API */
export function checkHostNode18Violations(relPath: string, code: string): string[] {
  const sf = ts.createSourceFile(relPath, code, ts.ScriptTarget.Latest, true)
  const violations: string[] = []

  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const mod = node.moduleSpecifier.text
      const ln = lineOf(sf, node.getStart(sf))
      if (NODE_POST18_MODULES.has(mod)) {
        violations.push(`${relPath}:${ln} 宿主代码按 Node 18 编码，禁止引入 Node 20+/22+ 模块 '${mod}'`)
      }
      const bannedNames = NODE_POST18_NAMED_IMPORTS[mod]
      const bindings = node.importClause?.namedBindings
      if (bannedNames && bindings && ts.isNamedImports(bindings)) {
        for (const el of bindings.elements) {
          const imported = (el.propertyName ?? el.name).text
          if (bannedNames.has(imported)) {
            violations.push(`${relPath}:${ln} 宿主代码按 Node 18 编码，禁止从 '${mod}' 引入 '${imported}'`)
          }
        }
      }
    } else if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'require' &&
      node.arguments.length === 1 &&
      ts.isStringLiteral(node.arguments[0]) &&
      NODE_POST18_MODULES.has(node.arguments[0].text)
    ) {
      violations.push(`${relPath}:${lineOf(sf, node.getStart(sf))} 宿主代码按 Node 18 编码，禁止 require('${node.arguments[0].text}')`)
    } else if (ts.isPropertyAccessExpression(node)) {
      const ln = lineOf(sf, node.getStart(sf))
      const member = node.name.text
      if (ts.isMetaProperty(node.expression) && node.expression.keywordToken === ts.SyntaxKind.ImportKeyword && (member === 'dirname' || member === 'filename')) {
        violations.push(`${relPath}:${ln} 宿主代码按 Node 18 编码，禁止使用 import.meta.${member}`)
      } else if (ts.isIdentifier(node.expression)) {
        const banned = NODE_POST18_STATIC_APIS[node.expression.text]
        if (banned?.has(member)) {
          violations.push(`${relPath}:${ln} 宿主代码按 Node 18 编码，禁止使用 Node 20+/22+ API ${node.expression.text}.${member}`)
        }
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return violations
}

/** 检查 src/webview/ 文件是否违反全程 LF 约定（禁 os/process.platform/os.EOL 与字面量输出 \r\n） */
export function checkWebviewLfViolations(relPath: string, code: string): string[] {
  const sf = ts.createSourceFile(relPath, code, ts.ScriptTarget.Latest, true)
  const violations: string[] = []

  const isReplaceSearchArg = (node: ts.Node): boolean => {
    const parent = node.parent
    return (
      ts.isCallExpression(parent) &&
      ts.isPropertyAccessExpression(parent.expression) &&
      (parent.expression.name.text === 'replace' || parent.expression.name.text === 'replaceAll') &&
      parent.arguments[0] === node
    )
  }

  const visit = (node: ts.Node) => {
    const ln = lineOf(sf, node.getStart(sf))
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const mod = node.moduleSpecifier.text
      if (mod === 'os' || mod === 'node:os') {
        violations.push(`${relPath}:${ln} webview 禁止引入 '${mod}' 平台换行依赖`)
      }
    } else if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'require' &&
      node.arguments.length === 1 &&
      ts.isStringLiteral(node.arguments[0]) &&
      (node.arguments[0].text === 'os' || node.arguments[0].text === 'node:os')
    ) {
      violations.push(`${relPath}:${ln} webview 禁止 require('${node.arguments[0].text}')`)
    } else if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression)) {
      if (node.expression.text === 'process' && node.name.text === 'platform') {
        violations.push(`${relPath}:${ln} webview 禁止读取 process.platform 做平台换行分支`)
      } else if (node.expression.text === 'os' && node.name.text === 'EOL') {
        violations.push(`${relPath}:${ln} webview 禁止使用 os.EOL（全程使用 LF）`)
      }
    } else if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && node.text.includes('\r\n')) {
      if (!isReplaceSearchArg(node)) {
        violations.push(`${relPath}:${ln} webview 禁止字面量产出 CRLF（\\r\\n），请统一使用 LF（\\n）`)
      }
    } else if (ts.isTemplateExpression(node)) {
      const rawParts = [node.head.text, ...node.templateSpans.map((s) => s.literal.text)]
      if (rawParts.some((part) => part.includes('\r\n'))) {
        violations.push(`${relPath}:${ln} webview 模板字面量禁止包含 CRLF（\\r\\n），请统一使用 LF（\\n）`)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return violations
}

describe('架构红线静态契约', () => {
  it('package.json 依赖锁定精确版本（禁 ^ / ~）且禁 codemirror 聚合包', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'))
    const violations: string[] = []
    for (const section of ['dependencies', 'devDependencies'] as const) {
      const deps: Record<string, string> = pkg[section] ?? {}
      for (const [name, version] of Object.entries(deps)) {
        if (/^[\^~]/.test(version)) {
          violations.push(`${section}.${name} = ${version}（禁止 ^ / ~ 浮动版本）`)
        }
        if (name === 'codemirror') {
          violations.push(`${section} 禁止引入 codemirror 聚合包`)
        }
      }
    }
    expect(violations).toEqual([])
  })

  it('src/ 禁止引入 codemirror 聚合包与 basicSetup；主编辑器禁止 CM6 history()', () => {
    const files = walkTsFiles(path.join(REPO_ROOT, 'src'))
    const violations: string[] = []
    for (const f of files) {
      violations.push(...checkCodeMirrorViolations(toRelPosix(f), fs.readFileSync(f, 'utf8')))
    }
    expect(violations).toEqual([])
  })

  it('src/shared/ 纯逻辑隔离：禁止 import vscode 与运行时访问 window/document', () => {
    const files = walkTsFiles(path.join(REPO_ROOT, 'src/shared'))
    const violations: string[] = []
    for (const f of files) {
      violations.push(...checkSharedIsolationViolations(toRelPosix(f), fs.readFileSync(f, 'utf8')))
    }
    expect(violations).toEqual([])
  })

  it('src/webview/ 与 src/shared/ 悬停提示禁用原生 DOM title 属性（唯一载体 data-tooltip）', () => {
    const files = [
      ...walkTsFiles(path.join(REPO_ROOT, 'src/webview')),
      ...walkTsFiles(path.join(REPO_ROOT, 'src/shared')),
    ]
    const violations: string[] = []
    for (const f of files) {
      violations.push(...checkWebviewNativeTitleViolations(toRelPosix(f), fs.readFileSync(f, 'utf8')))
    }
    expect(violations).toEqual([])
  })

  it('宿主代码（extension.ts / src/host / src/pdfExecutor）遵守 Node 18 API 下界', () => {
    const files = [
      path.join(REPO_ROOT, 'src/extension.ts'),
      ...walkTsFiles(path.join(REPO_ROOT, 'src/host')),
      ...walkTsFiles(path.join(REPO_ROOT, 'src/pdfExecutor')),
    ].filter((f) => fs.existsSync(f))
    const violations: string[] = []
    for (const f of files) {
      violations.push(...checkHostNode18Violations(toRelPosix(f), fs.readFileSync(f, 'utf8')))
    }
    expect(violations).toEqual([])
  })

  it('src/webview/ 全程 LF 坐标：禁止平台换行分支与 CRLF 字面量输出', () => {
    const files = walkTsFiles(path.join(REPO_ROOT, 'src/webview'))
    const violations: string[] = []
    for (const f of files) {
      violations.push(...checkWebviewLfViolations(toRelPosix(f), fs.readFileSync(f, 'utf8')))
    }
    expect(violations).toEqual([])
  })
})

describe('架构红线检测器自证（正反用例）', () => {
  it('能拦截 codemirror 聚合包、basicSetup 与非白名单 history 导入', () => {
    expect(checkCodeMirrorViolations('src/webview/a.ts', `import { basicSetup } from 'codemirror'`)).toHaveLength(2)
    expect(checkCodeMirrorViolations('src/webview/a.ts', `import { history } from '@codemirror/commands'`)).toHaveLength(1)
    expect(checkCodeMirrorViolations('src/webview/frontmatterPopover.ts', `import { history } from '@codemirror/commands'`)).toEqual([])
  })

  it('能拦截 src/shared/ 的 vscode 导入与 window/document 运行时访问，同时放行类型注解与字符串', () => {
    expect(checkSharedIsolationViolations('src/shared/bad.ts', `import * as vscode from 'vscode'\nexport const x = window.innerWidth`)).toHaveLength(2)
    expect(checkSharedIsolationViolations('src/shared/bad2.ts', `export const el = document.body`)).toHaveLength(1)
    expect(
      checkSharedIsolationViolations(
        'src/shared/ok.ts',
        `// document.body 注释允许\nexport interface X { mount(el: HTMLElement): void }\nexport const note = 'window.title'\nexport function f(document: string) { return document.length }`
      )
    ).toEqual([])
  })

  it('能拦截任意变量名的原生 title 写入、方括号赋值与 HTML/模板 title 属性，同时放行普通数据对象、data-tooltip 与登记类成员', () => {
    expect(checkWebviewNativeTitleViolations('src/webview/a.ts', `btn.setAttribute('title', '关闭')`)).toHaveLength(1)
    expect(checkWebviewNativeTitleViolations('src/webview/a.ts', `closeBtn.title = '关闭'`)).toHaveLength(1)
    expect(checkWebviewNativeTitleViolations('src/webview/a.ts', `iconEl['title'] = '关闭'`)).toHaveLength(1)
    // 任意变量名（即使不含 button/el 等关键词）写入 .title / ['title'] 同样拦截，保持与旧守卫同覆盖
    expect(
      checkWebviewNativeTitleViolations(
        'src/webview/a.ts',
        `const saveControl = document.createElement('button')\nsaveControl.title = 'Save'\nsaveControl['title'] = 'Save'`
      )
    ).toHaveLength(2)
    expect(checkWebviewNativeTitleViolations('src/webview/a.ts', `this.title = 'Save'`)).toHaveLength(1)
    expect(checkWebviewNativeTitleViolations('src/webview/a.ts', `const html = '<button title="关闭">x</button>'`)).toHaveLength(1)
    expect(checkWebviewNativeTitleViolations('src/webview/a.ts', 'const html = `<button title=${tip}>x</button>`')).toHaveLength(1)
    expect(checkWebviewNativeTitleViolations('src/webview/a.ts', `const attr = ' title="关闭"'`)).toHaveLength(1)
    // 正向对照：普通对象字面量字段、属性读取/比较、登记豁免的 DOM 引用字段与 data-tooltip 均放行
    expect(
      checkWebviewNativeTitleViolations(
        'src/webview/ok.ts',
        [
          `const meta = { title: 'Save' }`,
          `const label = meta.title`,
          `const same = meta.title === 'Save'`,
          `btn.setAttribute('data-tooltip', '关闭')`,
          `const html = '<button data-tooltip="关闭">x</button>'`,
        ].join('\n')
      )
    ).toEqual([])
    expect(
      checkWebviewNativeTitleViolations(
        'src/webview/readingFindSource.ts',
        `this.title = document.createElement('span')\nthis.title = null`
      )
    ).toEqual([])
    // 即便在豁免文件内，非 this.title 的原生写入也必须拦截
    expect(
      checkWebviewNativeTitleViolations('src/webview/readingFindSource.ts', `saveControl.title = 'Save'`)
    ).toHaveLength(1)
  })

  it('能拦截宿主端 Node 20+/22+ 专属模块与 API，同时放行 Node 18 兼容写法', () => {
    expect(
      checkHostNode18Violations(
        'src/host/bad.ts',
        [
          `import { DatabaseSync } from 'node:sqlite'`,
          `import { globSync } from 'node:fs'`,
          `const ok = URL.canParse(raw)`,
          `const g = Object.groupBy(items, x => x.k)`,
          `const dir = import.meta.dirname`,
          `const sig = AbortSignal.any([a, b])`,
        ].join('\n'),
      ),
    ).toHaveLength(6)
    expect(
      checkHostNode18Violations(
        'src/host/ok.ts',
        [
          `import fs from 'node:fs'`,
          `import path from 'node:path'`,
          `const p = path.join(root, 'a.md')`,
          `const u = new URL('https://example.com')`,
        ].join('\n'),
      ),
    ).toEqual([])
  })

  it('能拦截 webview 平台换行依赖与 CRLF 字面量，同时放行输入 LF 归一化', () => {
    expect(
      checkWebviewLfViolations(
        'src/webview/bad.ts',
        [
          `import os from 'node:os'`,
          `const isWin = process.platform === 'win32'`,
          `const eol = os.EOL`,
          `const text = 'a\\r\\nb'`,
        ].join('\n'),
      ),
    ).toHaveLength(4)
    expect(
      checkWebviewLfViolations(
        'src/webview/ok.ts',
        [
          `const normalized = raw.replace(/\\r\\n?/g, '\\n')`,
          `const normalized2 = raw.replace('\\r\\n', '\\n')`,
          `const out = lines.join('\\n')`,
        ].join('\n'),
      ),
    ).toEqual([])
  })
})
