import type { Book } from '@baize/types'

interface TocPanelProps {
    book: Book
    currentChapterIndex: number
    onSelectChapter: (index: number) => void
}

export function TocPanel({ book, currentChapterIndex, onSelectChapter }: TocPanelProps) {
    return (
        <aside className="toc-panel">
            <h2>{book.title}</h2>
            <p className="toc-meta">
                {book.format.toUpperCase()} · {book.chapters.length} 章
            </p>
            <ul className="toc-list">
                {book.chapters.map((chapter, index) => (
                    <li key={chapter.id}>
                        <button
                            type="button"
                            className={index === currentChapterIndex ? 'active' : ''}
                            onClick={() => onSelectChapter(index)}
                        >
                            {chapter.title}
                        </button>
                    </li>
                ))}
            </ul>
        </aside>
    )
}
