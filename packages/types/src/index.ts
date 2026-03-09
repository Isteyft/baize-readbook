export const SUPPORTED_FORMATS = ['txt', 'doc', 'docx', 'epub'] as const

export type SupportedFormat = (typeof SUPPORTED_FORMATS)[number]

export interface Chapter {
    id: string
    index: number
    title: string
    content: string
    wordCount: number
}

export interface Book {
    id: string
    title: string
    format: SupportedFormat
    chapters: Chapter[]
    author?: string
    meta?: Record<string, string>
}

export interface ReaderProgress {
    bookId: string
    chapterId: string
    scrollOffset: number
    updatedAt: number
}

export type ReaderTheme = 'light' | 'paper' | 'dark'

export interface ReaderSettings {
    fontSize: number
    lineHeight: number
    theme: ReaderTheme
}

export interface ParseErrorPayload {
    code: 'UNSUPPORTED_FORMAT' | 'FILE_CORRUPTED' | 'ENCODING_FAILED' | 'PARSE_TIMEOUT'
    message: string
    detail?: string
}

export type ParseResult =
    | {
          ok: true
          book: Book
      }
    | {
          ok: false
          error: ParseErrorPayload
      }
