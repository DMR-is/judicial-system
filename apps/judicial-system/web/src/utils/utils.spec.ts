import faker from 'faker'

import { formatDate } from '@judicial/judicial-system/formatters'
import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import type {
  AppealCase,
  CaseFile,
  CivilClaimant,
  CourtSessionString,
  Defendant,
  Notification,
  User,
} from '@judicial/judicial-system-web/src/graphql/schema'
import {
  AppealCaseState,
  AppealDecisionPartyRole,
  AppealEventType,
  CaseAppealDecision,
  CaseFileCategory,
  CaseType,
  CourtSessionStringType,
  Gender,
  InstitutionType,
  TrackedNotificationType,
  UserRole,
} from '@judicial/judicial-system-web/src/graphql/schema'

import * as formatters from './formatters'
import {
  applyAppealCaseUpdate,
  applyMergedCaseEntries,
  canSkipArraignmentSummons,
  createCaseResentExplanation,
  formatDefenceAppealDecisions,
  getAppealActorText,
  getCurrentUserStatementDate,
  getDefaultDefendantGender,
  getDefenceUserMatchingPartyIds,
  getDefenceUserPartyIds,
  getVerdictAppealStatementParty,
  hasAcceptedRulingOrderInCourt,
  hasSentNotification,
  isAppealFileCategoryVisible,
  isCurrentAppellantRepresentative,
  isMatchingAppealCaseFile,
  isMatchingAppealCourtFile,
  isSentToPublicProsecutor,
  mapStringToGender,
  reconcileAppealDecisionsForRulingFileChange,
  revertCaseLevelAppealDecision,
  rulingOrderChoices,
  userHasActiveInCourtAppeal,
  withCaseLevelAppealDecision,
} from './utils'

describe('applyAppealCaseUpdate', () => {
  const workingCase = {
    id: 'case',
    appealCase: { id: 'ruling-appeal', appealCaseNumber: '1/2026' },
    verdictAppealCase: { id: 'verdict-appeal', appealCaseNumber: null },
    rulingOrderAppealCases: [
      { id: 'order-appeal', appealCaseNumber: '2/2026' },
    ],
  } as unknown as WorkingCase

  it('updates the case-level ruling appeal', () => {
    const updated = applyAppealCaseUpdate(workingCase, 'ruling-appeal', {
      appealCaseNumber: '3/2026',
    })

    expect(updated.appealCase?.appealCaseNumber).toBe('3/2026')
    expect(updated.verdictAppealCase).toBe(workingCase.verdictAppealCase)
    expect(updated.rulingOrderAppealCases).toBe(
      workingCase.rulingOrderAppealCases,
    )
  })

  it('updates the verdict appeal', () => {
    const updated = applyAppealCaseUpdate(workingCase, 'verdict-appeal', {
      appealCaseNumber: '555/2026',
    })

    expect(updated.verdictAppealCase?.appealCaseNumber).toBe('555/2026')
    expect(updated.appealCase).toBe(workingCase.appealCase)
    expect(updated.rulingOrderAppealCases).toBe(
      workingCase.rulingOrderAppealCases,
    )
  })

  it('updates a ruling order appeal', () => {
    const updated = applyAppealCaseUpdate(workingCase, 'order-appeal', {
      appealCaseNumber: '4/2026',
    })

    expect(updated.rulingOrderAppealCases?.[0].appealCaseNumber).toBe('4/2026')
    expect(updated.appealCase).toBe(workingCase.appealCase)
    expect(updated.verdictAppealCase).toBe(workingCase.verdictAppealCase)
  })
})

