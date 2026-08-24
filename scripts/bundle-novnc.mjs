#!/usr/bin/env node
import { build } from 'esbuild'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')
const entry = resolve(root, 'node_modules/@novnc/novnc/core/rfb.js')
const outfile = resolve(root, 'public/novnc/novnc-bundle.js')

await build({
  entryPoints: [entry],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  outfile,
  logLevel: 'info',
})

console.log(`novnc_bundle_ok ${outfile}`)
