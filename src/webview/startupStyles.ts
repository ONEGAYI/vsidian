// HTML 头部并行预取，视图挂载前以 link 的 load/error 为准。Chromium
// 在请求失败时也可能留下空的 sheet，跨源 sheet 又不能读取规则。
export async function loadStartupStyles(bootId = crypto.getRandomValues(new Uint32Array(4)).join('-')): Promise<void> {
  const startupStyles = [...document.head.querySelectorAll<HTMLLinkElement>('link[data-vsidian-startup-style]')]
  if (!startupStyles.length) return
  // 所有表的首读和重取共用一份预算，单次请求挂起也不能一直阻塞启动。
  const startupStyleBudgetMs = 2000
  const deadline = new AbortController()
  const timer = window.setTimeout(() => deadline.abort(), startupStyleBudgetMs)
  const loadStyle = (preload: HTMLLinkElement, href: string): Promise<boolean> => new Promise((resolve) => {
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = href
    const finish = (loaded: boolean): void => {
      link.onload = null
      link.onerror = null
      deadline.signal.removeEventListener('abort', fail)
      if (!loaded) link.remove()
      resolve(loaded)
    }
    const fail = (): void => finish(false)
    link.onload = () => finish(true)
    link.onerror = fail
    deadline.signal.addEventListener('abort', fail, { once: true })
    // 每张表都留在原预取声明的位置，加载完成顺序不改变层叠顺序。
    preload.before(link)
  })
  try {
    await Promise.all(startupStyles.map(async (preload) => {
      const url = new URL(preload.href)
      let loaded = await loadStyle(preload, url.href)
      if (!loaded && !deadline.signal.aborted) {
        url.searchParams.set('vsidian-style-retry', bootId)
        loaded = await loadStyle(preload, url.href)
      }
      preload.remove()
      if (!loaded) {
        const reason = deadline.signal.aborted ? 'timed out' : 'failed to load'
        console.error(`[vsidian] startup stylesheet ${reason}:`, url.pathname.split('/').pop())
      }
    }))
  } finally {
    window.clearTimeout(timer)
  }
}
