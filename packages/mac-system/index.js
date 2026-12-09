'use strict'

const { existsSync } = require('node:fs')
const { join } = require('node:path')

function requireNative() {
  if (process.platform !== 'darwin') {
    throw new Error('@owlto/mac-system only supports macOS.')
  }
  if (process.arch !== 'arm64') {
    throw new Error('@owlto/mac-system only ships a darwin-arm64 native binding.')
  }

  const bindingPath = join(__dirname, 'mac-system.darwin-arm64.node')
  if (!existsSync(bindingPath)) {
    throw new Error(`@owlto/mac-system native binding is missing at ${bindingPath}.`)
  }
  return require(bindingPath)
}

module.exports = requireNative()
