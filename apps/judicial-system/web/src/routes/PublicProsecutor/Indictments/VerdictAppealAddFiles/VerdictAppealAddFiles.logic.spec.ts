import { FileUploadStatus } from '@judicial/island-ui/core'
import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import {
  AppealCaseState,
  AppealCaseType,
} from '@judicial/judicial-system-web/src/graphql/schema'

import {
  getPendingUploadFiles,
  getSubmitButtonState,
  getVerdictAppealAddFilesCaseNumber,
  isSubmitComplete,
  shouldSendNotification,
} from './VerdictAppealAddFiles.logic'

describe('getVerdictAppealAddFilesCaseNumber', () => {
  const verdictAppealCase = (
    appealCaseNumber?: string,
  ): WorkingCase['verdictAppealCase'] => ({
    id: 'verdict_appeal_id',
    appealType: AppealCaseType.VERDICT,
    appealState: AppealCaseState.RECEIVED,
    appealCaseNumber,
  })

  it('uses the court of appeals number when the appeal has one', () => {
    expect(
      getVerdictAppealAddFilesCaseNumber({
        courtCaseNumber: 'S-123/2026',
        verdictAppealCase: verdictAppealCase('555/2026'),
      }),
    ).toBe('555/2026')
  })

  it('falls back to the district court number', () => {
    expect(
      getVerdictAppealAddFilesCaseNumber({
        courtCaseNumber: 'S-123/2026',
        verdictAppealCase: verdictAppealCase(),
      }),
    ).toBe('S-123/2026')
  })
})

const staged = { percent: 0, status: FileUploadStatus.done }
const failed = { percent: 0, status: FileUploadStatus.error }
const uploaded = { percent: 100, status: FileUploadStatus.done }

describe('getPendingUploadFiles', () => {
  it('picks the staged rows and the ones a failed try left behind', () => {
    expect(getPendingUploadFiles([staged, uploaded, failed])).toEqual([
      staged,
      failed,
    ])
  })
})

describe('getSubmitButtonState', () => {
  it.each([
    [
      'has nothing to send with no rows',
      [],
      false,
      { hasSomethingToSend: false, isRetry: false },
    ],
    [
      'sends staged rows',
      [staged],
      false,
      { hasSomethingToSend: true, isRetry: false },
    ],
    [
      'retries a failed row',
      [uploaded, failed],
      false,
      { hasSomethingToSend: true, isRetry: true },
    ],
    // e.g. a partly failed submit whose failed row was then taken out
    [
      'has nothing to send when every row is uploaded and nobody is owed a mail',
      [uploaded],
      false,
      { hasSomethingToSend: false, isRetry: false },
    ],
    [
      'retries a notification that was not sent',
      [uploaded],
      true,
      { hasSomethingToSend: true, isRetry: true },
    ],
  ])('%s', (_name, files, isNotificationOwed, expected) => {
    expect(getSubmitButtonState(files, isNotificationOwed)).toEqual(expected)
  })
})

describe('shouldSendNotification', () => {
  it.each([
    ['ALL_SUCCEEDED', false, true],
    ['SOME_SUCCEEDED', false, true],
    ['NONE_SUCCEEDED', false, false],
    [undefined, false, false],
    ['NONE_SUCCEEDED', true, true],
    [undefined, true, true],
  ])(
    'after upload %s with a notification owed %s: %s',
    (uploadResult, isNotificationOwed, expected) => {
      expect(shouldSendNotification(uploadResult, isNotificationOwed)).toBe(
        expected,
      )
    },
  )
})

describe('isSubmitComplete', () => {
  it.each([
    ['ALL_SUCCEEDED', false, true],
    [undefined, false, true],
    ['SOME_SUCCEEDED', false, false],
    ['NONE_SUCCEEDED', false, false],
    ['ALL_SUCCEEDED', true, false],
    [undefined, true, false],
  ])(
    'after upload %s with a notification owed %s: %s',
    (uploadResult, isNotificationOwed, expected) => {
      expect(isSubmitComplete(uploadResult, isNotificationOwed)).toBe(expected)
    },
  )
})
