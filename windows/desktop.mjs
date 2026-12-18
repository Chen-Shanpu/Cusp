import './server/main.mjs'
// The Windows host owns the pipe. Stop the local server even when the window process crashes.
process.stdin.resume()
process.stdin.once('end', () => process.emit('SIGTERM'))
process.stdin.once('error', () => process.emit('SIGTERM'))