describe('Utils', () => {
  describe('isSentToPublicProsecutor', () => {
    test('should be true when the case was sent to the public prosecutor after completion', () => {
      // Arrange
      const workingCase = {
        indictmentCompletedDate: '2024-01-01',
        indictmentSentToPublicProsecutorDate: '2024-01-02',
      } as WorkingCase

      // Act
      const res = isSentToPublicProsecutor(workingCase)

      // Assert
      expect(res).toBe(true)
    })

    test('should be false when the case was sent to the public prosecutor before completion', () => {
      // Arrange
      const workingCase = {
        indictmentCompletedDate: '2024-01-02',
        indictmentSentToPublicProsecutorDate: '2024-01-01',
      } as WorkingCase

      // Act
      const res = isSentToPublicProsecutor(workingCase)

      // Assert
      expect(res).toBe(false)
    })

    test('should be false when the case has not been sent to the public prosecutor', () => {
      // Arrange
      const workingCase = {
        indictmentCompletedDate: '2024-01-01',
      } as WorkingCase

      // Act
      const res = isSentToPublicProsecutor(workingCase)

      // Assert
      expect(res).toBe(false)
    })

    test('should be false when the case has no completed date', () => {
      // Arrange
      const workingCase = {
        indictmentSentToPublicProsecutorDate: '2024-01-02',
      } as WorkingCase

      // Act
      const res = isSentToPublicProsecutor(workingCase)

      // Assert
      expect(res).toBe(false)
    })
  })

  describe('removeTabs', () => {
    test('should replace a single tab with a single space', () => {
      // Arrange
      const str = '\t'

      // Act
      const res = formatters.replaceTabs(str)

      // Assert
      expect(res).toEqual(' ')
    })

    test('should replace multiple consecutive tabs with a single space', () => {
      // Arrange
      const str = '\t\t\t'

      // Act
      const res = formatters.replaceTabs(str)

      // Assert
      expect(res).toEqual(' ')
    })

    test('should remove multiple consecutive tabs with a leading space', () => {
      // Arrange
      const str = ' \t\t\t'

      // Act
      const res = formatters.replaceTabs(str)

      // Assert
      expect(res).toEqual(' ')
    })

    test('should remove multiple consecutive tabs with a trailing space', () => {
      // Arrange
      const str = '\t\t\t '

      // Act
      const res = formatters.replaceTabs(str)

      // Assert
      expect(res).toEqual(' ')
    })

    test('should process a complicated string with tabs', () => {
      // Arrange
      const str =
        'Lorem\t ipsum dolor \t\tsit amet,\t\t\t\tconsectetur \t\t\t adipiscing elit.'

      // Act
      const res = formatters.replaceTabs(str)

      // Assert
      expect(res).toEqual(
        'Lorem ipsum dolor sit amet, consectetur  adipiscing elit.',
      )
    })

    test('should handle undefined', () => {
      // Arrange

      // Act
      const res = formatters.replaceTabs(undefined as unknown as string)

      // Assert
      expect(res).toBeUndefined()
    })

    test('should handle string with no tabs', () => {
      // Arrange
      const str = '020-0202-2929'

      // Act
      const res = formatters.replaceTabs(str)

      // Assert
      expect(res).toEqual('020-0202-2929')
    })
  })

  describe('hasSentNotification', () => {
    test('should return false if notifications are not provided', () => {
      // Arrange
      const n1 = undefined
      const n2: Notification[] = []
      const nt = TrackedNotificationType.COURT_DATE

      // Act
      const res1 = hasSentNotification(nt, n1).hasSent
      const res2 = hasSentNotification(nt, n2).hasSent

      // Assert
      expect(res1).toEqual(false)
      expect(res2).toEqual(false)
    })

    test('should return false if a notification has been sent in the past but the last time it was sent it failed', () => {
      // Arrange
      const email = faker.internet.email()
      const n: Notification[] = [
        {
          id: faker.datatype.uuid(),
          created: faker.date.future().toISOString(),
          caseId: faker.datatype.uuid(),
          type: TrackedNotificationType.COURT_DATE,
          recipients: [
            {
              success: false,
              address: email,
            },
          ],
        },
        {
          id: faker.datatype.uuid(),
          created: faker.date.past().toISOString(),
          caseId: faker.datatype.uuid(),
          type: TrackedNotificationType.COURT_DATE,
          recipients: [
            {
              success: true,
              address: email,
            },
          ],
        },
      ]
      const nt = TrackedNotificationType.COURT_DATE

      // Act
      const res = hasSentNotification(nt, n).hasSent

      // Assert
      expect(res).toEqual(false)
    })

    test('should return false if no notification is found of a specific notification type', () => {
      // Arrange
      const email = faker.internet.email()
      const n: Notification[] = [
        {
          id: faker.datatype.uuid(),
          created: faker.date.future().toISOString(),
          caseId: faker.datatype.uuid(),
          type: TrackedNotificationType.COURT_DATE,
          recipients: [
            {
              success: true,
              address: email,
            },
          ],
        },
      ]
      const nt = TrackedNotificationType.REVOKED

      // Act
      const res = hasSentNotification(nt, n).hasSent

      // Assert
      expect(res).toEqual(false)
    })

    test('should return true if the latest notification has been sent successfully', () => {
      // Arrange
      const email = faker.internet.email()
      const n: Notification[] = [
        {
          id: faker.datatype.uuid(),
          created: faker.date.future().toISOString(),
          caseId: faker.datatype.uuid(),
          type: TrackedNotificationType.COURT_DATE,
          recipients: [
            {
              success: true,
              address: email,
            },
          ],
        },
        {
          id: faker.datatype.uuid(),
          created: faker.date.past().toISOString(),
          caseId: faker.datatype.uuid(),
          type: TrackedNotificationType.COURT_DATE,
          recipients: [
            {
              success: true,
              address: email,
            },
          ],
        },
      ]
      const nt = TrackedNotificationType.COURT_DATE

      // Act
      const res = hasSentNotification(nt, n).hasSent

      // Assert
      expect(res).toEqual(true)
    })
  })

  describe('mapStringToGender', () => {
    test.each([
      ['male', Gender.MALE],
      ['MALE', Gender.MALE],
      ['Karl', Gender.MALE],
      [' karl ', Gender.MALE],
      ['female', Gender.FEMALE],
      ['FEMALE', Gender.FEMALE],
      ['Kona', Gender.FEMALE],
      [' kona ', Gender.FEMALE],
      ['other', Gender.OTHER],
      ['OTHER', Gender.OTHER],
      ['Kynsegin/Annað', Gender.OTHER],
    ])('maps %s to %s', (input, expected) => {
      expect(mapStringToGender(input)).toBe(expected)
    })

    test.each([undefined, null, '', '   ', 'unknown'])(
      'returns undefined for %s',
      (input) => {
        expect(mapStringToGender(input)).toBeUndefined()
      },
    )
  })

  describe('getDefaultDefendantGender', () => {
    test('should return MALE for a sole male defendant', () => {
      // Arrange
      const defendants = [{ gender: Gender.MALE } as Defendant]

      // Act
      const gender = getDefaultDefendantGender(defendants)

      // Assert
      expect(gender).toBe(Gender.MALE)
    })
  })

  describe('getDefaultDefendantGender', () => {
    test('should return FEMALE for a sole female defendant', () => {
      // Arrange
      const defendants = [{ gender: Gender.FEMALE } as Defendant]

      // Act
      const gender = getDefaultDefendantGender(defendants)

      // Assert
      expect(gender).toBe(Gender.FEMALE)
    })
  })

  describe('getDefaultDefendantGender', () => {
    test('should return OTHER for a sole defendant with other gender', () => {
      // Arrange
      const defendants = [{ gender: Gender.OTHER } as Defendant]

      // Act
      const gender = getDefaultDefendantGender(defendants)

      // Assert
      expect(gender).toBe(Gender.OTHER)
    })
  })

  describe('getDefaultDefendantGender', () => {
    test('should return MALE for a sole defendant with undefined gender', () => {
      // Arrange
      const defendants = [{} as Defendant]

      // Act
      const gender = getDefaultDefendantGender(defendants)

      // Assert
      expect(gender).toBe(Gender.MALE)
    })
  })

  describe('getDefaultDefendantGender', () => {
    test('should return MALE for no defendant', () => {
      // Arrange
      const defendants: Defendant[] = []

      // Act
      const gender = getDefaultDefendantGender(defendants)

      // Assert
      expect(gender).toBe(Gender.MALE)
    })
  })

  describe('getDefaultDefendantGender', () => {
    test('should return MALE for undefined defendants', () => {
      // Arrange
      const defendants = undefined

      // Act
      const gender = getDefaultDefendantGender(defendants)

      // Assert
      expect(gender).toBe(Gender.MALE)
    })
  })

  describe('getDefaultDefendantGender', () => {
    test('should return MALE for multiple defendants', () => {
      // Arrange
      const defendants = [
        { gender: Gender.FEMALE } as Defendant,
        { gender: Gender.OTHER } as Defendant,
        { gender: Gender.MALE } as Defendant,
      ]

      // Act
      const gender = getDefaultDefendantGender(defendants)

      // Assert
      expect(gender).toBe(Gender.MALE)
    })
  })

  describe('canSkipArraignmentSummons', () => {
    const alternativeDefendant = {
      id: 'defendant-1',
      isAlternativeService: true,
    }
    const subpoenaDefendant = {
      id: 'defendant-2',
      isAlternativeService: false,
    }

    test('should be true on first pass when all defendants are served by alternative means', () => {
      expect(
        canSkipArraignmentSummons([alternativeDefendant], {
          isArraignmentScheduled: false,
        }),
      ).toBe(true)
    })

    test('should be false when any defendant is receiving a subpoena', () => {
      expect(
        canSkipArraignmentSummons([alternativeDefendant, subpoenaDefendant], {
          isArraignmentScheduled: false,
        }),
      ).toBe(false)
    })

    test('should be false when arraignment is scheduled and nobody is re-entering alternative service', () => {
      expect(
        canSkipArraignmentSummons([alternativeDefendant], {
          isArraignmentScheduled: true,
          newAlternativeServiceDefendantIds: [],
        }),
      ).toBe(false)
    })

    test('should be true when arraignment is scheduled but every defendant is re-entering alternative service', () => {
      expect(
        canSkipArraignmentSummons([alternativeDefendant], {
          isArraignmentScheduled: true,
          newAlternativeServiceDefendantIds: [alternativeDefendant.id],
        }),
      ).toBe(true)
    })

    test('should be false when only some defendants are re-entering alternative service', () => {
      const otherAlternativeDefendant = {
        id: 'defendant-3',
        isAlternativeService: true,
      }

      expect(
        canSkipArraignmentSummons(
          [alternativeDefendant, otherAlternativeDefendant],
          {
            isArraignmentScheduled: true,
            newAlternativeServiceDefendantIds: [alternativeDefendant.id],
          },
        ),
      ).toBe(false)
    })
  })

  describe('getAppealActorText', () => {
    const appealedDate = '2026-04-01T12:00:00.000Z'
    const dateStr = formatDate(appealedDate, 'PPPp') ?? ''

    describe('request cases', () => {
      test('returns "Sækjandi kærði í þinghaldi" when prosecutor appealed in court', () => {
        const workingCase = {
          type: CaseType.CUSTODY,
          appealDecisions: [
            {
              rulingFileId: null,
              partyRole: AppealDecisionPartyRole.PROSECUTOR,
              decision: CaseAppealDecision.APPEAL,
            },
          ],
          appealCase: { appealedByRole: UserRole.PROSECUTOR } as AppealCase,
        } as unknown as WorkingCase

        expect(getAppealActorText(workingCase)).toBe(
          'Sækjandi kærði í þinghaldi',
        )
      })

      test('returns "Varnaraðili kærði í þinghaldi" when defender appealed in court', () => {
        const workingCase = {
          type: CaseType.CUSTODY,
          defendants: [{ id: 'd1' }],
          appealDecisions: [
            {
              rulingFileId: null,
              partyRole: AppealDecisionPartyRole.DEFENDANT,
              decision: CaseAppealDecision.APPEAL,
            },
          ],
          appealCase: { appealedByRole: UserRole.DEFENDER } as AppealCase,
        } as unknown as WorkingCase

        expect(getAppealActorText(workingCase)).toBe(
          'Varnaraðili kærði í þinghaldi',
        )
      })

      test('returns "Varnaraðilar kærðu í þinghaldi" when several defendants appealed in court', () => {
        const workingCase = {
          type: CaseType.CUSTODY,
          defendants: [{ id: 'd1' }, { id: 'd2' }],
          appealDecisions: [
            {
              rulingFileId: null,
              partyRole: AppealDecisionPartyRole.DEFENDANT,
              defendantId: 'd1',
              decision: CaseAppealDecision.APPEAL,
            },
            {
              rulingFileId: null,
              partyRole: AppealDecisionPartyRole.DEFENDANT,
              defendantId: 'd2',
              decision: CaseAppealDecision.APPEAL,
            },
          ],
          appealCase: { appealedByRole: UserRole.DEFENDER } as AppealCase,
        } as unknown as WorkingCase

        expect(getAppealActorText(workingCase)).toBe(
          'Varnaraðilar kærðu í þinghaldi',
        )
      })

      test('returns "Varnaraðili kærði í þinghaldi" when one of several defendants appealed in court', () => {
        const workingCase = {
          type: CaseType.CUSTODY,
          defendants: [{ id: 'd1' }, { id: 'd2' }],
          appealDecisions: [
            {
              rulingFileId: null,
              partyRole: AppealDecisionPartyRole.DEFENDANT,
              defendantId: 'd1',
              decision: CaseAppealDecision.ACCEPT,
            },
            {
              rulingFileId: null,
              partyRole: AppealDecisionPartyRole.DEFENDANT,
              defendantId: 'd2',
              decision: CaseAppealDecision.APPEAL,
            },
          ],
          appealCase: { appealedByRole: UserRole.DEFENDER } as AppealCase,
        } as unknown as WorkingCase

        expect(getAppealActorText(workingCase)).toBe(
          'Varnaraðili kærði í þinghaldi',
        )
      })

      describe('after a withdrawal', () => {
        const inCourtDecision = (
          partyRole: AppealDecisionPartyRole,
          defendantId?: string,
        ) => ({
          rulingFileId: null,
          partyRole,
          defendantId,
          decision: CaseAppealDecision.APPEAL,
        })

        // The court record still says who appealed in court: a withdrawal
        // does not change it.
        const everyoneAppealedInCourt = {
          type: CaseType.CUSTODY,
          defendants: [{ id: 'd1' }, { id: 'd2' }],
          appealDecisions: [
            inCourtDecision(AppealDecisionPartyRole.PROSECUTOR),
            inCourtDecision(AppealDecisionPartyRole.DEFENDANT, 'd1'),
            inCourtDecision(AppealDecisionPartyRole.DEFENDANT, 'd2'),
          ],
        }

        test('names the prosecutor alone while the prosecution appeal stands', () => {
          const workingCase = {
            ...everyoneAppealedInCourt,
            appealCase: {
              appealedByRole: UserRole.PROSECUTOR,
              isProsecutionAppealStanding: true,
              standingAppellantDefendantIds: ['d2'],
            } as AppealCase,
          } as unknown as WorkingCase

          expect(getAppealActorText(workingCase)).toBe(
            'Sækjandi kærði í þinghaldi',
          )
        })

        test('names the one defendant left once the prosecutor and the other defendant have withdrawn', () => {
          const workingCase = {
            ...everyoneAppealedInCourt,
            appealCase: {
              appealedByRole: UserRole.PROSECUTOR,
              isProsecutionAppealStanding: false,
              standingAppellantDefendantIds: ['d2'],
            } as AppealCase,
          } as unknown as WorkingCase

          expect(getAppealActorText(workingCase)).toBe(
            'Varnaraðili kærði í þinghaldi',
          )
        })

        test('names the defendants in the plural once the prosecutor has withdrawn and both still appeal', () => {
          const workingCase = {
            ...everyoneAppealedInCourt,
            appealCase: {
              appealedByRole: UserRole.PROSECUTOR,
              isProsecutionAppealStanding: false,
              standingAppellantDefendantIds: ['d1', 'd2'],
            } as AppealCase,
          } as unknown as WorkingCase

          expect(getAppealActorText(workingCase)).toBe(
            'Varnaraðilar kærðu í þinghaldi',
          )
        })

        test('goes from the plural to the singular when one of two defendants withdraws', () => {
          const workingCase = {
            ...everyoneAppealedInCourt,
            appealDecisions: everyoneAppealedInCourt.appealDecisions.slice(1),
            appealCase: {
              appealedByRole: UserRole.DEFENDER,
              isProsecutionAppealStanding: false,
              standingAppellantDefendantIds: ['d1'],
            } as AppealCase,
          } as unknown as WorkingCase

          expect(getAppealActorText(workingCase)).toBe(
            'Varnaraðili kærði í þinghaldi',
          )
        })

        test('does not count a defendant who accepted in court, though the appeal stands for every defendant', () => {
          const workingCase = {
            ...everyoneAppealedInCourt,
            appealDecisions: [
              inCourtDecision(AppealDecisionPartyRole.DEFENDANT, 'd1'),
              {
                ...inCourtDecision(AppealDecisionPartyRole.DEFENDANT, 'd2'),
                decision: CaseAppealDecision.ACCEPT,
              },
            ],
            appealCase: {
              appealedByRole: UserRole.DEFENDER,
              isProsecutionAppealStanding: false,
              standingAppellantDefendantIds: ['d1', 'd2'],
            } as AppealCase,
          } as unknown as WorkingCase

          expect(getAppealActorText(workingCase)).toBe(
            'Varnaraðili kærði í þinghaldi',
          )
        })

        // An appeal recorded before appeals were kept per defendant stands
        // for the defendants who accepted in court too, so the one the court
        // record names can withdraw and leave only them.
        test.each`
          standing        | expected
          ${['d2']}       | ${'Varnaraðili kærði í þinghaldi'}
          ${['d2', 'd3']} | ${'Varnaraðilar kærðu í þinghaldi'}
        `(
          'counts the standing defendants $standing when none of those the court record names still appeals',
          ({ standing, expected }) => {
            const workingCase = {
              type: CaseType.CUSTODY,
              defendants: [{ id: 'd1' }, { id: 'd2' }, { id: 'd3' }],
              appealDecisions: [
                inCourtDecision(AppealDecisionPartyRole.DEFENDANT, 'd1'),
                ...['d2', 'd3'].map((defendantId) => ({
                  ...inCourtDecision(
                    AppealDecisionPartyRole.DEFENDANT,
                    defendantId,
                  ),
                  decision: CaseAppealDecision.ACCEPT,
                })),
              ],
              appealCase: {
                appealedByRole: UserRole.DEFENDER,
                isProsecutionAppealStanding: false,
                standingAppellantDefendantIds: standing,
              } as AppealCase,
            } as unknown as WorkingCase

            expect(getAppealActorText(workingCase)).toBe(expected)
          },
        )

        test('names those who appealed once every appellant has withdrawn', () => {
          const workingCase = {
            ...everyoneAppealedInCourt,
            appealCase: {
              appealedByRole: UserRole.PROSECUTOR,
              isProsecutionAppealStanding: false,
              standingAppellantDefendantIds: [],
            } as unknown as AppealCase,
          } as unknown as WorkingCase

          expect(getAppealActorText(workingCase)).toBe(
            'Sækjandi kærði í þinghaldi',
          )
        })

        test('names the defender of a defendant whose out-of-court appeal stands, not of the one it was withdrawn for', () => {
          const workingCase = {
            type: CaseType.CUSTODY,
            appealDecisions: [],
            defendants: [
              { id: 'd1', defenderName: 'Jón Jónsson' },
              { id: 'd2', defenderName: 'Anna Önnudóttir' },
            ],
            appealCase: {
              appealedByRole: UserRole.DEFENDER,
              appealedByDefendantId: 'd1',
              isProsecutionAppealStanding: false,
              standingAppellantDefendantIds: ['d2'],
              appealedDate,
            } as AppealCase,
          } as unknown as WorkingCase

          expect(getAppealActorText(workingCase)).toBe(
            `Verjandi Anna Önnudóttir kærði úrskurðinn ${dateStr}`,
          )
        })

        // An out-of-court appeal is filed once, by one defender, for the
        // defendants they defend; a change of defender afterwards can leave
        // the standing defendants with different defenders.
        test.each`
          defenders                                   | expected
          ${['Anna Önnudóttir', 'Anna Önnudóttir']}   | ${'Verjandi Anna Önnudóttir kærði úrskurðinn'}
          ${['Anna Önnudóttir', 'Gunnar Gunnarsson']} | ${'Kært af verjanda'}
          ${['Anna Önnudóttir', undefined]}           | ${'Kært af verjanda'}
        `(
          'names the defender of the defendants left only when they share one: $defenders',
          ({ defenders, expected }) => {
            const workingCase = {
              type: CaseType.CUSTODY,
              appealDecisions: [],
              defendants: [
                { id: 'd1', defenderName: 'Jón Jónsson' },
                { id: 'd2', defenderName: defenders[0] },
                { id: 'd3', defenderName: defenders[1] },
              ],
              appealCase: {
                appealedByRole: UserRole.DEFENDER,
                appealedByDefendantId: 'd1',
                isProsecutionAppealStanding: false,
                standingAppellantDefendantIds: ['d2', 'd3'],
                appealedDate,
              } as AppealCase,
            } as unknown as WorkingCase

            expect(getAppealActorText(workingCase)).toBe(
              `${expected} ${dateStr}`,
            )
          },
        )

        test('names the one registered defender of an appeal that names no defendant and still stands for all', () => {
          const workingCase = {
            type: CaseType.CUSTODY,
            appealDecisions: [],
            defendants: [
              { id: 'd1', defenderName: 'Jón Jónsson' },
              { id: 'd2' },
            ],
            appealCase: {
              appealedByRole: UserRole.DEFENDER,
              isProsecutionAppealStanding: false,
              standingAppellantDefendantIds: ['d1', 'd2'],
              appealedDate,
            } as AppealCase,
          } as unknown as WorkingCase

          expect(getAppealActorText(workingCase)).toBe(
            `Verjandi Jón Jónsson kærði úrskurðinn ${dateStr}`,
          )
        })

        test('names the one defender left on an out-of-court appeal that names no defendant', () => {
          const workingCase = {
            type: CaseType.CUSTODY,
            appealDecisions: [],
            defendants: [
              { id: 'd1', defenderName: 'Jón Jónsson' },
              { id: 'd2', defenderName: 'Anna Önnudóttir' },
            ],
            appealCase: {
              appealedByRole: UserRole.DEFENDER,
              isProsecutionAppealStanding: false,
              standingAppellantDefendantIds: ['d2'],
              appealedDate,
            } as AppealCase,
          } as unknown as WorkingCase

          expect(getAppealActorText(workingCase)).toBe(
            `Verjandi Anna Önnudóttir kærði úrskurðinn ${dateStr}`,
          )
        })
      })

      test('returns "Kært af sækjanda {date}" for out-of-court prosecutor appeal', () => {
        const workingCase = {
          type: CaseType.CUSTODY,
          appealDecisions: [
            {
              rulingFileId: null,
              partyRole: AppealDecisionPartyRole.PROSECUTOR,
              decision: CaseAppealDecision.POSTPONE,
            },
          ],
          appealCase: {
            appealedByRole: UserRole.PROSECUTOR,
            appealedDate,
          } as AppealCase,
        } as unknown as WorkingCase

        expect(getAppealActorText(workingCase)).toBe(
          `Kært af sækjanda ${dateStr}`,
        )
      })

      test('names the current defender of the defendant the appeal was filed for', () => {
        const workingCase = {
          type: CaseType.CUSTODY,
          appealDecisions: [],
          defendants: [
            { id: 'd1', defenderName: 'Jón Jónsson' },
            { id: 'd2', defenderName: 'Anna Önnudóttir' },
          ],
          appealCase: {
            appealedByRole: UserRole.DEFENDER,
            appealedByDefendantId: 'd2',
            appealedDate,
          } as AppealCase,
        } as unknown as WorkingCase

        expect(getAppealActorText(workingCase)).toBe(
          `Verjandi Anna Önnudóttir kærði úrskurðinn ${dateStr}`,
        )
      })

      test('stays generic when the defendant the appeal was filed for has no defender name', () => {
        const workingCase = {
          type: CaseType.CUSTODY,
          appealDecisions: [],
          defendants: [{ id: 'd1', defenderName: 'Jón Jónsson' }, { id: 'd2' }],
          appealCase: {
            appealedByRole: UserRole.DEFENDER,
            appealedByDefendantId: 'd2',
            appealedDate,
          } as AppealCase,
        } as unknown as WorkingCase

        expect(getAppealActorText(workingCase)).toBe(
          `Kært af verjanda ${dateStr}`,
        )
      })

      test('returns "Verjandi {name} kærði úrskurðinn {date}" when defendants share one defender name', () => {
        const workingCase = {
          type: CaseType.CUSTODY,
          appealDecisions: [
            {
              rulingFileId: null,
              partyRole: AppealDecisionPartyRole.DEFENDANT,
              decision: CaseAppealDecision.POSTPONE,
            },
          ],
          defendants: [
            { id: 'd1', defenderName: 'Jón Jónsson' },
            { id: 'd2', defenderName: 'Jón Jónsson' },
          ],
          appealCase: {
            appealedByRole: UserRole.DEFENDER,
            appealedDate,
          } as AppealCase,
        } as unknown as WorkingCase

        expect(getAppealActorText(workingCase)).toBe(
          `Verjandi Jón Jónsson kærði úrskurðinn ${dateStr}`,
        )
      })

      test('falls back to "Kært af verjanda {date}" when defendants have different defenders', () => {
        const workingCase = {
          type: CaseType.CUSTODY,
          appealDecisions: [
            {
              rulingFileId: null,
              partyRole: AppealDecisionPartyRole.DEFENDANT,
              decision: CaseAppealDecision.POSTPONE,
            },
          ],
          defendants: [
            { id: 'd1', defenderName: 'Jón Jónsson' },
            { id: 'd2', defenderName: 'Guðrún Guðmundsdóttir' },
          ],
          appealCase: {
            appealedByRole: UserRole.DEFENDER,
            appealedDate,
          } as AppealCase,
        } as unknown as WorkingCase

        expect(getAppealActorText(workingCase)).toBe(
          `Kært af verjanda ${dateStr}`,
        )
      })

      test('falls back to "Kært af verjanda {date}" when the case has no defender name', () => {
        const workingCase = {
          type: CaseType.CUSTODY,
          appealDecisions: [
            {
              rulingFileId: null,
              partyRole: AppealDecisionPartyRole.DEFENDANT,
              decision: CaseAppealDecision.POSTPONE,
            },
          ],
          defendants: [],
          civilClaimants: [],
          appealCase: {
            appealedByRole: UserRole.DEFENDER,
            appealedDate,
          } as AppealCase,
        } as unknown as WorkingCase

        expect(getAppealActorText(workingCase)).toBe(
          `Kært af verjanda ${dateStr}`,
        )
      })
    })

    describe('indictment case-level appeals', () => {
      test('uses passive form for prosecutor appeal', () => {
        const workingCase = {
          type: CaseType.INDICTMENT,
          appealCase: {
            appealedByRole: UserRole.PROSECUTOR,
            appealedDate,
          } as AppealCase,
        } as WorkingCase

        expect(getAppealActorText(workingCase)).toBe(
          `Kært af ákæranda ${dateStr}`,
        )
      })

      test('uses passive fallback for defender without party match', () => {
        const workingCase = {
          type: CaseType.INDICTMENT,
          defendants: [],
          appealCase: {
            appealedByRole: UserRole.DEFENDER,
            appealedDate,
          } as AppealCase,
        } as unknown as WorkingCase

        expect(getAppealActorText(workingCase)).toBe(
          `Kært af verjanda ${dateStr}`,
        )
      })
    })

    describe('indictment ruling-order appeals', () => {
      test('returns "Kært í þinghaldi {date}" when appealed in court', () => {
        const workingCase = { type: CaseType.INDICTMENT } as WorkingCase
        const appealCase = {
          rulingFileId: 'file-1',
          appealedInCourt: true,
          appealedDate,
        } as AppealCase

        expect(getAppealActorText(workingCase, appealCase)).toBe(
          `Kært í þinghaldi ${dateStr}`,
        )
      })

      test('uses subject-verb form for prosecutor', () => {
        const workingCase = { type: CaseType.INDICTMENT } as WorkingCase
        const appealCase = {
          rulingFileId: 'file-1',
          appealedByRole: UserRole.PROSECUTOR,
          appealedDate,
        } as AppealCase

        expect(getAppealActorText(workingCase, appealCase)).toBe(
          `Ákærandi kærði úrskurðinn ${dateStr}`,
        )
      })

      test('returns "Verjandi {name} kærði úrskurðinn {date}" for confirmed defender', () => {
        const nationalId = '0101011010'
        const workingCase = {
          type: CaseType.INDICTMENT,
          defendants: [
            {
              id: 'defendant-1',
              isDefenderChoiceConfirmed: true,
              defenderNationalId: nationalId,
              defenderName: 'Jón Jónsson',
            } as Defendant,
          ],
        } as WorkingCase
        const appealCase = {
          rulingFileId: 'file-1',
          appealedByRole: UserRole.DEFENDER,
          appealedByDefendantId: 'defendant-1',
          appealedDate,
        } as AppealCase

        expect(getAppealActorText(workingCase, appealCase)).toBe(
          `Verjandi Jón Jónsson kærði úrskurðinn ${dateStr}`,
        )
      })

      test('returns "Lögmaður {name} kærði úrskurðinn {date}" for confirmed civil-claimant lawyer', () => {
        const nationalId = '0303033030'
        const workingCase = {
          type: CaseType.INDICTMENT,
          civilClaimants: [
            {
              id: 'cc-1',
              hasSpokesperson: true,
              isSpokespersonConfirmed: true,
              spokespersonIsLawyer: true,
              spokespersonNationalId: nationalId,
              spokespersonName: 'Anna Önnudóttir',
            } as CivilClaimant,
          ],
        } as WorkingCase
        const appealCase = {
          rulingFileId: 'file-1',
          appealedByRole: UserRole.DEFENDER,
          appealedByCivilClaimantId: 'cc-1',
          appealedDate,
        } as AppealCase

        expect(getAppealActorText(workingCase, appealCase)).toBe(
          `Lögmaður Anna Önnudóttir kærði úrskurðinn ${dateStr}`,
        )
      })

      test('falls back to "Verjandi kærði úrskurðinn {date}" when no party matches', () => {
        const workingCase = {
          type: CaseType.INDICTMENT,
          defendants: [],
        } as unknown as WorkingCase
        const appealCase = {
          rulingFileId: 'file-1',
          appealedByRole: UserRole.DEFENDER,
          appealedDate,
        } as AppealCase

        expect(getAppealActorText(workingCase, appealCase)).toBe(
          `Verjandi kærði úrskurðinn ${dateStr}`,
        )
      })
    })
  })

  describe('applyMergedCaseEntries', () => {
    const entries = (
      mergedCaseId: string,
      value: string,
      id?: string,
    ): CourtSessionString =>
      ({
        id,
        caseId: 'case-1',
        courtSessionId: 'session-1',
        mergedCaseId,
        stringType: CourtSessionStringType.ENTRIES,
        value,
      } as CourtSessionString)

    const edit = (mergedCaseId: string, value: string) => ({
      caseId: 'case-1',
      courtSessionId: 'session-1',
      mergedCaseId,
      value,
    })

    it('appends a row for a merged case that has not been written about', () => {
      expect(
        applyMergedCaseEntries(undefined, edit('merged-1', 'Bókað')),
      ).toEqual([
        {
          caseId: 'case-1',
          courtSessionId: 'session-1',
          mergedCaseId: 'merged-1',
          stringType: CourtSessionStringType.ENTRIES,
          value: 'Bókað',
        },
      ])
    })

    it('updates the existing row of that merged case', () => {
      expect(
        applyMergedCaseEntries(
          [entries('merged-1', 'Bókað', 'string-1')],
          edit('merged-1', 'Leiðrétt'),
        ),
      ).toEqual([entries('merged-1', 'Leiðrétt', 'string-1')])
    })

    it('leaves the rows of other merged cases untouched', () => {
      expect(
        applyMergedCaseEntries(
          [
            entries('merged-1', 'Eitt', 'string-1'),
            entries('merged-2', 'Tvö', 'string-2'),
          ],
          edit('merged-2', 'Tvö, leiðrétt'),
        ),
      ).toEqual([
        entries('merged-1', 'Eitt', 'string-1'),
        entries('merged-2', 'Tvö, leiðrétt', 'string-2'),
      ])
    })

    // Rows appended here have no `id` until the case is refetched. Matching on
    // `id` would make them collide on `undefined`, so an edit to one merged
    // case would overwrite the other's booking.
    it('does not overwrite a sibling row that has no id yet', () => {
      const inserted = applyMergedCaseEntries(
        applyMergedCaseEntries(undefined, edit('merged-1', 'Eitt')),
        edit('merged-2', 'Tvö'),
      )

      expect(
        applyMergedCaseEntries(inserted, edit('merged-1', 'Eitt, leiðrétt')),
      ).toEqual([
        expect.objectContaining({
          mergedCaseId: 'merged-1',
          value: 'Eitt, leiðrétt',
        }),
        expect.objectContaining({ mergedCaseId: 'merged-2', value: 'Tvö' }),
      ])
    })
  })

  describe('reconcileAppealDecisionsForRulingFileChange', () => {
    const decisions = [
      { id: 'd1', rulingFileId: 'file-a' },
      { id: 'd2', rulingFileId: 'file-a' },
      { id: 'd3', rulingFileId: 'other-file' },
    ] as unknown as WorkingCase['appealDecisions']

    it('re-keys the ruling decisions onto the new file on a swap', () => {
      expect(
        reconcileAppealDecisionsForRulingFileChange(
          decisions,
          'file-a',
          'file-b',
        ),
      ).toEqual([
        { id: 'd1', rulingFileId: 'file-b' },
        { id: 'd2', rulingFileId: 'file-b' },
        { id: 'd3', rulingFileId: 'other-file' },
      ])
    })

    it('drops the ruling decisions on removal (no new file)', () => {
      expect(
        reconcileAppealDecisionsForRulingFileChange(decisions, 'file-a', null),
      ).toEqual([{ id: 'd3', rulingFileId: 'other-file' }])
    })

    it('is a no-op when the ruling file is unchanged', () => {
      expect(
        reconcileAppealDecisionsForRulingFileChange(
          decisions,
          'file-a',
          'file-a',
        ),
      ).toBe(decisions)
    })

    it('is a no-op when there was no previous ruling file', () => {
      expect(
        reconcileAppealDecisionsForRulingFileChange(decisions, null, 'file-b'),
      ).toBe(decisions)
    })

    it('handles missing appeal decisions', () => {
      expect(
        reconcileAppealDecisionsForRulingFileChange(
          undefined,
          'file-a',
          'file-b',
        ),
      ).toBeUndefined()
    })
  })

  describe('hasAcceptedRulingOrderInCourt', () => {
    const rulingFileId = 'ruling-file-1'
    const defendantId = 'defendant-1'
    const defenderNationalId = '1234567890'

    const defenceUser = {
      role: UserRole.DEFENDER,
      nationalId: defenderNationalId,
    } as User

    const prosecutionUser = {
      role: UserRole.PROSECUTOR,
      nationalId: '0000000000',
      institution: { type: InstitutionType.POLICE_PROSECUTORS_OFFICE },
    } as User

    const caseWith = (
      decisions: {
        partyRole: AppealDecisionPartyRole
        defendantId?: string
        decision: CaseAppealDecision
      }[],
    ) =>
      ({
        defendants: [
          {
            id: defendantId,
            isDefenderChoiceConfirmed: true,
            defenderNationalId,
          },
        ],
        civilClaimants: [],
        appealDecisions: decisions.map((decision) => ({
          ...decision,
          rulingFileId,
        })),
      } as unknown as WorkingCase)

    it("is true when the defence user's defendant accepted in court", () => {
      const workingCase = caseWith([
        {
          partyRole: AppealDecisionPartyRole.DEFENDANT,
          defendantId,
          decision: CaseAppealDecision.ACCEPT,
        },
      ])

      expect(
        hasAcceptedRulingOrderInCourt(workingCase, defenceUser, rulingFileId),
      ).toBe(true)
    })

    it('is false when the defendant took the deadline (POSTPONE)', () => {
      const workingCase = caseWith([
        {
          partyRole: AppealDecisionPartyRole.DEFENDANT,
          defendantId,
          decision: CaseAppealDecision.POSTPONE,
        },
      ])

      expect(
        hasAcceptedRulingOrderInCourt(workingCase, defenceUser, rulingFileId),
      ).toBe(false)
    })

    it('is true when the prosecution accepted in court', () => {
      const workingCase = caseWith([
        {
          partyRole: AppealDecisionPartyRole.PROSECUTOR,
          decision: CaseAppealDecision.ACCEPT,
        },
      ])

      expect(
        hasAcceptedRulingOrderInCourt(
          workingCase,
          prosecutionUser,
          rulingFileId,
        ),
      ).toBe(true)
    })

    it('is false when the user represents no party on the case', () => {
      const workingCase = caseWith([
        {
          partyRole: AppealDecisionPartyRole.DEFENDANT,
          defendantId,
          decision: CaseAppealDecision.ACCEPT,
        },
      ])
      const otherDefender = {
        role: UserRole.DEFENDER,
        nationalId: '9999999999',
      } as User

      expect(
        hasAcceptedRulingOrderInCourt(workingCase, otherDefender, rulingFileId),
      ).toBe(false)
    })

    it('is false when there is no user', () => {
      const workingCase = caseWith([
        {
          partyRole: AppealDecisionPartyRole.PROSECUTOR,
          decision: CaseAppealDecision.ACCEPT,
        },
      ])

      expect(
        hasAcceptedRulingOrderInCourt(workingCase, undefined, rulingFileId),
      ).toBe(false)
    })
  })

  describe('userHasActiveInCourtAppeal', () => {
    const rulingFileId = 'ruling-file-1'
    const defendantId = 'defendant-1'
    const defenderNationalId = '1234567890'

    const defenceUser = {
      role: UserRole.DEFENDER,
      nationalId: defenderNationalId,
    } as User

    const prosecutionUser = {
      role: UserRole.PROSECUTOR,
      nationalId: '0000000000',
      institution: { type: InstitutionType.POLICE_PROSECUTORS_OFFICE },
    } as User

    const caseWith = (decision: {
      partyRole: AppealDecisionPartyRole
      defendantId?: string
      decision: CaseAppealDecision
      withdrawnDate?: string
    }) =>
      ({
        defendants: [
          {
            id: defendantId,
            isDefenderChoiceConfirmed: true,
            defenderNationalId,
          },
        ],
        civilClaimants: [],
        appealDecisions: [{ ...decision, rulingFileId }],
      } as unknown as WorkingCase)

    it('is true when the defendant appealed in court and has not withdrawn', () => {
      const workingCase = caseWith({
        partyRole: AppealDecisionPartyRole.DEFENDANT,
        defendantId,
        decision: CaseAppealDecision.APPEAL,
      })

      expect(
        userHasActiveInCourtAppeal(workingCase, defenceUser, rulingFileId),
      ).toBe(true)
    })

    it('is false once the defendant has withdrawn', () => {
      const workingCase = caseWith({
        partyRole: AppealDecisionPartyRole.DEFENDANT,
        defendantId,
        decision: CaseAppealDecision.APPEAL,
        withdrawnDate: '2026-06-05T12:00:00.000Z',
      })

      expect(
        userHasActiveInCourtAppeal(workingCase, defenceUser, rulingFileId),
      ).toBe(false)
    })

    it('is false when the party did not appeal (ACCEPT)', () => {
      const workingCase = caseWith({
        partyRole: AppealDecisionPartyRole.DEFENDANT,
        defendantId,
        decision: CaseAppealDecision.ACCEPT,
      })

      expect(
        userHasActiveInCourtAppeal(workingCase, defenceUser, rulingFileId),
      ).toBe(false)
    })

    it('is true when the prosecution appealed in court', () => {
      const workingCase = caseWith({
        partyRole: AppealDecisionPartyRole.PROSECUTOR,
        decision: CaseAppealDecision.APPEAL,
      })

      expect(
        userHasActiveInCourtAppeal(workingCase, prosecutionUser, rulingFileId),
      ).toBe(true)
    })

    it('is false when there is no user', () => {
      const workingCase = caseWith({
        partyRole: AppealDecisionPartyRole.PROSECUTOR,
        decision: CaseAppealDecision.APPEAL,
      })

      expect(
        userHasActiveInCourtAppeal(workingCase, undefined, rulingFileId),
      ).toBe(false)
    })

    it('is true when one of several represented clients still has a standing appeal', () => {
      const otherDefendantId = 'defendant-2'
      // The defender represents two defendants: the first accepted in court,
      // the second appealed and has not withdrawn. Resolving across all
      // represented parties, the defender may still withdraw.
      const workingCase = {
        defendants: [
          {
            id: defendantId,
            isDefenderChoiceConfirmed: true,
            defenderNationalId,
          },
          {
            id: otherDefendantId,
            isDefenderChoiceConfirmed: true,
            defenderNationalId,
          },
        ],
        civilClaimants: [],
        appealDecisions: [
          {
            partyRole: AppealDecisionPartyRole.DEFENDANT,
            defendantId,
            decision: CaseAppealDecision.ACCEPT,
            rulingFileId,
          },
          {
            partyRole: AppealDecisionPartyRole.DEFENDANT,
            defendantId: otherDefendantId,
            decision: CaseAppealDecision.APPEAL,
            rulingFileId,
          },
        ],
      } as unknown as WorkingCase

      expect(
        userHasActiveInCourtAppeal(workingCase, defenceUser, rulingFileId),
      ).toBe(true)
    })
  })

  describe('isCurrentAppellantRepresentative', () => {
    it('is true for the current confirmed defender of the appellant defendant', () => {
      const workingCase = {
        defendants: [
          {
            id: 'd-1',
            isDefenderChoiceConfirmed: true,
            defenderNationalId: '0101011010',
          },
        ],
      } as WorkingCase
      const appealCase = { appealedByDefendantId: 'd-1' } as AppealCase

      expect(
        isCurrentAppellantRepresentative(workingCase, appealCase, '0101011010'),
      ).toBe(true)
    })

    it('is false for a different national id (survives a defender swap)', () => {
      const workingCase = {
        defendants: [
          {
            id: 'd-1',
            isDefenderChoiceConfirmed: true,
            defenderNationalId: 'new-defender',
          },
        ],
      } as unknown as WorkingCase
      const appealCase = { appealedByDefendantId: 'd-1' } as AppealCase

      // The old (frozen) defender no longer matches; only the current one does.
      expect(
        isCurrentAppellantRepresentative(
          workingCase,
          appealCase,
          'old-defender',
        ),
      ).toBe(false)
      expect(
        isCurrentAppellantRepresentative(
          workingCase,
          appealCase,
          'new-defender',
        ),
      ).toBe(true)
    })

    it('is true for the current confirmed spokesperson of the appellant civil claimant', () => {
      const workingCase = {
        civilClaimants: [
          {
            id: 'cc-1',
            hasSpokesperson: true,
            isSpokespersonConfirmed: true,
            spokespersonNationalId: '0303033030',
          },
        ],
      } as unknown as WorkingCase
      const appealCase = { appealedByCivilClaimantId: 'cc-1' } as AppealCase

      expect(
        isCurrentAppellantRepresentative(workingCase, appealCase, '0303033030'),
      ).toBe(true)
    })

    it('is false when there is no appellant party or no user', () => {
      const workingCase = { defendants: [] } as unknown as WorkingCase

      expect(
        isCurrentAppellantRepresentative(workingCase, {} as AppealCase, '123'),
      ).toBe(false)
      expect(
        isCurrentAppellantRepresentative(
          workingCase,
          { appealedByDefendantId: 'd-1' } as AppealCase,
          undefined,
        ),
      ).toBe(false)
    })
  })

  describe('isAppealFileCategoryVisible', () => {
    const courtOfAppealsUser = {
      role: UserRole.COURT_OF_APPEALS_JUDGE,
      institution: { type: InstitutionType.COURT_OF_APPEALS },
    } as User
    const otherUser = {
      role: UserRole.DISTRICT_COURT_JUDGE,
      institution: { type: InstitutionType.DISTRICT_COURT },
    } as User

    const file = (
      category: CaseFileCategory,
      extra: Partial<CaseFile> = {},
    ): CaseFile => ({ id: 'f', category, ...extra } as CaseFile)

    describe('briefs — appellant role', () => {
      test('shows prosecutor brief when prosecutor appealed', () => {
        const workingCase = { type: CaseType.CUSTODY } as WorkingCase
        const appealCase = {
          appealedByRole: UserRole.PROSECUTOR,
        } as AppealCase

        expect(
          isAppealFileCategoryVisible(
            workingCase,
            appealCase,
            file(CaseFileCategory.PROSECUTOR_APPEAL_BRIEF),
            otherUser,
          ),
        ).toBe(true)
      })

      test('hides prosecutor brief when defender appealed', () => {
        const workingCase = { type: CaseType.CUSTODY } as WorkingCase
        const appealCase = {
          appealedByRole: UserRole.DEFENDER,
        } as AppealCase

        expect(
          isAppealFileCategoryVisible(
            workingCase,
            appealCase,
            file(CaseFileCategory.PROSECUTOR_APPEAL_BRIEF),
            otherUser,
          ),
        ).toBe(false)
      })

      test('shows defendant brief when defender appealed', () => {
        const workingCase = { type: CaseType.CUSTODY } as WorkingCase
        const appealCase = {
          appealedByRole: UserRole.DEFENDER,
        } as AppealCase

        expect(
          isAppealFileCategoryVisible(
            workingCase,
            appealCase,
            file(CaseFileCategory.DEFENDANT_APPEAL_BRIEF_CASE_FILE),
            otherUser,
          ),
        ).toBe(true)
      })

      test('hides defendant brief when prosecutor appealed', () => {
        const workingCase = { type: CaseType.CUSTODY } as WorkingCase
        const appealCase = {
          appealedByRole: UserRole.PROSECUTOR,
        } as AppealCase

        expect(
          isAppealFileCategoryVisible(
            workingCase,
            appealCase,
            file(CaseFileCategory.DEFENDANT_APPEAL_BRIEF),
            otherUser,
          ),
        ).toBe(false)
      })

      test("indictment: shows defendant brief when the appellant is the file's defendant", () => {
        const workingCase = {
          type: CaseType.INDICTMENT,
          defendants: [{ id: 'd-1' } as Defendant],
        } as WorkingCase
        const appealCase = {
          appealedByRole: UserRole.DEFENDER,
          appealedByDefendantId: 'd-1',
        } as AppealCase

        expect(
          isAppealFileCategoryVisible(
            workingCase,
            appealCase,
            file(CaseFileCategory.DEFENDANT_APPEAL_BRIEF, {
              defendantId: 'd-1',
            }),
            otherUser,
          ),
        ).toBe(true)
      })

      test('indictment: hides defendant brief when the appellant is a different defendant', () => {
        const workingCase = {
          type: CaseType.INDICTMENT,
          defendants: [{ id: 'd-1' } as Defendant, { id: 'd-2' } as Defendant],
        } as WorkingCase
        const appealCase = {
          appealedByRole: UserRole.DEFENDER,
          appealedByDefendantId: 'd-1',
        } as AppealCase

        // d-2's brief should be hidden — appellant is d-1.
        expect(
          isAppealFileCategoryVisible(
            workingCase,
            appealCase,
            file(CaseFileCategory.DEFENDANT_APPEAL_BRIEF, {
              defendantId: 'd-2',
            }),
            otherUser,
          ),
        ).toBe(false)
      })

      test("indictment: shows defendant brief when the appellant is the file's civil claimant", () => {
        const workingCase = {
          type: CaseType.INDICTMENT,
          civilClaimants: [{ id: 'cc-1' } as CivilClaimant],
        } as WorkingCase
        const appealCase = {
          appealedByRole: UserRole.DEFENDER,
          appealedByCivilClaimantId: 'cc-1',
        } as AppealCase

        expect(
          isAppealFileCategoryVisible(
            workingCase,
            appealCase,
            file(CaseFileCategory.DEFENDANT_APPEAL_BRIEF_CASE_FILE, {
              civilClaimantId: 'cc-1',
            }),
            otherUser,
          ),
        ).toBe(true)
      })
    })

    describe('statements — request cases (per defendant)', () => {
      const appealCase = {
        defendantStatementDates: [
          { defendantId: 'd-1', statementDate: '2026-04-01T12:00:00.000Z' },
        ],
      } as AppealCase

      test("shows a defence statement once its defendant's statement is sent", () => {
        const workingCase = { type: CaseType.CUSTODY } as WorkingCase

        expect(
          isAppealFileCategoryVisible(
            workingCase,
            appealCase,
            file(CaseFileCategory.DEFENDANT_APPEAL_STATEMENT, {
              defendantId: 'd-1',
            }),
            otherUser,
          ),
        ).toBe(true)
      })

      test("hides another defendant's statement that has not been sent", () => {
        const workingCase = { type: CaseType.CUSTODY } as WorkingCase

        expect(
          isAppealFileCategoryVisible(
            workingCase,
            appealCase,
            file(CaseFileCategory.DEFENDANT_APPEAL_STATEMENT, {
              defendantId: 'd-2',
            }),
            otherUser,
          ),
        ).toBe(false)
      })

      test('shows a statement filed for the whole defence once any defence statement is sent', () => {
        const workingCase = { type: CaseType.CUSTODY } as WorkingCase

        expect(
          isAppealFileCategoryVisible(
            workingCase,
            appealCase,
            file(CaseFileCategory.DEFENDANT_APPEAL_STATEMENT),
            otherUser,
          ),
        ).toBe(true)
      })

      test('hides a statement filed for the whole defence before any defence statement is sent', () => {
        const workingCase = { type: CaseType.CUSTODY } as WorkingCase

        expect(
          isAppealFileCategoryVisible(
            workingCase,
            {} as AppealCase,
            file(CaseFileCategory.DEFENDANT_APPEAL_STATEMENT),
            otherUser,
          ),
        ).toBe(false)
      })

      test('shows prosecutor statement when prosecutorStatementDate is set', () => {
        const workingCase = { type: CaseType.CUSTODY } as WorkingCase
        const appealCase = {
          prosecutorStatementDate: '2026-04-01T12:00:00.000Z',
        } as AppealCase

        expect(
          isAppealFileCategoryVisible(
            workingCase,
            appealCase,
            file(CaseFileCategory.PROSECUTOR_APPEAL_STATEMENT_CASE_FILE),
            otherUser,
          ),
        ).toBe(true)
      })
    })

    describe('statements — indictment cases (per-party gate)', () => {
      test('shows defendant statement when that defendant has submitted', () => {
        const workingCase = { type: CaseType.INDICTMENT } as WorkingCase
        const appealCase = {
          defendantStatementDates: [
            { defendantId: 'd-1', statementDate: '2026-04-01T12:00:00.000Z' },
          ],
        } as AppealCase

        expect(
          isAppealFileCategoryVisible(
            workingCase,
            appealCase,
            file(CaseFileCategory.DEFENDANT_APPEAL_STATEMENT, {
              defendantId: 'd-1',
            }),
            otherUser,
          ),
        ).toBe(true)
      })

      test('hides defendant statement when that defendant has NOT submitted', () => {
        const workingCase = { type: CaseType.INDICTMENT } as WorkingCase
        const appealCase = {
          defendantStatementDates: [
            { defendantId: 'd-1', statementDate: '2026-04-01T12:00:00.000Z' },
          ],
        } as AppealCase

        expect(
          isAppealFileCategoryVisible(
            workingCase,
            appealCase,
            file(CaseFileCategory.DEFENDANT_APPEAL_STATEMENT, {
              defendantId: 'd-2',
            }),
            otherUser,
          ),
        ).toBe(false)
      })

      test('shows civil-claimant statement when that claimant has submitted', () => {
        const workingCase = { type: CaseType.INDICTMENT } as WorkingCase
        const appealCase = {
          civilClaimantStatementDates: [
            {
              civilClaimantId: 'cc-1',
              statementDate: '2026-04-01T12:00:00.000Z',
            },
          ],
        } as AppealCase

        expect(
          isAppealFileCategoryVisible(
            workingCase,
            appealCase,
            file(CaseFileCategory.DEFENDANT_APPEAL_STATEMENT_CASE_FILE, {
              civilClaimantId: 'cc-1',
            }),
            otherUser,
          ),
        ).toBe(true)
      })

      test('hides defence statement file with no party id attached', () => {
        const workingCase = { type: CaseType.INDICTMENT } as WorkingCase
        const appealCase = {
          defendantStatementDates: [
            { defendantId: 'd-1', statementDate: '2026-04-01T12:00:00.000Z' },
          ],
        } as AppealCase

        expect(
          isAppealFileCategoryVisible(
            workingCase,
            appealCase,
            file(CaseFileCategory.DEFENDANT_APPEAL_STATEMENT),
            otherUser,
          ),
        ).toBe(false)
      })
    })

    describe('APPEAL_RULING and APPEAL_COURT_RECORD', () => {
      test('shows APPEAL_COURT_RECORD to all parties at COMPLETED', () => {
        const workingCase = { type: CaseType.CUSTODY } as WorkingCase
        const appealCase = {
          appealState: AppealCaseState.COMPLETED,
        } as AppealCase

        expect(
          isAppealFileCategoryVisible(
            workingCase,
            appealCase,
            file(CaseFileCategory.APPEAL_COURT_RECORD),
            otherUser,
          ),
        ).toBe(true)
      })

      test('hides APPEAL_COURT_RECORD pre-COMPLETED to non-Court-of-Appeals users', () => {
        const workingCase = { type: CaseType.CUSTODY } as WorkingCase
        const appealCase = {
          appealState: AppealCaseState.RECEIVED,
        } as AppealCase

        expect(
          isAppealFileCategoryVisible(
            workingCase,
            appealCase,
            file(CaseFileCategory.APPEAL_COURT_RECORD),
            otherUser,
          ),
        ).toBe(false)
      })

      test('shows APPEAL_RULING to Court of Appeals at any state', () => {
        const workingCase = { type: CaseType.CUSTODY } as WorkingCase
        const appealCase = {
          appealState: AppealCaseState.APPEALED,
        } as AppealCase

        expect(
          isAppealFileCategoryVisible(
            workingCase,
            appealCase,
            file(CaseFileCategory.APPEAL_RULING),
            courtOfAppealsUser,
          ),
        ).toBe(true)
      })
    })

    describe('free-form *_APPEAL_CASE_FILE', () => {
      test('shows PROSECUTOR_APPEAL_CASE_FILE to prosecutors in request cases', () => {
        const workingCase = { type: CaseType.CUSTODY } as WorkingCase
        const appealCase = {} as AppealCase
        const prosecutor = { role: UserRole.PROSECUTOR } as User

        expect(
          isAppealFileCategoryVisible(
            workingCase,
            appealCase,
            file(CaseFileCategory.PROSECUTOR_APPEAL_CASE_FILE),
            prosecutor,
          ),
        ).toBe(true)
      })

      test('hides PROSECUTOR_APPEAL_CASE_FILE from defenders in request cases', () => {
        const workingCase = { type: CaseType.CUSTODY } as WorkingCase
        const appealCase = {} as AppealCase
        const defender = { role: UserRole.DEFENDER } as User

        expect(
          isAppealFileCategoryVisible(
            workingCase,
            appealCase,
            file(CaseFileCategory.PROSECUTOR_APPEAL_CASE_FILE),
            defender,
          ),
        ).toBe(false)
      })

      test('shows PROSECUTOR_APPEAL_CASE_FILE to defenders in indictment cases', () => {
        const workingCase = { type: CaseType.INDICTMENT } as WorkingCase
        const appealCase = {} as AppealCase
        const defender = { role: UserRole.DEFENDER } as User

        expect(
          isAppealFileCategoryVisible(
            workingCase,
            appealCase,
            file(CaseFileCategory.PROSECUTOR_APPEAL_CASE_FILE),
            defender,
          ),
        ).toBe(true)
      })

      test('shows DEFENDANT_APPEAL_CASE_FILE always', () => {
        const workingCase = { type: CaseType.CUSTODY } as WorkingCase
        const appealCase = {} as AppealCase

        expect(
          isAppealFileCategoryVisible(
            workingCase,
            appealCase,
            file(CaseFileCategory.DEFENDANT_APPEAL_CASE_FILE),
            otherUser,
          ),
        ).toBe(true)
      })
    })

    describe('rulingFileId scoping', () => {
      test('shows ruling-order file when its rulingFileId matches the appeal-case row', () => {
        const workingCase = { type: CaseType.INDICTMENT } as WorkingCase
        const appealCase = {
          rulingFileId: 'ruling-1',
          appealedByRole: UserRole.PROSECUTOR,
        } as AppealCase

        expect(
          isAppealFileCategoryVisible(
            workingCase,
            appealCase,
            file(CaseFileCategory.PROSECUTOR_APPEAL_BRIEF, {
              rulingFileId: 'ruling-1',
            }),
            otherUser,
          ),
        ).toBe(true)
      })

      test('hides ruling-order file when its rulingFileId points to a different appeal', () => {
        const workingCase = { type: CaseType.INDICTMENT } as WorkingCase
        const appealCase = {
          rulingFileId: 'ruling-1',
          appealedByRole: UserRole.PROSECUTOR,
        } as AppealCase

        expect(
          isAppealFileCategoryVisible(
            workingCase,
            appealCase,
            file(CaseFileCategory.PROSECUTOR_APPEAL_BRIEF, {
              rulingFileId: 'ruling-2',
            }),
            otherUser,
          ),
        ).toBe(false)
      })

      test('hides ruling-order file from a case-level appeal-case row', () => {
        const workingCase = { type: CaseType.INDICTMENT } as WorkingCase
        const appealCase = {
          appealedByRole: UserRole.PROSECUTOR,
        } as AppealCase

        expect(
          isAppealFileCategoryVisible(
            workingCase,
            appealCase,
            file(CaseFileCategory.PROSECUTOR_APPEAL_BRIEF, {
              rulingFileId: 'ruling-1',
            }),
            otherUser,
          ),
        ).toBe(false)
      })

      test('hides case-level file from a ruling-order appeal-case row', () => {
        const workingCase = { type: CaseType.INDICTMENT } as WorkingCase
        const appealCase = {
          rulingFileId: 'ruling-1',
          appealedByRole: UserRole.PROSECUTOR,
        } as AppealCase

        expect(
          isAppealFileCategoryVisible(
            workingCase,
            appealCase,
            file(CaseFileCategory.PROSECUTOR_APPEAL_BRIEF),
            otherUser,
          ),
        ).toBe(false)
      })
    })

    test('returns false when no appealCase row is provided', () => {
      const workingCase = { type: CaseType.CUSTODY } as WorkingCase

      expect(
        isAppealFileCategoryVisible(
          workingCase,
          undefined,
          file(CaseFileCategory.PROSECUTOR_APPEAL_BRIEF),
          otherUser,
        ),
      ).toBe(false)
    })
  })

  describe('isMatchingAppealCourtFile', () => {
    test('matches a case level appeal file when no ruling file id is given', () => {
      expect(
        isMatchingAppealCourtFile(
          { category: CaseFileCategory.APPEAL_RULING, rulingFileId: null },
          CaseFileCategory.APPEAL_RULING,
          undefined,
        ),
      ).toBe(true)
    })

    test('matches a ruling order appeal file with the same ruling file id', () => {
      expect(
        isMatchingAppealCourtFile(
          {
            category: CaseFileCategory.APPEAL_RULING,
            rulingFileId: 'ruling-1',
          },
          CaseFileCategory.APPEAL_RULING,
          'ruling-1',
        ),
      ).toBe(true)
    })

    test('does not match a ruling order appeal file on a case level appeal', () => {
      expect(
        isMatchingAppealCourtFile(
          {
            category: CaseFileCategory.APPEAL_RULING,
            rulingFileId: 'ruling-1',
          },
          CaseFileCategory.APPEAL_RULING,
          null,
        ),
      ).toBe(false)
    })

    test('does not match a case level appeal file on a ruling order appeal', () => {
      expect(
        isMatchingAppealCourtFile(
          { category: CaseFileCategory.APPEAL_RULING, rulingFileId: null },
          CaseFileCategory.APPEAL_RULING,
          'ruling-1',
        ),
      ).toBe(false)
    })

    test('does not match a file belonging to another ruling order appeal', () => {
      expect(
        isMatchingAppealCourtFile(
          {
            category: CaseFileCategory.APPEAL_RULING,
            rulingFileId: 'ruling-1',
          },
          CaseFileCategory.APPEAL_RULING,
          'ruling-2',
        ),
      ).toBe(false)
    })

    test('does not match another category on the same appeal', () => {
      expect(
        isMatchingAppealCourtFile(
          {
            category: CaseFileCategory.APPEAL_COURT_RECORD,
            rulingFileId: 'ruling-1',
          },
          CaseFileCategory.APPEAL_RULING,
          'ruling-1',
        ),
      ).toBe(false)
    })

    test('does not match a file without a category', () => {
      expect(
        isMatchingAppealCourtFile(
          {},
          CaseFileCategory.APPEAL_RULING,
          undefined,
        ),
      ).toBe(false)
    })
  })
})

