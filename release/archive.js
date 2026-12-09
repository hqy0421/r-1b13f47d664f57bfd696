const text = new TextEncoder();

const crcTable = Uint32Array.from({length: 256}, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit++) {
    const shifted = value >>> 1;
    value = value & 1 ? shifted ^ 0xedb88320 : shifted;
  }
  return value;
});

export function crc32(bytes) {
  let value = 0xffffffff;
  for (const byte of bytes) {
    value = (value >>> 8) ^ crcTable[(value ^ byte) & 255];
  }
  return (value ^ 0xffffffff) >>> 0;
}

function header(length, signature) {
  const bytes = new Uint8Array(length);
  const fields = new DataView(bytes.buffer);
  fields.setUint32(0, signature, true);
  return {bytes, fields};
}

function fileHeader(entry) {
  const {bytes, fields} = header(30 + entry.name.length, 0x04034b50);
  fields.setUint16(4, 20, true);
  fields.setUint16(6, 0x0800, true);
  fields.setUint16(12, 33, true);
  fields.setUint32(14, entry.check, true);
  fields.setUint32(18, entry.data.length, true);
  fields.setUint32(22, entry.data.length, true);
  fields.setUint16(26, entry.name.length, true);
  bytes.set(entry.name, 30);
  return bytes;
}

function directoryEntry(entry) {
  const {bytes, fields} = header(46 + entry.name.length, 0x02014b50);
  fields.setUint16(4, 20, true);
  fields.setUint16(6, 20, true);
  fields.setUint16(8, 0x0800, true);
  fields.setUint16(14, 33, true);
  fields.setUint32(16, entry.check, true);
  fields.setUint32(20, entry.data.length, true);
  fields.setUint32(24, entry.data.length, true);
  fields.setUint16(28, entry.name.length, true);
  fields.setUint32(42, entry.offset, true);
  bytes.set(entry.name, 46);
  return bytes;
}

function finalRecord(entries, bytesInDirectory, startOfDirectory) {
  const {bytes, fields} = header(22, 0x06054b50);
  fields.setUint16(8, entries, true);
  fields.setUint16(10, entries, true);
  fields.setUint32(12, bytesInDirectory, true);
  fields.setUint32(16, startOfDirectory, true);
  return bytes;
}

function makeEntry(file, offset, names) {
  if (!/^(?:[a-z0-9][a-z0-9._-]*\/)*[a-z0-9][a-z0-9._-]*$/.test(file.name)) {
    throw new Error('付印包文件名不可用 ' + file.name);
  }
  if (names.has(file.name)) throw new Error('付印包文件重名 ' + file.name);
  names.add(file.name);
  const name = text.encode(file.name);
  const data = typeof file.content === 'string' ? text.encode(file.content) : file.content;
  if (name.length > 0xffff || !(data instanceof Uint8Array) || data.length > 0xffffffff) {
    throw new Error('付印文件超出格式容量 ' + file.name);
  }
  return {name, data, offset, check: crc32(data)};
}

export function publicationZip(files) {
  if (files.length < 1 || files.length > 0xffff) throw new Error('付印包文件数超出容量');
  const names = new Set();
  const local = [];
  const directory = [];
  let offset = 0;
  let directoryBytes = 0;
  for (const file of files) {
    const entry = makeEntry(file, offset, names);
    const fileRecord = fileHeader(entry);
    const item = directoryEntry(entry);
    local.push(fileRecord, entry.data);
    directory.push(item);
    offset += fileRecord.length + entry.data.length;
    directoryBytes += item.length;
    if (offset + directoryBytes + 22 > 0xffffffff) throw new Error('付印包超出格式容量');
  }
  const end = finalRecord(files.length, directoryBytes, offset);
  const result = new Uint8Array(offset + directoryBytes + end.length);
  let cursor = 0;
  for (const bytes of [...local, ...directory, end]) {
    result.set(bytes, cursor);
    cursor += bytes.length;
  }
  return result;
}
