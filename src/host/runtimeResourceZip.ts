// #797 离线交换格式：标准 ZIP32，固定 STORE、ASCII 清单路径、无额外字段。
// 只接受相同规范的迁移物。既不把包内路径交给文件系统，也不执行任意解压。
// 布局依据 PKWARE APPNOTE 4.3.7 / 4.3.12 / 4.3.16。
import { verifyResourceFile, type RuntimeResourceFile } from './runtimeResourceService'

export const MAX_RESOURCE_ZIP_BYTES = 512 * 1024 * 1024

const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index
  for (let i = 0; i < 8; i++) value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1
  return value
})

function headers(name: string, bytes: Uint8Array, offset: number) {
  let crc = 0xffffffff
  for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255]
  const local = Buffer.alloc(30 + name.length)
  local.writeUInt32LE(0x04034b50)
  local.writeUInt16LE(20, 4)
  local.writeUInt16LE(33, 12) // 固定 DOS 日期 1980-01-01，不携带机器元数据
  local.writeUInt32LE((crc ^ 0xffffffff) >>> 0, 14)
  local.writeUInt32LE(bytes.length, 18)
  local.writeUInt32LE(bytes.length, 22)
  local.writeUInt16LE(name.length, 26)
  local.write(name, 30, 'ascii')

  const central = Buffer.alloc(46 + name.length)
  central.writeUInt32LE(0x02014b50)
  central.writeUInt16LE(20, 4)
  local.copy(central, 6, 4, 30)
  central.writeUInt32LE(offset, 42)
  central.write(name, 46, 'ascii')
  return { local, central }
}

function end(count: number, directorySize: number, offset: number): Buffer {
  if (count === 0 || offset + directorySize + 22 > MAX_RESOURCE_ZIP_BYTES) throw new Error('invalid ZIP size')
  const footer = Buffer.alloc(22)
  footer.writeUInt32LE(0x06054b50)
  footer.writeUInt16LE(count, 8)
  footer.writeUInt16LE(count, 10)
  footer.writeUInt32LE(directorySize, 12)
  footer.writeUInt32LE(offset, 16)
  return footer
}

export function packResourceZip(files: ReadonlyMap<string, Uint8Array>): Uint8Array {
  const body: Uint8Array[] = []
  const directory: Buffer[] = []
  let offset = 0
  let directorySize = 0
  for (const [name, bytes] of files) {
    const { local, central } = headers(name, bytes, offset)
    body.push(local, bytes)
    directory.push(central)
    offset += local.length + bytes.length
    directorySize += central.length
  }
  return Buffer.concat([...body, ...directory, end(directory.length, directorySize, offset)])
}

/** 逐字复核两套文件头、CRC 和尾记录，大小、路径及 SHA-256 均以宿主清单为准。 */
export function unpackResourceZip(
  archive: Uint8Array, allowed: ReadonlyMap<string, RuntimeResourceFile>,
): Map<string, Uint8Array> {
  if (archive.length > MAX_RESOURCE_ZIP_BYTES) throw new Error('ZIP too large')
  const input = Buffer.from(archive.buffer, archive.byteOffset, archive.length)
  const result = new Map<string, Uint8Array>()
  const directory: Buffer[] = []
  let cursor = 0
  const consume = (expected: Buffer) => {
    if (!input.subarray(cursor, cursor + expected.length).equals(expected)) throw new Error('invalid ZIP header')
    cursor += expected.length
  }
  while (input.readUInt32LE(cursor) === 0x04034b50) {
    const start = cursor + 30
    const data = start + input.readUInt16LE(cursor + 26)
    const name = input.toString('utf8', start, data)
    const file = allowed.get(name)
    if (!file || result.has(name)) throw new Error('unknown or duplicate ZIP entry')
    const bytes = input.subarray(data, data + file.size)
    verifyResourceFile(file, bytes)
    const { local, central } = headers(name, bytes, cursor)
    consume(local)
    cursor += bytes.length
    directory.push(central)
    result.set(name, bytes)
  }
  const start = cursor
  for (const header of directory) consume(header)
  consume(end(directory.length, cursor - start, start))
  if (cursor !== input.length) throw new Error('unexpected ZIP content')
  return result
}