// A ruling order pronounced orally exists as a case file from the moment it is
// pronounced, but has no document until the district court writes it up. The
// court record therefore offers it as its own choice rather than as one of the
// documents on the case.
describe('rulingOrderChoices', () => {
  const sessionId = 'court-session-1'
  const otherSessionId = 'court-session-2'

  const writtenRuling = {
    id: 'written',
    category: CaseFileCategory.COURT_INDICTMENT_RULING_ORDER,
    key: 'case/file/urskurdur.pdf',
  } as CaseFile

  const pronouncedOrally = {
    id: 'oral',
    category: CaseFileCategory.COURT_INDICTMENT_RULING_ORDER,
    isPronouncedOrally: true,
    key: '',
  } as CaseFile

  const otherFile = {
    id: 'other',
    category: CaseFileCategory.COURT_RECORD,
    key: 'case/file/thingbok.pdf',
  } as CaseFile

  const makeCase = (
    caseFiles: CaseFile[],
    courtSessions: { id: string; rulingFileId?: string | null }[] = [],
  ) => ({ caseFiles, courtSessions } as unknown as WorkingCase)

  it('offers only written rulings as documents to pick', () => {
    const { files } = rulingOrderChoices(
      makeCase([writtenRuling, pronouncedOrally, otherFile]),
      { id: sessionId, rulingFileId: null },
    )

    expect(files).toEqual([writtenRuling])
  })

  it('offers a ruling pronounced orally as a document once written up', () => {
    const writtenUp = { ...pronouncedOrally, key: 'case/file/oral.pdf' }

    const { files } = rulingOrderChoices(makeCase([writtenUp]), {
      id: sessionId,
      rulingFileId: null,
    })

    expect(files).toEqual([writtenUp])
  })

  it('marks rulings another session pronounces as taken', () => {
    const { takenIds } = rulingOrderChoices(
      makeCase(
        [writtenRuling],
        [
          { id: sessionId, rulingFileId: null },
          { id: otherSessionId, rulingFileId: writtenRuling.id },
        ],
      ),
      { id: sessionId, rulingFileId: null },
    )

    expect(takenIds.has(writtenRuling.id)).toBe(true)
  })

  it('does not mark the session own ruling as taken', () => {
    const { takenIds } = rulingOrderChoices(
      makeCase(
        [writtenRuling],
        [{ id: sessionId, rulingFileId: writtenRuling.id }],
      ),
      { id: sessionId, rulingFileId: writtenRuling.id },
    )

    expect(takenIds.has(writtenRuling.id)).toBe(false)
  })

  it('resolves the session own orally pronounced ruling', () => {
    const { pronouncedOrally: resolved } = rulingOrderChoices(
      makeCase([pronouncedOrally]),
      { id: sessionId, rulingFileId: pronouncedOrally.id },
    )

    expect(resolved).toBe(pronouncedOrally)
  })

  // The whole point of deriving it from the session's own ruling: a correction
  // must not be offered a second oral ruling, which would detach the document
  // the court wrote up for the first and the appeal made against it.
  it('keeps resolving it once it has been written up', () => {
    const writtenUp = { ...pronouncedOrally, key: 'case/file/oral.pdf' }

    const { pronouncedOrally: resolved } = rulingOrderChoices(
      makeCase([writtenUp]),
      { id: sessionId, rulingFileId: writtenUp.id },
    )

    expect(resolved).toBe(writtenUp)
  })

  // Once written up, the session's own oral ruling is a document like any other
  // - it must not also be offered as a written ruling, or the same file renders
  // as two checked radios in one group.
  it('offers a written-up oral ruling only as the oral one', () => {
    const writtenUp = { ...pronouncedOrally, key: 'case/file/oral.pdf' }

    const { files, pronouncedOrally: resolved } = rulingOrderChoices(
      makeCase([writtenRuling, writtenUp]),
      { id: sessionId, rulingFileId: writtenUp.id },
    )

    expect(resolved).toBe(writtenUp)
    expect(files).toEqual([writtenRuling])
  })

  it('still offers a written-up oral ruling of another session as a document', () => {
    const writtenUp = { ...pronouncedOrally, key: 'case/file/oral.pdf' }

    const { files, pronouncedOrally: resolved } = rulingOrderChoices(
      makeCase(
        [writtenUp],
        [{ id: otherSessionId, rulingFileId: writtenUp.id }],
      ),
      { id: sessionId, rulingFileId: null },
    )

    expect(resolved).toBeUndefined()
    expect(files).toEqual([writtenUp])
  })

  it('resolves nothing when the session pronounces a written ruling', () => {
    const { pronouncedOrally: resolved } = rulingOrderChoices(
      makeCase([writtenRuling, pronouncedOrally]),
      { id: sessionId, rulingFileId: writtenRuling.id },
    )

    expect(resolved).toBeUndefined()
  })

  it('resolves nothing when the session pronounces no ruling', () => {
    const { pronouncedOrally: resolved } = rulingOrderChoices(
      makeCase([pronouncedOrally]),
      { id: sessionId, rulingFileId: null },
    )

    expect(resolved).toBeUndefined()
  })
})

