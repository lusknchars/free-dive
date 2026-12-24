// The small card under the menu bar icon. It has the entries of the system menu, and what
// they do comes from there too. Linux tells nobody where its icon is, so it has no card.
export const CARD = { width: 252, height: 268 }

/** Where the card stands: below an icon at the top of the screen, above one at the bottom. */
export function cardPlace(icon, area, { width, height } = CARD) {
  const middle = icon.x + icon.width / 2
  const x = Math.round(Math.max(area.x, Math.min(middle - width / 2, area.x + area.width - width)))
  const up = icon.y + icon.height / 2 > area.y + area.height / 2
  const y = Math.round(
    up ? Math.min(icon.y, area.y + area.height) - height : Math.max(icon.y + icon.height, area.y),
  )
  return { x, y, width, height, at: Math.round(middle - x), up }
}

/** `actions` has one function for each entry: show, hide, settings, practice and quit. */
export function createMenuCard({ BrowserWindow, ipcMain, screen, tray, page, webPreferences, restrict, actions }) {
  let card = null
  let ready = null
  let shown = false
  let closed = 0

  // The window is made once, when the mouse comes near, and then waits out of sight.
  function prepare(lang) {
    if (card && card.lang !== lang) destroy()
    if (card) return ready
    card = new BrowserWindow({
      width: CARD.width,
      height: CARD.height,
      // On a Mac a panel gets the keys, and the app in front stays in front.
      ...(process.platform === 'darwin' && { type: 'panel' }),
      frame: false,
      transparent: true,
      hasShadow: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      acceptFirstMouse: true,
      show: false,
      title: 'FreeDive',
      webPreferences,
    })
    card.lang = lang
    restrict(card)
    card.setAlwaysOnTop(true, 'pop-up-menu')
    card.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
    card.on('blur', close)
    card.webContents.on('render-process-gone', destroy)
    return (ready = card.loadFile(page, { query: { lang } }))
  }

  function close() {
    if (!shown || !card || card.isDestroyed()) return
    shown = false
    closed = Date.now()
    card.webContents.send('menu', null)
    card.hide()
  }

  function destroy() {
    const old = card
    card = ready = null
    shown = false
    if (old && !old.isDestroyed()) old.destroy()
  }

  async function toggle(lang) {
    if (shown) return close()
    // The press that has just closed the card also arrives here as a click.
    if (Date.now() - closed < 350) return
    await prepare(lang)
    if (!card || shown) return
    const icon = tray.getBounds()
    const { at, up, ...bounds } = cardPlace(icon, screen.getDisplayMatching(icon).workArea)
    card.setBounds(bounds)
    shown = true
    card.show()
    card.focus()
    card.webContents.send('menu', { at, up })
  }

  ipcMain.on('menu', (e, id) => {
    if (!card || card.isDestroyed() || e.sender !== card.webContents || !shown) return
    close()
    if (Object.hasOwn(actions, id)) actions[id]()
  })
  return { toggle, prepare, close, destroy }
}
