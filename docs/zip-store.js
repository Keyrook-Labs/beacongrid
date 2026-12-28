// A store-mode ZIP writer: no compression, no dependencies, no DOM. Each file gets a local
// header with its IEEE CRC-32, then a central directory lists them all. The playground's
// "Download .zip" uses it, and the Node tests check its output with unzip and zipfile.

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let bit = 0; bit < 8; bit++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

/** The IEEE 802.3 CRC-32 of a byte array, as ZIP stores it. */
export function crc32(bytes) {
  let c = 0xffffffff;
  for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** A little-endian record from [width, value] pairs; a width is 2 or 4 bytes. */
function record(fields) {
  const view = new DataView(new ArrayBuffer(fields.reduce((total, [width]) => total + width, 0)));
  let at = 0;
  for (const [width, value] of fields) {
    if (width === 2) view.setUint16(at, value, true);
    else view.setUint32(at, value, true);
    at += width;
  }
  return new Uint8Array(view.buffer);
}

/**
 * Pack files into a ZIP archive.
 *
 * :param files: {path: string | Uint8Array}; paths are relative, with "/" separators.
 * :param options: {date}, the entries' modification time.
 * :return: The archive as a Uint8Array.
 * :raises Error: On a path that could land outside the folder it is unzipped into.
 */
export function zipStore(files, { date = new Date() } = {}) {
  const encoder = new TextEncoder();
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const local = [];
  const central = [];
  let offset = 0;
  for (const [path, content] of Object.entries(files)) {
    if (path.includes("\\") || path.split("/").some((part) => !part || part === "." || part === "..")) throw new Error(`Unsafe path for a ZIP entry: ${JSON.stringify(path)}`);
    const name = encoder.encode(path);
    const data = typeof content === "string" ? encoder.encode(content) : content;
    // Version 2.0, flag 0x0800 (UTF-8 names), method 0 (stored): the same in both headers.
    const shared = [[2, 20], [2, 0x0800], [2, 0], [2, time], [2, day], [4, crc32(data)], [4, data.length], [4, data.length], [2, name.length], [2, 0]];
    local.push(record([[4, 0x04034b50], ...shared]), name, data);
    // "Made by" Unix, so unzip gives each file the -rw-r--r-- mode in its attributes.
    central.push(record([[4, 0x02014b50], [2, 0x0314], ...shared, [2, 0], [2, 0], [2, 0], [4, (0o100644 << 16) >>> 0], [4, offset]]), name);
    offset += 30 + name.length + data.length;
  }
  const count = central.length / 2;
  const size = central.reduce((total, part) => total + part.length, 0);
  const end = record([[4, 0x06054b50], [2, 0], [2, 0], [2, count], [2, count], [4, size], [4, offset], [2, 0]]);
  const parts = [...local, ...central, end];
  const zip = new Uint8Array(offset + size + end.length);
  let at = 0;
  for (const part of parts) {
    zip.set(part, at);
    at += part.length;
  }
  return zip;
}
