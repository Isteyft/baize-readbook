import type { Book, Chapter, ParseResult } from '@baize/types'

import { ZipReader } from '../epub/zip-reader'
import { formatNumericChapterTitle } from '../text/chapter-split'

interface OpfManifestItem {
    href: string
    mediaType: string
    properties: string
}

function parseXml(xml: string): Document {
    return new DOMParser().parseFromString(xml, 'application/xml')
}

function removeHash(value: string): string {
    const idx = value.indexOf('#')
    return idx >= 0 ? value.slice(0, idx) : value
}

function getDirname(path: string): string {
    const idx = path.lastIndexOf('/')
    return idx >= 0 ? path.slice(0, idx) : ''
}

function joinPath(baseDir: string, target: string): string {
    if (!baseDir) {
        return target.replace(/^\.\//, '')
    }

    const baseParts = baseDir.split('/').filter(Boolean)
    const targetParts = target.split('/').filter(Boolean)
    const stack = [...baseParts]

    for (const part of targetParts) {
        if (part === '.') {
            continue
        }
        if (part === '..') {
            stack.pop()
            continue
        }
        stack.push(part)
    }

    return stack.join('/')
}

function htmlToText(html: string): string {
    const doc = new DOMParser().parseFromString(html, 'text/html')
    return (doc.body?.textContent ?? '')
        .replace(/\r\n?/g, '\n')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
}

function splitFallbackChapters(text: string): Chapter[] {
    const chunkSize = 8000
    const chapters: Chapter[] = []

    for (let cursor = 0; cursor < text.length; cursor += chunkSize) {
        const chunk = text.slice(cursor, cursor + chunkSize).trim()
        if (!chunk) {
            continue
        }

        const index = chapters.length + 1
        chapters.push({
            id: `chapter-${index}`,
            index,
            title: formatNumericChapterTitle(index),
            content: chunk,
            wordCount: chunk.replace(/\s+/g, '').length,
        })
    }

    return chapters
}

function pickChapterTitle(contentDoc: Document, tocTitle: string | undefined, index: number): string {
    if (tocTitle?.trim()) {
        return tocTitle.trim()
    }

    const heading =
        contentDoc.querySelector('h1') ??
        contentDoc.querySelector('h2') ??
        contentDoc.querySelector('h3') ??
        contentDoc.querySelector('title')
    const headingText = heading?.textContent?.trim()
    if (headingText) {
        return headingText
    }

    return formatNumericChapterTitle(index)
}

async function readContainerRootPath(reader: ZipReader): Promise<string> {
    const containerXml = await reader.readEntryText('META-INF/container.xml')
    if (!containerXml) {
        throw new Error('container.xml missing')
    }

    const containerDoc = parseXml(containerXml)
    const rootfile = containerDoc.querySelector('rootfile')
    const fullPath = rootfile?.getAttribute('full-path')?.trim()
    if (!fullPath) {
        throw new Error('OPF path missing')
    }
    return fullPath
}

async function readSpine(
    reader: ZipReader,
    opfPath: string
): Promise<{
    title: string
    author?: string
    spinePaths: string[]
    navPath?: string
    ncxPath?: string
}> {
    const opfXml = await reader.readEntryText(opfPath)
    if (!opfXml) {
        throw new Error('OPF file missing')
    }

    const opfDoc = parseXml(opfXml)
    const opfDir = getDirname(opfPath)

    const title = opfDoc.querySelector('metadata > title, metadata > dc\\:title')?.textContent?.trim() || 'Untitled'
    const author = opfDoc.querySelector('metadata > creator, metadata > dc\\:creator')?.textContent?.trim() || undefined

    const manifestNodes = Array.from(opfDoc.querySelectorAll('manifest > item'))
    const manifest = new Map<string, OpfManifestItem>()
    for (const node of manifestNodes) {
        const id = node.getAttribute('id')
        const href = node.getAttribute('href')
        if (!id || !href) {
            continue
        }
        manifest.set(id, {
            href: joinPath(opfDir, href),
            mediaType: node.getAttribute('media-type') ?? '',
            properties: node.getAttribute('properties') ?? '',
        })
    }

    const itemRefNodes = Array.from(opfDoc.querySelectorAll('spine > itemref'))
    const spinePaths = itemRefNodes
        .map(node => node.getAttribute('idref'))
        .filter((idref): idref is string => Boolean(idref))
        .map(idref => manifest.get(idref))
        .filter((entry): entry is OpfManifestItem => Boolean(entry))
        .map(entry => removeHash(entry.href))

    const navItem = [...manifest.values()].find(item => item.properties.split(/\s+/).includes('nav'))
    const ncxItem = [...manifest.values()].find(item => item.mediaType === 'application/x-dtbncx+xml')

    return {
        title,
        author,
        spinePaths,
        navPath: navItem?.href,
        ncxPath: ncxItem?.href,
    }
}

async function readTocByNav(reader: ZipReader, navPath: string): Promise<Map<string, string>> {
    const navHtml = await reader.readEntryText(navPath)
    if (!navHtml) {
        return new Map()
    }

    const doc = new DOMParser().parseFromString(navHtml, 'text/html')
    const nav = doc.querySelector('nav[epub\\:type="toc"], nav[*|type="toc"], nav')
    if (!nav) {
        return new Map()
    }

    const navDir = getDirname(navPath)
    const map = new Map<string, string>()
    const links = Array.from(nav.querySelectorAll('a[href]'))
    for (const link of links) {
        const href = link.getAttribute('href')
        const text = link.textContent?.trim()
        if (!href || !text) {
            continue
        }
        map.set(removeHash(joinPath(navDir, href)), text)
    }

    return map
}

async function readTocByNcx(reader: ZipReader, ncxPath: string): Promise<Map<string, string>> {
    const ncxXml = await reader.readEntryText(ncxPath)
    if (!ncxXml) {
        return new Map()
    }

    const doc = parseXml(ncxXml)
    const ncxDir = getDirname(ncxPath)
    const map = new Map<string, string>()
    const points = Array.from(doc.querySelectorAll('navPoint'))
    for (const point of points) {
        const text = point.querySelector('navLabel > text')?.textContent?.trim()
        const src = point.querySelector('content')?.getAttribute('src')
        if (!text || !src) {
            continue
        }
        map.set(removeHash(joinPath(ncxDir, src)), text)
    }

    return map
}

function createBookId(file: File): string {
    return `book-${file.name}-${file.size}-${file.lastModified}`
}

export async function parseEpubFile(file: File): Promise<ParseResult> {
    let buffer: ArrayBuffer
    try {
        buffer = await file.arrayBuffer()
    } catch {
        return {
            ok: false,
            error: {
                code: 'FILE_CORRUPTED',
                message: 'EPUB read failed',
            },
        }
    }

    try {
        const reader = new ZipReader(buffer)
        const opfPath = await readContainerRootPath(reader)
        const { title, author, spinePaths, navPath, ncxPath } = await readSpine(reader, opfPath)

        let tocMap = new Map<string, string>()
        if (navPath) {
            tocMap = await readTocByNav(reader, navPath)
        }
        if (tocMap.size === 0 && ncxPath) {
            tocMap = await readTocByNcx(reader, ncxPath)
        }

        const chapters: Chapter[] = []
        const rawTexts: string[] = []
        for (const [spineIndex, chapterPath] of spinePaths.entries()) {
            const html = await reader.readEntryText(chapterPath)
            if (!html) {
                continue
            }

            const contentDoc = new DOMParser().parseFromString(html, 'text/html')
            const content = htmlToText(html)
            if (!content) {
                continue
            }
            rawTexts.push(content)

            const index = spineIndex + 1
            chapters.push({
                id: `chapter-${index}`,
                index,
                title: pickChapterTitle(contentDoc, tocMap.get(chapterPath), index),
                content,
                wordCount: content.replace(/\s+/g, '').length,
            })
        }

        if (rawTexts.length === 0) {
            const candidates = reader
                .listEntries()
                .map(entry => entry.name)
                .filter(name => /\.(xhtml|html|htm)$/i.test(name))

            for (const path of candidates) {
                const html = await reader.readEntryText(path)
                if (!html) {
                    continue
                }
                const content = htmlToText(html)
                if (content) {
                    rawTexts.push(content)
                }
            }
        }

        const finalChapters = chapters.length > 0 ? chapters : splitFallbackChapters(rawTexts.join('\n\n'))
        if (finalChapters.length === 0) {
            return {
                ok: false,
                error: {
                    code: 'FILE_CORRUPTED',
                    message: 'EPUB content is empty',
                },
            }
        }

        const book: Book = {
            id: createBookId(file),
            title: title || file.name.replace(/\.epub$/i, ''),
            format: 'epub',
            author,
            chapters: finalChapters,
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
                message: 'EPUB parse failed',
                detail: error instanceof Error ? error.message : 'unknown error',
            },
        }
    }
}
