import type { Book, Chapter } from '@baize/types'

const DB_NAME = 'baize-reader-db'
const DB_VERSION = 2
const META_STORE = 'books_meta'
const CHAPTER_STORE = 'chapter_content'
const LEGACY_BOOK_STORE = 'books'

interface StoredBookMeta {
    id: string
    title: string
    format: Book['format']
    author?: string
    meta?: Record<string, string>
    chapters: Array<{
        id: string
        index: number
        title: string
        wordCount: number
    }>
}

interface StoredChapterContent {
    id: string
    bookId: string
    chapterId: string
    content: string
}

function toLightweightBook(meta: StoredBookMeta): Book {
    const chapters: Chapter[] = meta.chapters.map(item => ({
        id: item.id,
        index: item.index,
        title: item.title,
        wordCount: item.wordCount,
        content: '',
    }))

    return {
        id: meta.id,
        title: meta.title,
        format: meta.format,
        author: meta.author,
        meta: meta.meta,
        chapters,
    }
}

function toStoredMeta(book: Book): StoredBookMeta {
    return {
        id: book.id,
        title: book.title,
        format: book.format,
        author: book.author,
        meta: book.meta,
        chapters: book.chapters.map(chapter => ({
            id: chapter.id,
            index: chapter.index,
            title: chapter.title,
            wordCount: chapter.wordCount,
        })),
    }
}

function openBooksDB(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        if (typeof window === 'undefined' || !window.indexedDB) {
            reject(new Error('IndexedDB is not available'))
            return
        }

        const request = window.indexedDB.open(DB_NAME, DB_VERSION)

        request.onupgradeneeded = () => {
            const db = request.result
            if (!db.objectStoreNames.contains(META_STORE)) {
                db.createObjectStore(META_STORE, { keyPath: 'id' })
            }
            if (!db.objectStoreNames.contains(CHAPTER_STORE)) {
                const chapterStore = db.createObjectStore(CHAPTER_STORE, { keyPath: 'id' })
                chapterStore.createIndex('bookId', 'bookId', { unique: false })
            }
        }

        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB'))
    })
}

export async function loadAllBooks(): Promise<Book[]> {
    try {
        const db = await openBooksDB()
        return await new Promise((resolve, reject) => {
            const useMetaStore = db.objectStoreNames.contains(META_STORE)
            const storeName = useMetaStore ? META_STORE : LEGACY_BOOK_STORE
            if (!db.objectStoreNames.contains(storeName)) {
                resolve([])
                db.close()
                return
            }

            const tx = db.transaction(storeName, 'readonly')
            const store = tx.objectStore(storeName)
            const request = store.getAll()

            request.onsuccess = () => {
                const result = request.result ?? []
                if (storeName === META_STORE) {
                    resolve((result as StoredBookMeta[]).map(toLightweightBook))
                } else {
                    const books = (result as Book[]).map(book => ({
                        ...book,
                        chapters: book.chapters.map(chapter => ({ ...chapter, content: '' })),
                    }))
                    resolve(books)
                }
            }
            request.onerror = () => reject(request.error ?? new Error('Failed to load books'))
            tx.oncomplete = () => db.close()
        })
    } catch {
        return []
    }
}

export async function saveBookToDB(book: Book): Promise<void> {
    const db = await openBooksDB()

    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction([META_STORE, CHAPTER_STORE], 'readwrite')
        const metaStore = tx.objectStore(META_STORE)
        const chapterStore = tx.objectStore(CHAPTER_STORE)

        metaStore.put(toStoredMeta(book))

        for (const chapter of book.chapters) {
            chapterStore.put({
                id: `${book.id}::${chapter.id}`,
                bookId: book.id,
                chapterId: chapter.id,
                content: chapter.content,
            } satisfies StoredChapterContent)
        }

        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error ?? new Error('Failed to save book'))
        tx.onabort = () => reject(tx.error ?? new Error('Failed to save book'))
    })

    db.close()
}

export async function loadChapterContent(bookId: string, chapterId: string): Promise<string> {
    try {
        const db = await openBooksDB()
        const content = await new Promise<string>((resolve, reject) => {
            if (!db.objectStoreNames.contains(CHAPTER_STORE)) {
                resolve('')
                return
            }
            const tx = db.transaction(CHAPTER_STORE, 'readonly')
            const store = tx.objectStore(CHAPTER_STORE)
            const request = store.get(`${bookId}::${chapterId}`)

            request.onsuccess = () => resolve((request.result as StoredChapterContent | undefined)?.content ?? '')
            request.onerror = () => reject(request.error ?? new Error('Failed to load chapter content'))
            tx.oncomplete = () => db.close()
        })
        return content
    } catch {
        return ''
    }
}

export async function deleteBookFromDB(bookId: string): Promise<void> {
    const db = await openBooksDB()

    await new Promise<void>((resolve, reject) => {
        const stores: string[] = []
        if (db.objectStoreNames.contains(META_STORE)) {
            stores.push(META_STORE)
        }
        if (db.objectStoreNames.contains(CHAPTER_STORE)) {
            stores.push(CHAPTER_STORE)
        }
        if (stores.length === 0) {
            resolve()
            return
        }

        const tx = db.transaction(stores, 'readwrite')

        if (db.objectStoreNames.contains(META_STORE)) {
            tx.objectStore(META_STORE).delete(bookId)
        }

        if (db.objectStoreNames.contains(CHAPTER_STORE)) {
            const chapterStore = tx.objectStore(CHAPTER_STORE)
            const index = chapterStore.index('bookId')
            const request = index.openCursor(IDBKeyRange.only(bookId))
            request.onsuccess = () => {
                const cursor = request.result
                if (cursor) {
                    chapterStore.delete(cursor.primaryKey)
                    cursor.continue()
                }
            }
            request.onerror = () => reject(request.error ?? new Error('Failed to delete chapter content'))
        }

        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error ?? new Error('Failed to delete book'))
        tx.onabort = () => reject(tx.error ?? new Error('Failed to delete book'))
    })

    db.close()
}
