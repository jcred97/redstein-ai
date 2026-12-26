const fs = require('node:fs')
const path = require('node:path')

function installLocation(packaged, executable, desktop, kind) {
  const root = packaged ? path.dirname(executable) : desktop
  return path.join(root, kind === 'chat' ? 'chat-models' : 'image-models')
}

function localPath(file, folder = false) {
  const info = fs.lstatSync(file, { throwIfNoEntry: false })
  if (!info) return false
  if ((folder ? !info.isDirectory() : !info.isFile()) || fs.realpathSync.native(file) !== file) {
    throw new Error('Unexpected installation path')
  }
  return info
}

module.exports = { installLocation, localPath }
