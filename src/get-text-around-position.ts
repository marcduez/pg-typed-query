import fs from "node:fs"

export const getTextAroundPosition = async (
  filename: string,
  position: number,
  numLinesAbove = 5,
) => {
  const fileContent = await fs.promises.readFile(filename, "utf8")

  let positionAtPartEnd = 0
  let lineNumber = 1 // 1-based indexing
  const parts = fileContent.split(/(\r?\n)/)
  for (let i = 0; i < parts.length; i++) {
    const positionAtPartStart = positionAtPartEnd
    positionAtPartEnd += parts[i]!.length

    if (position >= positionAtPartStart && position < positionAtPartEnd) {
      // Position is within this part.

      // Get lines above the position.
      const linesAround: string[] = []
      let lineCount = 0
      for (let j = i; j >= 0; --j) {
        if (!parts[j]?.includes("\n") || parts[j - 1]?.includes("\n")) {
          ++lineCount
        }
        linesAround.unshift(parts[j]!)
        if (lineCount >= numLinesAbove) {
          break
        }
      }
      linesAround.push(`\n${"-".repeat(position - positionAtPartStart)}^`)

      return {
        line: lineNumber,
        column: position - positionAtPartStart + 1, // 1-based indexing,
        surroundingText: linesAround.join(""),
      }
    }

    // Only increment line numbers for actual newlines, not the text segments
    if (parts[i]!.includes("\n")) {
      lineNumber++
    }
  }

  return null // Position is out of bounds
}
