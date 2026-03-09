const CANDIDATE_ENCODINGS = ['utf-8', 'gb18030', 'gbk', 'big5', 'utf-16le'] as const

export interface DecodedText {
    encoding: string
    text: string
}

function scoreDecodedText(value: string): number {
    const replacementCount = (value.match(/\uFFFD/g) ?? []).length
    const mojibakeCount = (value.match(/[ÃÂ]/g) ?? []).length
    const nullCount = (value.match(new RegExp(String.fromCharCode(0), 'g')) ?? []).length
    const readableCount = (value.match(/[A-Za-z0-9\u4E00-\u9FFF，。！？；：“”‘’《》、]/g) ?? []).length
    const length = Math.max(value.length, 1)
    const readableRatio = readableCount / length

    return replacementCount * 30 + mojibakeCount * 10 + nullCount * 20 - readableRatio * 50
}

export function decodeTextBuffer(buffer: ArrayBuffer): DecodedText | null {
    let bestResult: DecodedText | null = null
    let bestScore = Number.POSITIVE_INFINITY

    for (const encoding of CANDIDATE_ENCODINGS) {
        let text = ''

        try {
            text = new TextDecoder(encoding).decode(buffer)
        } catch {
            continue
        }

        const currentScore = scoreDecodedText(text)
        if (currentScore < bestScore) {
            bestScore = currentScore
            bestResult = {
                encoding,
                text,
            }
        }
    }

    return bestResult
}
