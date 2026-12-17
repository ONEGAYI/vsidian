/** #223 首载采样：同一父文档内四张 Live 卡全部到达终态后再检查明细。
 *  P2-09 起孙卡随直接父进 live 挂载——host=live 的卡不再只含根级，计数
 *  按根级口径（parentInstanceId 为空）过滤，孙卡多寡不影响本谓词。 */
export function liveEmbedReady(view: {
  viewMode?: string
  readingEmbed?: readonly { host?: string; state: string; parentInstanceId?: string | null }[]
}): boolean {
  const live = (view.readingEmbed ?? []).filter((card) => card.host === 'live' && !card.parentInstanceId)
  return view.viewMode === 'live' && live.length === 4 &&
    live.filter((card) => card.state === 'content').length === 3 &&
    live.filter((card) => card.state === 'error').length === 1
}

export function readingEmbedCard<T extends { inner: string; host?: string; rootHost?: string }>(
  cards: readonly T[] | undefined, inner: string,
): T | undefined {
  return cards?.find((card) => card.rootHost === 'reading' && card.inner === inner)
}

/** #338：混排、引用、独占行与表格格内为根卡，子文档中的 PDF 必须另有孙卡。 */
export function pdfMatrixReady(cards: readonly {
  inner: string; depth?: number; rootHost?: string; pdf?: { phase: string } | null
}[]): boolean {
  const pdf = cards.filter(c => c.pdf != null)
  if (pdf.length < 5 || !pdf.every(c => c.pdf?.phase === 'content')) return false
  const reading = pdf.filter(c => c.rootHost === 'reading')
  const roots = reading.filter(c => (c.depth ?? 1) === 1)
  return roots.filter(c => c.inner === '长文.pdf').length >= 2 &&
    roots.some(c => c.inner === '长文.pdf#page=2') && roots.some(c => c.inner === '长文.pdf#page=3') &&
    reading.some(c => (c.depth ?? 1) >= 2 && c.inner === '长文.pdf')
}

/** #222：目标回包成功不代表虚拟阅读首屏已挂载。两张全文卡都要有正文块。 */
export function readingEmbedMatrixReady(
  cards: readonly { inner: string; state: string; scope: string; blocks: number }[],
  targets: { full: string; heading: string; missing: string },
): boolean {
  return cards.length === 4 &&
    cards.filter((card) => card.inner === targets.full && card.state === 'content' &&
      card.scope === 'full' && card.blocks > 0).length === 2 &&
    cards.some((card) => card.inner === targets.heading && card.state === 'content') &&
    cards.some((card) => card.inner === targets.missing && card.state === 'error')
}

/** #246：第一个深度占位出现时，同级卡或宿主订阅可能尚未撤下。 */
export function mixedEmbedCollapsed(view: {
  viewMode?: string
  settings?: Readonly<Record<string, unknown>>
  readingEmbed?: readonly { inner: string; rootHost?: string; state: string; note?: string }[]
} | undefined, targets: { parent: string; child: string; descendant: string }, depthError: string, watched: number): boolean {
  const cards = (view?.readingEmbed ?? []).filter(card => card.rootHost === 'reading')
  const parents = cards.filter(card => card.inner === targets.parent)
  const children = cards.filter(card => card.inner === targets.child)
  return view?.viewMode === 'reading' && view.settings?.['embed.maxDepth'] === 1 && watched === 1 &&
    parents.length >= 1 && parents.every(card => card.state === 'content') &&
    children.length >= 1 && children.every(card => card.state === 'error' && card.note === depthError) &&
    !cards.some(card => card.inner === targets.descendant)
}

/** #246：混排递归链装载后才采样后续断言；调用方保持在场父卡动态数量。 */
export function mixedEmbedReady(view: {
  viewMode?: string
  readingEmbed?: readonly { inner: string; host?: string; rootHost?: string; state: string; textLen?: number }[]
} | undefined, targets: { parent: string; child: string; descendant: string }): boolean {
  const cards = (view?.readingEmbed ?? []).filter((card) => card.rootHost === 'reading')
  const parents = cards.filter((card) => card.inner === targets.parent)
  return view?.viewMode === 'reading' && parents.length >= 1 &&
    parents.every((card) => card.state === 'content' && (card.textLen ?? 0) > 0) &&
    cards.some((card) => card.inner === targets.child && card.state === 'content') &&
    readingEmbedCard(cards, targets.descendant)?.state === 'content'
}

/** #222：宿主保存成功之后还需等待设置回显与 Reading 卡片的实际限高。 */
export function readingEmbedHeightReady(view: {
  viewMode?: string
  settings?: Readonly<Record<string, unknown>>
  readingEmbed?: readonly { rootHost?: string; state: string; maxHeightPx?: number }[]
}, height: number): boolean {
  const card = (view.readingEmbed ?? []).find((item) => item.rootHost === 'reading' && item.state === 'content')
  return view.viewMode === 'reading' && view.settings?.['embed.maxHeight'] === height && card?.maxHeightPx === height
}
