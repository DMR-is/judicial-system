import {
  isSubmitComplete,
  shouldSendNotification,
} from './VerdictAppealAddFiles.logic'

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
