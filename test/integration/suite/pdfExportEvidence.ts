// PDF 导出集成用例共享的证据提取（pdfjs-dist legacy，node 侧）：逐页文本 +
// 页数 + 首页几何 + 图像 XObject 计数（本地图以位图入版的绘制层证据）。
// T02（#622）建立；T03（#623）起共用——不复制第二份提取实现。
// 双轴评审 Standards：导出终态轮询的「失败分态快进」断言也在此共享
// （exportFailFastError——五处同形状内联断言的单一模板）。
import type { Buffer } from 'node:buffer'

/** 模态 mount 会先上报带默认纸张的占位帧。按当前文档与可导出状态
 *  判断就绪；纸张、页眉等设置即使错误也要交给调用方断言。 */
export function documentOptionsPaint<T extends { docNameText: string; runButtonDisabled: boolean | null }>(
  paint: T | undefined, docName: string,
): T | undefined {
  return paint?.docNameText === docName && paint.runButtonDisabled === false ? paint : undefined
}

export interface PdfEvidence {
  pages: string[]
  pageCount: number
  widthPt: number
  heightPt: number
  imageXObjectCount: number
}

/** 导出终态轮询的失败快进断言（共享模板）：info.phase=failed 时返回带失败
 *  分态与诊断明细（failDetail 观测面）的错误，否则 undefined——轮询体内
 *  `const err = exportFailFastError(info, tail); if (err) throw err`。
 *  tail 追加在末尾的本地诊断段（如 T01 的 lastHtml 字节数）。 */
export function exportFailFastError(
  info: { phase: string; failReason?: string; failDetail?: string },
  tail = '',
): Error | undefined {
  if (info.phase !== 'failed') return undefined
  return new Error(`导出失败分态：${info.failReason ?? 'unknown'}：${info.failDetail ?? ''}${tail}`)
}

export async function extractPdfEvidence(bytes: Buffer): Promise<PdfEvidence> {
  if (typeof (Promise as unknown as { withResolvers?: unknown }).withResolvers !== 'function') {
    ;(Promise as unknown as { withResolvers: () => unknown }).withResolvers = function withResolvers() {
      let resolve!: (value: unknown) => void
      let reject!: (reason?: unknown) => void
      const promise = new Promise((res, rej) => { resolve = res; reject = rej })
      return { promise, resolve, reject }
    }
  }
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const { createRequire } = await import('node:module')
  const { pathToFileURL } = await import('node:url')
  const workerPath = createRequire(__filename).resolve('pdfjs-dist/legacy/build/pdf.worker.mjs')
  pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(workerPath).href
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), useSystemFonts: false }).promise
  const pages: string[] = []
  let imageXObjectCount = 0
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i)
    const content = await page.getTextContent()
    pages.push(content.items.map((item) => 'str' in item ? item.str : '').join(''))
    const ops = await page.getOperatorList()
    for (const fn of ops.fnArray) {
      if (fn === pdfjs.OPS.paintImageXObject || fn === pdfjs.OPS.paintInlineImageXObject) {
        imageXObjectCount += 1
      }
    }
  }
  const first = await doc.getPage(1)
  const viewport = first.getViewport({ scale: 1 })
  return { pages, pageCount: doc.numPages, widthPt: viewport.width, heightPt: viewport.height, imageXObjectCount }
}
