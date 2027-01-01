// Shared ZIP writer is present at early boot and reusable by lazy consumers.
(() => {
    'use strict';
    if (globalThis.NyaitterZipWriter) return;
    const CRC_TABLE = (() => {
        const table = new Uint32Array(256);
        for (let n = 0; n < 256; n += 1) {
            let c = n;
            for (let k = 0; k < 8; k += 1) {
                c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
            }
            table[n] = c >>> 0;
        }
        return table;
    })();

    function crc32(bytes) {
        let crc = 0xffffffff;
        for (let i = 0; i < bytes.length; i += 1) {
            crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
        }
        return (crc ^ 0xffffffff) >>> 0;
    }

    const encoder = new TextEncoder();

    async function toBytes(data) {
        if (data instanceof Uint8Array) return data;
        if (data instanceof Blob) return new Uint8Array(await data.arrayBuffer());
        if (data instanceof ArrayBuffer) return new Uint8Array(data);
        return encoder.encode(String(data ?? ''));
    }

    async function createZipBlob(entries) {
        const chunks = [];
        const central = [];
        let offset = 0;
        const now = new Date();
        const dosTime = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xffff;
        const dosDate = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xffff;
        for (const entry of entries) {
            const nameBytes = encoder.encode(entry.name);
            const data = await toBytes(entry.data);
            const crc = crc32(data);
            const header = new DataView(new ArrayBuffer(30));
            header.setUint32(0, 0x04034b50, true);
            header.setUint16(4, 20, true);
            header.setUint16(6, 0x0800, true);
            header.setUint16(8, 0, true);
            header.setUint16(10, dosTime, true);
            header.setUint16(12, dosDate, true);
            header.setUint32(14, crc, true);
            header.setUint32(18, data.length, true);
            header.setUint32(22, data.length, true);
            header.setUint16(26, nameBytes.length, true);
            header.setUint16(28, 0, true);
            chunks.push(new Uint8Array(header.buffer), nameBytes, data);
            const record = new DataView(new ArrayBuffer(46));
            record.setUint32(0, 0x02014b50, true);
            record.setUint16(4, 20, true);
            record.setUint16(6, 20, true);
            record.setUint16(8, 0x0800, true);
            record.setUint16(10, 0, true);
            record.setUint16(12, dosTime, true);
            record.setUint16(14, dosDate, true);
            record.setUint32(16, crc, true);
            record.setUint32(20, data.length, true);
            record.setUint32(24, data.length, true);
            record.setUint16(28, nameBytes.length, true);
            record.setUint32(42, offset, true);
            central.push(new Uint8Array(record.buffer), nameBytes);
            offset += 30 + nameBytes.length + data.length;
        }
        const centralSize = central.reduce((sum, chunk) => sum + chunk.length, 0);
        const end = new DataView(new ArrayBuffer(22));
        end.setUint32(0, 0x06054b50, true);
        end.setUint16(8, entries.length, true);
        end.setUint16(10, entries.length, true);
        end.setUint32(12, centralSize, true);
        end.setUint32(16, offset, true);
        return new Blob([...chunks, ...central, new Uint8Array(end.buffer)], { type: 'application/zip' });
    }

    globalThis.NyaitterZipWriter = createZipBlob;
})();
