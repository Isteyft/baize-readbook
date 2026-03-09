import { createDefaultRegistry } from '@baize/core'
import type { Book, ParseErrorPayload, ReaderProgress, ReaderSettings, SupportedFormat } from '@baize/types'
import { SUPPORTED_FORMATS } from '@baize/types'
import type { ChangeEvent } from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { BookshelfPage } from './components/BookshelfPage'
import { ReaderPage } from './components/ReaderPage'
import { deleteBookFromDB, loadAllBooks, loadChapterContent, saveBookToDB } from './storage/books-db'

const READER_SETTINGS_KEY = 'baize.reader.settings.v1'
const READER_PROGRESS_KEY = 'baize.reader.progress.v1'
const READING_MODE_KEY = 'baize.reader.mode.v1'
const LEGACY_BOOKSHELF_KEY = 'baize.bookshelf.v1'
const MAX_FILE_SIZE_BYTES = 100 * 1024 * 1024
const PREFETCH_CHAPTER_RADIUS = 5
const CHAPTER_CACHE_LIMIT = 180
const CHAPTER_CACHE_MAX_BYTES = 24 * 1024 * 1024
const CHAPTER_PREVIEW_CHAR_LIMIT = 8000

const DEFAULT_READER_SETTINGS: ReaderSettings = {
    fontSize: 18,
    lineHeight: 1.9,
    theme: 'paper',
}

type ProgressMap = Record<string, ReaderProgress>
type PageState = 'shelf' | 'reader'
type ReadingMode = 'vertical' | 'horizontal'

interface ImportProgressState {
    visible: boolean
    percent: number
    text: string
}

function readStorageValue<T>(key: string, fallbackValue: T): T {
    try {
        const raw = window.localStorage.getItem(key)
        return raw ? (JSON.parse(raw) as T) : fallbackValue
    } catch {
        return fallbackValue
    }
}

function detectFormat(fileName: string): SupportedFormat | null {
    const ext = fileName.split('.').pop()?.toLowerCase()
    if (!ext) {
        return null
    }
    return SUPPORTED_FORMATS.includes(ext as SupportedFormat) ? (ext as SupportedFormat) : null
}

function formatParseError(errorPayload: ParseErrorPayload): string {
    const messageMap: Record<ParseErrorPayload['code'], string> = {
        UNSUPPORTED_FORMAT: '\u4e0d\u652f\u6301\u7684\u6587\u4ef6\u683c\u5f0f',
        FILE_CORRUPTED: '\u6587\u4ef6\u635f\u574f\u6216\u5185\u5bb9\u4e0d\u53ef\u8bfb',
        ENCODING_FAILED: '\u6587\u4ef6\u7f16\u7801\u8bc6\u522b\u5931\u8d25',
        PARSE_TIMEOUT: '\u89e3\u6790\u8d85\u65f6',
    }
    const base = messageMap[errorPayload.code] ?? '\u89e3\u6790\u5931\u8d25'
    return errorPayload.detail ? `${base}\uff1a${errorPayload.detail}` : base
}

function upsertBook(list: Book[], next: Book): Book[] {
    const index = list.findIndex(item => item.id === next.id)
    if (index < 0) {
        return [next, ...list]
    }
    const cloned = [...list]
    cloned[index] = next
    return cloned
}

function toLightweightBook(book: Book): Book {
    return {
        ...book,
        chapters: book.chapters.map(chapter => ({
            ...chapter,
            content: '',
        })),
    }
}

function buildChapterPreview(content: string): string {
    if (content.length <= CHAPTER_PREVIEW_CHAR_LIMIT) {
        return content
    }
    const half = Math.floor(CHAPTER_PREVIEW_CHAR_LIMIT / 2)
    const head = content.slice(0, half)
    const tail = content.slice(-half)
    return `${head}\n\n……（中间内容加载中）……\n\n${tail}`
}

