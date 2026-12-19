// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { installLocale } from '../../src/shared/i18n'
import { en } from '../../src/shared/locales/en'
import { createSearchableInput } from '../../src/webview/searchableInput'

installLocale('en', en)

// 用非字体数据验证：共享控件不依赖字体、设置键或宿主桥。
function makePicker(load: () => Promise<string[]>) {
  const input = document.createElement('input')
  input.value = 'one'
  const preview = vi.fn()
  const changed = vi.fn()
  input.addEventListener('change', changed)
  const picker = createSearchableInput(input, {
    triggerLabel: 'Choose', searchLabel: 'Search', load,
    label: value => value.toUpperCase(), value: value => value, onPreview: preview,
  })
  document.body.append(picker)
  const open = () => {
    picker.querySelector('button')!.click()
    return picker.querySelector<HTMLInputElement>('[role=combobox]')!
  }
  return { input, picker, open, preview, changed }
}

it('异步候选按当前搜索词过滤；预览与输入分离，确认只触发一次 change', async () => {
  let resolve!: (data: string[]) => void
  const { input, picker, open, preview, changed } = makePicker(() => new Promise(done => { resolve = done }))
  const search = open()
  search.value = 'tw'
  search.dispatchEvent(new Event('input'))
  resolve(['one', 'two'])
  await vi.waitFor(() => expect(picker.querySelector('[role=option]')?.textContent).toBe('TWO'))
  expect(preview).toHaveBeenLastCalledWith('two')
  expect(input.value).toBe('one')
  search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true }))
  expect(changed).not.toHaveBeenCalled()
  search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
  expect(changed).toHaveBeenCalledTimes(1)
  expect(input.value).toBe('two')
  expect(picker.querySelector('[role=listbox]')).toBeNull()
  picker.remove()
})

it('Esc 还焦到展开入口，Shift+Tab 回到搜索框前的按钮，均不提交', () => {
  const { input, picker, open, changed } = makePicker(async () => ['one', 'two'])
  const button = picker.querySelector('button')!
  const fromInput = () => {
    input.focus()
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }))
    return picker.querySelector<HTMLInputElement>('[role=combobox]')!
  }
  try {
    open().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(document.activeElement).toBe(button)
    fromInput().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(document.activeElement).toBe(input)
    fromInput().dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true }))
    expect(document.activeElement).toBe(button)
    expect(input.value).toBe('one')
    expect(changed).not.toHaveBeenCalled()
  } finally {
    picker.remove()
  }
})

it('取消后过期的请求不能覆盖再次展开的新结果；异常仍可手动输入', async () => {
  let resolve!: (data: string[]) => void
  const load = vi.fn<() => Promise<string[]>>().mockImplementationOnce(() => new Promise(done => { resolve = done }))
    .mockResolvedValueOnce(['three']).mockRejectedValueOnce(new Error('offline'))
  const { open, picker, input, changed } = makePicker(load)
  open().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  const current = open()
  await vi.waitFor(() => expect(picker.querySelector('[role=option]')?.textContent).toBe('THREE'))
  resolve(['old'])
  await Promise.resolve()
  expect(picker.querySelector('[role=option]')?.textContent).toBe('THREE')
  current.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  const retry = open()
  await vi.waitFor(() => expect(picker.querySelector('[role=status]')?.textContent).toBe(en['settings.dropdownUnavailable']))
  retry.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  expect(input.disabled).toBe(false)
  expect(input.value).toBe('one')
  expect(changed).not.toHaveBeenCalled()
  picker.remove()
})
