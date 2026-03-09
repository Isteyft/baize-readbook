import type { Book, ReaderProgress } from '@baize/types'
import type { ChangeEvent } from 'react'

interface BookshelfPageProps {
    books: Book[]
    progressMap: Record<string, ReaderProgress>
    loading: boolean
    error: string
    onImportBook: (event: ChangeEvent<HTMLInputElement>) => void
    onOpenBook: (bookId: string) => void
    onRemoveBook: (bookId: string) => void
}

export function BookshelfPage({ books, progressMap, loading, error, onImportBook, onOpenBook, onRemoveBook }: BookshelfPageProps) {
    return (
        <main className="app-shell theme-paper">
            <section className="bookshelf-header card">
                <div>
                    <h1>{'\u6211\u7684\u4e66\u67b6'}</h1>
                    <p>
                        {
                            '\u652f\u6301\u5bfc\u5165 TXT / DOC / DOCX / EPUB\uff0c\u5e76\u4ece\u4e66\u67b6\u76f4\u63a5\u8fdb\u5165\u9605\u8bfb\u3002'
                        }
                    </p>
                </div>
                <label className="import-btn">
                    <input type="file" accept=".txt,.doc,.docx,.epub" onChange={onImportBook} disabled={loading} />
                    {loading ? '\u5bfc\u5165\u4e2d...' : '\u6dfb\u52a0\u4e66\u7c4d'}
                </label>
            </section>

            {error ? <p className="status error">{error}</p> : null}

            <section className="bookshelf-grid">
                {books.length === 0 ? (
                    <div className="empty-card card">
                        <h2>{'\u6682\u65e0\u4e66\u7c4d'}</h2>
                        <p>{'\u8bf7\u5148\u5bfc\u5165\u672c\u5730\u6587\u4ef6\u5efa\u7acb\u4f60\u7684\u4e66\u67b6\u3002'}</p>
                    </div>
                ) : (
                    books.map(book => {
                        const progress = progressMap[book.id]
                        return (
                            <article key={book.id} className="book-card card">
                                <h2>{book.title}</h2>
                                <p className="book-meta">
                                    {book.format.toUpperCase()} {'\u00b7'} {book.chapters.length} {'\u7ae0'}
                                </p>
                                <p className="book-meta">
                                    {'\u4e0a\u6b21\u9605\u8bfb\uff1a'}
                                    {progress ? progress.chapterId : '\u672a\u5f00\u59cb'}
                                </p>
                                <div className="book-actions">
                                    <button type="button" onClick={() => onOpenBook(book.id)}>
                                        {'\u5f00\u59cb\u9605\u8bfb'}
                                    </button>
                                    <button type="button" className="danger" onClick={() => onRemoveBook(book.id)}>
                                        {'\u79fb\u51fa\u4e66\u67b6'}
                                    </button>
                                </div>
                            </article>
                        )
                    })
                )}
            </section>
        </main>
    )
}
