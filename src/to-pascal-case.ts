const wordSeparator =
  /[^a-zA-Z0-9]+|(?<=[a-z])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/

export const toPascalCase = (str: string) =>
  str
    .split(wordSeparator)
    .filter(Boolean)
    .map(s => `${s.charAt(0).toUpperCase()}${s.slice(1).toLowerCase()}`)
    .join("")
