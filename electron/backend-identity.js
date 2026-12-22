// Dev mode and the packaged app never see each other's data. Both would get
// the same userData (Electron names it after `name` in package.json, and a
// different case is the same folder on macOS and Windows), so dev mode uses
// its own folder. And since both run the backend on port 8000, a backend that
// already answers there is used only by dev mode, and only one started by hand.
const path = require('path')

const DEV_DATA_DIR_NAME = 'sonorus-dev'

// userData for this run, or null to keep Electron's default. An explicit
// --user-data-dir always wins (isolated checks of a build or of the UI).
function devUserDataPath({ isPackaged, hasUserDataSwitch, appData }) {
  if (isPackaged || hasUserDataSwitch) return null
  return path.join(appData, DEV_DATA_DIR_NAME)
}

function normalizeDir(dir, platform) {
  const resolved = path.resolve(dir)
  return platform === 'win32' || platform === 'darwin' ? resolved.toLowerCase() : resolved
}

// Does the backend that answered GET /health serve this data dir?
function servesDataDir(health, dataDir, platform) {
  if (!health || typeof health.data_dir !== 'string') return false
  return normalizeDir(health.data_dir, platform) === normalizeDir(dataDir, platform)
}

// What to do with what answers on port 8000. health: the parsed GET /health
// body, {} when something answered that is not a Sonorus backend, null when
// nothing answered. Whose backend it is does not show: /health tells a stranger
// neither its data dir nor its user.
// → { action: 'spawn' | 'reuse' | 'wait' | 'refuse', message }
function reuseDecision(health, { packaged }) {
  if (!health) return { action: 'spawn' }
  if (health.status !== 'ok') {
    return {
      action: 'refuse',
      message: 'Port 8000 is used by another program.\n\nClose it, then start Sonorus again.',
    }
  }
  // Dev mode: a backend started by hand (uvicorn) is a documented way to run. It has
  // no token; one that has belongs to another app window (electron/backend-access.js).
  if (!packaged && health.packaged !== true && health.protected !== true) return { action: 'reuse' }
  // Perhaps the backend of this app's last run, ending after a crash (app/lifeline.py).
  if (!packaged && health.packaged === true) {
    return {
      action: 'wait',
      message: 'The installed Sonorus app is using port 8000, perhaps in the session of another user of this computer.\n\n'
        + 'Quit it before starting development mode.',
    }
  }
  return {
    action: 'wait',
    message: `${health.packaged === false ? 'A Sonorus development backend' : 'Another Sonorus'} is using port 8000, perhaps in the session of another user of this computer.\n\n`
      + 'Quit it, from the tray too, then start Sonorus again.',
  }
}

// How long a Sonorus backend on the port may take to end before the app gives up. After
// a crash of the app its backend ends within 10 s (GRACE_SECONDS in app/lifeline.py).
const PORT_WAIT_MS = 15000
const PORT_POLL_MS = 200

// Asks what is on the port until it can be decided → 'spawn', 'reuse' or 'refuse'.
async function settlePort(checkHealth, identity, { waitMs = PORT_WAIT_MS, now = Date.now, sleep = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  const deadline = now() + waitMs
  for (;;) {
    const decision = reuseDecision(await checkHealth(), identity)
    if (decision.action !== 'wait') return decision
    if (now() >= deadline) return { action: 'refuse', message: decision.message }
    await sleep(PORT_POLL_MS)
  }
}

module.exports = { DEV_DATA_DIR_NAME, devUserDataPath, reuseDecision, servesDataDir, settlePort }