export function App() {
    const parserRegistry = useMemo(() => createDefaultRegistry(), [])
    const chapterBodyRef = useRef<HTMLDivElement | null>(null)
    const scrollSaveTimerRef = useRef<number | null>(null)
    const progressTimerRef = useRef<number | null>(null)
    const chapterCacheRef = useRef<Map<string, string>>(new Map())
    const chapterPreviewRef = useRef<Map<string, string>>(new Map())
    const chapterPendingRef = useRef<Map<string, Promise<string>>>(new Map())
    const chapterCacheBytesRef = useRef(0)
    const prefetchSessionRef = useRef(0)
    const prefetchHandleRef = useRef<ReturnType<typeof setTimeout> | number | null>(null)

    const [page, setPage] = useState<PageState>('shelf')
    const [activeBookId, setActiveBookId] = useState('')
    const [bookshelf, setBookshelf] = useState<Book[]>([])
    const [booksReady, setBooksReady] = useState(false)
    const [currentChapterIndex, setCurrentChapterIndex] = useState(0)
    const [currentChapterContent, setCurrentChapterContent] = useState('')
    const [chapterLoading, setChapterLoading] = useState(false)
    const [error, setError] = useState('')
    const [loading, setLoading] = useState(false)
    const [importProgress, setImportProgress] = useState<ImportProgressState>({
        visible: false,
        percent: 0,
        text: '',
    })
    const [readerSettings, setReaderSettings] = useState<ReaderSettings>(() =>
        readStorageValue<ReaderSettings>(READER_SETTINGS_KEY, DEFAULT_READER_SETTINGS)
    )
    const [progressMap, setProgressMap] = useState<ProgressMap>(() => readStorageValue<ProgressMap>(READER_PROGRESS_KEY, {}))
    const [readingMode, setReadingMode] = useState<ReadingMode>(() => readStorageValue<ReadingMode>(READING_MODE_KEY, 'vertical'))

    const activeBook = bookshelf.find(book => book.id === activeBookId)
    const currentChapterMeta = activeBook?.chapters[currentChapterIndex]
    const currentChapter = currentChapterMeta
        ? {
              ...currentChapterMeta,
              content:
                  currentChapterContent ||
                  (chapterLoading ? '\u6b63\u5728\u52a0\u8f7d\u7ae0\u8282\u5185\u5bb9...' : '\u5f53\u524d\u7ae0\u8282\u65e0\u5185\u5bb9'),
          }
        : undefined
    const canPrev = currentChapterIndex > 0
    const canNext = Boolean(activeBook && currentChapterIndex < activeBook.chapters.length - 1)

    useEffect(() => {
        let cancelled = false
        try {
            window.localStorage.removeItem(LEGACY_BOOKSHELF_KEY)
        } catch {
            // Ignore cleanup errors.
        }
        loadAllBooks().then(books => {
            if (!cancelled) {
                setBookshelf(books)
                setBooksReady(true)
            }
        })
        return () => {
            cancelled = true
        }
    }, [])

    useEffect(() => {
        try {
            window.localStorage.setItem(READER_SETTINGS_KEY, JSON.stringify(readerSettings))
        } catch {
            // Ignore localStorage quota issues for non-critical settings.
        }
    }, [readerSettings])

    useEffect(() => {
        try {
            window.localStorage.setItem(READER_PROGRESS_KEY, JSON.stringify(progressMap))
        } catch {
            // Ignore localStorage quota issues for non-critical progress.
        }
    }, [progressMap])

    useEffect(() => {
        try {
            window.localStorage.setItem(READING_MODE_KEY, JSON.stringify(readingMode))
        } catch {
            // Ignore localStorage quota issues for non-critical mode.
        }
    }, [readingMode])

    useEffect(() => {
        return () => {
            if (scrollSaveTimerRef.current !== null) {
                window.clearTimeout(scrollSaveTimerRef.current)
            }
            if (progressTimerRef.current !== null) {
                window.clearInterval(progressTimerRef.current)
            }
            cancelPrefetchTask()
        }
    }, [])

    useEffect(() => {
        if (!activeBook || !currentChapterMeta) {
            return
        }
        const panel = chapterBodyRef.current
        if (!panel) {
            return
        }
        const progress = progressMap[activeBook.id]
        panel.scrollTop = progress && progress.chapterId === currentChapterMeta.id ? progress.scrollOffset : 0
    }, [activeBook?.id, currentChapterMeta?.id])

    useEffect(() => {
        let cancelled = false
        async function loadCurrentChapter() {
            if (!activeBook || !currentChapterMeta) {
                setChapterLoading(false)
                setCurrentChapterContent('')
                return
            }

            const chapterKey = `${activeBook.id}::${currentChapterMeta.id}`
            if (chapterCacheRef.current.has(chapterKey)) {
                const cached = chapterCacheRef.current.get(chapterKey) ?? ''
                setCurrentChapterContent(cached)
                setChapterLoading(false)
            } else {
                setChapterLoading(true)
                const preview = chapterPreviewRef.current.get(chapterKey)
                if (preview) {
                    setCurrentChapterContent(preview)
                } else {
                    setCurrentChapterContent('')
                }
                const content = await fetchAndCacheChapter(activeBook.id, currentChapterMeta.id)
                if (!cancelled) {
                    setCurrentChapterContent(content)
                    setChapterLoading(false)
                }
            }

            const start = Math.max(0, currentChapterIndex - PREFETCH_CHAPTER_RADIUS)
            const end = Math.min(activeBook.chapters.length - 1, currentChapterIndex + PREFETCH_CHAPTER_RADIUS)
            for (let index = start; index <= end; index += 1) {
                if (index === currentChapterIndex) {
                    continue
                }
                const chapter = activeBook.chapters[index]
                if (!chapter) {
                    continue
                }
                void fetchAndCacheChapter(activeBook.id, chapter.id)
            }

            if (cancelled) {
                return
            }
        }
        void loadCurrentChapter()
        return () => {
            cancelled = true
        }
    }, [activeBook?.id, currentChapterMeta?.id, currentChapterIndex])

    useEffect(() => {
        if (page !== 'reader' || !activeBook || activeBook.chapters.length === 0 || chapterLoading) {
            return
        }
        let cancelled = false
        const sessionId = ++prefetchSessionRef.current
        const orderedChapterIds = buildChapterPrefetchOrder(activeBook, currentChapterIndex)
        let cursor = 0

        const prefetchNext = (): void => {
            if (cancelled || sessionId !== prefetchSessionRef.current) {
                return
            }
            if (cursor >= orderedChapterIds.length) {
                return
            }
            const chapterId = orderedChapterIds[cursor]
            cursor += 1

            void fetchAndCacheChapter(activeBook.id, chapterId).finally(() => {
                schedulePrefetchTask(prefetchNext)
            })
        }

        schedulePrefetchTask(prefetchNext)
        return () => {
            cancelled = true
            prefetchSessionRef.current += 1
            cancelPrefetchTask()
        }
    }, [page, activeBook?.id, chapterLoading])

    function ensurePendingMap(): Map<string, Promise<string>> {
        const current = chapterPendingRef.current
        if (current instanceof Map) {
            return current
        }
        chapterPendingRef.current = new Map()
        return chapterPendingRef.current
    }

    async function fetchAndCacheChapter(bookId: string, chapterId: string): Promise<string> {
        const key = `${bookId}::${chapterId}`
        if (chapterCacheRef.current.has(key)) {
            return chapterCacheRef.current.get(key) ?? ''
        }
        const pendingMap = ensurePendingMap()
        const pending = pendingMap.get(key)
        if (pending) {
            return pending
        }

        const loadPromise = (async () => {
            const content = await loadChapterContent(bookId, chapterId)
            chapterPreviewRef.current.set(key, buildChapterPreview(content))
            setCacheEntry(key, content)
            return content
        })()

        pendingMap.set(key, loadPromise)
        try {
            return await loadPromise
        } finally {
            pendingMap.delete(key)
        }
    }

    const handleLoadChapterByIndex = useCallback(
        async (index: number) => {
            if (!activeBook) {
                return null
            }
            const meta = activeBook.chapters[index]
            if (!meta) {
                return null
            }
            const content = await fetchAndCacheChapter(activeBook.id, meta.id)
            return {
                index,
                id: meta.id,
                title: meta.title,
                content,
            }
        },
        [activeBook]
    )

    function buildChapterPrefetchOrder(book: Book, centerIndex: number): string[] {
        const orderedIds: string[] = []
        const seen = new Set<string>()
        const pushByIndex = (index: number): void => {
            const chapter = book.chapters[index]
            if (!chapter || seen.has(chapter.id)) {
                return
            }
            seen.add(chapter.id)
            orderedIds.push(chapter.id)
        }

        pushByIndex(centerIndex)
        for (let offset = 1; offset <= PREFETCH_CHAPTER_RADIUS; offset += 1) {
            pushByIndex(centerIndex - offset)
            pushByIndex(centerIndex + offset)
        }
        for (let index = 0; index < book.chapters.length; index += 1) {
            pushByIndex(index)
        }
        return orderedIds
    }

    function estimateSizeBytes(content: string): number {
        return content.length * 2
    }

    function setCacheEntry(key: string, content: string): void {
        const existing = chapterCacheRef.current.get(key)
        if (existing !== undefined) {
            chapterCacheBytesRef.current -= estimateSizeBytes(existing)
            chapterCacheRef.current.delete(key)
        }

        chapterCacheRef.current.set(key, content)
        chapterCacheBytesRef.current += estimateSizeBytes(content)
        shrinkCacheIfNeeded()
    }

    function shrinkCacheIfNeeded(): void {
        while (chapterCacheRef.current.size > CHAPTER_CACHE_LIMIT || chapterCacheBytesRef.current > CHAPTER_CACHE_MAX_BYTES) {
            const oldestKey = chapterCacheRef.current.keys().next().value as string | undefined
            if (!oldestKey) {
                break
            }
            const oldest = chapterCacheRef.current.get(oldestKey)
            if (oldest !== undefined) {
                chapterCacheBytesRef.current -= estimateSizeBytes(oldest)
            }
            chapterCacheRef.current.delete(oldestKey)
        }
        if (chapterCacheBytesRef.current < 0) {
            chapterCacheBytesRef.current = 0
        }
    }

    function schedulePrefetchTask(task: () => void): void {
        cancelPrefetchTask()
        const idleWindow = window as Window & {
            requestIdleCallback?: (callback: IdleRequestCallback, options?: IdleRequestOptions) => number
            cancelIdleCallback?: (handle: number) => void
        }
        if (typeof idleWindow.requestIdleCallback === 'function') {
            prefetchHandleRef.current = idleWindow.requestIdleCallback(() => task(), { timeout: 1200 })
            return
        }
        prefetchHandleRef.current = globalThis.setTimeout(task, 80)
    }

    function cancelPrefetchTask(): void {
        if (prefetchHandleRef.current === null) {
            return
        }
        const idleWindow = window as Window & {
            cancelIdleCallback?: (handle: number) => void
        }
        if (typeof idleWindow.cancelIdleCallback === 'function') {
            idleWindow.cancelIdleCallback(Number(prefetchHandleRef.current))
        } else {
            globalThis.clearTimeout(prefetchHandleRef.current as ReturnType<typeof setTimeout>)
        }
        prefetchHandleRef.current = null
    }

    function setProgress(percent: number, text: string): void {
        setImportProgress({ visible: true, percent, text })
    }

    function closeProgress(): void {
        setImportProgress({ visible: false, percent: 0, text: '' })
    }

    function startProgressAnimation(fileSize: number): void {
        const step = fileSize > 30 * 1024 * 1024 ? 1 : 2
        if (progressTimerRef.current !== null) {
            window.clearInterval(progressTimerRef.current)
        }
        progressTimerRef.current = window.setInterval(() => {
            setImportProgress(prev => {
                if (!prev.visible) {
                    return prev
                }
                const next = Math.min(prev.percent + step, 88)
                return {
                    ...prev,
                    percent: next,
                    text: next < 35 ? '\u6b63\u5728\u8bfb\u53d6\u6587\u4ef6...' : '\u6b63\u5728\u89e3\u6790\u7ae0\u8282...',
                }
            })
        }, 120)
    }

    function stopProgressAnimation(): void {
        if (progressTimerRef.current !== null) {
            window.clearInterval(progressTimerRef.current)
            progressTimerRef.current = null
        }
    }

    function saveCurrentProgress(scrollOffset: number): void {
        if (!activeBook || !currentChapterMeta) {
            return
        }
        setProgressMap(prev => ({
            ...prev,
            [activeBook.id]: {
                bookId: activeBook.id,
                chapterId: currentChapterMeta.id,
                scrollOffset,
                updatedAt: Date.now(),
            },
        }))
    }

    function getRestoreChapterIndex(book: Book): number {
        const progress = progressMap[book.id]
        if (!progress) {
            return 0
        }
        const index = book.chapters.findIndex(chapter => chapter.id === progress.chapterId)
        return index >= 0 ? index : 0
    }

    async function handleImportBook(event: ChangeEvent<HTMLInputElement>): Promise<void> {
        const file = event.target.files?.[0]
        if (!file) {
            return
        }

        setError('')
        setLoading(true)
        setProgress(2, '\u51c6\u5907\u5bfc\u5165...')
        startProgressAnimation(file.size)

        try {
            const format = detectFormat(file.name)
            if (!format) {
                setError(`\u4e0d\u652f\u6301\u8be5\u683c\u5f0f\uff0c\u8bf7\u4f7f\u7528\uff1a${SUPPORTED_FORMATS.join(', ')}`)
                return
            }
            if (file.size > MAX_FILE_SIZE_BYTES) {
                setError('\u6587\u4ef6\u8fc7\u5927\uff0c\u6700\u5927\u652f\u6301 100MB\u3002')
                return
            }

            const parser = parserRegistry.get(format)
            if (!parser) {
                setError(`${format.toUpperCase()} \u89e3\u6790\u5668\u4e0d\u53ef\u7528\u3002`)
                return
            }

            setProgress(15, '\u6b63\u5728\u8bfb\u53d6\u6587\u4ef6...')
            await new Promise(resolve => window.setTimeout(resolve, 0))
            const result = await parser.parse({ file, format })
            if (!result.ok) {
                setError(formatParseError(result.error))
                return
            }

            setProgress(95, '\u6b63\u5728\u5199\u5165\u4e66\u67b6...')
            try {
                await saveBookToDB(result.book)
            } catch {
                // Keep in-memory bookshelf even if IndexedDB persistence fails.
            }
            setBookshelf(prev => upsertBook(prev, toLightweightBook(result.book)))
            setProgress(100, '\u5bfc\u5165\u5b8c\u6210')
            await new Promise(resolve => window.setTimeout(resolve, 240))
        } finally {
            stopProgressAnimation()
            closeProgress()
            setLoading(false)
            event.target.value = ''
        }
    }

    function openBook(bookId: string): void {
        const book = bookshelf.find(item => item.id === bookId)
        if (!book) {
            return
        }
        setActiveBookId(bookId)
        setCurrentChapterIndex(getRestoreChapterIndex(book))
        setCurrentChapterContent('')
        setChapterLoading(true)
        chapterCacheRef.current.clear()
        chapterPreviewRef.current.clear()
        chapterCacheBytesRef.current = 0
        chapterPendingRef.current.clear()
        cancelPrefetchTask()
        setPage('reader')
    }

    function removeBook(bookId: string): void {
        setBookshelf(prev => prev.filter(item => item.id !== bookId))
        void deleteBookFromDB(bookId)
        for (const key of chapterCacheRef.current.keys()) {
            if (key.startsWith(`${bookId}::`)) {
                const cached = chapterCacheRef.current.get(key)
                if (cached !== undefined) {
                    chapterCacheBytesRef.current -= estimateSizeBytes(cached)
                }
                chapterCacheRef.current.delete(key)
            }
        }
        for (const key of chapterPreviewRef.current.keys()) {
            if (key.startsWith(`${bookId}::`)) {
                chapterPreviewRef.current.delete(key)
            }
        }
        if (chapterCacheBytesRef.current < 0) {
            chapterCacheBytesRef.current = 0
        }
        if (activeBookId === bookId) {
            setActiveBookId('')
            setCurrentChapterContent('')
            setPage('shelf')
        }
    }

    function handleChapterScroll(): void {
        if (scrollSaveTimerRef.current !== null) {
            window.clearTimeout(scrollSaveTimerRef.current)
        }
        scrollSaveTimerRef.current = window.setTimeout(() => {
            saveCurrentProgress(chapterBodyRef.current?.scrollTop ?? 0)
            scrollSaveTimerRef.current = null
        }, 120)
    }

    return (
        <>
            {page === 'reader' && activeBook ? (
                <ReaderPage
                    book={activeBook}
                    currentChapter={currentChapter}
                    currentChapterIndex={currentChapterIndex}
                    canPrev={canPrev}
                    canNext={canNext}
                    settings={readerSettings}
                    chapterLoading={chapterLoading}
                    readingMode={readingMode}
                    chapterRef={chapterBodyRef}
                    onBack={() => setPage('shelf')}
                    onLoadChapterByIndex={handleLoadChapterByIndex}
                    onFontSizeChange={fontSize => setReaderSettings(prev => ({ ...prev, fontSize }))}
                    onLineHeightChange={lineHeight => setReaderSettings(prev => ({ ...prev, lineHeight }))}
                    onThemeChange={theme => setReaderSettings(prev => ({ ...prev, theme }))}
                    onReadingModeChange={setReadingMode}
                    onSelectChapter={setCurrentChapterIndex}
                    onPrevChapter={() => setCurrentChapterIndex(value => Math.max(0, value - 1))}
                    onNextChapter={() =>
                        setCurrentChapterIndex(value => (activeBook ? Math.min(activeBook.chapters.length - 1, value + 1) : value))
                    }
                    onScroll={handleChapterScroll}
                />
            ) : (
                <BookshelfPage
                    books={bookshelf}
                    progressMap={progressMap}
                    loading={loading || !booksReady}
                    error={error}
                    onImportBook={handleImportBook}
                    onOpenBook={openBook}
                    onRemoveBook={removeBook}
                />
            )}

            {importProgress.visible ? (
                <section className="import-linear">
                    <div className="import-linear-head">
                        <span>{importProgress.text || '正在导入书籍...'}</span>
                        <span>{importProgress.percent}%</span>
                    </div>
                    <div className="import-progress-track">
                        <div className="import-progress-fill" style={{ width: `${importProgress.percent}%` }} />
                    </div>
                </section>
            ) : null}
        </>
    )
}
