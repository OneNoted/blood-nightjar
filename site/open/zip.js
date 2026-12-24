const END = 0x06054b50;
const ENTRY = 0x02014b50;

export async function unzip(file, wanted) {
  const tail = new DataView(await file.slice(Math.max(0, file.size - 65_557)).arrayBuffer());
  let end = tail.byteLength - 22;
  while (end >= 0 && tail.getUint32(end, true) !== END) end--;
  if (end < 0) throw new Error(file.name + " is not a ZIP file");
  const directory = new DataView(await file.slice(tail.getUint32(end + 16, true), tail.getUint32(end + 16, true) + tail.getUint32(end + 12, true)).arrayBuffer());
  const found = new Map();
  for (let at = 0; at + 46 <= directory.byteLength && directory.getUint32(at, true) === ENTRY;) {
    const length = directory.getUint16(at + 28, true);
    const path = new TextDecoder().decode(new Uint8Array(directory.buffer, at + 46, length));
    const name = path.split("/").at(-1);
    if (wanted.has(name) && !path.startsWith("__MACOSX/") && !found.has(name)) {
      found.set(name, { method: directory.getUint16(at + 10, true), size: directory.getUint32(at + 20, true), full: directory.getUint32(at + 24, true), at: directory.getUint32(at + 42, true) });
    }
    at += 46 + length + directory.getUint16(at + 30, true) + directory.getUint16(at + 32, true);
  }
  return new Map([...found].map(([name, entry]) => [name, { size: entry.full, text: () => read(file, name, entry) }]));
}

async function read(file, name, { method, size, at }) {
  const head = new DataView(await file.slice(at, at + 30).arrayBuffer());
  const start = at + 30 + head.getUint16(26, true) + head.getUint16(28, true);
  const packed = file.slice(start, start + size);
  if (method === 0) return packed.text();
  if (method !== 8) throw new Error(name + " is packed in a way this page cannot read");
  return new Response(packed.stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
}
