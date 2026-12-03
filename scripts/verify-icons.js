const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict'),
  crypto = require('node:crypto');
const { NtExecutable, NtExecutableResource } = require('resedit');
const digest = (data) => crypto.createHash('sha256').update(data).digest('hex');
const ico = fs.readFileSync(path.join(__dirname, '../build/icon.ico')),
  expected = new Map();
for (let i = 0; i < ico.readUInt16LE(4); i++) {
  const p = 6 + i * 16,
    size = ico[p] || 256,
    len = ico.readUInt32LE(p + 8),
    at = ico.readUInt32LE(p + 12);
  expected.set(size, digest(ico.subarray(at, at + len)));
}
assert.deepEqual([...expected.keys()], [16, 24, 32, 48, 64, 128, 256]);
for (const file of process.argv.slice(2)) {
  const entries = NtExecutableResource.from(
    NtExecutable.from(fs.readFileSync(file), { ignoreCert: true })
  ).entries;
  const groups = entries.filter((e) => e.type === 14);
  const match = groups.some((g) => {
    const b = Buffer.from(g.bin),
      sizes = new Map();
    for (let i = 0; i < b.readUInt16LE(4); i++) {
      const p = 6 + i * 14,
        res = entries.find((e) => e.type === 3 && e.id === b.readUInt16LE(p + 12));
      if (res) sizes.set(b[p] || 256, digest(Buffer.from(res.bin)));
    }
    return [...expected].every(([size, sha]) => sizes.get(size) === sha);
  });
  assert(match, '图标资源不匹配 ' + file);
  console.log('7/7 内嵌图标与矢量生成产物相符', path.basename(file));
}
