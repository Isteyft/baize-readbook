import type { Book, ParseResult } from '@baize/types'

import { normalizeText, splitTextToChapters } from '../text/chapter-split'
import { decodeTextBuffer } from '../text/encoding'

export interface DocBackendFallback {
    parseDoc(file: File): Promise<ParseResult>
}

function createBookId(file: File): string {
    return `book-${file.name}-${file.size}-${file.lastModified}`
}

function getBookTitle(fileName: string): string {
    const withoutExt = fileName.replace(/\.[^.]+$/, '').trim()
    return withoutExt || 'Untitled'
}

function cleanDocLikeText(value: string): string {
    return value
        .replace(/[^\t\n\r\x20-\x7E\u4E00-\u9FFF，。！？；：“”‘’《》、（）【】…—]/g, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
}

function looksReadable(value: string): boolean {
    if (!value || value.length < 200) {
        return false
    }

    const readableCount = (value.match(/[A-Za-z0-9\u4E00-\u9FFF]/g) ?? []).length
    return readableCount / value.length >= 0.45
}

export async function parseDocFile(file: File, fallback?: DocBackendFallback): Promise<ParseResult> {
    let buffer: ArrayBuffer
    try {
        buffer = await file.arrayBuffer()
    } catch {
        return {
            ok: false,
            error: {
                code: 'FILE_CORRUPTED',
                message: 'DOC read failed',
            },
        }
    }

    const decoded = decodeTextBuffer(buffer)
    if (decoded) {
        const cleaned = cleanDocLikeText(normalizeText(decoded.text))
        if (looksReadable(cleaned)) {
            const chapters = splitTextToChapters(cleaned)
            if (chapters.length > 0) {
                const book: Book = {
                    id: createBookId(file),
                    title: getBookTitle(file.name),
                    format: 'doc',
                    chapters,
                    meta: {
                        sourceEncoding: decoded.encoding,
                        parserMode: 'frontend-best-effort',
                    },
                }

                return {
                    ok: true,
                    book,
                }
            }
        }
    }

    if (fallback) {
        return fallback.parseDoc(file)
    }

    return {
        ok: false,
        error: {
            code: 'FILE_CORRUPTED',
            message: 'DOC parse requires backend fallback for this file',
            detail: 'Provide DocBackendFallback.parseDoc to enable server-side parser.',
        },
    }
}
