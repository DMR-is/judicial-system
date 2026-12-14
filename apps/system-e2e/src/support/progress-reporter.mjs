// Playwright progress reporter, used by the js-e2e and js-e2e-standalone
// skills and usable by hand:
//
//   yarn playwright test -c apps/system-e2e/src --project judicial-system \
//     --reporter=./apps/system-e2e/src/support/progress-reporter.mjs
//
// Prints one line when a test starts and one when it ends, so the log of a
// run reads as its progress:
//
//   running    Custody tests › prosecutor should submit a custody request to court
//   succeeded  Custody tests › prosecutor should submit a custody request to court (12.3s)
//   failed     Custody tests › judge should amend case (15.2s)
//              regression/custody-tests.spec.ts:43
//              TimeoutError: locator.click: Timeout 15000ms exceeded.
//              trace: apps/system-e2e/src/dist/test-results/<dir>/trace.zip
//   skipped    Custody tests › prosecutor should appeal case
//
// The error details beyond the first line are in the JSON report and the
// trace; this reporter is for following the run, not for diagnosing it.

import path from 'node:path'

const LABELS = {
  passed: 'succeeded',
  failed: 'failed',
  timedOut: 'failed',
  interrupted: 'failed',
  skipped: 'skipped',
}

const pad = (label) => label.padEnd(10)
const indent = ' '.repeat(11)

// Escape codes and line breaks would break the one-line-per-event format.
// eslint-disable-next-line no-control-regex
const ANSI_COLOUR = /\u001b\[[0-9;]*m/g

const firstLine = (text) =>
  (text ?? '').replace(ANSI_COLOUR, '').split('\n')[0].trim()

class ProgressReporter {
  constructor() {
    this.counts = { succeeded: 0, failed: 0, skipped: 0 }
    this.failedSuites = new Set()
    this.rootDir = process.cwd()
  }

  printsToStdio() {
    return true
  }

  // The describe blocks and the test title, without the project and file.
  name(test) {
    return test.titlePath().slice(3).join(' › ')
  }

  location(test) {
    const file = path.relative(this.testDir ?? this.rootDir, test.location.file)
    return `${file}:${test.location.line}`
  }

  onBegin(config, suite) {
    this.testDir = config.projects[0]?.testDir
    console.log(`${pad('starting')} ${suite.allTests().length} tests`)
  }

  onTestBegin(test, result) {
    // A test skipped in the file or behind an earlier failure never runs;
    // Playwright still reports its begin and end. Print only the end.
    if (test.expectedStatus === 'skipped' || this.isBehindFailure(test)) return
    const retry = result.retry > 0 ? ` (retry ${result.retry})` : ''
    console.log(`${pad('running')} ${this.name(test)}${retry}`)
  }

  // The specs are `describe.serial`: after a failure the rest of the block
  // is skipped without running.
  isBehindFailure(test) {
    for (let suite = test.parent; suite; suite = suite.parent) {
      if (this.failedSuites.has(suite)) return true
    }
    return false
  }

  onTestEnd(test, result) {
    const label = LABELS[result.status] ?? result.status
    if (label === 'failed') this.failedSuites.add(test.parent)
    if (label in this.counts) this.counts[label] += 1

    const seconds = (result.duration / 1000).toFixed(1)
    const time = label === 'skipped' ? '' : ` (${seconds}s)`
    console.log(`${pad(label)} ${this.name(test)}${time}`)

    if (label !== 'failed') return

    console.log(`${indent}${this.location(test)}`)
    const message = firstLine(result.error?.message)
    if (message) console.log(`${indent}${message}`)
    const trace = result.attachments.find((a) => a.name === 'trace' && a.path)
    if (trace) {
      console.log(`${indent}trace: ${path.relative(this.rootDir, trace.path)}`)
    }
  }

  onError(error) {
    console.log(`${pad('error')} ${firstLine(error.message)}`)
  }

  onEnd(result) {
    const { succeeded, failed, skipped } = this.counts
    const seconds = Math.round(result.duration / 1000)
    const time = `${Math.floor(seconds / 60)}m ${seconds % 60}s`
    const summary = `${succeeded} succeeded, ${failed} failed, ${skipped} skipped`
    console.log(`${pad('finished')} ${summary} in ${time}`)
  }
}

export default ProgressReporter
