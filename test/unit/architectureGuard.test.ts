// 架构与编码红线静态契约测试（对应 CODING_STANDARDS.md）：
// 1. package.json 依赖精确锁版（禁 ^ / ~）且禁 codemirror 聚合包
// 2. src/ 禁引入 codemirror 聚合包或 basicSetup；主编辑器禁 CM6 history()
// 3. src/shared/ 纯逻辑隔离：禁 import/require vscode，禁运行时访问 window/document
// 4. src/webview/ 悬停提示唯一载体 data-tooltip：禁写入原生 DOM title 属性
import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const REPO_ROOT = path.resolve(__dirname, '../..')

// 独立 YAML Popover 弹窗小编辑器（非正文主编辑器，不走宿主 TextDocument 撤销栈）
const CM6_HISTORY_ALLOWLIST = new Set(['src/webview/frontmatterPopover.ts'])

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

const HTML_NATIVE_TITLE_ATTR_RE = /<[a-zA-Z][^>]*\s+title\s*=\s*["']/

/** 检查 src/webview/ 文件是否写入原生 DOM title 属性（应统一使用 data-tooltip） */
export function checkWebviewNativeTitleViolations(relPath: string, code: string): string[] {
  const sf = ts.createSourceFile(relPath, code, ts.ScriptTarget.Latest, true)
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
      violations.push(`${relPath}:${lineOf(sf, node.getStart(sf))} 禁止 setAttribute('title', ...)，请改用 data-tooltip`)
    }

    // 2. domEl.title = ...（排除 this.title = ... 类成员变量赋值）
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isPropertyAccessExpression(node.left) &&
      node.left.name.text === 'title' &&
      node.left.expression.kind !== ts.SyntaxKind.ThisKeyword
    ) {
      const targetText = node.left.expression.getText(sf)
      // 跳过纯数据对象字段（如 item.title = / state.title = / meta.title = / heading.title =）
      if (/(?:^|\b)(?:el|btn|button|icon|span|div|node|root|elem|element|link|anchor|img|input|label|header|chip|tab|card|badge|row|cell|bar|handle|trigger)$/i.test(targetText) || /(?:El|Btn|Button|Node|Span|Div|Element)$/.test(targetText)) {
        violations.push(`${relPath}:${lineOf(sf, node.getStart(sf))} 禁止写入 DOM 原生 .title 属性（${targetText}.title），请改用 data-tooltip`)
      }
    }

    // 3. HTML 字符串字面量或模板片段中的 <tag ... title="...">
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      if (HTML_NATIVE_TITLE_ATTR_RE.test(node.text)) {
        violations.push(`${relPath}:${lineOf(sf, node.getStart(sf))} HTML 字符串中禁止使用原生 title 属性，请改用 data-tooltip`)
      }
    } else if (ts.isTemplateExpression(node)) {
      const joined = node.head.text + node.templateSpans.map((s) => '${}' + s.literal.text).join('')
      if (HTML_NATIVE_TITLE_ATTR_RE.test(joined)) {
        violations.push(`${relPath}:${lineOf(sf, node.getStart(sf))} HTML 模板中禁止使用原生 title 属性，请改用 data-tooltip`)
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

  it('src/webview/ 悬停提示禁用原生 DOM title 属性（唯一载体 data-tooltip）', () => {
    const files = walkTsFiles(path.join(REPO_ROOT, 'src/webview'))
    const violations: string[] = []
    for (const f of files) {
      violations.push(...checkWebviewNativeTitleViolations(toRelPosix(f), fs.readFileSync(f, 'utf8')))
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

  it('能拦截 webview 原生 title 写入与 HTML title 属性，同时放行 data-tooltip 与类成员变量', () => {
    expect(checkWebviewNativeTitleViolations('src/webview/a.ts', `btn.setAttribute('title', '关闭')`)).toHaveLength(1)
    expect(checkWebviewNativeTitleViolations('src/webview/a.ts', `closeBtn.title = '关闭'`)).toHaveLength(1)
    expect(checkWebviewNativeTitleViolations('src/webview/a.ts', `const html = '<button title="关闭">x</button>'`)).toHaveLength(1)
    expect(
      checkWebviewNativeTitleViolations(
        'src/webview/ok.ts',
        `this.title = document.createElement('span')\nbtn.setAttribute('data-tooltip', '关闭')\nconst html = '<button data-tooltip="关闭">x</button>'`
      )
    ).toEqual([])
  })
})
