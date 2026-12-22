// The backend answers only this app (app/api/access.py): each backend the app starts
// gets a token of its own in SONORUS_API_TOKEN, and every request carries it. The
// requests of the window get it here, on their way out: the page never knows it, and
// audio, photos and WebSockets, to which a page can add no header, have it too.
// A development backend started by hand has no token, and none is sent to it.

const crypto = require('crypto')

// 127.0.0.1 and not localhost: Chromium tries ::1 for localhost first, where another
// user of the computer may listen on the same port.
const BACKEND_HOST = '127.0.0.1:8000'
const BACKEND_URL = 'http://127.0.0.1:8000'
const TOKEN_HEADER = 'X-Sonorus-Token'

function createBackendAccess() {
  let token = null

  return {
    // For the backend about to start → its environment.
    renew() {
      token = crypto.randomBytes(32).toString('base64url')
      return { SONORUS_API_TOKEN: token }
    },
    // The backend in use was not started by this app.
    clear() { token = null },
    headers: () => (token ? { [TOKEN_HEADER]: token } : {}),
    challenge: () => crypto.randomBytes(16).toString('hex'),
    // Does the backend that answered GET /health?challenge=… know the token? Asked
    // before anything is sent to it: another program may have taken the port.
    proves(health, challenge) {
      if (!token || typeof health?.proof !== 'string') return false
      const expected = crypto.createHmac('sha256', token).update(`sonorus-health:${challenge}`).digest()
      const given = Buffer.from(health.proof, 'hex')
      return given.length === expected.length && crypto.timingSafeEqual(given, expected)
    },
    // session.webRequest has one onBeforeSendHeaders listener: this one.
    // isWindow: whether a request with this webContents id is the window's.
    addToWindowRequests(session, isWindow) {
      session.webRequest.onBeforeSendHeaders({ urls: [`${BACKEND_URL}/*`, `ws://${BACKEND_HOST}/*`] }, (details, callback) => {
        if (!token || !isWindow(details.webContentsId)) return callback({})
        callback({ requestHeaders: { ...details.requestHeaders, [TOKEN_HEADER]: token } })
      })
    },
  }
}

module.exports = { BACKEND_HOST, BACKEND_URL, TOKEN_HEADER, backendAccess: createBackendAccess(), createBackendAccess }
