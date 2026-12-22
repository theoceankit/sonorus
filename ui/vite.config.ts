import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

const DEV_PORT = 5173

// index.html carries the production CSP. Hot reload also needs the inline
// React Refresh preamble and the dev server's WebSocket, so the dev server
// alone adds them; `vite build` leaves the CSP as written.
function devCsp(): Plugin {
  return {
    name: 'sonorus-dev-csp',
    apply: 'serve',
    transformIndexHtml: html => html
      .replace("default-src 'self';", "default-src 'self'; script-src 'self' 'unsafe-inline';")
      .replace('connect-src ', `connect-src ws://localhost:${DEV_PORT} `),
  }
}

// Lists the packages from node_modules whose code is in the build, with their
// licences, as third-party.json in ui/dist; scripts/collect-licenses.js puts
// them into the installers' THIRD_PARTY_NOTICES.txt.
function thirdPartyList(): Plugin {
  return {
    name: 'sonorus-third-party',
    apply: 'build',
    generateBundle(_options, bundle) {
      const dirs = new Set<string>()
      for (const output of Object.values(bundle)) {
        if (output.type !== 'chunk') continue
        for (const [id, module] of Object.entries(output.modules)) {
          if (module.renderedLength === 0) continue
          const match = id.replace(/\\/g, '/').match(/^\0?(.*\/node_modules\/(?:@[^/]+\/)?[^/]+)\//)
          if (match) dirs.add(match[1])
        }
      }
      const packages = [...dirs].map(dir => {
        const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
        const file = readdirSync(dir).find(name => /^(licen[cs]e|copying)/i.test(name))
        const license = typeof pkg.license === 'string' ? pkg.license : pkg.license?.type ?? null
        return { name: pkg.name, version: pkg.version, license, text: file ? readFileSync(join(dir, file), 'utf8') : null }
      })
      packages.sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version))
      this.emitFile({ type: 'asset', fileName: 'third-party.json', source: `${JSON.stringify(packages, null, 1)}\n` })
    },
  }
}

export default defineConfig({
  // Relative asset URLs: the packaged app loads index.html through file://.
  base: './',
  plugins: [react(), devCsp(), thirdPartyList()],
  server: { host: 'localhost', port: DEV_PORT, strictPort: true },
  // The CSP allows no data: URLs, so fonts stay files however small they are.
  build: { modulePreload: { polyfill: false }, assetsInlineLimit: 0 },
  test: {
    environment: 'jsdom',
    setupFiles: './src/test-setup.ts',
    // Vitest blanks CSS by default, and that includes ?raw imports, which the
    // tests of the tokens and of raw values read.
    css: { include: [/.+/], modules: { classNameStrategy: 'non-scoped' } },
    // The tests that walk the sources use import.meta.glob. A cached transform
    // keeps the old list of files, so they would not see a new file.
    fsModuleCache: false,
    // Vitest's default is one worker fewer than the cores, so a two-core CI
    // runner would run the files one at a time.
    maxWorkers: '100%',
  },
})
