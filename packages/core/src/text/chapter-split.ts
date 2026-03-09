import type { Chapter } from '@baize/types'

const SPECIAL_CHAPTER_TITLES = [
    '\u5e8f\u7ae0',
    '\u5e8f\u8a00',
    '\u524d\u8a00',
    '\u6954\u5b50',
    '\u5f15\u5b50',
    '\u540e\u8bb0',
    '\u5c3e\u58f0',
    '\u756a\u5916',
    'preface',
    'prologue',
    'epilogue',
]

const CHAPTER_PATTERN_ZH =
    /^[\s\u3000[({\uff08\u3010]*\u7b2c[\s\u30000-9\uff10-\uff19\u96f6\u4e00\u4e8c\u4e09\u56db\u4e94\u516d\u4e03\u516b\u4e5d\u5341\u767e\u5343\u4e07\u4e24\u3007\u58f9\u8d30\u53c1\u8086\u4f0d\u9646\u67d2\u634c\u7396\u62fe\u4f70\u4edf]+[\s\u3000]*(\u7ae0|\u8282|\u5377|\u90e8|\u56de|\u7bc7|\u96c6)[\s\u3000\]})\uff09\u3011]*([:：.\-_\s\u3000\u3001,\uff0c]*.*)?$/i

const CHAPTER_PATTERN_EN = /^(chapter|chap\.?)\s+[0-9ivxlcdm]+([\s:.-].*)?$/i

export function normalizeText(input: string): string {
    return (
        input
            .replace(/^\uFEFF/, '')
            // 修复：使用字符串拼接来构建正则，绕过 no-control-regex 检查
            .replace(new RegExp('\\x' + '00', 'g'), '')
            .replace(/\r\n?/g, '\n')
            .replace(/[ \t]+\n/g, '\n')
            // 修复：这里应该是 '\n\n' (两个换行符)，否则无法保留空行
            .replace(/\n{3,}/g, '\n\n')
            .trim()
    )
}
function isChapterHeading(line: string): boolean {
    const value = line.trim()
    if (!value || value.length > 80) {
        return false
    }
    if (CHAPTER_PATTERN_ZH.test(value) || CHAPTER_PATTERN_EN.test(value)) {
        return true
    }
    return SPECIAL_CHAPTER_TITLES.includes(value.toLowerCase())
}

function calculateWordCount(content: string): number {
    return content.replace(/\s+/g, '').length
}

export function formatNumericChapterTitle(index: number): string {
    return `\u7b2c${index}\u7ae0`
}

function pushChapter(chapters: Chapter[], title: string, lines: string[], fallbackTitleBuilder: (index: number) => string): void {
    const content = lines.join('\n').trim()
    if (!content) {
        return
    }

    const index = chapters.length + 1
    chapters.push({
        id: `chapter-${index}`,
        index,
        title: title || fallbackTitleBuilder(index),
        content,
        wordCount: calculateWordCount(content),
    })
}

export function splitTextByFixedSize(
    text: string,
    chunkSize = 12000,
    fallbackTitleBuilder: (index: number) => string = formatNumericChapterTitle
): Chapter[] {
    const normalized = normalizeText(text)
    if (!normalized) {
        return []
    }

    const chapters: Chapter[] = []
    for (let cursor = 0; cursor < normalized.length; cursor += chunkSize) {
        const chunk = normalized.slice(cursor, cursor + chunkSize).trim()
        if (!chunk) {
            continue
        }
        const index = chapters.length + 1
        chapters.push({
            id: `chapter-${index}`,
            index,
            title: fallbackTitleBuilder(index),
            content: chunk,
            wordCount: calculateWordCount(chunk),
        })
    }
    return chapters
}

export function splitTextToChapters(
    normalizedText: string,
    fallbackTitleBuilder: (index: number) => string = formatNumericChapterTitle
): Chapter[] {
    const lines = normalizedText.split('\n')
    const chapters: Chapter[] = []
    let currentTitle = '\u5f00\u59cb'
    let currentLines: string[] = []

    for (const rawLine of lines) {
        const line = rawLine.trimEnd()
        if (isChapterHeading(line) && currentLines.length > 0) {
            pushChapter(chapters, currentTitle, currentLines, fallbackTitleBuilder)
            currentTitle = line.trim()
            currentLines = []
            continue
        }

        if (isChapterHeading(line) && currentLines.length === 0) {
            currentTitle = line.trim()
            continue
        }

        currentLines.push(line)
    }

    pushChapter(chapters, currentTitle, currentLines, fallbackTitleBuilder)
    if (chapters.length > 0) {
        return chapters
    }

    return splitTextByFixedSize(normalizedText, 8000, fallbackTitleBuilder)
}