describe('revertCaseLevelAppealDecision', () => {
  const prosecutorDecision = {
    partyRole: AppealDecisionPartyRole.PROSECUTOR,
    rulingFileId: null,
    decision: CaseAppealDecision.ACCEPT,
  } as NonNullable<WorkingCase['appealDecisions']>[number]
  const defendantDecision = {
    partyRole: AppealDecisionPartyRole.DEFENDANT,
    rulingFileId: null,
    decision: CaseAppealDecision.POSTPONE,
  } as NonNullable<WorkingCase['appealDecisions']>[number]
  const rulingOrderDecision = {
    partyRole: AppealDecisionPartyRole.DEFENDANT,
    rulingFileId: 'ruling_file_id',
    decision: CaseAppealDecision.APPEAL,
  } as NonNullable<WorkingCase['appealDecisions']>[number]

  it('puts the previous row back for the party', () => {
    const optimistic = [
      prosecutorDecision,
      { ...defendantDecision, decision: CaseAppealDecision.APPEAL },
    ]

    const result = revertCaseLevelAppealDecision(
      optimistic,
      [prosecutorDecision, defendantDecision],
      { partyRole: AppealDecisionPartyRole.DEFENDANT },
    )

    expect(result).toEqual(
      expect.arrayContaining([prosecutorDecision, defendantDecision]),
    )
    expect(result).toHaveLength(2)
  })

  it('drops the row when the party had none before', () => {
    const result = revertCaseLevelAppealDecision(
      [prosecutorDecision, defendantDecision],
      [prosecutorDecision],
      { partyRole: AppealDecisionPartyRole.DEFENDANT },
    )

    expect(result).toEqual([prosecutorDecision])
  })

  it('leaves the other party and ruling-order rows alone', () => {
    const otherPartyUpdated = {
      ...prosecutorDecision,
      decision: CaseAppealDecision.APPEAL,
    }

    const result = revertCaseLevelAppealDecision(
      [otherPartyUpdated, rulingOrderDecision, defendantDecision],
      [prosecutorDecision, rulingOrderDecision],
      { partyRole: AppealDecisionPartyRole.DEFENDANT },
    )

    expect(result).toEqual([otherPartyUpdated, rulingOrderDecision])
  })
})

