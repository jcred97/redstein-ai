const path = require('node:path')
const { app, BrowserWindow } = require('electron')

app.whenReady().then(() => {
  const window = new BrowserWindow({
    title: 'Redstein Desk',
    width: 1100,
    height: 760,
    backgroundColor: '#faf1e4',
    autoHideMenuBar: true,
    show: false
  })
  window.removeMenu()
  window.once('ready-to-show', () => window.show())
  window.loadFile(path.join(__dirname, 'out', 'index.html'))
})

app.on('window-all-closed', () => app.quit())
