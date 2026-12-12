import { t } from '../shared/i18n'
import type { AddonToolState, ToolCandidate, ToolCommand, ToolReply } from '../shared/addonTools'

const word = (key: string) => t('addons.tool.' + key)

/** 弹窗只持有草稿。只有保存按钮能发 save，输入、取消和切换工具都使在途识别失效。 */
export function openToolPicker(
  owner: HTMLElement, name: string, location: string, state: AddonToolState,
  request: (command: ToolCommand, receive: (reply: ToolReply) => void) => void,
  saved: (reply: ToolReply) => void, release: () => void,
) {
  const { tool } = state
  const dialog = document.createElement('dialog')
  dialog.className = 'vsidian-tool-picker'
  const heading = document.createElement('h3')
  heading.textContent = t('addons.tool.title', { name })
  dialog.setAttribute('aria-label', heading.textContent)
  const host = document.createElement('p')
  host.textContent = location
  const pathLabel = document.createElement('label')
  pathLabel.textContent = t('addons.tool.path', { tool })
  const input = document.createElement('input')
  input.className = 'vsidian-settings-text'
  input.type = 'text'
  input.autofocus = true
  input.spellcheck = false
  input.autocomplete = 'off'
  input.maxLength = 32767
  input.value = state.path ?? ''
  pathLabel.append(input)
  const line = document.createElement('div')
  line.className = 'vsidian-addons-actions vsidian-tool-path'
  const feedback = document.createElement('p')
  feedback.setAttribute('role', 'status')
  const choices = document.createElement('div')
  choices.className = 'vsidian-tool-candidates'
  let revision = 0
  let previous: string | undefined
  const close = () => {
    if (!dialog.open) return
    revision++
    dialog.close()
    dialog.remove()
    release()
  }
  const button = (text: string, action: () => void) => {
    const el = document.createElement('button')
    el.type = 'button'
    el.textContent = text
    el.onclick = () => {
      if (!owner.isConnected) close()
      else if (dialog.open) action()
    }
    return el
  }
  const clear = () => {
    revision++
    choices.replaceChildren()
    feedback.textContent = ''
    feedback.className = ''
    detect.disabled = false
    restore.hidden = true
    previous = undefined
  }
  const fill = (path: string) => {
    previous ??= input.value
    input.value = path
    restore.hidden = previous === path
  }
  const version = (candidate: ToolCandidate) => candidate.versionHint
    ? t('addons.tool.version', { version: candidate.versionHint }) : word('unknownVersion')
  const offer = (candidate: ToolCandidate) => {
    const label = document.createElement('label')
    const radio = document.createElement('input')
    radio.type = 'radio'
    radio.name = 'installation'
    radio.onchange = () => { if (radio.checked) fill(candidate.path) }
    const detail = document.createElement('span')
    const path = document.createElement('code')
    path.textContent = candidate.path
    detail.append(version(candidate), path)
    label.append(radio, detail)
    choices.append(label)
  }
  const detect = button(word('detect'), () => {
    const token = ++revision
    choices.replaceChildren()
    detect.disabled = true
    feedback.className = ''
    feedback.textContent = word('searching')
    request({ action: 'detect', tool }, ({ candidates, error }) => {
      if (revision !== token) return
      detect.disabled = false
      if (error || !candidates) feedback.textContent = t('addons.control.failed')
      else if (!candidates.length) feedback.textContent = word('none')
      else if (candidates.length === 1) {
        fill(candidates[0].path)
        feedback.textContent = t('addons.tool.foundWithVersion', { version: version(candidates[0]) })
      } else {
        feedback.textContent = word('choose')
        candidates.forEach(offer)
      }
    })
  })
  const actions = document.createElement('div')
  actions.className = 'vsidian-addons-actions vsidian-tool-footer'
  const restore = button(word('restore'), () => {
    input.value = previous ?? input.value
    clear()
    input.focus()
  })
  restore.hidden = true
  const cancel = button(t('addons.control.cancel'), close)
  const save = button(word('save'), () => {
    clear()
    input.disabled = detect.disabled = cancel.disabled = save.disabled = true
    feedback.textContent = t('addons.control.waiting')
    request({ action: 'save', tool, path: input.value }, reply => {
      if (reply.state?.tool === tool && !reply.error) {
        close()
        saved(reply)
        return
      }
      input.disabled = detect.disabled = cancel.disabled = save.disabled = false
      feedback.className = 'vsidian-control-error'
      feedback.textContent = reply.error === 'invalid' ? t('addons.tool.invalid', { tool }) : t('addons.control.failed')
      input.focus()
    })
  })
  save.className = 'vsidian-addons-primary'
  input.oninput = clear
  dialog.oncancel = event => {
    event.preventDefault()
    if (!cancel.disabled) close()
  }
  const note = document.createElement('p')
  note.textContent = word('note')
  line.append(pathLabel, detect)
  actions.append(restore, cancel, save)
  dialog.append(heading, host, line, feedback, choices, note, actions)
  document.body.append(dialog)
  dialog.showModal()
  return { owner, close }
}