describe('withCaseLevelAppealDecision', () => {
  const collective = {
    partyRole: AppealDecisionPartyRole.DEFENDANT,
    rulingFileId: null,
    decision: CaseAppealDecision.POSTPONE,
    announcement: 'Varnaraðili tekur sér frest',
  } as NonNullable<WorkingCase['appealDecisions']>[number]

  it("starts a defendant's own row from the legacy collective row", () => {
    const result = withCaseLevelAppealDecision(
      [collective],
      { partyRole: AppealDecisionPartyRole.DEFENDANT, defendantId: 'd1' },
      { announcement: 'Ný bókun' },
    )

    expect(result).toEqual([
      collective,
      expect.objectContaining({
        partyRole: AppealDecisionPartyRole.DEFENDANT,
        defendantId: 'd1',
        decision: CaseAppealDecision.POSTPONE,
        announcement: 'Ný bókun',
      }),
    ])
  })

  it("updates a defendant's own row in place and leaves the others", () => {
    const own = {
      ...collective,
      defendantId: 'd1',
      decision: CaseAppealDecision.ACCEPT,
    }

    const result = withCaseLevelAppealDecision(
      [collective, own],
      { partyRole: AppealDecisionPartyRole.DEFENDANT, defendantId: 'd1' },
      { decision: CaseAppealDecision.APPEAL },
    )

    expect(result).toEqual([
      collective,
      { ...own, decision: CaseAppealDecision.APPEAL },
    ])
  })
})

