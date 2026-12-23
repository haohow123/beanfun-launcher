import { deflateSync, crc32 } from "node:zlib"

const SIZE = 29

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, "latin1"), data])
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const checksum = Buffer.alloc(4)
  checksum.writeUInt32BE(crc32(body))
  return Buffer.concat([length, body, checksum])
}

function isDark(x: number, y: number): boolean {
  if (x < 2 || y < 2 || x > SIZE - 3 || y > SIZE - 3) return false
  return (x * 7 + y * 13 + x * y) % 3 === 0
}

function drawPattern(): string {
  const rows = Buffer.concat(
    Array.from({ length: SIZE }, (_, y) => Buffer.from([0, ...Array.from({ length: SIZE }, (_unused, x) => (isDark(x, y) ? 0 : 255))])),
  )
  const header = Buffer.alloc(13)
  header.writeUInt32BE(SIZE, 0)
  header.writeUInt32BE(SIZE, 4)
  header.writeUInt8(8, 8)
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  return Buffer.concat([signature, chunk("IHDR", header), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]).toString("base64")
}

export const qrImage = drawPattern()
