import { ipcMain } from 'electron'
import { accountForContents } from './accounts'
import { forgetCred, loadCred, saveCred } from './httpauth'

// Self-hosted webmail (Roundcube) sign-in. Roundcube ends a session after a short idle time on the
// server (10 minutes by default), so after a restart the saved cookie is often dead and the login
// form comes back. The password typed there is kept encrypted (safeStorage, like the HTTP-auth
// passwords) and used to sign in again automatically.
//
// A password is saved only once the login worked (the next page is not the login form), and an
// automatic attempt is never repeated within AUTO_GAP, so a changed password cannot cause a loop.

const AUTO_GAP = 90_000
const key = (id: string): string => `webmail:${id}`
const pending = new Map<string, { username: string; password: string }>()
const lastAuto = new Map<string, number>()

export function forgetWebmailCred(id: string): void {
  forgetCred(key(id))
  pending.delete(id)
}

export function installWebmailAuth(): void {
  // The login form was shown: return what to fill in and whether to submit it.
  ipcMain.handle('webmail:login-form', (e) => {
    const id = accountForContents(e.sender.id)
    if (!id) return null
    const cred = loadCred(key(id))
    if (!cred) return null
    const recent = Date.now() - (lastAuto.get(id) ?? 0) < AUTO_GAP
    if (recent) return { username: cred.username, password: '', submit: false }
    lastAuto.set(id, Date.now())
    return { username: cred.username, password: cred.password, submit: true }
  })
  // The user submitted the form by hand: remember the password until we know it worked.
  ipcMain.on('webmail:submitted', (e, username: string, password: string) => {
    const id = accountForContents(e.sender.id)
    if (id && username && password) pending.set(id, { username, password })
  })
  // A page other than the login form loaded: the last login worked.
  ipcMain.on('webmail:signed-in', (e) => {
    const id = accountForContents(e.sender.id)
    if (!id) return
    lastAuto.delete(id)
    const p = pending.get(id)
    if (!p) return
    pending.delete(id)
    saveCred(key(id), p.username, p.password)
  })
}
