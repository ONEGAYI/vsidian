import { describe, expect, it } from 'vitest'
import { isExecutionJob, isProgramProfile } from '../../src/shared/rendererExecution'

describe('#802 受控执行只接受登记的参数和相对文件名', () => {
  const steps = [{ tool: 'draw', outputs: ['chart.svg'] }]
  const job = { inputs: [{ name: 'a.txt', text: 'data' }], steps }
  it('允许单层及子目录，拒绝绝对路径、设备、别名、可执行依赖和输出覆盖', () => {
    expect(isExecutionJob(job)).toBe(true)
    expect(isExecutionJob({ ...job, inputs: [{ name: 'data/test.csv', reference: '../file' }] })).toBe(true)
    for (const name of ['../escape', 'data//test', 'a:b', 'C:/a', '/tmp/data', 'aux.png', 'x\\y', 'x. ', 'a.dll', 'chart.SVG']) {
      expect(isExecutionJob({ ...job, inputs: [{ name, text: 'x' }] }), name).toBe(false)
    }
    for (const patch of [{ tool: 'a.exe' }, { args: ['-e', 'user'] }, { outputs: ['../escape'] }, { outputs: ['sub/file'] }]) {
      expect(isExecutionJob({ ...job, steps: [{ ...steps[0], ...patch }] })).toBe(false)
    }
    for (const bad of [{ timeoutMs: 0 }, { timeoutMs: 60001 }, { steps: [] }, { steps: Array(9).fill(steps[0]) },
      { inputs: [{ name: 'a', text: 'x', reference: 'y' }] }, { inputs: [{ name: 'a', data: '#!' }] }]) {
      expect(isExecutionJob({ ...job, ...bad })).toBe(false)
    }
  })
  it('程序配置来自组件宿主，安装清单不允许向上逃出两级或追加绝对路径', () => {
    expect(isProgramProfile({ args: ['-o', '图.svg'], runtime: ['core.dll', '../../share/core.dat'] })).toBe(true)
    for (const file of ['../../../x', 'a/../b', 'a\\b', '/file', 'D:/file', '../file:stream', '../con.ini']) {
      expect(isProgramProfile({ args: [], runtime: [file] })).toBe(false)
    }
    expect(isProgramProfile({ args: ['\0'] })).toBe(false)
  })
})
