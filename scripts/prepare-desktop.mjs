#!/usr/bin/env node
// Downloads the Node runtime for this OS and places it where Tauri expects a sidecar.
// The Nuxt server is bundled separately from .output/server.

import { chmodSync, copyFileSync, createWriteStream, existsSync, mkdirSync, rmSync, statSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { pipeline } from 'node:stream/promises'

const NODE_VERSION = '22.23.2'
const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const binaries = join(root, 'src-tauri', 'binaries')
const serverIndex = join(root, '.output', 'server', 'index.mjs')

const targets = {
  'darwin-arm64': {
    triple: 'aarch64-apple-darwin',
    url: `https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-darwin-arm64.tar.gz`,
    inner: `node-v${NODE_VERSION}-darwin-arm64/bin/node`,
  },
  'darwin-x64': {
    triple: 'x86_64-apple-darwin',
    url: `https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-darwin-x64.tar.gz`,
    inner: `node-v${NODE_VERSION}-darwin-x64/bin/node`,
  },
  'linux-x64': {
    triple: 'x86_64-unknown-linux-gnu',
    url: `https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-linux-x64.tar.xz`,
    inner: `node-v${NODE_VERSION}-linux-x64/bin/node`,
  },
  'linux-arm64': {
    triple: 'aarch64-unknown-linux-gnu',
    url: `https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-linux-arm64.tar.xz`,
    inner: `node-v${NODE_VERSION}-linux-arm64/bin/node`,
  },
  'win32-x64': {
    triple: 'x86_64-pc-windows-msvc',
    url: `https://nodejs.org/dist/v${NODE_VERSION}/win-x64/node.exe`,
    exe: true,
  },
  'win32-arm64': {
    triple: 'aarch64-pc-windows-msvc',
    url: `https://nodejs.org/dist/v${NODE_VERSION}/win-arm64/node.exe`,
    exe: true,
  },
}

const key = `${process.platform}-${process.arch}`
const target = targets[key]
if (!target) {
  console.error(`No Node sidecar mapping for ${key}`)
  process.exit(1)
}

if (!existsSync(serverIndex)) {
  console.error('Missing .output/server/index.mjs. Run bun run build first.')
  process.exit(1)
}

mkdirSync(binaries, { recursive: true })
const filename = target.exe ? `node-${target.triple}.exe` : `node-${target.triple}`
const dest = join(binaries, filename)

if (existsSync(dest) && statSync(dest).size > 1_000_000) {
  console.log(`Node sidecar already present: ${filename}`)
  process.exit(0)
}

console.log(`Downloading Node ${NODE_VERSION} for ${key}`)
const archive = join(tmpdir(), `accion-node-${key}`)
await download(target.url, archive)

if (target.exe) {
  const { renameSync } = await import('node:fs')
  renameSync(archive, dest)
} else {
  const extracted = join(tmpdir(), `accion-node-extract-${key}`)
  rmSync(extracted, { recursive: true, force: true })
  mkdirSync(extracted, { recursive: true })
  execFileSync('tar', ['-xf', archive, '-C', extracted, target.inner], { stdio: 'inherit' })
  copyFileSync(join(extracted, target.inner), dest)
  rmSync(extracted, { recursive: true, force: true })
}

if (!target.exe) chmodSync(dest, 0o755)
console.log(`Wrote ${dest}`)

async function download(url, file) {
  const response = await fetch(url)
  if (!response.ok || !response.body) {
    throw new Error(`Download failed ${response.status} ${url}`)
  }
  await pipeline(response.body, createWriteStream(file))
}