describe('formatDefenceAppealDecisions', () => {
  const row = (
    defendantId: string | null,
    decision: CaseAppealDecision,
    announcement?: string,
  ) =>
    ({
      partyRole: AppealDecisionPartyRole.DEFENDANT,
      rulingFileId: null,
      defendantId,
      decision,
      announcement,
    } as NonNullable<WorkingCase['appealDecisions']>[number])

  const defendants = [
    { id: 'd1', name: 'Jón Jónsson' },
    { id: 'd2', name: 'Gunnar' },
  ] as WorkingCase['defendants']

  const one = defendants?.slice(0, 1)

  it('writes a line for each defendant, named, when there are several', () => {
    expect(
      formatDefenceAppealDecisions({
        defendants,
        appealDecisions: [
          row('d1', CaseAppealDecision.APPEAL, 'Bókun A.'),
          row('d2', CaseAppealDecision.POSTPONE),
        ],
      }),
    ).toEqual([
      'Varnaraðili Jón Jónsson lýsir því yfir að hann kæri úrskurðinn til Landsréttar. Bókun A.',
      'Varnaraðili Gunnar lýsir því yfir að hann taki sér lögbundinn kærufrest.',
    ])
  })

  // Never one plural line for them all, even when they decided alike
  it('keeps a line for each defendant when they decided alike', () => {
    expect(
      formatDefenceAppealDecisions({
        defendants,
        appealDecisions: [
          row('d1', CaseAppealDecision.ACCEPT),
          row('d2', CaseAppealDecision.ACCEPT, 'Bókun.'),
        ],
      }),
    ).toEqual([
      'Varnaraðili Jón Jónsson unir úrskurðinum.',
      'Varnaraðili Gunnar unir úrskurðinum. Bókun.',
    ])
  })

  it.each([
    [
      CaseAppealDecision.APPEAL,
      'Varnaraðili lýsir því yfir að hann kæri úrskurðinn til Landsréttar. Bókun.',
    ],
    [CaseAppealDecision.ACCEPT, 'Varnaraðili unir úrskurðinum. Bókun.'],
    [
      CaseAppealDecision.POSTPONE,
      'Varnaraðili lýsir því yfir að hann taki sér lögbundinn kærufrest. Bókun.',
    ],
    [CaseAppealDecision.NOT_APPLICABLE, 'Bókun.'],
  ])('does not name a single defendant (%s)', (decision, line) => {
    expect(
      formatDefenceAppealDecisions({
        defendants: one,
        appealDecisions: [row('d1', decision, 'Bókun.')],
      }),
    ).toEqual([line])
  })

  // "Á ekki við" has no text of its own, so with several defendants the name
  // says whose statement the line is.
  it('names the defendant of a statement that has no decision text', () => {
    expect(
      formatDefenceAppealDecisions({
        defendants,
        appealDecisions: [
          row('d1', CaseAppealDecision.NOT_APPLICABLE),
          row('d2', CaseAppealDecision.NOT_APPLICABLE, 'Var ekki viðstaddur.'),
        ],
      }),
    ).toEqual(['Varnaraðili Gunnar: Var ekki viðstaddur.'])
  })

  it("reads a legacy collective decision as every defendant's", () => {
    expect(
      formatDefenceAppealDecisions({
        defendants: defendants?.slice(0, 1),
        appealDecisions: [row(null, CaseAppealDecision.ACCEPT, 'Bókun.')],
      }),
    ).toEqual(['Varnaraðili unir úrskurðinum. Bókun.'])
  })

  it('leaves out a defendant with nothing recorded', () => {
    expect(
      formatDefenceAppealDecisions({ defendants, appealDecisions: [] }),
    ).toEqual([])
  })
})

