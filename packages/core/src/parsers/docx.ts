import type { Book, ParseResult } from '@baize/types'

import { ZipReader } from '../epub/zip-reader'
import { normalizeText, splitTextToChapters } from '../text/chapter-split'

function createBookId(file: File): string {
    return `book-${file.name}-${file.size}-${file.lastModified}`
}

function getBookTitle(fileName: string): string {
    const withoutExt = fileName.replace(/\.[^.]+$/, '').trim()
    return withoutExt || 'Untitled'
}

function parseWordDocumentXml(xml: string): string {
    const doc = new DOMParser().parseFromString(xml, 'application/xml')
    const paragraphNodes = Array.from(doc.getElementsByTagNameNS('*', 'p'))
    const paragraphs: string[] = []

    for (const p of paragraphNodes) {
        const textNodes = Array.from(p.getElementsByTagNameNS('*', 't'))
        const text = textNodes
            .map(node => node.textContent ?? '')
            .join('')
            .trim()
        if (text) {
            paragraphs.push(text)
        }
    }

    return paragraphs.join('\n')
}

export async function parseDocxFile(file: File): Promise<ParseResult> {
    let buffer: ArrayBuffer
    try {
        buffer = await file.arrayBuffer()
    } catch {
        return {
            ok: false,
            error: {
                code: 'FILE_CORRUPTED',
                message: 'DOCX read failed',
            },
        }
    }

    try {
        const reader = new ZipReader(buffer)
        const documentXml = await reader.readEntryText('word/document.xml')
        if (!documentXml) {
            return {
                ok: false,
                error: {
                    code: 'FILE_CORRUPTED',
                    message: 'DOCX document.xml missing',
                },
            }
        }

        const rawText = parseWordDocumentXml(documentXml)
        const text = normalizeText(rawText)
        if (!text) {
            return {
                ok: false,
                error: {
                    code: 'FILE_CORRUPTED',
                    message: 'DOCX content is empty',
                },
            }
        }

        const chapters = splitTextToChapters(text)
        if (chapters.length === 0) {
            return {
                ok: false,
                error: {
                    code: 'FILE_CORRUPTED',
                    message: 'DOCX chapter split failed',
                },
            }
        }

        const book: Book = {
            id: createBookId(file),
            title: getBookTitle(file.name),
            format: 'docx',
            chapters,
        }

        return {
            ok: true,
            book,
        }
    } catch (error) {
        return {
            ok: false,
            error: {
                code: 'FILE_CORRUPTED',
                message: 'DOCX parse failed',
                detail: error instanceof Error ? error.message : 'unknown error',
            },
        }
    }
}
