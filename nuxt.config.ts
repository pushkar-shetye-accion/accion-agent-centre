import { existsSync } from 'node:fs'
import { cp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'

// node-pty loads its native binary with a dynamic require that Nitro's
// file tracer cannot follow. macOS and Windows ship a prebuild. Linux is
// compiled into build/Release. Copy whichever is present into the server output.
const ptyNativeDirs = [
  `prebuilds/${process.platform}-${process.arch}`,
  'build/Release',
]

// Nitro sometimes leaves these as bare imports without copying the package.
const serverPackages = ['@vueuse/core', '@vueuse/shared']

export default defineNuxtConfig({
  modules: ['@nuxt/ui'],

  // DevTools injects a second app into the page and holds a large client heap.
  devtools: { enabled: false },

  // The Rust build tree is tens of thousands of files. Watching it is what
  // pushed the dev server toward 1 GB. These patterns are added to Nuxt's defaults.
  ignore: [
    'src-tauri/**',
    '**/.output/**',
  ],

  future: { compatibilityVersion: 4 },

  css: ['~/assets/css/main.css'],

  compatibilityDate: '2025-01-15',

  runtimeConfig: {
    claudeDir: process.env.CLAUDE_DIR || '',
    claudeCliPath: process.env.CLAUDE_CLI_PATH || '',
  },

  nitro: {
    experimental: {
      websocket: true,
    },
    hooks: {
      async compiled(nitro) {
        if (nitro.options.dev) return
        const root = resolve(nitro.options.rootDir, 'node_modules/node-pty')
        const copied: string[] = []
        for (const rel of ptyNativeDirs) {
          const src = resolve(root, rel)
          if (!existsSync(src)) continue
          const dest = resolve(nitro.options.output.serverDir, 'node_modules/node-pty', rel)
          await cp(src, dest, { recursive: true, force: true })
          copied.push(rel)
        }
        if (copied.length === 0) {
          throw new Error(`node-pty has no native binary in ${root}. On Linux, compile it before bun run build.`)
        }
        for (const name of serverPackages) {
          const src = resolve(nitro.options.rootDir, 'node_modules', name)
          if (!existsSync(src)) continue
          const dest = resolve(nitro.options.output.serverDir, 'node_modules', name)
          await rm(dest, { recursive: true, force: true })
          await cp(src, dest, { recursive: true, dereference: true })
        }
      },
    },
  },

  app: {
    head: {
      title: 'Accion Agent Manager',
      htmlAttrs: { lang: 'en' },
      meta: [
        { name: 'description', content: 'Accion Agent Manager is a desk for Claude agents, commands, skills, workflows, and plugins.' },
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        { name: 'theme-color', content: '#eef2f6' },
        { property: 'og:title', content: 'Accion Agent Manager' },
        { property: 'og:description', content: 'Accion Agent Manager is a desk for Claude agents, commands, skills, workflows, and plugins.' },
        { property: 'og:type', content: 'website' },
        { name: 'twitter:card', content: 'summary' },
      ],
      link: [
        { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
        { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
        { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: '' },
        { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=Outfit:wght@400;500;600;700&display=swap' },
      ],
    },
    pageTransition: { name: 'page', mode: 'out-in' },
  },

  components: [
    { path: '~/components/chat', pathPrefix: false },
    { path: '~/components/studio', pathPrefix: false },
    { path: '~/components/cli', pathPrefix: false },
    { path: '~/components' },
  ],

  colorMode: {
    preference: 'light',
  },

  watchers: {
    chokidar: {
      ignored: ['**/src-tauri/**', '**/.output/**'],
    },
  },

  vite: {
    server: {
      watch: {
        ignored: ['**/src-tauri/**', '**/.output/**'],
      },
    },
  },

  routeRules: {
    '/templates': { redirect: '/explore' },
  },
})