describe('getDefenceUserPartyIds', () => {
  const defender = {
    role: UserRole.DEFENDER,
    nationalId: '0101302989',
  } as User

  describe('request cases', () => {
    const workingCase = {
      type: CaseType.CUSTODY,
      defendants: [
        { id: 'other_id', defenderNationalId: '0909713459' },
        { id: 'own_id', defenderNationalId: '0101302989' },
        { id: 'own_id_2', defenderNationalId: '0101302989' },
      ],
    } as WorkingCase

    it("resolves the defender's first defendant without confirmation", () => {
      expect(getDefenceUserPartyIds(workingCase, defender)).toEqual({
        defendantId: 'own_id',
      })
    })

    it("resolves every defendant of the defender, and no one else's", () => {
      expect(getDefenceUserMatchingPartyIds(workingCase, defender)).toEqual([
        { defendantId: 'own_id' },
        { defendantId: 'own_id_2' },
      ])
    })
  })

  it('resolves a district-confirmed defendant', () => {
    expect(
      getDefenceUserPartyIds(
        {
          type: CaseType.INDICTMENT,
          defendants: [
            {
              id: 'defendant_id',
              isDefenderChoiceConfirmed: true,
              defenderNationalId: '0101302989',
            },
          ],
        } as WorkingCase,
        defender,
      ),
    ).toEqual({ defendantId: 'defendant_id' })
  })

  it('resolves an appeal-confirmed defendant without district confirmation', () => {
    expect(
      getDefenceUserPartyIds(
        {
          type: CaseType.INDICTMENT,
          defendants: [
            {
              id: 'defendant_id',
              isAppealDefenderConfirmed: true,
              appealDefenderNationalId: '0101302989',
            },
          ],
        } as WorkingCase,
        defender,
      ),
    ).toEqual({ defendantId: 'defendant_id' })
  })

  it('resolves an appeal-confirmed civil claimant spokesperson', () => {
    expect(
      getDefenceUserPartyIds(
        {
          type: CaseType.INDICTMENT,
          civilClaimants: [
            {
              id: 'claimant_id',
              isAppealSpokespersonConfirmed: true,
              appealSpokespersonNationalId: '0101302989',
            },
          ],
        } as WorkingCase,
        defender,
      ),
    ).toEqual({ civilClaimantId: 'claimant_id' })
  })

  it('requires hasSpokesperson for a district civil claimant spokesperson', () => {
    expect(
      getDefenceUserPartyIds(
        {
          type: CaseType.INDICTMENT,
          civilClaimants: [
            {
              id: 'claimant_id',
              isSpokespersonConfirmed: true,
              spokespersonNationalId: '0101302989',
            },
          ],
        } as WorkingCase,
        defender,
      ),
    ).toEqual({})
  })

  it('ignores a waived appeal defender', () => {
    expect(
      getDefenceUserPartyIds(
        {
          type: CaseType.INDICTMENT,
          defendants: [
            {
              id: 'defendant_id',
              isAppealDefenderConfirmed: true,
              isAppealDefenderWaived: true,
              appealDefenderNationalId: '0101302989',
            },
          ],
        } as WorkingCase,
        defender,
      ),
    ).toEqual({})
  })

  it('lists every defendant and civil claimant the defender is confirmed for', () => {
    expect(
      getDefenceUserMatchingPartyIds(
        {
          type: CaseType.INDICTMENT,
          defendants: [
            {
              id: 'district_client',
              isDefenderChoiceConfirmed: true,
              defenderNationalId: '0101302989',
            },
            {
              id: 'appeal_client',
              isAppealDefenderConfirmed: true,
              appealDefenderNationalId: '0101302989',
            },
          ],
          civilClaimants: [
            {
              id: 'claimant_id',
              hasSpokesperson: true,
              isSpokespersonConfirmed: true,
              spokespersonNationalId: '0101302989',
            },
          ],
        } as WorkingCase,
        defender,
      ),
    ).toEqual([
      { defendantId: 'district_client' },
      { defendantId: 'appeal_client' },
      { civilClaimantId: 'claimant_id' },
    ])
  })
})

