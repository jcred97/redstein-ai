const path = require('node:path')

const targets = {
  'win32-x64': { executable: 'python.exe', version: '3.14.11' },
}

function pythonTarget(platform = process.platform, arch = process.arch) {
  const name = `${platform}-${arch}`
  if (!Object.hasOwn(targets, name)) throw new Error(`No bundled Python runtime for ${name}.`)
  return { name, ...targets[name] }
}

function pythonExecutable({ root, isPackaged, resourcesPath, platform = process.platform, arch }) {
  if (isPackaged) {
    return path.join(resourcesPath, 'python', pythonTarget(platform, arch).executable)
  }
  return path.join(root, '.venv', platform === 'win32' ? 'Scripts/python.exe' : 'bin/python')
}

module.exports = { pythonTarget, pythonExecutable }
