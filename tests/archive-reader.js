import assert from 'node:assert/strict';

export function parseArchive(input) {
  const bytes = Buffer.from(input);
  const end = bytes.length - 22;
  assert.equal(bytes.readUInt32LE(end), 0x06054b50);
  const count = bytes.readUInt16LE(end + 10);
  let directory = bytes.readUInt32LE(end + 16);
  const files = new Map();
  for (let index = 0; index < count; index++) {
    assert.equal(bytes.readUInt32LE(directory), 0x02014b50);
    const size = bytes.readUInt32LE(directory + 24);
    const nameLength = bytes.readUInt16LE(directory + 28);
    const offset = bytes.readUInt32LE(directory + 42);
    const name = bytes.subarray(directory + 46, directory + 46 + nameLength).toString('utf8');
    assert.equal(bytes.readUInt32LE(offset), 0x04034b50);
    assert.equal(bytes.readUInt32LE(offset + 14), bytes.readUInt32LE(directory + 16));
    assert.equal(bytes.readUInt32LE(offset + 18), size);
    const content = offset + 30 + bytes.readUInt16LE(offset + 26) + bytes.readUInt16LE(offset + 28);
    assert.equal(bytes.subarray(offset + 30, offset + 30 + nameLength).toString('utf8'), name);
    files.set(name, bytes.subarray(content, content + size).toString('utf8'));
    directory += 46 + nameLength;
  }
  assert.equal(directory, end);
  return files;
}
