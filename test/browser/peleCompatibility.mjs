// 两个独立的 mermaid.js 都运行此探针。只依赖公开的页面渲染入口。
import assert from 'node:assert/strict'

export async function checkPeleCompatibility(page, entry = 'mermaid') {
  const result = await page.evaluate(async entry => {
    const api = window[entry]
    const diagrams = []
    let index = 0
    const draw = async (source, dark = false) => {
      const { svg } = await api.render('compat-' + ++index, source, dark)
      const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
      if (doc.querySelector('parsererror')) throw new Error('SVG 不是有效 XML')
      const root = document.importNode(doc.documentElement, true)
      document.body.append(root)
      diagrams.push(root)
      return root
    }
    const pixel = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="red"/></svg>')
    const media = await draw([
      'flowchart LR',
      '  A@{ icon: "circle", label: "图标" }',
      '  B@{ img: "' + pixel + '", label: "图片", w: 48, h: 32, constraint: "on" }',
      '  A --> B --> C["fa:fa-car 出发"]',
      '  click C "https://example.org"',
    ].join('\n'), true)
    // Mermaid 标签内的双美元公式按展示模式排版，分子、分母不应缩成行内字号。
    const measured = []
    const observer = new MutationObserver(records => {
      for (const record of records) for (const node of record.addedNodes) {
        const formula = node.querySelector?.('math')
        if (formula) measured.push(formula.getAttribute('display'))
      }
    })
    observer.observe(document.body, { childList: true })
    const math = await draw('flowchart LR\n A["$$\\frac{x^2}{2}$$"] -->|"$$y_1$$"| B["$$\\sqrt{x}$$"]', true)
    observer.disconnect()
    // 独立 SVG 再光栅化，禁用公式后像素必须不同，避免只画出空框。
    async function pixels(root) {
      const img = new Image()
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(root))
      await img.decode()
      const canvas = document.createElement('canvas')
      canvas.width = img.width
      canvas.height = img.height
      const ctx = canvas.getContext('2d')
      ctx.drawImage(img, 0, 0)
      return ctx.getImageData(0, 0, img.width, img.height).data
    }
    async function painted(root, selector) {
      const before = await pixels(root)
      const copy = root.cloneNode(true)
      copy.querySelectorAll(selector).forEach(el => el.remove())
      const after = await pixels(copy)
      return before.filter((c, i) => c !== after[i]).length > 60
    }
    // 部分转义的 SVG 地址以及旧版只含一张图片的 HTML 标签。
    const partial = pixel.replaceAll('%2F', '/').replaceAll('%3D', '=').replaceAll('%3A', ':')
    const png = document.createElement('canvas')
    png.width = png.height = 32
    png.getContext('2d').fillRect(0, 0, 32, 32)
    const pictures = await draw([
      'flowchart LR', 'A@{ img: "' + partial + '", w: 40, h: 40 } --> B',
      'B["<img src=\'' + png.toDataURL() + '\' width=\'32\' height=\'32\'/>"]',
    ].join('\n'))
    const blocked = await draw('flowchart LR\nA["<img src=\'data:text/html;base64,WA==\'/>"] --> B["<img src=\'javascript:void(0)\'/>"]')
    const colored = await draw([
      'flowchart LR', 'A["$$x^2$$"]:::paper --> B["fa:fa-car"]:::paper --> C["$$x^2$$"]:::ink',
      'classDef paper fill:#fff,color:#000', 'classDef ink fill:#000,color:#fff',
    ].join('\n'), true)
    const sized = await draw([
      'flowchart LR', 'A@{ icon: "fa:fa-car", form: "square", h: 60, label: "A" }',
      'B@{ icon: "fa:fa-user", form: "circle", h: 100, label: "B" }', 'A --> B',
    ].join('\n'))
    const circle = sized.querySelector('.node circle').getBoundingClientRect()
    const arrow = sized.querySelector('.pele-marker').getBoundingClientRect()
    const fontSizes = []
    for (const size of ['1.1rem', '110%', '1.1em', '12pt']) {
      const graph = await draw('---\nconfig:\n  themeVariables:\n    fontSize: ' + size + '\n---\nflowchart LR\nA-->B')
      const reference = document.createElement('span')
      reference.style.fontSize = size
      document.body.append(reference)
      fontSizes.push(Math.abs(parseFloat(getComputedStyle(graph.querySelector('.node .label')).fontSize)
        - parseFloat(getComputedStyle(reference).fontSize)) < 0.1)
      reference.remove()
    }
    const ordered = await draw([
      '---', 'config:', '  themeCSS: |', '    .node rect { fill: red; rx: 0; ry: 0 }',
      '    #unused, rect { fill: green }', '---', 'flowchart LR', 'A --> B',
    ].join('\n'))
    // 字号必须同时参与折行、节点尺寸和画布布局。只检查计算样式会漏掉裁切。
    const enlarged = await draw([
      '---', 'config:', '  themeCSS: |', '    .nodeLabel { font-size: 42px }',
      '---', 'flowchart LR', 'A["A long enough label"] --> B',
    ].join('\n'))
    const scoped = await draw([
      '---', 'config:', '  fontSize: 20px', '  themeCSS: |',
      '    .big .nodeLabel { font-size: 200%; font-weight: bold }',
      '    .nodeLabel { font-size: 18px }', '---', 'flowchart LR',
      'A["A long enough label"]:::big --> B --> C:::big', 'style C font-size:24px',
    ].join('\n'))
    const labelBounds = graph => [...graph.querySelectorAll('.node')].map(node => {
      const label = node.querySelector('.nodeLabel')
      const box = label.getBoundingClientRect()
      const inside = outer => box.width > 0 && box.height > 0 &&
        box.left >= outer.left && box.right <= outer.right && box.top >= outer.top && box.bottom <= outer.bottom
      return [node.dataset.id, getComputedStyle(label).fontSize,
        inside(node.querySelector('rect').getBoundingClientRect()), inside(graph.getBoundingClientRect())]
    })
    const config = await draw([
      '---', 'config:', '  theme: forest', '  themeVariables:', '    primaryColor: "#9210fe"',
      '    fontSize: 22px', '  themeCSS: |', '    .node rect { stroke: #339900 !important; }',
      '    .nodeLabel { color: #264580 }', '    body { display:none }',
      '    .node rect { fill:url(https://example.org/bg) }',
      '---', 'flowchart LR', '  A[甲] --> B[乙]', '  style B fill:#1188ff',
    ].join('\n'))
    const init = await draw('%%{init: {"themeVariables":{"primaryColor":"#dd0077"}}}%%\nflowchart LR\nA-->B')
    const cascade = await draw('---\nconfig:\n  themeCSS: |\n    .node rect { fill: red }\n    .node rect { fill: teal }\n---\nflowchart LR\nA-->B\nstyle B fill:#1188ff')
    const forest = await draw('---\nconfig:\n  theme: forest\n---\nflowchart LR\nA-->B')
    const clean = await draw('flowchart LR\nA-->B')
    const padded = await draw('---\nconfig:\n  flowchart:\n    diagramPadding: 38\n---\nflowchart LR\nA-->B')
    const defaults = await draw('---\nconfig:\n  theme: base\n  themeVariables:\n    darkMode: true\n---\nflowchart LR\nA-->B')
    const invalid = await draw('flowchart LR\n A@{ img: "data:text/html;base64,WA==", label:"bad" } --> B')
    const shape = root => getComputedStyle(root.querySelector('.node rect'))
    const checks = {
      svgImage: await painted(pictures, '[data-id="A"] image'),
      htmlImage: await painted(pictures, '[data-id="B"] image'),
      blocked: !blocked.querySelector('image,img,foreignObject,script'),
      blackMath: await painted(colored, '[data-id="A"] .pele-math'),
      whiteMath: await painted(colored, '[data-id="C"] .pele-math'),
      blackIcon: getComputedStyle(colored.querySelector('.pele-icon path')).fill,
      inBounds: circle.right <= sized.getBoundingClientRect().right && arrow.right <= circle.left + 1,
      fontSizes, specificity: shape(ordered).fill, radius: shape(ordered).rx,
      enlarged: labelBounds(enlarged), scoped: labelBounds(scoped),
      pele: media.matches('svg.pele-flowchart'),
      image: media.querySelector('image')?.getAttribute('href') === pixel,
      dimensions: ['width', 'height', 'preserveAspectRatio'].map(k => media.querySelector('image')?.getAttribute(k)),
      imagePixels: await painted(media, 'image'),
      icons: media.querySelectorAll('.pele-icon path').length >= 2,
      iconPixels: await painted(media, '.pele-icon'),
      noNavigation: !media.querySelector('a[href]'),
      safeImage: !invalid.querySelector('image'),
      mathCount: math.querySelectorAll('.pele-math image[href^="data:image/png;base64,"]').length,
      displayMath: measured.length >= 3 && measured.every(display => display === 'block'),
      nativeSvg: !math.querySelector('foreignObject'),
      mathPixels: await painted(math, '.pele-math'),
      primary: shape(config).fill, stroke: shape(config).stroke,
      font: getComputedStyle(config.querySelector('.node .label')).fontSize,
      label: getComputedStyle(config.querySelector('.node .label')).fill,
      fills: [...cascade.querySelectorAll('.node rect')].map(rect => getComputedStyle(rect).fill),
      explicit: getComputedStyle(config.querySelectorAll('.node rect')[1]).fill,
      init: shape(init).fill, forest: shape(forest).fill !== shape(clean).fill,
      padding: padded.viewBox.baseVal.width - clean.viewBox.baseVal.width,
      darkInk: getComputedStyle(defaults.querySelector('.node .label')).fill,
      isolated: getComputedStyle(document.body).display !== 'none' && !config.outerHTML.includes('example.org'),
    }
    for (const svg of diagrams) svg.remove()
    return checks
  }, entry)
  assert.deepEqual(result, {
    svgImage: true, htmlImage: true, blocked: true,
    blackMath: true, whiteMath: true, blackIcon: 'rgb(0, 0, 0)', inBounds: true,
    fontSizes: [true, true, true, true], specificity: 'rgb(255, 0, 0)', radius: '0px',
    enlarged: [['A', '42px', true, true], ['B', '42px', true, true]],
    scoped: [['A', '40px', true, true], ['B', '18px', true, true], ['C', '24px', true, true]],
    pele: true, image: true, imagePixels: true, icons: true, iconPixels: true, noNavigation: true, safeImage: true,
    dimensions: ['48', '32', 'xMidYMid meet'],
    mathCount: 3, displayMath: true, nativeSvg: true, mathPixels: true,
    primary: 'rgb(146, 16, 254)', stroke: 'rgb(51, 153, 0)', font: '22px',
    label: 'rgb(38, 69, 128)', fills: ['rgb(0, 128, 128)', 'rgb(17, 136, 255)'],
    explicit: 'rgb(17, 136, 255)', init: 'rgb(221, 0, 119)', forest: true, isolated: true,
    padding: 60, darkInk: 'rgb(204, 204, 204)',
  })
}
