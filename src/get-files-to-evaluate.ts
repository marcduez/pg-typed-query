import fs from "node:fs"
import path from "node:path"

export const getFilesToEvaluate = async (
  rootDir: string,
  fileTransforms: {
    exclude: string[]
    include: string
    template: string
  }[],
) => {
  const workingDir = process.cwd()

  const templatesByPath: Record<string, string> = {}
  for (const { exclude, include, template } of fileTransforms) {
    const includeIterable = fs.promises.glob(include, { cwd: rootDir })
    for await (const file of includeIterable) {
      templatesByPath[path.resolve(rootDir, file)] = template
    }
    for (const excludePattern of exclude) {
      const excludeIterable = fs.promises.glob(excludePattern, { cwd: rootDir })
      for await (const file of excludeIterable) {
        delete templatesByPath[path.resolve(rootDir, file)]
      }
    }
  }

  return Object.entries(templatesByPath)
    .map(([readPath, template]) => {
      const relativePath = path.relative(workingDir, readPath)
      const dir = path.dirname(relativePath)
      const name = path.basename(relativePath, path.extname(relativePath))

      // If there is no {{root}} token in the template, then evaluate output paths relative to the working directory.
      const relativeToWorkingDir = template.indexOf("{{root}}") < 0
      const interpolatedTemplate = template
        .replace("{{root}}", workingDir)
        .replace("{{dir}}", dir)
        .replace("{{name}}", name)

      const writePath = relativeToWorkingDir
        ? path.resolve(workingDir, interpolatedTemplate)
        : path.resolve(interpolatedTemplate)

      return {
        readPath,
        writePath,
      }
    })
    .sort((a, b) => a.readPath.localeCompare(b.readPath))
}
