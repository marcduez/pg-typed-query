// cspell:ignore unstub
import { defineConfig } from "vitest/config"

export default defineConfig({
  test: {
    globalSetup: [],
    mockReset: true,
    unstubEnvs: true,
    unstubGlobals: true,
    setupFiles: [],
  },
})
