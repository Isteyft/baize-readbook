import type { Book, ParseResult } from '@baize/types'

import { normalizeText, splitTextByFixedSize, splitTextToChapters } from '../text/chapter-split'
import { decodeTextBuffer } from '../text/encoding'

const LARGE_TXT_THRESHOLD = 40 * 1024 * 1024

function getBookTitle(fileName: string): string {
    const withoutExt = fileName.replace(/\.[^.]+$/, '').trim()
    return withoutExt || '\u672a\u547d\u540d\u4e66\u7c4d'
}

function createBookId(file: File): string {
    return `book-${file.name}-${file.size}-${file.lastModified}`
}

export async function parseTxtFile(file: File): Promise<ParseResult> {
    let buffer: ArrayBuffer

    try {
        buffer = await file.arrayBuffer()
    } catch {
        return {
            ok: false,
            error: {
                code: 'FILE_CORRUPTED',
                message: 'TXT file read failed',
            },
        }
    }

    const decoded = decodeTextBuffer(buffer)
    if (!decoded) {
        return {
            ok: false,
            error: {
                code: 'ENCODING_FAILED',
                message: 'Unable to detect TXT encoding',
            },
        }
    }

    const normalizedText = normalizeText(decoded.text)
    if (!normalizedText) {
        return {
            ok: false,
            error: {
                code: 'FILE_CORRUPTED',
                message: 'TXT content is empty',
            },
        }
    }

    const chapters =
        normalizedText.length > LARGE_TXT_THRESHOLD ? splitTextByFixedSize(normalizedText, 15000) : splitTextToChapters(normalizedText)
    if (chapters.length === 0) {
        return {
            ok: false,
            error: {
                code: 'FILE_CORRUPTED',
                message: 'TXT chapter split failed',
            },
        }
    }

    const book: Book = {
        id: createBookId(file),
        title: getBookTitle(file.name),
        format: 'txt',
        chapters,
        meta: {
            sourceEncoding: decoded.encoding,
            splitMode: normalizedText.length > LARGE_TXT_THRESHOLD ? 'fixed-size' : 'heading-detect',
        },
    }

    return {
        ok: true,
        book,
    }
}
