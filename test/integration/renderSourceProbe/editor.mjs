import { defineAddonPage } from 'vsidian-addon-sdk'

defineAddonPage('vsidian-test-fixture.source-probe', sdk => {
  const trace = (op, code, context) => {
    void sdk.channel.request('trace', { op, code, fields: Object.keys(context), mode: context.mode, language: context.language })
  }
  sdk.renderers.register({
    rendererId: 'trace', label: 'V00', languages: ['v00'], modes: ['live', 'reading'], exportFormats: ['svg'],
    mount(container, code, context) {
      trace('mount', code, context)
      const marker = document.createElement('span')
      marker.style.backgroundColor = 'rgb(9, 96, 246)'
      marker.style.color = 'white'
      marker.textContent = 'V00: ' + code
      container.appendChild(marker)
    },
    refresh(_container, code, context) { trace('refresh', code, context) },
    release(_container, context) { trace('release', null, context) },
    async exportSvg(code, language) {
      void sdk.channel.request('trace', { op: 'exportSvg', code, language, arity: arguments.length })
      return '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="24"><rect width="80" height="24" fill="#0960f6"/><text x="6" y="17" fill="white">V00</text></svg>'
    },
  })
})
