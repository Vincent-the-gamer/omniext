/**
 * 小型 MD5 实现（RFC 1321）。
 *
 * 天翼与移动云盘的下载接口要求请求签名里带 MD5；Web Crypto 不提供 MD5，
 * 所以这里自己实现一份，输入按 UTF-8 处理，输出小写十六进制字符串。
 */

const SHIFTS = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21] as const;

const K_TABLE: readonly number[] = Array.from({ length: 64 }, (_, index) =>
  Math.floor(Math.abs(Math.sin(index + 1)) * 0x1_0000_0000) >>> 0,
);

function rotateLeft(value: number, bits: number): number {
  return ((value << bits) | (value >>> (32 - bits))) | 0;
}

function wordToHex(word: number): string {
  let hex = '';
  for (let index = 0; index < 4; index += 1) {
    hex += ((word >>> (index * 8)) & 0xff).toString(16).padStart(2, '0');
  }
  return hex;
}

export function md5(text: string): string {
  const input = new TextEncoder().encode(text);
  const bitLength = input.length * 8;
  const paddedLength = (((input.length + 8) >> 6) + 1) << 6;

  const buffer = new Uint8Array(paddedLength);
  buffer.set(input);
  buffer[input.length] = 0x80;

  const view = new DataView(buffer.buffer);
  view.setUint32(paddedLength - 8, bitLength >>> 0, true);
  view.setUint32(paddedLength - 4, Math.floor(bitLength / 0x1_0000_0000) >>> 0, true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  for (let offset = 0; offset < paddedLength; offset += 64) {
    let a = a0;
    let b = b0;
    let c = c0;
    let d = d0;

    for (let index = 0; index < 64; index += 1) {
      const round = index >> 4;
      const position = index % 16;

      let f: number;
      let g: number;
      if (round === 0) {
        f = (b & c) | (~b & d);
        g = index;
      } else if (round === 1) {
        f = (d & b) | (~d & c);
        g = (5 * index + 1) % 16;
      } else if (round === 2) {
        f = b ^ c ^ d;
        g = (3 * index + 5) % 16;
      } else {
        f = c ^ (b | ~d);
        g = (7 * index) % 16;
      }

      const messageWord = view.getUint32(offset + g * 4, true);
      const constant = K_TABLE[index] ?? 0;
      const shift = SHIFTS[round * 4 + (position % 4)] ?? 0;
      const sum = (a + f + constant + messageWord) | 0;

      const previousD = d;
      d = c;
      c = b;
      b = (b + rotateLeft(sum, shift)) | 0;
      a = previousD;
    }

    a0 = (a0 + a) | 0;
    b0 = (b0 + b) | 0;
    c0 = (c0 + c) | 0;
    d0 = (d0 + d) | 0;
  }

  return [a0, b0, c0, d0].map(wordToHex).join('');
}
