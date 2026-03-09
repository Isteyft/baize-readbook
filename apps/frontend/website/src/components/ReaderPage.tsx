import type { Book, Chapter, ReaderSettings, ReaderTheme } from '@baize/types'
import { AlignJustify, ChevronLeft, List, Settings, Type } from 'lucide-react'
import type { MouseEvent as ReactMouseEvent, RefObject, TouchEvent as ReactTouchEvent, WheelEvent as ReactWheelEvent } from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'

type ReadingMode = 'vertical' | 'horizontal'

interface LoadedChapterSlice {
    index: number
    id: string
    title: string
    content: string
}

interface ReaderPageProps {
    book: Book
    currentChapter: Chapter | undefined
    currentChapterIndex: number
    canPrev: boolean
    canNext: boolean
    settings: ReaderSettings
    chapterLoading: boolean
    readingMode: ReadingMode
    chapterRef: RefObject<HTMLDivElement>
    onBack: () => void
    onLoadChapterByIndex: (index: number) => Promise<LoadedChapterSlice | null>
    onFontSizeChange: (value: number) => void
    onLineHeightChange: (value: number) => void
    onThemeChange: (theme: ReaderTheme) => void
    onReadingModeChange: (mode: ReadingMode) => void
    onSelectChapter: (index: number) => void
    onPrevChapter: () => void
    onNextChapter: () => void
    onScroll: () => void
}

const PARAGRAPH_SEGMENT_MAX = 1200
const VERTICAL_WINDOW_SIZE = 2

function splitParagraphs(content: string): string[] {
    const normalized = content.replace(/\r\n?/g, '\n').trim()
    if (!normalized) {
        return ['当前章节为空。']
    }

    const lines = normalized
        .split(/\n+/)
        .map(line => line.trim())
        .filter(Boolean)

    const result: string[] = []
    for (const line of lines) {
        if (line.length <= PARAGRAPH_SEGMENT_MAX) {
            result.push(line)
            continue
        }
        for (let start = 0; start < line.length; start += PARAGRAPH_SEGMENT_MAX) {
            result.push(line.slice(start, start + PARAGRAPH_SEGMENT_MAX))
        }
    }

    return result.length > 0 ? result : ['当前章节为空。']
}

function takeLineByMeasure(
    text: string,
    start: number,
    maxWidth: number,
    context: CanvasRenderingContext2D | null,
    fallbackChars: number
): number {
    if (start >= text.length) {
        return start
    }
    if (!context) {
        return Math.min(text.length, start + fallbackChars)
    }

    let low = start + 1
    let high = text.length
    let best = low
    while (low <= high) {
        const mid = Math.floor((low + high) / 2)
        const width = context.measureText(text.slice(start, mid)).width
        if (width <= maxWidth) {
            best = mid
            low = mid + 1
        } else {
            high = mid - 1
        }
    }
    return best
}

function paginateByLineCapacity(
    paragraphs: string[],
    maxWidth: number,
    linesPerPage: number,
    fontSize: number,
    firstPageReservedLines: number
): string[] {
    if (paragraphs.length === 0) {
        return ['当前章节为空。']
    }

    let context: CanvasRenderingContext2D | null = null
    if (typeof document !== 'undefined') {
        const canvas = document.createElement('canvas')
        context = canvas.getContext('2d')
        if (context) {
            context.font = `${fontSize}px "Noto Sans SC", "Microsoft YaHei", sans-serif`
        }
    }

    const fallbackChars = Math.max(6, Math.floor(maxWidth / Math.max(fontSize * 1.02, 1)))
    const pages: string[] = []
    let pageLines: string[] = []
    let pageLineLimit = Math.max(1, linesPerPage - firstPageReservedLines)

    const pushPage = (): void => {
        const trimmed = [...pageLines]
        while (trimmed.length > 0 && trimmed[trimmed.length - 1] === '') {
            trimmed.pop()
        }
        pages.push(trimmed.join('\n'))
        pageLines = []
        pageLineLimit = Math.max(1, linesPerPage)
    }

    const pushLine = (line: string): void => {
        if (pageLines.length >= pageLineLimit) {
            pushPage()
        }
        pageLines.push(line)
    }

    for (const paragraph of paragraphs) {
        let cursor = 0
        while (cursor < paragraph.length) {
            const next = takeLineByMeasure(paragraph, cursor, maxWidth, context, fallbackChars)
            pushLine(paragraph.slice(cursor, next))
            cursor = next
        }
        pushLine('')
    }

    if (pageLines.length > 0) {
        pushPage()
    }
    return pages.length > 0 ? pages : ['当前章节为空。']
}

