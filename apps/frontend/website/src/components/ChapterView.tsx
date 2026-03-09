import type { Chapter, ReaderSettings } from '@baize/types'
import type { RefObject } from 'react'

interface ChapterViewProps {
    chapter: Chapter | undefined
    canPrev: boolean
    canNext: boolean
    settings: ReaderSettings
    chapterRef: RefObject<HTMLDivElement>
    onPrev: () => void
    onNext: () => void
    onScroll: () => void
}

export function ChapterView({ chapter, canPrev, canNext, settings, chapterRef, onPrev, onNext, onScroll }: ChapterViewProps) {
    if (!chapter) {
        return (
            <article className="content-panel">
                <p className="status">当前没有可阅读章节。</p>
            </article>
        )
    }

    return (
        <article className="content-panel">
            <header className="chapter-header">
                <h2>{chapter.title}</h2>
                <p>{chapter.wordCount} 字</p>
            </header>
            <div
                ref={chapterRef}
                className="chapter-body"
                style={{ fontSize: `${settings.fontSize}px`, lineHeight: String(settings.lineHeight) }}
                onScroll={onScroll}
            >
                {chapter.content}
            </div>
            <footer className="chapter-actions">
                <button type="button" onClick={onPrev} disabled={!canPrev}>
                    上一章
                </button>
                <button type="button" onClick={onNext} disabled={!canNext}>
                    下一章
                </button>
            </footer>
        </article>
    )
}
