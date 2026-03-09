import type { ParseResult, SupportedFormat } from '@baize/types'

import type { DocBackendFallback } from './parsers/doc'
import { parseDocFile } from './parsers/doc'
import { parseDocxFile } from './parsers/docx'
import { parseEpubFile } from './parsers/epub'
import { parseTxtFile } from './parsers/txt'

export interface ParserContext {
    file: File
    format: SupportedFormat
    backendFallbacks?: {
        doc?: DocBackendFallback
    }
}

export interface NovelParser {
    readonly format: SupportedFormat
    parse(context: ParserContext): Promise<ParseResult>
}

class TxtNovelParser implements NovelParser {
    readonly format = 'txt' as const

    async parse(context: ParserContext): Promise<ParseResult> {
        return parseTxtFile(context.file)
    }
}

class EpubNovelParser implements NovelParser {
    readonly format = 'epub' as const

    async parse(context: ParserContext): Promise<ParseResult> {
        return parseEpubFile(context.file)
    }
}

class DocxNovelParser implements NovelParser {
    readonly format = 'docx' as const

    async parse(context: ParserContext): Promise<ParseResult> {
        return parseDocxFile(context.file)
    }
}

class DocNovelParser implements NovelParser {
    readonly format = 'doc' as const

    async parse(context: ParserContext): Promise<ParseResult> {
        return parseDocFile(context.file, context.backendFallbacks?.doc)
    }
}

export class ParserRegistry {
    private readonly parserMap = new Map<SupportedFormat, NovelParser>()

    register(parser: NovelParser): void {
        this.parserMap.set(parser.format, parser)
    }

    get(format: SupportedFormat): NovelParser | undefined {
        return this.parserMap.get(format)
    }
}

export function createDefaultRegistry(): ParserRegistry {
    const registry = new ParserRegistry()
    registry.register(new TxtNovelParser())
    registry.register(new EpubNovelParser())
    registry.register(new DocxNovelParser())
    registry.register(new DocNovelParser())
    return registry
}