export function ReaderPage({
    book,
    currentChapter,
    currentChapterIndex,
    canPrev,
    canNext,
    settings,
    chapterLoading,
    readingMode,
    chapterRef,
    onBack,
    onLoadChapterByIndex,
    onFontSizeChange,
    onLineHeightChange,
    onThemeChange,
    onReadingModeChange,
    onSelectChapter,
    onPrevChapter,
    onNextChapter,
    onScroll,
}: ReaderPageProps) {
    const [menuVisible, setMenuVisible] = useState(false)
    const [tocVisible, setTocVisible] = useState(false)
    const [popupType, setPopupType] = useState<'font' | 'line' | 'settings' | null>(null)
    const [hint, setHint] = useState('')
    const [dragging, setDragging] = useState(false)
    const [horizontalPageIndex, setHorizontalPageIndex] = useState(0)
    const [viewport, setViewport] = useState(() => ({ width: window.innerWidth, height: window.innerHeight }))
    const [pagePanelSize, setPagePanelSize] = useState(() => ({ width: window.innerWidth, height: window.innerHeight }))
    const [menuChapterTitle, setMenuChapterTitle] = useState(currentChapter?.title ?? book.title)
    const [verticalChapters, setVerticalChapters] = useState<LoadedChapterSlice[]>([])
    const [verticalReady, setVerticalReady] = useState(false)

    const suppressClickRef = useRef(false)
    const touchStartXRef = useRef(0)
    const touchStartYRef = useRef(0)
    const dragDeltaYRef = useRef(0)
    const verticalChaptersRef = useRef<LoadedChapterSlice[]>([])
    const verticalLoadingTopRef = useRef(false)
    const verticalLoadingBottomRef = useRef(false)
    const verticalInitTokenRef = useRef(0)
    const lastVerticalScrollTopRef = useRef(0)
    const jumpToLastPageRef = useRef(false)

    const currentTitle = currentChapter?.title ?? book.title
    const progressPercent = useMemo(
        () => ((currentChapterIndex + 1) / Math.max(book.chapters.length, 1)) * 100,
        [book.chapters.length, currentChapterIndex]
    )
    const progressThumbLeft = useMemo(() => `${Math.max(0, Math.min(100, progressPercent))}%`, [progressPercent])

    const currentContentText = currentChapter?.content ?? '当前章节为空。'
    const isLoadingOnly = chapterLoading && !currentContentText

    const horizontalParagraphs = useMemo(() => {
        if (!currentContentText || isLoadingOnly) {
            return ['正在加载章节内容...']
        }
        return splitParagraphs(currentContentText)
    }, [currentContentText, isLoadingOnly])

    const horizontalPages = useMemo(() => {
        if (readingMode !== 'horizontal') {
            return [] as string[]
        }
        const width = Math.max(pagePanelSize.width - 36, 280)
        const height = Math.max(pagePanelSize.height - 92, 220)
        const linePixel = Math.max(settings.fontSize * settings.lineHeight, 1)
        const linesPerPage = Math.max(8, Math.floor(height / linePixel))
        return paginateByLineCapacity(horizontalParagraphs, width, linesPerPage, settings.fontSize, 3)
    }, [horizontalParagraphs, pagePanelSize.height, pagePanelSize.width, readingMode, settings.fontSize, settings.lineHeight])

    const currentHorizontalParagraphs = useMemo(() => {
        const text = horizontalPages[horizontalPageIndex] ?? '当前章节为空。'
        return text
            .split(/\n+/)
            .map(line => line.trim())
            .filter(Boolean)
    }, [horizontalPageIndex, horizontalPages])

    const verticalRendered = useMemo(
        () =>
            verticalChapters.map(item => ({
                ...item,
                paragraphs: splitParagraphs(item.content),
            })),
        [verticalChapters]
    )

    useEffect(() => {
        verticalChaptersRef.current = verticalChapters
    }, [verticalChapters])

    useEffect(() => {
        if (!menuVisible) {
            setPopupType(null)
        }
    }, [menuVisible])

    useEffect(() => {
        if (!hint) {
            return
        }
        const timer = window.setTimeout(() => setHint(''), 1500)
        return () => window.clearTimeout(timer)
    }, [hint])

    useEffect(() => {
        const onResize = () => setViewport({ width: window.innerWidth, height: window.innerHeight })
        window.addEventListener('resize', onResize)
        return () => window.removeEventListener('resize', onResize)
    }, [])

    useEffect(() => {
        const panel = chapterRef.current
        if (!panel) {
            return
        }
        const applySize = () => {
            setPagePanelSize({
                width: panel.clientWidth,
                height: panel.clientHeight,
            })
        }
        applySize()
        if (typeof ResizeObserver === 'undefined') {
            return
        }
        const observer = new ResizeObserver(() => applySize())
        observer.observe(panel)
        return () => observer.disconnect()
    }, [chapterRef, readingMode, viewport.height, viewport.width])

    useEffect(() => {
        setMenuChapterTitle(currentTitle)
    }, [currentTitle])

    useEffect(() => {
        setHorizontalPageIndex(0)
    }, [currentChapter?.id, readingMode])

    useEffect(() => {
        if (readingMode !== 'horizontal' || horizontalPages.length === 0) {
            return
        }
        if (jumpToLastPageRef.current) {
            setHorizontalPageIndex(Math.max(horizontalPages.length - 1, 0))
            jumpToLastPageRef.current = false
            return
        }
        setHorizontalPageIndex(prev => Math.min(prev, Math.max(horizontalPages.length - 1, 0)))
    }, [horizontalPages.length, readingMode])

    useEffect(() => {
        if (readingMode !== 'vertical') {
            lastVerticalScrollTopRef.current = 0
        }
    }, [readingMode])

    useEffect(() => {
        if (readingMode !== 'vertical') {
            return
        }
        let cancelled = false
        const token = ++verticalInitTokenRef.current

        const initialize = async () => {
            setVerticalReady(false)
            const targetIndexes = [currentChapterIndex - 1, currentChapterIndex].filter(index => index >= 0 && index < book.chapters.length)
            const loaded = await Promise.all(targetIndexes.map(index => onLoadChapterByIndex(index)))
            if (cancelled || token !== verticalInitTokenRef.current) {
                return
            }
            const nextWindow = loaded.filter((item): item is LoadedChapterSlice => Boolean(item))
            setVerticalChapters(nextWindow)
            setVerticalReady(true)
            lastVerticalScrollTopRef.current = 0

            window.setTimeout(() => {
                const panel = chapterRef.current
                if (!panel) {
                    return
                }
                const currentEl = panel.querySelector(`[data-stream-index="${currentChapterIndex}"]`) as HTMLDivElement | null
                if (currentEl) {
                    panel.scrollTop = Math.max(currentEl.offsetTop - 6, 0)
                }
            }, 0)
        }

        void initialize()
        return () => {
            cancelled = true
        }
    }, [book.chapters.length, chapterRef, currentChapterIndex, onLoadChapterByIndex, readingMode])

    function openToc(): void {
        setMenuVisible(false)
        setPopupType(null)
        setTocVisible(true)
    }

    function selectChapter(index: number): void {
        setTocVisible(false)
        onSelectChapter(index)
    }

    function goPrevUnit(): void {
        if (readingMode === 'horizontal') {
            if (horizontalPageIndex > 0) {
                setHorizontalPageIndex(value => value - 1)
                return
            }
            if (canPrev) {
                jumpToLastPageRef.current = true
                onPrevChapter()
            }
            return
        }
        if (canPrev) {
            onPrevChapter()
        }
    }

    function goNextUnit(): void {
        if (readingMode === 'horizontal') {
            if (horizontalPageIndex < horizontalPages.length - 1) {
                setHorizontalPageIndex(value => value + 1)
                return
            }
            if (canNext) {
                onNextChapter()
            }
            return
        }
        if (canNext) {
            onNextChapter()
        }
    }

    async function appendNextChapterAndTrimPrev(): Promise<void> {
        if (verticalLoadingBottomRef.current) {
            return
        }
        const windowItems = verticalChaptersRef.current
        const last = windowItems[windowItems.length - 1]
        if (!last || last.index >= book.chapters.length - 1) {
            return
        }

        verticalLoadingBottomRef.current = true
        const panel = chapterRef.current
        const firstIndex = windowItems[0]?.index
        const firstBlock =
            panel && firstIndex !== undefined ? (panel.querySelector(`[data-stream-index="${firstIndex}"]`) as HTMLDivElement | null) : null
        const firstHeight = firstBlock?.offsetHeight ?? 0

        const next = await onLoadChapterByIndex(last.index + 1)
        if (!next) {
            verticalLoadingBottomRef.current = false
            return
        }

        const nextWindow = [...windowItems, next]
        if (nextWindow.length > VERTICAL_WINDOW_SIZE) {
            nextWindow.shift()
        }

        setVerticalChapters(nextWindow)
        if (panel && firstHeight > 0) {
            panel.scrollTop = Math.max(0, panel.scrollTop - firstHeight)
        }
        verticalLoadingBottomRef.current = false
    }

    async function prependPrevChapterAndTrimNext(): Promise<void> {
        if (verticalLoadingTopRef.current) {
            return
        }
        const windowItems = verticalChaptersRef.current
        const first = windowItems[0]
        if (!first || first.index <= 0) {
            return
        }

        verticalLoadingTopRef.current = true
        const prev = await onLoadChapterByIndex(first.index - 1)
        if (!prev) {
            verticalLoadingTopRef.current = false
            return
        }

        const nextWindow = [prev, ...windowItems]
        if (nextWindow.length > VERTICAL_WINDOW_SIZE) {
            nextWindow.pop()
        }
        setVerticalChapters(nextWindow)

        window.setTimeout(() => {
            const container = chapterRef.current
            if (!container) {
                verticalLoadingTopRef.current = false
                return
            }
            const added = container.querySelector(`[data-stream-index="${prev.index}"]`) as HTMLDivElement | null
            const addedHeight = added?.offsetHeight ?? 0
            container.scrollTop += addedHeight
            verticalLoadingTopRef.current = false
        }, 0)
    }

    function updateVerticalMenuTitle(panel: HTMLDivElement): void {
        const items = verticalChaptersRef.current
        if (items.length === 0) {
            setMenuChapterTitle(currentTitle)
            return
        }

        let title = items[items.length - 1].title
        for (const item of items) {
            const block = panel.querySelector(`[data-stream-index="${item.index}"]`) as HTMLDivElement | null
            if (!block) {
                continue
            }
            if (panel.scrollTop < block.offsetTop + block.offsetHeight - 8) {
                title = item.title
                break
            }
        }
        setMenuChapterTitle(prev => (prev === title ? prev : title))
    }

    function handleContentMouseDown(event: ReactMouseEvent<HTMLDivElement>): void {
        if (readingMode !== 'vertical' || event.button !== 0) {
            return
        }

        const panel = chapterRef.current
        if (!panel) {
            return
        }

        event.preventDefault()
        const startY = event.clientY
        const startScrollTop = panel.scrollTop
        let moved = false
        dragDeltaYRef.current = 0
        setDragging(true)

        const onMove = (moveEvent: MouseEvent) => {
            const deltaY = moveEvent.clientY - startY
            dragDeltaYRef.current = deltaY
            if (Math.abs(deltaY) > 3) {
                moved = true
            }
            panel.scrollTop = startScrollTop - deltaY
        }

        const onUp = () => {
            setDragging(false)
            if (moved) {
                suppressClickRef.current = true
                window.setTimeout(() => {
                    suppressClickRef.current = false
                }, 0)
            }
            window.removeEventListener('mousemove', onMove)
            window.removeEventListener('mouseup', onUp)
        }

        window.addEventListener('mousemove', onMove)
        window.addEventListener('mouseup', onUp)
    }

    function handleContentClick(event: ReactMouseEvent<HTMLDivElement>): void {
        if (suppressClickRef.current) {
            return
        }

        if (readingMode === 'horizontal' && !menuVisible) {
            const panel = chapterRef.current
            if (panel) {
                const rect = panel.getBoundingClientRect()
                const x = event.clientX - rect.left
                const leftZone = rect.width * 0.3
                const rightZone = rect.width * 0.7
                if (x < leftZone) {
                    goPrevUnit()
                    return
                }
                if (x > rightZone) {
                    goNextUnit()
                    return
                }
            }
        }

        setMenuVisible(value => !value)
    }

    function handleTouchStart(event: ReactTouchEvent<HTMLDivElement>): void {
        const touch = event.touches[0]
        touchStartXRef.current = touch.clientX
        touchStartYRef.current = touch.clientY
    }

    function handleTouchEnd(event: ReactTouchEvent<HTMLDivElement>): void {
        if (readingMode !== 'horizontal') {
            return
        }
        const touch = event.changedTouches[0]
        const deltaX = touch.clientX - touchStartXRef.current
        const deltaY = touch.clientY - touchStartYRef.current
        if (Math.abs(deltaX) < 36 || Math.abs(deltaX) <= Math.abs(deltaY)) {
            return
        }
        if (deltaX < 0) {
            goNextUnit()
        } else {
            goPrevUnit()
        }
    }

    function updateChapterByProgress(clientX: number, track: HTMLDivElement): void {
        const rect = track.getBoundingClientRect()
        const ratio = (clientX - rect.left) / Math.max(rect.width, 1)
        const clamped = Math.max(0, Math.min(1, ratio))
        const targetIndex = Math.round(clamped * Math.max(book.chapters.length - 1, 0))
        onSelectChapter(targetIndex)
    }

    function handleProgressMouseDown(event: ReactMouseEvent<HTMLDivElement>): void {
        const track = event.currentTarget
        updateChapterByProgress(event.clientX, track)

        const onMove = (moveEvent: MouseEvent) => updateChapterByProgress(moveEvent.clientX, track)
        const onUp = () => {
            window.removeEventListener('mousemove', onMove)
            window.removeEventListener('mouseup', onUp)
        }

        window.addEventListener('mousemove', onMove)
        window.addEventListener('mouseup', onUp)
    }

    function handleContentScroll(): void {
        onScroll()
        const panel = chapterRef.current
        if (!panel) {
            return
        }

        if (readingMode === 'vertical') {
            updateVerticalMenuTitle(panel)
            const currentTop = panel.scrollTop
            const direction = currentTop - lastVerticalScrollTopRef.current
            lastVerticalScrollTopRef.current = currentTop
            const remain = panel.scrollHeight - panel.scrollTop - panel.clientHeight
            if (panel.scrollTop <= 8 && direction < -1) {
                void prependPrevChapterAndTrimNext()
            }
            if (remain <= 120 && direction > 1) {
                void appendNextChapterAndTrimPrev()
            }
            return
        }

        setMenuChapterTitle(currentTitle)
    }

    function handleContentWheel(event: ReactWheelEvent<HTMLDivElement>): void {
        if (chapterLoading) {
            return
        }
        if (readingMode === 'horizontal') {
            if (Math.abs(event.deltaY) < 16 || Math.abs(event.deltaY) < Math.abs(event.deltaX)) {
                return
            }
            if (event.deltaY > 0) {
                goNextUnit()
            } else {
                goPrevUnit()
            }
        }
    }

    return (
        <main className={`app-shell reading-shell theme-${settings.theme}`}>
            <section className="reader-immersive">
                <div
                    ref={chapterRef}
                    className={`reader-content-only ${dragging ? 'dragging' : ''} ${readingMode === 'horizontal' ? 'horizontal-mode' : ''}`}
                    style={{ fontSize: `${settings.fontSize}px`, lineHeight: String(settings.lineHeight) }}
                    onMouseDown={handleContentMouseDown}
                    onClick={handleContentClick}
                    onScroll={handleContentScroll}
                    onWheel={handleContentWheel}
                    onTouchStart={handleTouchStart}
                    onTouchEnd={handleTouchEnd}
                >
                    {readingMode === 'horizontal' ? (
                        <>
                            <div className="chapter-page">
                                {horizontalPageIndex === 0 ? <h2 className="chapter-page-title">{currentTitle}</h2> : null}
                                {currentHorizontalParagraphs.map((paragraph, index) => (
                                    <p key={`page-${horizontalPageIndex}-${index}`}>{paragraph}</p>
                                ))}
                            </div>
                            <div className="chapter-page-indicator-fixed">
                                第 {horizontalPageIndex + 1} / {Math.max(horizontalPages.length, 1)} 页
                            </div>
                        </>
                    ) : (
                        <div className="chapter-stream">
                            {!verticalReady ? <p className="chapter-rendering-hint">正在加载章节内容...</p> : null}
                            {verticalRendered.map(item => (
                                <article key={item.id} data-stream-index={item.index} className="chapter-stream-block">
                                    <div className="chapter-inline-header">
                                        <h2>{item.title}</h2>
                                    </div>
                                    <div className="chapter-paragraphs">
                                        {item.paragraphs.map((paragraph, index) => (
                                            <p key={`${item.id}-${index}`}>{paragraph}</p>
                                        ))}
                                    </div>
                                </article>
                            ))}
                        </div>
                    )}
                </div>

                <div className={`reader-top-menu ${menuVisible ? 'visible' : ''}`}>
                    <button type="button" className="icon-btn" onClick={onBack} aria-label="退出阅读" title="退出阅读">
                        <ChevronLeft size={22} />
                    </button>
                    <div className="menu-title">{menuChapterTitle}</div>
                    <div className="menu-spacer" />
                </div>

                <div className={`reader-bottom-menu ${menuVisible ? 'visible' : ''}`}>
                    <div className="reader-progress-row">
                        <button
                            type="button"
                            className="chapter-nav-btn"
                            onClick={goPrevUnit}
                            disabled={!canPrev && horizontalPageIndex === 0}
                        >
                            {'上一章'}
                        </button>
                        <div className="reader-progress-track" aria-label="阅读进度" onMouseDown={handleProgressMouseDown}>
                            <div className="reader-progress-fill" style={{ width: `${progressPercent}%` }} />
                            <div className="reader-progress-thumb" style={{ left: progressThumbLeft }} />
                        </div>
                        <button
                            type="button"
                            className="chapter-nav-btn"
                            onClick={goNextUnit}
                            disabled={!canNext && (readingMode !== 'horizontal' || horizontalPageIndex >= horizontalPages.length - 1)}
                        >
                            {'下一章'}
                        </button>
                    </div>

                    <button type="button" className="icon-menu-btn" onClick={openToc} aria-label="目录" title="目录">
                        <List size={20} />
                        <span>{'目录'}</span>
                    </button>
                    <button
                        type="button"
                        className="icon-menu-btn"
                        onClick={() => setPopupType(value => (value === 'font' ? null : 'font'))}
                        aria-label="字号"
                        title="字号"
                    >
                        <Type size={20} />
                        <span>{'字号'}</span>
                    </button>
                    <button
                        type="button"
                        className="icon-menu-btn"
                        onClick={() => setPopupType(value => (value === 'line' ? null : 'line'))}
                        aria-label="行高"
                        title="行高"
                    >
                        <AlignJustify size={20} />
                        <span>{'行高'}</span>
                    </button>
                    <button
                        type="button"
                        className="icon-menu-btn"
                        onClick={() => setPopupType(value => (value === 'settings' ? null : 'settings'))}
                        aria-label="设置"
                        title="设置"
                    >
                        <Settings size={20} />
                        <span>{'设置'}</span>
                    </button>
                </div>

                {popupType === 'font' ? (
                    <div className="reader-popup">
                        <label>
                            {'字号：'}
                            {settings.fontSize}px
                            <input
                                type="range"
                                min={14}
                                max={30}
                                value={settings.fontSize}
                                onChange={event => onFontSizeChange(Number(event.target.value))}
                            />
                        </label>
                    </div>
                ) : null}

                {popupType === 'line' ? (
                    <div className="reader-popup">
                        <label>
                            {'行高：'}
                            {settings.lineHeight.toFixed(1)}
                            <input
                                type="range"
                                min={1.4}
                                max={2.4}
                                step={0.1}
                                value={settings.lineHeight}
                                onChange={event => onLineHeightChange(Number(event.target.value))}
                            />
                        </label>
                    </div>
                ) : null}

                {popupType === 'settings' ? (
                    <div className="reader-popup settings-popup">
                        <div className="settings-group">
                            <h3>页面背景</h3>
                            <div className="settings-options">
                                <button
                                    type="button"
                                    className={settings.theme === 'paper' ? 'active' : ''}
                                    onClick={() => onThemeChange('paper')}
                                >
                                    米黄
                                </button>
                                <button
                                    type="button"
                                    className={settings.theme === 'light' ? 'active' : ''}
                                    onClick={() => onThemeChange('light')}
                                >
                                    浅色
                                </button>
                                <button
                                    type="button"
                                    className={settings.theme === 'dark' ? 'active' : ''}
                                    onClick={() => onThemeChange('dark')}
                                >
                                    深色
                                </button>
                            </div>
                        </div>
                        <div className="settings-group">
                            <h3>阅读方式</h3>
                            <div className="settings-options">
                                <button
                                    type="button"
                                    className={readingMode === 'vertical' ? 'active' : ''}
                                    onClick={() => onReadingModeChange('vertical')}
                                >
                                    上下连续
                                </button>
                                <button
                                    type="button"
                                    className={readingMode === 'horizontal' ? 'active' : ''}
                                    onClick={() => onReadingModeChange('horizontal')}
                                >
                                    左右翻页
                                </button>
                            </div>
                        </div>
                        {readingMode === 'horizontal' ? (
                            <p className="settings-tip">左侧 30% 上一页，右侧 30% 下一页，中间点击打开菜单。</p>
                        ) : (
                            <p className="settings-tip">滚动时会连续拼接下一章并移除最旧章节。</p>
                        )}
                    </div>
                ) : null}

                {hint ? <div className="reader-hint">{hint}</div> : null}

                <aside className={`toc-drawer ${tocVisible ? 'open' : ''}`}>
                    <div className="toc-drawer-head">
                        <h2>{'目录'}</h2>
                    </div>
                    <ul className="toc-drawer-list">
                        {book.chapters.map((chapter, index) => (
                            <li key={chapter.id}>
                                <button
                                    type="button"
                                    className={index === currentChapterIndex ? 'active' : ''}
                                    onClick={() => selectChapter(index)}
                                >
                                    {chapter.title}
                                </button>
                            </li>
                        ))}
                    </ul>
                </aside>

                {tocVisible ? <button type="button" className="drawer-mask" onClick={() => setTocVisible(false)} /> : null}
            </section>
        </main>
    )
}