describe('getVerdictAppealStatementParty', () => {
  const defender = {
    role: UserRole.DEFENDER,
    nationalId: '0101302989',
  } as User

  const twoConfirmedDefendants = {
    type: CaseType.INDICTMENT,
    defendants: [
      {
        id: 'earlier_id',
        isAppealDefenderConfirmed: true,
        appealDefenderNationalId: '0101302989',
      },
      {
        id: 'later_id',
        isAppealDefenderConfirmed: true,
        appealDefenderNationalId: '0101302989',
      },
    ],
  }

  it('selects the confirmed party with the earliest open deadline', () => {
    expect(
      getVerdictAppealStatementParty(
        {
          ...twoConfirmedDefendants,
          verdictAppealCase: {
            statementDeadlines: [
              {
                defendantId: 'earlier_id',
                deadline: '2026-01-10',
                isExpired: false,
              },
              {
                defendantId: 'later_id',
                deadline: '2026-01-20',
                isExpired: false,
              },
            ],
          },
        } as WorkingCase,
        defender,
      ),
    ).toEqual({ defendantId: 'earlier_id' })
  })

  it('skips a party that has already filed and selects the next open deadline', () => {
    expect(
      getVerdictAppealStatementParty(
        {
          ...twoConfirmedDefendants,
          verdictAppealCase: {
            statementDeadlines: [
              {
                defendantId: 'earlier_id',
                deadline: '2026-01-10',
                isExpired: false,
              },
              {
                defendantId: 'later_id',
                deadline: '2026-01-20',
                isExpired: false,
              },
            ],
            appealEventLogs: [
              {
                eventType: AppealEventType.APPEAL_STATEMENT_SENT,
                defendantId: 'earlier_id',
              },
            ],
          },
        } as WorkingCase,
        defender,
      ),
    ).toEqual({ defendantId: 'later_id' })
  })

  it('still selects a party whose deadline has expired', () => {
    expect(
      getVerdictAppealStatementParty(
        {
          ...twoConfirmedDefendants,
          verdictAppealCase: {
            statementDeadlines: [
              {
                defendantId: 'earlier_id',
                deadline: '2026-01-10',
                isExpired: true,
              },
              {
                defendantId: 'later_id',
                deadline: '2026-01-20',
                isExpired: false,
              },
            ],
          },
        } as WorkingCase,
        defender,
      ),
    ).toEqual({ defendantId: 'earlier_id' })
  })

  it('returns undefined when every confirmed party is ineligible', () => {
    expect(
      getVerdictAppealStatementParty(
        {
          ...twoConfirmedDefendants,
          verdictAppealCase: {
            statementDeadlines: [
              {
                defendantId: 'earlier_id',
                deadline: '2026-01-10',
                isExpired: true,
              },
              {
                defendantId: 'later_id',
                deadline: '2026-01-20',
                isExpired: false,
              },
            ],
            appealEventLogs: [
              {
                eventType: AppealEventType.APPEAL_STATEMENT_SENT,
                defendantId: 'earlier_id',
              },
              {
                eventType: AppealEventType.APPEAL_STATEMENT_SENT,
                defendantId: 'later_id',
              },
            ],
          },
        } as WorkingCase,
        defender,
      ),
    ).toBeUndefined()
  })
})

describe('isMatchingAppealCaseFile', () => {
  const defender = {
    role: UserRole.DEFENDER,
    nationalId: '0101302989',
  } as User

  describe('request cases', () => {
    const workingCase = {
      type: CaseType.CUSTODY,
      defendants: [
        { id: 'own_id', defenderNationalId: '0101302989' },
        { id: 'other_id', defenderNationalId: '0909713459' },
      ],
    } as WorkingCase
    const categories = [CaseFileCategory.DEFENDANT_APPEAL_STATEMENT]
    const statement = (defendantId?: string) => ({
      category: CaseFileCategory.DEFENDANT_APPEAL_STATEMENT,
      defendantId,
    })

    it("matches a file filed for the defender's own defendant", () => {
      expect(
        isMatchingAppealCaseFile(
          workingCase,
          categories,
          statement('own_id'),
          defender,
        ),
      ).toBe(true)
    })

    it("does not match a file filed for another defender's defendant", () => {
      expect(
        isMatchingAppealCaseFile(
          workingCase,
          categories,
          statement('other_id'),
          defender,
        ),
      ).toBe(false)
    })

    it('matches a file filed for the whole defence', () => {
      expect(
        isMatchingAppealCaseFile(
          workingCase,
          categories,
          statement(),
          defender,
        ),
      ).toBe(true)
    })

    it('does not match for a defence user who defends no defendant', () => {
      expect(
        isMatchingAppealCaseFile(workingCase, categories, statement(), {
          ...defender,
          nationalId: '1111111111',
        }),
      ).toBe(false)
    })
  })

  const categories = [CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT]

  it('matches a file for an appeal-confirmed defendant', () => {
    expect(
      isMatchingAppealCaseFile(
        {
          type: CaseType.INDICTMENT,
          defendants: [
            {
              id: 'defendant_id',
              isAppealDefenderConfirmed: true,
              appealDefenderNationalId: '0101302989',
            },
          ],
        } as WorkingCase,
        categories,
        {
          category: CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT,
          defendantId: 'defendant_id',
        },
        defender,
      ),
    ).toBe(true)
  })

  it('rejects a file for another defendant when only appeal-confirmed for one', () => {
    expect(
      isMatchingAppealCaseFile(
        {
          type: CaseType.INDICTMENT,
          defendants: [
            {
              id: 'own_id',
              isAppealDefenderConfirmed: true,
              appealDefenderNationalId: '0101302989',
            },
            {
              id: 'other_id',
              isAppealDefenderConfirmed: true,
              appealDefenderNationalId: '0909713459',
            },
          ],
        } as WorkingCase,
        categories,
        {
          category: CaseFileCategory.DEFENDANT_VERDICT_APPEAL_STATEMENT,
          defendantId: 'other_id',
        },
        defender,
      ),
    ).toBe(false)
  })
})

describe('createCaseResentExplanation', () => {
  const now = new Date('2022-06-13T13:37:00Z')

  beforeEach(() => jest.useFakeTimers().setSystemTime(now))
  afterEach(() => jest.useRealTimers())

  it('starts the explanation with when the case was resent', () => {
    const res = createCaseResentExplanation({} as WorkingCase, 'Wrong date')

    expect(res).toBe(`Krafa endursend ${formatDate(now, 'PPPp')} - Wrong date`)
  })

  it('puts a new explanation two lines below the earlier ones', () => {
    const res = createCaseResentExplanation(
      { caseResentExplanation: 'Earlier explanation' } as WorkingCase,
      'Wrong date',
    )

    expect(res).toBe(
      `Earlier explanation\n\nKrafa endursend ${formatDate(
        now,
        'PPPp',
      )} - Wrong date`,
    )
  })
})

describe('getCurrentUserStatementDate', () => {
  const workingCase = {
    type: CaseType.CUSTODY,
    defendants: [
      { id: 'd-1', defenderNationalId: '0101302989' },
      { id: 'd-2', defenderNationalId: '0909713459' },
    ],
  } as WorkingCase
  const appealCase = {
    prosecutorStatementDate: '2026-04-02T12:00:00.000Z',
    defendantStatementDates: [
      { defendantId: 'd-2', statementDate: '2026-04-01T12:00:00.000Z' },
    ],
  } as AppealCase

  it("does not credit another defendant's statement to a request-case defender", () => {
    expect(
      getCurrentUserStatementDate(workingCase, appealCase, {
        role: UserRole.DEFENDER,
        nationalId: '0101302989',
      } as User),
    ).toBeUndefined()
  })

  it("returns the date of the request-case defender's own defendant", () => {
    expect(
      getCurrentUserStatementDate(workingCase, appealCase, {
        role: UserRole.DEFENDER,
        nationalId: '0909713459',
      } as User),
    ).toBe('2026-04-01T12:00:00.000Z')
  })

  it('returns the prosecution statement date to a prosecutor', () => {
    expect(
      getCurrentUserStatementDate(workingCase, appealCase, {
        role: UserRole.PROSECUTOR,
        institution: { type: InstitutionType.POLICE_PROSECUTORS_OFFICE },
      } as User),
    ).toBe('2026-04-02T12:00:00.000Z')
  })
})
