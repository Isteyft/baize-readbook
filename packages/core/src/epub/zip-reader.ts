interface ZipEntry {
    name: string
    compressionMethod: number
    compressedSize: number
    localHeaderOffset: number
}

const EOCD_SIGNATURE = 0x06054b50
const CEN_SIGNATURE = 0x02014b50
const LOC_SIGNATURE = 0x04034b50

function readUint16(view: DataView, offset: number): number {
    return view.getUint16(offset, true)
}

function readUint32(view: DataView, offset: number): number {
    return view.getUint32(offset, true)
}

function findEocdOffset(view: DataView): number {
    const minOffset = Math.max(0, view.byteLength - 0xffff - 22)
    for (let offset = view.byteLength - 22; offset >= minOffset; offset -= 1) {
        if (readUint32(view, offset) === EOCD_SIGNATURE) {
            return offset
        }
    }
    return -1
}

async function inflateDeflateRaw(data: Uint8Array): Promise<Uint8Array> {
    const copied = new Uint8Array(data.byteLength)
    copied.set(data)
    const stream = new Blob([copied]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
    const buffer = await new Response(stream).arrayBuffer()
    return new Uint8Array(buffer)
}

export class ZipReader {
    private readonly view: DataView

    constructor(private readonly buffer: ArrayBuffer) {
        this.view = new DataView(buffer)
    }

    listEntries(): ZipEntry[] {
        const eocdOffset = findEocdOffset(this.view)
        if (eocdOffset < 0) {
            throw new Error('ZIP EOCD not found')
        }

        const totalEntries = readUint16(this.view, eocdOffset + 10)
        const centralDirectoryOffset = readUint32(this.view, eocdOffset + 16)
        const decoder = new TextDecoder('utf-8')
        const entries: ZipEntry[] = []

        let offset = centralDirectoryOffset
        for (let i = 0; i < totalEntries; i += 1) {
            if (readUint32(this.view, offset) !== CEN_SIGNATURE) {
                throw new Error('Invalid central directory header')
            }

            const compressionMethod = readUint16(this.view, offset + 10)
            const compressedSize = readUint32(this.view, offset + 20)
            const fileNameLength = readUint16(this.view, offset + 28)
            const extraLength = readUint16(this.view, offset + 30)
            const commentLength = readUint16(this.view, offset + 32)
            const localHeaderOffset = readUint32(this.view, offset + 42)

            const nameStart = offset + 46
            const nameBytes = new Uint8Array(this.buffer, nameStart, fileNameLength)
            const name = decoder.decode(nameBytes)

            entries.push({
                name,
                compressionMethod,
                compressedSize,
                localHeaderOffset,
            })

            offset += 46 + fileNameLength + extraLength + commentLength
        }

        return entries
    }

    async readEntryText(name: string): Promise<string | null> {
        const bytes = await this.readEntryBytes(name)
        if (!bytes) {
            return null
        }
        return new TextDecoder('utf-8').decode(bytes)
    }

    async readEntryBytes(name: string): Promise<Uint8Array | null> {
        const entry = this.listEntries().find(item => item.name === name)
        if (!entry) {
            return null
        }

        const offset = entry.localHeaderOffset
        if (readUint32(this.view, offset) !== LOC_SIGNATURE) {
            throw new Error('Invalid local header')
        }

        const fileNameLength = readUint16(this.view, offset + 26)
        const extraLength = readUint16(this.view, offset + 28)
        const dataStart = offset + 30 + fileNameLength + extraLength
        const compressed = new Uint8Array(this.buffer, dataStart, entry.compressedSize)

        if (entry.compressionMethod === 0) {
            return new Uint8Array(compressed)
        }

        if (entry.compressionMethod === 8) {
            return inflateDeflateRaw(compressed)
        }

        throw new Error(`Unsupported compression method: ${entry.compressionMethod}`)
    }
}
