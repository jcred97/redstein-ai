const path = require('node:path')
const { app, BrowserWindow, nativeTheme } = require('electron')

app.whenReady().then(() => {
  nativeTheme.themeSource = 'dark'
  const window = new BrowserWindow({
    title: 'Redstein Desk',
    width: 1100,
    height: 760,
    ...(process.platform === 'win32' && {
      titleBarStyle: 'hidden',
      titleBarOverlay: { color: '#242529', symbolColor: '#f4f2f2', height: 48 }
    }),
    backgroundColor: '#18191c',
    autoHideMenuBar: true,
    show: false
  })
  window.removeMenu()
  window.once('ready-to-show', () => window.show())
  const devPort = process.argv.find(arg => /^--desktop-dev-port=\d+$/.test(arg))
  if (!app.isPackaged && devPort) {
    window.loadURL(`http://127.0.0.1:${devPort.split('=')[1]}`)
  } else {
    window.loadFile(path.join(__dirname, 'out', 'index.html'))
  }
})

app.on('window-all-closed', () => app.quit())
