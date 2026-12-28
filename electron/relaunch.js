// Restart in Settings: the app quits as from the tray, its backend with it, and starts
// again. For what only a new window can take, such as its title bar.

const RESTART_QUESTION = {
  kind: 'transcription',
  message: 'Transcription will be interrupted. Restart?',
  detail: 'It stays in the queue.',
  buttons: ['Restart', 'Cancel'],
}

// → 'restarting'; 'recording' while one runs, which a restart never stops; 'cancelled' in
// the question about a transcription. queue() → the GET /queue snapshot, ask(question) →
// the index of the button pressed. A backend that does not answer has nothing to lose.
async function confirmRelaunch({ queue, ask }) {
  const snapshot = () => queue().catch(() => null)
  const before = await snapshot()
  if (before?.recording) return 'recording'
  if (!before?.running_job_id) return 'restarting'
  if (await ask(RESTART_QUESTION) !== 0) return 'cancelled'
  // The question may have stood open for long.
  return (await snapshot())?.recording ? 'recording' : 'restarting'
}

// The options of app.relaunch(). An AppImage runs from a folder that is gone once it
// ends, so its file is started; anything else starts as it was started.
function relaunchOptions({ env, argv }) {
  return env.APPIMAGE ? { execPath: env.APPIMAGE, args: argv.slice(1) } : undefined
}

module.exports = { confirmRelaunch, relaunchOptions }
