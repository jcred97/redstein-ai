function registerImageManager(ipcMain, window, manager) {
  const contents = window.webContents
  ipcMain.handle('local-image-manager', (event, action, target) => {
    if (window.isDestroyed() || event.sender !== contents || !event.senderFrame ||
        event.senderFrame !== contents.mainFrame) throw new Error('Invalid image manager caller')
    if (action === 'status') return manager.status()
    if (action === 'install' && ['comfy', 'sdxl', 'sd15', 'all'].includes(target)) return manager.install(target)
    if (action === 'cancel') return manager.cancel()
    throw new Error('Invalid image manager request')
  })
}

module.exports = { registerImageManager }
