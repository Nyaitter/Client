// The same writer is already present in the bundled client globals; direct
// utility users can load it without maintaining a second implementation.
const decoder = new TextDecoder();
export async function createZipBlob(entries) {
    if (!globalThis.NyaitterZipWriter) await import('../zipWriter.js');
    return globalThis.NyaitterZipWriter(entries);
}

async function inflateRaw(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function readZipEntries(input) {
    const buffer = input instanceof Blob ? await input.arrayBuffer() : input;
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let eocd = -1;
    const min = Math.max(0, bytes.length - 22 - 0xffff);
    for (let i = bytes.length - 22; i >= min; i -= 1) {
        if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('invalid zip');
    const count = view.getUint16(eocd + 10, true);
    let pos = view.getUint32(eocd + 16, true);
    const entries = [];
    for (let i = 0; i < count; i += 1) {
        if (view.getUint32(pos, true) !== 0x02014b50) throw new Error('invalid zip');
        const method = view.getUint16(pos + 10, true);
        const compressedSize = view.getUint32(pos + 20, true);
        const nameLength = view.getUint16(pos + 28, true);
        const extraLength = view.getUint16(pos + 30, true);
        const commentLength = view.getUint16(pos + 32, true);
        const localOffset = view.getUint32(pos + 42, true);
        const name = decoder.decode(bytes.subarray(pos + 46, pos + 46 + nameLength));
        pos += 46 + nameLength + extraLength + commentLength;
        if (name.endsWith('/')) continue;
        if (view.getUint32(localOffset, true) !== 0x04034b50) throw new Error('invalid zip');
        const localNameLength = view.getUint16(localOffset + 26, true);
        const localExtraLength = view.getUint16(localOffset + 28, true);
        const dataStart = localOffset + 30 + localNameLength + localExtraLength;
        const compressed = bytes.subarray(dataStart, dataStart + compressedSize);
        let data;
        if (method === 0) data = new Uint8Array(compressed);
        else if (method === 8) data = await inflateRaw(compressed);
        else throw new Error('unsupported zip entry');
        entries.push({ name, data });
    }
    return entries;
}
