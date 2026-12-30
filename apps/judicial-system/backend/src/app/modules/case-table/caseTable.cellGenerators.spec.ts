import {
  AppealCaseRulingDecision,
  AppealCaseState,
  AppealCaseType,
  AppealCourtSessionType,
  AppealEventType,
  AppealRulingType,
  AppealVerdictReviewDecision,
  CaseIndictmentRulingDecision,
  CaseState,
  DefendantEventType,
  getMillisecondsFromDays,
  IndictmentCaseReviewDecision,
  InstitutionType,
  ServiceRequirement,
  type User,
  UserRole,
  VerdictAppealStatus,
  VerdictServiceStatus,
} from '@judicial/judicial-system/types'

import {
  AppealCase,
  AppealVerdict,
  Case,
  Defendant,
  Verdict,
} from '../repository'
import { caseTableCellGenerators } from './caseTable.cellGenerators'
import type { CaseTableRowCase } from './caseTable.types'

describe('indictment ruling decision cell generators', () => {
  const user = { role: UserRole.PROSECUTOR } as User

  const dismissedAppealedCase = {
    state: CaseState.COMPLETED,
    indictmentRulingDecision: CaseIndictmentRulingDecision.DISMISSAL,
    appeal: { appealState: AppealCaseState.APPEALED },
  } as CaseTableRowCase

  it('appends the appeal state tag to dismissals', () => {
    const cell = caseTableCellGenerators.indictmentRulingDecision.generate(
      dismissedAppealedCase,
      user,
    )

    expect(cell.value).toEqual({
      firstTag: { color: 'blue', text: 'Frávísun' },
      secondTag: { color: 'red', text: 'Kært' },
    })
  })

  it('omits the appeal state tag from dismissals when the table has a separate appeal state column', () => {
    const cell =
      caseTableCellGenerators.indictmentRulingDecisionWithoutAppealState.generate(
        dismissedAppealedCase,
        user,
      )

    expect(cell.value).toEqual({ color: 'blue', text: 'Frávísun' })
  })

  it('leaves the cell empty for cases that are not completed', () => {
    const cell =
      caseTableCellGenerators.indictmentRulingDecisionWithoutAppealState.generate(
        { state: CaseState.RECEIVED } as CaseTableRowCase,
        user,
      )

    expect(cell.value).toBeUndefined()
  })
})

describe('verdict appeal cell generators', () => {
  const user = { role: UserRole.COURT_OF_APPEALS_JUDGE } as User

  const appealEvent = (
    eventType: AppealEventType,
    userRole: UserRole,
    created = new Date('2026-06-10T09:00:00.000Z'),
  ) => ({ eventType, userRole, defendantId: 'defendant_id', created })

  // As the row reaches a cell generator: presentVerdictAppealAsCaseAppeal has
  // already put the verdict appeal where every column looks for the appeal a
  // row is about.
  const caseWithVerdictAppeal = (verdictAppealCase: unknown): Case =>
    ({ appeal: verdictAppealCase } as CaseTableRowCase)

  describe('who appealed', () => {
    it('names the prosecution when it appealed', () => {
      const cell = caseTableCellGenerators.verdictAppealAppellant.generate(
        caseWithVerdictAppeal({
          appealEventLogs: [
            appealEvent(AppealEventType.APPEALED, UserRole.PROSECUTOR),
          ],
        }),
        user,
      )

      expect(cell.value).toEqual({ str: 'Ákæruvald' })
    })

    it('names the defendant when the defence appealed', () => {
      const cell = caseTableCellGenerators.verdictAppealAppellant.generate(
        caseWithVerdictAppeal({
          appealEventLogs: [
            appealEvent(AppealEventType.APPEALED, UserRole.DEFENDER),
          ],
        }),
        user,
      )

      expect(cell.value).toEqual({ str: 'Dómfelldi' })
    })

    // One row per case, so when both sides appealed the prosecution is the one
    // named (owner, 2026-09-17).
    it('gives the prosecution priority when both appealed', () => {
      const cell = caseTableCellGenerators.verdictAppealAppellant.generate(
        caseWithVerdictAppeal({
          appealEventLogs: [
            appealEvent(AppealEventType.APPEALED, UserRole.DEFENDER),
            appealEvent(AppealEventType.APPEALED, UserRole.PROSECUTOR),
          ],
        }),
        user,
      )

      expect(cell.value).toEqual({ str: 'Ákæruvald' })
    })

    it('names nobody once the only appeal has been withdrawn', () => {
      const cell = caseTableCellGenerators.verdictAppealAppellant.generate(
        caseWithVerdictAppeal({
          appealEventLogs: [
            appealEvent(AppealEventType.APPEALED, UserRole.PROSECUTOR),
            appealEvent(
              AppealEventType.APPEAL_WITHDRAWN,
              UserRole.PROSECUTOR,
              new Date('2026-06-11T09:00:00.000Z'),
            ),
          ],
        }),
        user,
      )

      expect(cell.value).toBeUndefined()
    })
  })

  describe('state', () => {
    // A verdict appeal reaches the court of appeals before the court has
    // received it, which a ruling appeal never does.
    it('shows a filed appeal as new', () => {
      const cell = caseTableCellGenerators.verdictAppealState.generate(
        caseWithVerdictAppeal({ appealState: AppealCaseState.APPEALED }),
        user,
      )

      expect(cell.value).toEqual({ color: 'purple', text: 'Nýtt' })
    })

    it('shows a received appeal as received', () => {
      const cell = caseTableCellGenerators.verdictAppealState.generate(
        caseWithVerdictAppeal({ appealState: AppealCaseState.RECEIVED }),
        user,
      )

      expect(cell.value).toEqual({ color: 'darkerBlue', text: 'Móttekið' })
    })
  })

  describe('result', () => {
    // The column is the court of appeals' own, so the result shows from the
    // moment the court confirms the appeal.
    it.each([AppealCaseState.READY_TO_COMPLETE, AppealCaseState.COMPLETED])(
      'shows the ruling of a %s appeal',
      (appealState) => {
        const cell = caseTableCellGenerators.verdictAppealResult.generate(
          caseWithVerdictAppeal({
            appealType: AppealCaseType.VERDICT,
            appealState,
            appealRulingDecision: AppealCaseRulingDecision.ACCEPTING,
          }),
          user,
        )

        expect(cell.value).toEqual({ color: 'mint', text: 'Staðfest' })
      },
    )

    // Whether the appeal is confirmed is read off its type, so the column
    // fetches the type along with the state.
    it('fetches the appeal type with the state and the ruling', () => {
      expect(
        caseTableCellGenerators.verdictAppealResult.includes?.verdictAppealCase
          ?.attributes,
      ).toEqual(
        expect.arrayContaining([
          'appealType',
          'appealState',
          'appealRulingDecision',
        ]),
      )
    })

    // A withdrawal ends the appeal without a ruling, and the design puts it in
    // the completed list under the result column.
    it('shows a withdrawal as the result', () => {
      const cell = caseTableCellGenerators.verdictAppealResult.generate(
        caseWithVerdictAppeal({
          appealType: AppealCaseType.VERDICT,
          appealState: AppealCaseState.WITHDRAWN,
        }),
        user,
      )

      expect(cell.value).toEqual({ color: 'red', text: 'Afturkallað' })
    })

    it('leaves the result empty while the appeal is still open', () => {
      const cell = caseTableCellGenerators.verdictAppealResult.generate(
        caseWithVerdictAppeal({
          appealType: AppealCaseType.VERDICT,
          appealState: AppealCaseState.APPEALED,
        }),
        user,
      )

      expect(cell.value).toBeUndefined()
    })
  })

  describe('when the case ended', () => {
    it('uses the ruling date of a completed appeal', () => {
      const cell = caseTableCellGenerators.verdictAppealCompletedDate.generate(
        caseWithVerdictAppeal({
          appealState: AppealCaseState.COMPLETED,
          appealRulingDate: new Date('2026-11-10T10:00:00.000Z'),
        }),
        user,
      )

      expect(cell.value).toEqual({ str: '10.11.2026' })
    })

    // A withdrawn appeal has no ruling, so the withdrawal is when it ended.
    it('uses the withdrawal for a withdrawn appeal', () => {
      const cell = caseTableCellGenerators.verdictAppealCompletedDate.generate(
        caseWithVerdictAppeal({
          appealState: AppealCaseState.WITHDRAWN,
          appealEventLogs: [
            appealEvent(
              AppealEventType.APPEALED,
              UserRole.PROSECUTOR,
              new Date('2026-10-01T09:00:00.000Z'),
            ),
            appealEvent(
              AppealEventType.APPEAL_WITHDRAWN,
              UserRole.PROSECUTOR,
              new Date('2026-10-14T09:00:00.000Z'),
            ),
          ],
        }),
        user,
      )

      expect(cell.value).toEqual({ str: '14.10.2026' })
    })
  })
})

describe('the case number on a verdict appeal list', () => {
  const user = { role: UserRole.COURT_OF_APPEALS_JUDGE } as User

  const rulingAppealRow = {
    policeCaseNumbers: ['007-2022-45678'],
    courtCaseNumber: 'S-301/2022',
    appeal: { appealCaseNumber: '1111/2022' },
  } as CaseTableRowCase

  // Which appeal a row is about is settled before a column sees it - see
  // caseTable.verdictAppealRows.spec.ts. What is left to check here is that
  // the column reads the appeal it is handed.
  const verdictAppealRow = {
    policeCaseNumbers: ['007-2022-45678'],
    courtCaseNumber: 'S-301/2022',
    appeal: { appealCaseNumber: '2041/2022' },
  } as CaseTableRowCase

  it('labels the row with the appeal it is about', () => {
    const cell = caseTableCellGenerators.verdictAppealCaseNumber.generate(
      verdictAppealRow,
      user,
    )

    expect((cell.value as { strList: string[] }).strList[0]).toBe('2041/2022')
  })

  it('still labels a ruling appeal row with the ruling appeal', () => {
    const cell = caseTableCellGenerators.caseNumber.generate(
      rulingAppealRow,
      user,
    )

    expect((cell.value as { strList: string[] }).strList[0]).toBe('1111/2022')
  })

  // Landsréttur has not numbered the appeal yet - that is what "Nýtt" is.
  it('leaves the appeal number out until one is given', () => {
    const cell = caseTableCellGenerators.verdictAppealCaseNumber.generate(
      { ...verdictAppealRow, appeal: {} } as CaseTableRowCase,
      user,
    )

    expect((cell.value as { strList: string[] }).strList).toEqual([
      '',
      'S-301/2022',
      '007-2022-45678',
    ])
  })
})

describe('public prosecution appealed verdict cell generators', () => {
  const user = { role: UserRole.PROSECUTOR } as User

  const appealEvent = (
    eventType: AppealEventType,
    userRole: UserRole,
    created: string,
    defendantId = 'defendant_id',
  ) => ({ eventType, userRole, defendantId, created: new Date(created) })

  const row = (fields: Record<string, unknown>): CaseTableRowCase =>
    ({ appealSource: 'verdictAppealCase', ...fields } as CaseTableRowCase)

  describe('who appealed and when', () => {
    it('names the prosecution and dates the appeal by its event', () => {
      const c = row({
        defendants: [{ id: 'defendant_id' }],
        appeal: {
          appealEventLogs: [
            appealEvent(
              AppealEventType.APPEALED,
              UserRole.PROSECUTOR,
              '2026-11-18T10:00:00.000Z',
            ),
          ],
        },
      })

      expect(
        caseTableCellGenerators.verdictAppealAppellantTag.generate(c, user)
          .value,
      ).toEqual({ color: 'blue', text: 'Ákæruvald' })
      expect(
        caseTableCellGenerators.verdictAppealDate.generate(c, user).value,
      ).toEqual({ str: '18.11.2026' })
    })

    // The defendant's appeal may be registered long after the declaration
    // arrived, so the date typed in on the verdict is the filing date - not
    // the day somebody got round to recording it.
    it('names the defendant and dates the appeal by the verdict', () => {
      const c = row({
        defendants: [
          {
            id: 'defendant_id',
            verdicts: [{ appealDate: new Date('2026-08-11T00:00:00.000Z') }],
          },
        ],
        appeal: {
          appealEventLogs: [
            appealEvent(
              AppealEventType.APPEALED,
              UserRole.DEFENDER,
              '2026-08-20T10:00:00.000Z',
            ),
          ],
        },
      })

      expect(
        caseTableCellGenerators.verdictAppealAppellantTag.generate(c, user)
          .value,
      ).toEqual({ color: 'rose', text: 'Ákærði' })
      expect(
        caseTableCellGenerators.verdictAppealDate.generate(c, user).value,
      ).toEqual({ str: '11.8.2026' })
    })

    // One row per case: the prosecution is named when both appealed, and the
    // verdict was appealed when the first of them did.
    it('names the prosecution and the earliest date when both appealed', () => {
      const c = row({
        defendants: [
          {
            id: 'defendant_id',
            verdicts: [{ appealDate: new Date('2026-07-05T00:00:00.000Z') }],
          },
        ],
        appeal: {
          appealEventLogs: [
            appealEvent(
              AppealEventType.APPEALED,
              UserRole.PROSECUTOR,
              '2026-07-09T10:00:00.000Z',
            ),
          ],
        },
      })

      expect(
        caseTableCellGenerators.verdictAppealAppellantTag.generate(c, user)
          .value,
      ).toEqual({ color: 'blue', text: 'Ákæruvald' })
      expect(
        caseTableCellGenerators.verdictAppealDate.generate(c, user).value,
      ).toEqual({ str: '5.7.2026' })
    })

    it('does not count a prosecution appeal that was withdrawn', () => {
      const c = row({
        defendants: [
          {
            id: 'defendant_id',
            verdicts: [{ appealDate: new Date('2026-07-05T00:00:00.000Z') }],
          },
        ],
        appeal: {
          appealEventLogs: [
            appealEvent(
              AppealEventType.APPEALED,
              UserRole.PROSECUTOR,
              '2026-07-01T10:00:00.000Z',
            ),
            appealEvent(
              AppealEventType.APPEAL_WITHDRAWN,
              UserRole.PROSECUTOR,
              '2026-07-02T10:00:00.000Z',
            ),
          ],
        },
      })

      expect(
        caseTableCellGenerators.verdictAppealAppellantTag.generate(c, user)
          .value,
      ).toEqual({ color: 'rose', text: 'Ákærði' })
      expect(
        caseTableCellGenerators.verdictAppealDate.generate(c, user).value,
      ).toEqual({ str: '5.7.2026' })
    })

    // A verdict appealed before appeal cases were kept is on the list with no
    // appeal case at all, so the row has to answer from what put it there.
    // The review decision stands in for a prosecution appeal that left no
    // event. Here it left two, and the later one withdrew it: the decision
    // still saying "appeal" must not put the prosecution back on the row.
    it('does not restore a withdrawn prosecution appeal from the review decision', () => {
      const c = row({
        defendants: [
          {
            id: 'defendant_id',
            indictmentReviewDecision: IndictmentCaseReviewDecision.APPEAL,
            verdicts: [{ appealDate: new Date('2026-08-11T00:00:00.000Z') }],
          },
        ],
        appeal: {
          appealEventLogs: [
            appealEvent(
              AppealEventType.APPEALED,
              UserRole.DEFENDER,
              '2026-08-20T10:00:00.000Z',
            ),
            appealEvent(
              AppealEventType.APPEALED,
              UserRole.PROSECUTOR,
              '2026-08-05T10:00:00.000Z',
            ),
            appealEvent(
              AppealEventType.APPEAL_WITHDRAWN,
              UserRole.PROSECUTOR,
              '2026-08-25T10:00:00.000Z',
            ),
          ],
        },
      })

      expect(
        caseTableCellGenerators.verdictAppealAppellantTag.generate(c, user)
          .value,
      ).toEqual({ color: 'rose', text: 'Ákærði' })
      expect(
        caseTableCellGenerators.verdictAppealDate.generate(c, user).value,
      ).toEqual({ str: '11.8.2026' })
    })

    // Withdrawing the defendant's appeal clears the date on the verdict, so
    // the withdrawal leaves nothing behind for the row to read.
    it('does not count a defence appeal that was withdrawn', () => {
      const c = row({
        defendants: [{ id: 'defendant_id', verdicts: [{ appealDate: null }] }],
        appeal: {
          appealEventLogs: [
            appealEvent(
              AppealEventType.APPEALED,
              UserRole.DEFENDER,
              '2026-08-03T10:00:00.000Z',
            ),
            appealEvent(
              AppealEventType.APPEALED,
              UserRole.PROSECUTOR,
              '2026-08-05T10:00:00.000Z',
            ),
            appealEvent(
              AppealEventType.APPEAL_WITHDRAWN,
              UserRole.DEFENDER,
              '2026-08-25T10:00:00.000Z',
            ),
          ],
        },
      })

      expect(
        caseTableCellGenerators.verdictAppealAppellantTag.generate(c, user)
          .value,
      ).toEqual({ color: 'blue', text: 'Ákæruvald' })
      expect(
        caseTableCellGenerators.verdictAppealDate.generate(c, user).value,
      ).toEqual({ str: '5.8.2026' })
    })

    describe('without an appeal case', () => {
      it('reads a prosecution appeal off the review decision', () => {
        const c = row({
          appeal: null,
          defendants: [
            {
              id: 'defendant_id',
              indictmentReviewDecision: IndictmentCaseReviewDecision.APPEAL,
              eventLogs: [
                {
                  eventType: DefendantEventType.INDICTMENT_REVIEWED,
                  created: new Date('2026-03-30T10:00:00.000Z'),
                },
              ],
            },
          ],
        })

        expect(
          caseTableCellGenerators.verdictAppealAppellantTag.generate(c, user)
            .value,
        ).toEqual({ color: 'blue', text: 'Ákæruvald' })
        expect(
          caseTableCellGenerators.verdictAppealDate.generate(c, user).value,
        ).toEqual({ str: '30.3.2026' })
      })

      it('reads a defence appeal off the latest verdict', () => {
        const c = row({
          appeal: null,
          defendants: [
            {
              id: 'accepting_defendant_id',
              indictmentReviewDecision: IndictmentCaseReviewDecision.ACCEPT,
            },
            {
              id: 'appealing_defendant_id',
              indictmentReviewDecision: IndictmentCaseReviewDecision.ACCEPT,
              verdicts: [{ appealDate: new Date('2026-07-05T00:00:00.000Z') }],
            },
          ],
        })

        expect(
          caseTableCellGenerators.verdictAppealAppellantTag.generate(c, user)
            .value,
        ).toEqual({ color: 'rose', text: 'Ákærði' })
        expect(
          caseTableCellGenerators.verdictAppealDate.generate(c, user).value,
        ).toEqual({ str: '5.7.2026' })
      })

      it('leaves both cells empty when nothing says who appealed', () => {
        const c = row({ appeal: null, defendants: [{ id: 'defendant_id' }] })

        expect(
          caseTableCellGenerators.verdictAppealAppellantTag.generate(c, user)
            .value,
        ).toBeUndefined()
        expect(
          caseTableCellGenerators.verdictAppealDate.generate(c, user).value,
        ).toBeUndefined()
      })
    })
  })

  describe('appeal prosecutor', () => {
    it('names the prosecutor assigned to the appeal', () => {
      const cell = caseTableCellGenerators.appealProsecutor.generate(
        row({
          appealProsecutor: { name: 'Sóldís Arnþórsdóttir' },
          prosecutor: { name: 'Hallvarður Eyjólfsson' },
        }),
        user,
      )

      expect(cell.value).toEqual({ str: 'Sóldís Arnþórsdóttir' })
    })

    it('is empty until the appeal has been assigned', () => {
      const cell = caseTableCellGenerators.appealProsecutor.generate(
        row({ prosecutor: { name: 'Hallvarður Eyjólfsson' } }),
        user,
      )

      expect(cell.value).toBeUndefined()
    })
  })

  // Built from the clock - see the helper's own spec for the stages. What is
  // left to show here is how each one reaches the cell.
  describe('progress and next session', () => {
    const daysFromNow = (days: number) =>
      new Date(Date.now() + days * 24 * 60 * 60 * 1000)

    it.each([
      [{ sentAppealSummonses: [{ id: 'summons' }] }, 'purple', 'Sent'],
      [{ appealCaseNumber: '526/2026' }, 'blueberry', 'Móttekið'],
      [
        {
          appealCaseNumber: '526/2026',
          statementDeadlines: [{ deadline: daysFromNow(5) }],
        },
        'blue',
        'Frestir',
      ],
      [
        {
          appealCaseNumber: '526/2026',
          courtSessions: [
            {
              sessionType: AppealCourtSessionType.MAIN_HEARING,
              sessionDate: daysFromNow(5),
            },
          ],
        },
        'mint',
        'Á dagskrá',
      ],
    ])('tags the appeal by how far it has come: %#', (appeal, color, text) => {
      const cell = caseTableCellGenerators.verdictAppealProgress.generate(
        row({ appeal: { appealState: AppealCaseState.APPEALED, ...appeal } }),
        user,
      )

      expect(cell.value).toEqual({ color, text })
    })

    it('sorts the stages in the order an appeal passes through them', () => {
      const sortValue = (appeal: Record<string, unknown>) =>
        caseTableCellGenerators.verdictAppealProgress.generate(
          row({ appeal }),
          user,
        ).sortValue as string

      const sent = sortValue({ sentAppealSummonses: [{ id: 'summons' }] })
      const received = sortValue({ appealCaseNumber: '526/2026' })
      const deadlines = sortValue({
        statementDeadlines: [{ deadline: daysFromNow(5) }],
      })
      const scheduled = sortValue({
        courtSessions: [
          {
            sessionType: AppealCourtSessionType.MAIN_HEARING,
            sessionDate: daysFromNow(5),
          },
        ],
      })

      expect([scheduled, deadlines, received, sent].sort()).toEqual([
        sent,
        received,
        deadlines,
        scheduled,
      ])
    })

    // The appeal waits for the public prosecution to send it, and sorts ahead
    // of the ones that have gone.
    it('tags an appeal that has not been sent as new, with no session', () => {
      const fields = { appeal: { appealState: AppealCaseState.APPEALED } }
      const cell = caseTableCellGenerators.verdictAppealProgress.generate(
        row(fields),
        user,
      )
      const sent = caseTableCellGenerators.verdictAppealProgress.generate(
        row({ appeal: { sentAppealSummonses: [{ id: 'summons' }] } }),
        user,
      )

      expect(cell.value).toEqual({ color: 'purple', text: 'Nýtt' })
      expect((cell.sortValue as string) < (sent.sortValue as string)).toBe(true)
      expect(
        caseTableCellGenerators.verdictAppealCourtSession.generate(
          row(fields),
          user,
        ).value,
      ).toBeUndefined()
    })

    // The defence reads the same column on its own list of verdict appeals.
    it('tags an appeal that has not been sent as new for the defence too', () => {
      expect(
        caseTableCellGenerators.verdictAppealProgress.generate(
          row({ appeal: { appealState: AppealCaseState.APPEALED } }),
          { role: UserRole.DEFENDER } as User,
        ).value,
      ).toEqual({ color: 'purple', text: 'Nýtt' })
    })

    it.each([
      [
        'a withdrawn appeal',
        { appeal: { appealState: AppealCaseState.WITHDRAWN } },
      ],
      ['a verdict with no appeal case', { appeal: null }],
    ])('shows no progress and no session for %s', (_, fields) => {
      expect(
        caseTableCellGenerators.verdictAppealProgress.generate(
          row(fields),
          user,
        ).value,
      ).toBeUndefined()
      expect(
        caseTableCellGenerators.verdictAppealCourtSession.generate(
          row(fields),
          user,
        ).value,
      ).toBeUndefined()
    })

    it('shows the next session with its type, day and time', () => {
      const cell = caseTableCellGenerators.verdictAppealCourtSession.generate(
        row({
          appeal: {
            courtSessions: [
              {
                sessionType: AppealCourtSessionType.VERDICT,
                sessionDate: daysFromNow(30),
              },
              {
                sessionType: AppealCourtSessionType.PREPARATORY_HEARING,
                sessionDate: daysFromNow(3),
              },
            ],
          },
        }),
        user,
      )
      const { strList } = cell.value as { strList: string[] }

      expect(strList).toHaveLength(2)
      expect(strList[0]).toBe('Undirbúningsþinghald')
      expect(strList[1]).toMatch(/^\S+ \d{1,2}\. \S+ \d{4} kl\. \d{2}:\d{2}$/)
    })

    // A session still on the calendar of an appeal that is over is not one
    // anybody will attend.
    it.each([AppealCaseState.COMPLETED, AppealCaseState.WITHDRAWN])(
      'shows no session for a %s appeal',
      (appealState) => {
        const cell = caseTableCellGenerators.verdictAppealCourtSession.generate(
          row({
            appeal: {
              appealState,
              courtSessions: [
                {
                  sessionType: AppealCourtSessionType.MAIN_HEARING,
                  sessionDate: daysFromNow(3),
                },
              ],
            },
          }),
          user,
        )

        expect(cell.value).toBeUndefined()
      },
    )

    it.each([
      [VerdictAppealStatus.STATEMENT_DEADLINE_GRANTED, 'blue', 'Frestir'],
      [VerdictAppealStatus.COURT_SESSION_SCHEDULED, 'mint', 'Á dagskrá'],
      [VerdictAppealStatus.POSTPONED, 'purple', 'Frestað'],
      [VerdictAppealStatus.UNDER_ADVISEMENT, 'mint', 'Dómtekið'],
      // Nothing about the appeal changes outside the court of appeals until
      // its outcome is released.
      [VerdictAppealStatus.COMPLETED, 'mint', 'Dómtekið'],
    ])(
      'tags the appeal by the status the court of appeals recorded: %s',
      (verdictAppealStatus, color, text) => {
        const cell = caseTableCellGenerators.verdictAppealProgress.generate(
          row({
            appeal: {
              appealState: AppealCaseState.RECEIVED,
              verdictAppealStatus,
              appealCaseNumber: '526/2026',
            },
          }),
          user,
        )

        expect(cell.value).toEqual({ color, text })
      },
    )

    it.each([undefined, VerdictAppealStatus.COMPLETED])(
      'keeps a confirmed appeal under advisement until its outcome is released (status %s)',
      (verdictAppealStatus) => {
        const cell = caseTableCellGenerators.verdictAppealProgress.generate(
          row({
            appeal: {
              appealState: AppealCaseState.READY_TO_COMPLETE,
              verdictAppealStatus,
              appealCaseNumber: '526/2026',
            },
          }),
          user,
        )

        expect(cell.value).toEqual({ color: 'mint', text: 'Dómtekið' })
      },
    )

    it.each([undefined, VerdictAppealStatus.COMPLETED])(
      'shows a completed appeal as completed (status %s)',
      (verdictAppealStatus) => {
        const cell = caseTableCellGenerators.verdictAppealProgress.generate(
          row({
            appeal: {
              appealState: AppealCaseState.COMPLETED,
              verdictAppealStatus,
              appealCaseNumber: '526/2026',
            },
          }),
          user,
        )

        expect(cell.value).toEqual({ color: 'darkerBlue', text: 'Lokið' })
      },
    )

    // Outside the court a confirmed appeal reads as one under advisement,
    // whatever status the court records on it afterwards.
    it.each([
      VerdictAppealStatus.COMPLETED,
      VerdictAppealStatus.COURT_SESSION_SCHEDULED,
      VerdictAppealStatus.POSTPONED,
    ])(
      'shows the same session and progress for a confirmed appeal recorded as %s as for one under advisement',
      (verdictAppealStatus) => {
        const courtSessions = [
          {
            sessionType: AppealCourtSessionType.MAIN_HEARING,
            sessionDate: daysFromNow(3),
          },
        ]
        const underAdvisement =
          caseTableCellGenerators.verdictAppealCourtSession.generate(
            row({
              appeal: {
                appealState: AppealCaseState.APPEALED,
                verdictAppealStatus: VerdictAppealStatus.UNDER_ADVISEMENT,
                courtSessions,
              },
            }),
            user,
          )
        const confirmed =
          caseTableCellGenerators.verdictAppealCourtSession.generate(
            row({
              appeal: {
                appealState: AppealCaseState.READY_TO_COMPLETE,
                verdictAppealStatus,
                courtSessions,
              },
            }),
            user,
          )

        expect(confirmed).toEqual(underAdvisement)
        expect(confirmed.value).toBeUndefined()

        const progress = (appeal: Record<string, unknown>) =>
          caseTableCellGenerators.verdictAppealProgress.generate(
            row({ appeal }),
            user,
          )

        expect(
          progress({
            appealState: AppealCaseState.READY_TO_COMPLETE,
            verdictAppealStatus,
            appealCaseNumber: '526/2026',
            courtSessions,
          }),
        ).toEqual(
          progress({
            appealState: AppealCaseState.APPEALED,
            verdictAppealStatus: VerdictAppealStatus.UNDER_ADVISEMENT,
            appealCaseNumber: '526/2026',
            courtSessions,
          }),
        )
      },
    )

    it('sorts the recorded statuses after the stages before them', () => {
      const sortValue = (appeal: Record<string, unknown>) =>
        caseTableCellGenerators.verdictAppealProgress.generate(
          row({ appeal }),
          user,
        ).sortValue as string

      const scheduled = sortValue({
        verdictAppealStatus: VerdictAppealStatus.COURT_SESSION_SCHEDULED,
      })
      const postponed = sortValue({
        verdictAppealStatus: VerdictAppealStatus.POSTPONED,
      })
      const underAdvisement = sortValue({
        verdictAppealStatus: VerdictAppealStatus.UNDER_ADVISEMENT,
      })
      const completed = sortValue({
        appealState: AppealCaseState.COMPLETED,
      })

      expect([completed, underAdvisement, postponed, scheduled].sort()).toEqual(
        [scheduled, postponed, underAdvisement, completed],
      )
    })

    it('shows the session held last while the court is still calling sessions', () => {
      const cell = caseTableCellGenerators.verdictAppealCourtSession.generate(
        row({
          appeal: {
            verdictAppealStatus: VerdictAppealStatus.COURT_SESSION_SCHEDULED,
            courtSessions: [
              {
                sessionType: AppealCourtSessionType.PREPARATORY_HEARING,
                sessionDate: daysFromNow(-20),
              },
              {
                sessionType: AppealCourtSessionType.MAIN_HEARING,
                sessionDate: daysFromNow(-3),
              },
            ],
          },
        }),
        user,
      )

      expect((cell.value as { strList: string[] }).strList[0]).toBe(
        'Aðalmeðferð',
      )
    })

    it('shows a postponed appeal as postponed, after every dated session', () => {
      const cell = caseTableCellGenerators.verdictAppealCourtSession.generate(
        row({
          appeal: {
            verdictAppealStatus: VerdictAppealStatus.POSTPONED,
            courtSessions: [
              {
                sessionType: AppealCourtSessionType.MAIN_HEARING,
                sessionDate: daysFromNow(3),
              },
            ],
          },
        }),
        user,
      )

      expect(cell.value).toEqual({ strList: ['Frestað'] })
      expect(cell.sortValue).toBe('999999999999')
    })

    it('shows no session for an appeal taken under advisement', () => {
      const cell = caseTableCellGenerators.verdictAppealCourtSession.generate(
        row({
          appeal: {
            verdictAppealStatus: VerdictAppealStatus.UNDER_ADVISEMENT,
            courtSessions: [
              {
                sessionType: AppealCourtSessionType.MAIN_HEARING,
                sessionDate: daysFromNow(3),
              },
            ],
          },
        }),
        user,
      )

      expect(cell.value).toBeUndefined()
    })

    // Until the court of appeals records a status nothing explains a past
    // session, so the cell empties once the last session called has been held.
    it('shows no session once every one has been held and no status is recorded', () => {
      const cell = caseTableCellGenerators.verdictAppealCourtSession.generate(
        row({
          appeal: {
            courtSessions: [
              {
                sessionType: AppealCourtSessionType.MAIN_HEARING,
                sessionDate: daysFromNow(-3),
              },
            ],
          },
        }),
        user,
      )

      expect(cell.value).toBeUndefined()
    })
  })
})

describe('verdict appeals ready to complete cell generators', () => {
  const user = { role: UserRole.COURT_OF_APPEALS_JUDGE } as User

  const rowWithAppeal = (appeal: unknown): CaseTableRowCase =>
    ({ appeal } as CaseTableRowCase)

  describe('ruling date', () => {
    // Built in local time, which is what the cell formats in.
    it('shows the date of a ruling recorded at midnight', () => {
      const rulingDate = new Date(2026, 10, 3)

      const cell = caseTableCellGenerators.verdictAppealRulingDate.generate(
        rowWithAppeal({ appealRulingDate: rulingDate }),
        user,
      )

      expect(cell.value).toEqual({ str: '3.11.2026' })
      expect(cell.sortValue).toBe(rulingDate.toISOString())
    })

    it('shows the date only when the stored value carries a time', () => {
      const rulingDate = new Date(2026, 10, 3, 14, 5)

      const cell = caseTableCellGenerators.verdictAppealRulingDate.generate(
        rowWithAppeal({ appealRulingDate: rulingDate }),
        user,
      )

      expect(cell.value).toEqual({ str: '3.11.2026' })
      expect(cell.sortValue).toBe(rulingDate.toISOString())
    })

    // The page reads the sort value back as a date to warn about a ruling
    // date that has not come, so it must be one it can parse.
    it('sorts by a date-time that parses back to the ruling date', () => {
      const rulingDate = new Date(2026, 10, 3, 9, 30)

      const cell = caseTableCellGenerators.verdictAppealRulingDate.generate(
        rowWithAppeal({ appealRulingDate: rulingDate }),
        user,
      )

      expect(new Date(cell.sortValue ?? '').getTime()).toBe(
        rulingDate.getTime(),
      )
    })

    it('sorts later dates after earlier ones', () => {
      const sortValue = (rulingDate: Date) =>
        caseTableCellGenerators.verdictAppealRulingDate.generate(
          rowWithAppeal({ appealRulingDate: rulingDate }),
          user,
        ).sortValue ?? ''

      expect(
        sortValue(new Date(2026, 8, 30)) < sortValue(new Date(2026, 9, 1)),
      ).toBe(true)
    })

    it('leaves the cell empty without a ruling date', () => {
      const cell = caseTableCellGenerators.verdictAppealRulingDate.generate(
        rowWithAppeal({}),
        user,
      )

      expect(cell).toEqual({ value: undefined, sortValue: undefined })
    })

    it('reads the ruling date of the verdict appeal', () => {
      expect(caseTableCellGenerators.verdictAppealRulingDate.includes).toEqual({
        verdictAppealCase: { attributes: ['appealRulingDate'] },
      })
    })
  })

  describe('ruling type', () => {
    it('tags a judgment as a confirmed verdict', () => {
      const cell = caseTableCellGenerators.verdictAppealRulingType.generate(
        rowWithAppeal({ appealRulingType: AppealRulingType.VERDICT }),
        user,
      )

      expect(cell.value).toEqual({ color: 'mint', text: 'Dómur staðfestur' })
    })

    it('tags a ruling as a confirmed ruling', () => {
      const cell = caseTableCellGenerators.verdictAppealRulingType.generate(
        rowWithAppeal({ appealRulingType: AppealRulingType.RULING }),
        user,
      )

      expect(cell.value).toEqual({
        color: 'blueberry',
        text: 'Úrskurður staðfestur',
      })
    })

    it('leaves the cell empty without a ruling type', () => {
      const cell = caseTableCellGenerators.verdictAppealRulingType.generate(
        rowWithAppeal({}),
        user,
      )

      expect(cell.value).toBeUndefined()
    })

    it('reads the ruling type of the verdict appeal', () => {
      expect(caseTableCellGenerators.verdictAppealRulingType.includes).toEqual({
        verdictAppealCase: { attributes: ['appealRulingType'] },
      })
    })
  })
})

describe('ruling type cell generator', () => {
  const officeUser = {
    role: UserRole.PUBLIC_PROSECUTOR_STAFF,
    institution: { type: InstitutionType.PUBLIC_PROSECUTORS_OFFICE },
  } as User
  const prosecutor = {
    role: UserRole.PROSECUTOR,
    institution: { type: InstitutionType.POLICE_PROSECUTORS_OFFICE },
  } as User

  const defendantId = 'defendant_1'
  const acquittal = { color: 'mint', text: 'Sýknudómur' }
  const judgment = { color: 'darkerBlue', text: 'Dómur' }

  const completedAppeal = {
    appealState: AppealCaseState.COMPLETED,
    appealEventLogs: [
      {
        defendantId,
        eventType: AppealEventType.APPEALED,
        userRole: UserRole.DEFENDER,
        created: new Date('2026-01-01'),
      },
    ],
  } as AppealCase

  const row = ({
    verdict,
    appealVerdict,
    completedVerdictAppeal,
  }: {
    verdict?: Partial<Verdict>
    appealVerdict?: Partial<AppealVerdict>
    completedVerdictAppeal?: AppealCase
  }) =>
    ({
      indictmentRulingDecision: CaseIndictmentRulingDecision.RULING,
      defendants: [
        {
          id: defendantId,
          verdicts: verdict ? [verdict] : [],
          appealVerdicts: appealVerdict ? [appealVerdict] : [],
        } as Defendant,
      ],
      completedVerdictAppeal,
    } as CaseTableRowCase)

  const generate = (c: CaseTableRowCase, user: User = officeUser) =>
    caseTableCellGenerators.rulingType.generate(c, user).value

  it('tags an acquittal recorded on the district court verdict', () => {
    expect(
      generate(
        row({ verdict: { isAcquittedByPublicProsecutionOffice: true } }),
      ),
    ).toEqual(acquittal)
  })

  it('tags an acquittal recorded on the court of appeals verdict', () => {
    expect(
      generate(
        row({
          verdict: { isAcquittedByPublicProsecutionOffice: false },
          appealVerdict: { isAcquittedByPublicProsecutionOffice: true },
          completedVerdictAppeal: completedAppeal,
        }),
      ),
    ).toEqual(acquittal)
  })

  it('ignores the district court acquittal once the court of appeals verdict counts', () => {
    expect(
      generate(
        row({
          verdict: { isAcquittedByPublicProsecutionOffice: true },
          appealVerdict: { isAcquittedByPublicProsecutionOffice: false },
          completedVerdictAppeal: completedAppeal,
        }),
      ),
    ).toEqual(judgment)
  })

  it('ignores the district court acquittal when no court of appeals verdict is recorded yet', () => {
    expect(
      generate(
        row({
          verdict: { isAcquittedByPublicProsecutionOffice: true },
          completedVerdictAppeal: completedAppeal,
        }),
      ),
    ).toEqual(judgment)
  })

  it('reads the district court verdict for a defendant who is not party to the appeal', () => {
    expect(
      generate(
        row({
          verdict: { isAcquittedByPublicProsecutionOffice: true },
          completedVerdictAppeal: {
            ...completedAppeal,
            appealEventLogs: [
              {
                defendantId: 'defendant_2',
                eventType: AppealEventType.APPEALED,
                userRole: UserRole.DEFENDER,
                created: new Date('2026-01-01'),
              },
            ],
          } as AppealCase,
        }),
      ),
    ).toEqual(acquittal)
  })

  it('shows no acquittal tag to other users', () => {
    expect(
      generate(
        row({ verdict: { isAcquittedByPublicProsecutionOffice: true } }),
        prosecutor,
      ),
    ).toEqual(judgment)
    expect(
      generate(
        row({
          appealVerdict: { isAcquittedByPublicProsecutionOffice: true },
          completedVerdictAppeal: completedAppeal,
        }),
        prosecutor,
      ),
    ).toEqual(judgment)
  })

  it('fetches what the verdict that counts needs', () => {
    expect(caseTableCellGenerators.rulingType.includes).toEqual({
      defendants: {
        attributes: [],
        includes: {
          verdicts: {
            attributes: [
              'isDefaultJudgement',
              'isAcquittedByPublicProsecutionOffice',
            ],
          },
          appealVerdicts: {
            attributes: ['isAcquittedByPublicProsecutionOffice'],
          },
        },
      },
      verdictAppealCase: {
        attributes: ['appealState'],
        includes: {
          appealEventLogs: {
            attributes: ['eventType', 'defendantId', 'userRole', 'created'],
          },
        },
      },
    })
  })
})

// The prison admin's indictment lists hold defendants sent on a court of
// appeals verdict beside defendants sent on a district court verdict, a row
// per defendant.
describe('after verdict appeal cell generators for the prison admin', () => {
  const prisonAdminUser = {
    role: UserRole.PRISON_SYSTEM_STAFF,
    institution: { type: InstitutionType.PRISON_ADMIN },
  } as User

  const row = (overrides: Partial<CaseTableRowCase> = {}) =>
    ({
      courtCaseNumber: 'S-222/2021',
      policeCaseNumbers: ['007-2020-56798'],
      court: { name: 'Héraðsdómur Reykjavíkur' },
      indictmentRulingDecision: CaseIndictmentRulingDecision.RULING,
      // An expanded row carries the one defendant it is about.
      defendants: [
        {
          id: 'defendant_1',
          publicProsecutorIsRegisteredInPoliceSystem: true,
          verdicts: [{ isAcquittedByPublicProsecutionOffice: true }],
        },
      ],
      ...overrides,
    } as CaseTableRowCase)

  // The defendant of the row is party to the appeal.
  const completed = (appealRulingType?: AppealRulingType) =>
    ({
      appealCaseNumber: '555/2026',
      appealState: AppealCaseState.COMPLETED,
      appealRulingType,
      appealEventLogs: [
        {
          defendantId: 'defendant_1',
          eventType: AppealEventType.APPEALED,
          userRole: UserRole.DEFENDER,
        },
      ],
    } as AppealCase)

  describe('case number', () => {
    const generate = (c: CaseTableRowCase) =>
      caseTableCellGenerators.caseNumberAfterVerdictAppeal.generate(
        c,
        prisonAdminUser,
      )

    it('leads with the court of appeals number of a completed verdict appeal', () => {
      expect(generate(row({ completedVerdictAppeal: completed() }))).toEqual({
        value: {
          strList: ['555/2026', 'HDR: S-222/2021', '007-2020-56798'],
          hasCheckMark: false,
        },
        sortValue: 'HDR202100222',
      })
    })

    it('is the plain case number without one', () => {
      const c = row()

      expect(generate(c)).toEqual(
        caseTableCellGenerators.caseNumber.generate(c, prisonAdminUser),
      )
      expect(generate(c).value).toEqual({
        strList: ['', 'HDR: S-222/2021', '007-2020-56798'],
        hasCheckMark: false,
      })
    })

    // The case-level appeal of a ruling is no part of this list.
    it('does not show the number of another appeal', () => {
      expect(
        generate(
          row({ appeal: { appealCaseNumber: '111/2026' } as AppealCase }),
        ).value,
      ).toEqual({
        strList: ['', 'HDR: S-222/2021', '007-2020-56798'],
        hasCheckMark: false,
      })
    })
  })

  describe('ruling type', () => {
    const generate = (c: CaseTableRowCase) =>
      caseTableCellGenerators.rulingTypeAfterVerdictAppeal.generate(
        c,
        prisonAdminUser,
      ).value

    it('follows the outcome of a completed verdict appeal', () => {
      expect(
        generate(
          row({ completedVerdictAppeal: completed(AppealRulingType.VERDICT) }),
        ),
      ).toEqual({ color: 'darkerBlue', text: 'Dómur' })
      expect(
        generate(
          row({ completedVerdictAppeal: completed(AppealRulingType.RULING) }),
        ),
      ).toEqual({ color: 'blueberry', text: 'Úrskurður' })
    })

    it('is the district court type without one', () => {
      // No acquittal tag: that is the public prosecution office's alone.
      expect(generate(row())).toEqual({ color: 'darkerBlue', text: 'Dómur' })
      expect(
        generate(
          row({
            defendants: [
              { id: 'defendant_1', verdicts: [{ isDefaultJudgement: true }] },
            ] as Defendant[],
          }),
        ),
      ).toEqual(
        caseTableCellGenerators.rulingType.generate(
          row({
            defendants: [
              { id: 'defendant_1', verdicts: [{ isDefaultJudgement: true }] },
            ] as Defendant[],
          }),
          prisonAdminUser,
        ).value,
      )
      expect(
        generate(
          row({ indictmentRulingDecision: CaseIndictmentRulingDecision.FINE }),
        ),
      ).toEqual({ color: 'darkerBlue', text: 'Viðurlagaákvörðun' })
    })
  })
})

describe('prison admin receival cell generators', () => {
  const user = {
    role: UserRole.PRISON_SYSTEM_STAFF,
    institution: { type: InstitutionType.PRISON_ADMIN },
  } as User

  const row = (events: [DefendantEventType, string][]) =>
    ({
      defendants: [
        {
          id: 'defendant_1',
          eventLogs: events.map(([eventType, created]) => ({
            eventType,
            created: new Date(created),
          })),
        },
      ],
    } as CaseTableRowCase)

  const cells = (c: CaseTableRowCase) => [
    caseTableCellGenerators.prisonAdminReceivalDate.generate(c, user).value,
    caseTableCellGenerators.prisonAdminState.generate(c, user).value,
  ]

  const received = [{ str: '2.3.2026' }, { color: 'blue', text: 'Móttekið' }]
  const fresh = [undefined, { color: 'purple', text: 'Nýtt' }]

  it('is new until the prison admin opens the defendant', () => {
    expect(
      cells(row([[DefendantEventType.SENT_TO_PRISON_ADMIN, '2026-03-01']])),
    ).toEqual(fresh)
  })

  it('is received once the prison admin has opened what was sent', () => {
    expect(
      cells(
        row([
          [DefendantEventType.SENT_TO_PRISON_ADMIN, '2026-03-01'],
          [DefendantEventType.OPENED_BY_PRISON_ADMIN, '2026-03-02'],
        ]),
      ),
    ).toEqual(received)
  })

  it('is new again when the defendant is sent again after it was opened', () => {
    expect(
      cells(
        row([
          [DefendantEventType.SENT_TO_PRISON_ADMIN, '2026-03-01'],
          [DefendantEventType.OPENED_BY_PRISON_ADMIN, '2026-03-02'],
          [DefendantEventType.SENT_TO_PRISON_ADMIN, '2026-04-01'],
        ]),
      ),
    ).toEqual(fresh)
  })

  // Defendants were sent before sends were logged.
  it('is received when opened with no send on record', () => {
    expect(
      cells(row([[DefendantEventType.OPENED_BY_PRISON_ADMIN, '2026-03-02']])),
    ).toEqual(received)
  })
})

// The office's lists hold rows that have come back from the court of appeals
// beside rows that never went there. A row carries completedVerdictAppeal only
// in the first case - see toRow - and that alone decides which round a column
// answers for.
describe('public prosecution office columns after a verdict appeal', () => {
  const officeUser = {
    role: UserRole.PUBLIC_PROSECUTOR_STAFF,
    institution: { type: InstitutionType.PUBLIC_PROSECUTORS_OFFICE },
  } as User

  // Dates are counted from the clock: a fixed date would leave the appeal
  // window for good one day.
  const daysAgo = (days: number) =>
    new Date(Date.now() - getMillisecondsFromDays(days))
  const withinWindow = daysAgo(2)
  const pastWindow = daysAgo(60)

  const appealedBy = (...defendantIds: string[]) =>
    defendantIds.map((defendantId) => ({
      defendantId,
      eventType: AppealEventType.APPEALED,
      userRole: UserRole.DEFENDER,
      created: pastWindow,
    })) as AppealCase['appealEventLogs']

  // The defendant of the row is party to the appeal unless a test says
  // otherwise.
  const completedAppeal = (appeal: Partial<AppealCase> = {}) =>
    ({
      appealState: AppealCaseState.COMPLETED,
      appealCaseNumber: '555/2026',
      appealRulingType: AppealRulingType.VERDICT,
      appealRulingDate: withinWindow,
      appealEventLogs: appealedBy('defendant_1'),
      ...appeal,
    } as AppealCase)

  const row = ({
    defendant = {},
    verdict,
    appealVerdict,
    completedVerdictAppeal,
    ...theCase
  }: {
    defendant?: Partial<Defendant>
    verdict?: Partial<Verdict>
    appealVerdict?: Partial<AppealVerdict>
    completedVerdictAppeal?: AppealCase
  } & Partial<Case> = {}) =>
    ({
      policeCaseNumbers: ['007-2020-56798'],
      courtCaseNumber: 'S-222/2021',
      court: { name: 'Héraðsdómur Reykjavíkur' },
      indictmentRulingDecision: CaseIndictmentRulingDecision.RULING,
      rulingDate: pastWindow,
      indictmentReviewer: { name: 'District Reviewer' },
      appealProsecutor: { name: 'Appeal Prosecutor' },
      defendants: [
        {
          id: 'defendant_1',
          verdicts: verdict ? [verdict] : [],
          appealVerdicts: appealVerdict ? [appealVerdict] : [],
          ...defendant,
        } as Defendant,
      ],
      ...theCase,
      completedVerdictAppeal,
    } as CaseTableRowCase)

  describe('case number', () => {
    const strList = (c: CaseTableRowCase) =>
      (
        caseTableCellGenerators.caseNumberAfterVerdictAppeal.generate(
          c,
          officeUser,
        ).value as { strList: string[] }
      ).strList

    it('shows all three numbers for a row come back from the court of appeals', () => {
      expect(
        strList(row({ completedVerdictAppeal: completedAppeal() })),
      ).toEqual(['555/2026', 'HDR: S-222/2021', '007-2020-56798'])
    })

    it('shows no court of appeals number for a row that never went there', () => {
      expect(strList(row())).toEqual(['', 'HDR: S-222/2021', '007-2020-56798'])
    })
  })

  describe('type', () => {
    const text = (c: CaseTableRowCase) =>
      (
        caseTableCellGenerators.rulingTypeAfterVerdictAppeal.generate(
          c,
          officeUser,
        ).value as { text: string } | undefined
      )?.text

    it.each([
      [AppealRulingType.VERDICT, 'Dómur'],
      [AppealRulingType.RULING, 'Úrskurður'],
    ])(
      'shows how the court of appeals concluded with %s',
      (appealRulingType, expected) => {
        expect(
          text(
            row({
              indictmentRulingDecision: CaseIndictmentRulingDecision.FINE,
              completedVerdictAppeal: completedAppeal({ appealRulingType }),
            }),
          ),
        ).toBe(expected)
      },
    )

    // A co-defendant who is not party to the appeal keeps the district court
    // verdict, and is on the office's lists for it.
    it('keeps the district court type for a defendant who is not party to the appeal', () => {
      const appeal = completedAppeal({
        appealRulingType: AppealRulingType.RULING,
        appealEventLogs: appealedBy('co_defendant'),
      })

      expect(
        text(
          row({
            verdict: { isAcquittedByPublicProsecutionOffice: true },
            completedVerdictAppeal: appeal,
          }),
        ),
      ).toBe('Sýknudómur')
      expect(
        text(
          row({
            indictmentRulingDecision: CaseIndictmentRulingDecision.FINE,
            completedVerdictAppeal: appeal,
          }),
        ),
      ).toBe('Viðurlagaákvörðun')
    })

    it('keeps the district court type for a row that never went to the court of appeals', () => {
      expect(
        text(row({ verdict: { isAcquittedByPublicProsecutionOffice: true } })),
      ).toBe('Sýknudómur')
      expect(
        text(
          row({ indictmentRulingDecision: CaseIndictmentRulingDecision.FINE }),
        ),
      ).toBe('Viðurlagaákvörðun')
    })
  })

  describe('service state', () => {
    const text = (c: CaseTableRowCase) =>
      (
        caseTableCellGenerators.subpoenaServiceStateAfterVerdictAppeal.generate(
          c,
          officeUser,
        ).value as { text: string } | undefined
      )?.text

    // The district court verdict of every returned row here was served long
    // ago, so a cell that still read it would say "Frestur liðinn".
    const servedDistrictVerdict = {
      serviceRequirement: ServiceRequirement.REQUIRED,
      serviceDate: pastWindow,
    }

    const returnedRow = (
      appealVerdict?: Partial<AppealVerdict>,
      appeal?: Partial<AppealCase>,
    ) =>
      row({
        verdict: servedDistrictVerdict,
        appealVerdict,
        completedVerdictAppeal: completedAppeal(appeal),
      })

    const confirmed = { serviceDecisionConfirmedDate: withinWindow }

    it('is empty while no service of the court of appeals verdict is recorded', () => {
      expect(text(returnedRow())).toBeUndefined()
    })

    it('is empty while the service decision is a draft', () => {
      expect(
        text(
          returnedRow({ serviceRequirement: ServiceRequirement.NOT_REQUIRED }),
        ),
      ).toBeUndefined()
    })

    // The office can reopen the decision after the police have served the
    // verdict. The lists do not count the decision until it is confirmed
    // again, so a row with a window long closed stays on the reviewed list -
    // and the cell must not say "Frestur liðinn" there.
    it('is empty while a decision is reopened, also after the police served the verdict', () => {
      expect(
        text(
          returnedRow({
            serviceRequirement: ServiceRequirement.REQUIRED,
            externalPoliceDocumentId: 'police_document_id',
            serviceStatus: VerdictServiceStatus.ELECTRONICALLY,
            serviceDate: pastWindow,
          }),
        ),
      ).toBeUndefined()
    })

    it('shows a verdict waiting to be served as not served', () => {
      expect(
        text(
          returnedRow({
            ...confirmed,
            serviceRequirement: ServiceRequirement.REQUIRED,
            sentToServiceDate: withinWindow,
          }),
        ),
      ).toBe('Óbirt')
    })

    it('shows a verdict whose service failed as not served', () => {
      expect(
        text(
          returnedRow({
            ...confirmed,
            serviceRequirement: ServiceRequirement.REQUIRED,
            serviceStatus: VerdictServiceStatus.FAILED,
            serviceDate: withinWindow,
          }),
        ),
      ).toBe('Óbirt')
    })

    it.each([
      [VerdictServiceStatus.ELECTRONICALLY],
      [VerdictServiceStatus.LEGAL_PAPER],
    ])('counts the appeal window from a %s service', (serviceStatus) => {
      const served = (serviceDate: Date) =>
        returnedRow({
          ...confirmed,
          serviceRequirement: ServiceRequirement.REQUIRED,
          serviceStatus,
          serviceDate,
        })

      expect(text(served(withinWindow))).toBe('Á fresti')
      expect(text(served(pastWindow))).toBe('Frestur liðinn')
    })

    it.each([
      [ServiceRequirement.NOT_REQUIRED],
      [ServiceRequirement.NOT_APPLICABLE],
    ])(
      'counts the appeal window from the conclusion of the appeal when service is %s',
      (serviceRequirement) => {
        const appealVerdict = { ...confirmed, serviceRequirement }

        expect(
          text(returnedRow(appealVerdict, { appealRulingDate: withinWindow })),
        ).toBe('Á fresti')
        expect(
          text(returnedRow(appealVerdict, { appealRulingDate: pastWindow })),
        ).toBe('Frestur liðinn')
      },
    )

    it('reads the latest appeal verdict of the defendant', () => {
      const c = row({
        defendant: {
          appealVerdicts: [
            {
              ...confirmed,
              created: daysAgo(5),
              serviceRequirement: ServiceRequirement.NOT_REQUIRED,
            },
            {
              ...confirmed,
              created: daysAgo(1),
              serviceRequirement: ServiceRequirement.REQUIRED,
            },
          ] as AppealVerdict[],
        },
        completedVerdictAppeal: completedAppeal(),
      })

      expect(text(c)).toBe('Óbirt')
    })

    // The office's lists have a row per defendant, but the column does not
    // rely on it.
    describe('with more than one defendant on the row', () => {
      const servedLongAgo = {
        ...confirmed,
        serviceRequirement: ServiceRequirement.REQUIRED,
        serviceStatus: VerdictServiceStatus.ELECTRONICALLY,
        serviceDate: pastWindow,
      }

      const rowWith = (...appealVerdicts: Partial<AppealVerdict>[][]) =>
        row({
          defendants: appealVerdicts.map(
            (defendantAppealVerdicts, index) =>
              ({
                id: `defendant_${index}`,
                verdicts: [servedDistrictVerdict],
                appealVerdicts: defendantAppealVerdicts,
              } as Defendant),
          ),
          completedVerdictAppeal: completedAppeal({
            appealRulingDate: withinWindow,
            appealEventLogs: appealedBy(
              ...appealVerdicts.map((_, index) => `defendant_${index}`),
            ),
          }),
        })

      it('skips a defendant who has no appeal verdict', () => {
        expect(text(rowWith([servedLongAgo], []))).toBe('Frestur liðinn')
      })

      it('counts the window from the service that came last', () => {
        expect(
          text(
            rowWith(
              [servedLongAgo],
              [
                {
                  ...confirmed,
                  serviceRequirement: ServiceRequirement.NOT_REQUIRED,
                },
              ],
            ),
          ),
        ).toBe('Á fresti')
      })

      it('shows the verdict as not served while the decision for one defendant is reopened', () => {
        expect(
          text(
            rowWith(
              [servedLongAgo],
              [{ serviceRequirement: ServiceRequirement.NOT_REQUIRED }],
            ),
          ),
        ).toBe('Óbirt')
      })

      it('is empty while no decision counts for any defendant', () => {
        expect(
          text(
            rowWith(
              [{ serviceRequirement: ServiceRequirement.NOT_REQUIRED }],
              [],
            ),
          ),
        ).toBeUndefined()
      })
    })

    // The row of a co-defendant who is not party to the appeal is about their
    // own district court verdict, so its service is what the office follows.
    it('keeps the district court service state for a defendant who is not party to the appeal', () => {
      const appeal = completedAppeal({
        appealEventLogs: appealedBy('co_defendant'),
      })

      expect(
        text(
          row({
            verdict: { serviceRequirement: ServiceRequirement.REQUIRED },
            completedVerdictAppeal: appeal,
          }),
        ),
      ).toBe('Óbirt')
      expect(
        text(
          row({
            verdict: servedDistrictVerdict,
            completedVerdictAppeal: appeal,
          }),
        ),
      ).toBe('Frestur liðinn')
    })

    // A party that withdrew is no longer party to the appeal.
    it('keeps the district court service state for a defendant who withdrew the appeal', () => {
      expect(
        text(
          row({
            verdict: { serviceRequirement: ServiceRequirement.REQUIRED },
            completedVerdictAppeal: completedAppeal({
              appealEventLogs: [
                ...(appealedBy('defendant_1') ?? []),
                {
                  defendantId: 'defendant_1',
                  eventType: AppealEventType.APPEAL_WITHDRAWN,
                  userRole: UserRole.DEFENDER,
                  created: withinWindow,
                },
              ] as AppealCase['appealEventLogs'],
            }),
          }),
        ),
      ).toBe('Óbirt')
    })

    it('keeps the district court service state for a row that never went to the court of appeals', () => {
      expect(text(row({ verdict: servedDistrictVerdict }))).toBe(
        'Frestur liðinn',
      )
      expect(
        text(
          row({
            verdict: { serviceRequirement: ServiceRequirement.REQUIRED },
            // An appeal verdict without a completed appeal is not read.
            appealVerdict: {
              ...confirmed,
              serviceRequirement: ServiceRequirement.NOT_REQUIRED,
            },
          }),
        ),
      ).toBe('Óbirt')
    })

    it('fetches the service of both verdicts, the conclusion of the appeal and its parties', () => {
      expect(
        caseTableCellGenerators.subpoenaServiceStateAfterVerdictAppeal.includes,
      ).toEqual({
        defendants: {
          attributes: [],
          includes: {
            verdicts: { attributes: ['serviceRequirement', 'serviceDate'] },
            appealVerdicts: {
              attributes: [
                'created',
                'serviceRequirement',
                'serviceDecisionConfirmedDate',
                'serviceStatus',
                'serviceDate',
              ],
            },
          },
        },
        verdictAppealCase: {
          attributes: ['appealState', 'appealRulingDate'],
          includes: {
            appealEventLogs: {
              attributes: ['eventType', 'defendantId', 'userRole', 'created'],
            },
          },
        },
      })
    })
  })

  describe('prosecutor', () => {
    const str = (c: CaseTableRowCase) =>
      (
        caseTableCellGenerators.indictmentReviewerAfterVerdictAppeal.generate(
          c,
          officeUser,
        ).value as { str: string } | undefined
      )?.str

    it('names the appeal prosecutor for a row come back from the court of appeals', () => {
      expect(str(row({ completedVerdictAppeal: completedAppeal() }))).toBe(
        'Appeal Prosecutor',
      )
    })

    it('names the reviewer for a row that never went to the court of appeals', () => {
      expect(str(row())).toBe('District Reviewer')
    })
  })

  describe('decision', () => {
    const value = (c: CaseTableRowCase) =>
      caseTableCellGenerators.indictmentReviewDecisionAfterVerdictAppeal.generate(
        c,
        officeUser,
      ).value

    // The district court round of every returned row here ended with the
    // prosecution appealing and the defendant too, so a cell that still read
    // it would say "Áfrýja" and "Ákærði áfrýjar".
    const returnedRow = (
      appealVerdictReviewDecision?: AppealVerdictReviewDecision,
    ) =>
      row({
        defendant: {
          indictmentReviewDecision: IndictmentCaseReviewDecision.APPEAL,
          appealVerdictReviewDecision,
        },
        verdict: { appealDate: pastWindow },
        completedVerdictAppeal: completedAppeal(),
      })

    it.each([
      [AppealVerdictReviewDecision.REQUEST_LEAVE_TO_APPEAL, 'Áfrýjunarleyfi'],
      [AppealVerdictReviewDecision.ACCEPT, 'Una'],
      [undefined, 'Í yfirlestri'],
    ])(
      'shows the decision on the court of appeals verdict: %s',
      (decision, text) => {
        expect(value(returnedRow(decision))).toEqual({
          firstTag: { color: 'darkerBlue', text },
        })
      },
    )

    it('shows a request for leave to appeal for any defendant on the row', () => {
      expect(
        value(
          row({
            defendants: [
              {
                appealVerdictReviewDecision: AppealVerdictReviewDecision.ACCEPT,
              },
              {
                appealVerdictReviewDecision:
                  AppealVerdictReviewDecision.REQUEST_LEAVE_TO_APPEAL,
              },
            ] as Defendant[],
            completedVerdictAppeal: completedAppeal(),
          }),
        ),
      ).toEqual({ firstTag: { color: 'darkerBlue', text: 'Áfrýjunarleyfi' } })
    })

    it('keeps the district court decision for a row that never went to the court of appeals', () => {
      expect(
        value(
          row({
            defendant: {
              indictmentReviewDecision: IndictmentCaseReviewDecision.ACCEPT,
              // A decision on a court of appeals verdict that is not out is
              // not read.
              appealVerdictReviewDecision:
                AppealVerdictReviewDecision.REQUEST_LEAVE_TO_APPEAL,
            },
            verdict: { appealDate: pastWindow },
          }),
        ),
      ).toEqual({
        firstTag: { color: 'darkerBlue', text: 'Una' },
        secondTag: { color: 'red', text: 'Ákærði áfrýjar' },
      })
    })

    it('fetches both decisions and the state of the appeal', () => {
      expect(
        caseTableCellGenerators.indictmentReviewDecisionAfterVerdictAppeal
          .includes,
      ).toEqual({
        defendants: {
          attributes: [
            'indictmentReviewDecision',
            'appealVerdictReviewDecision',
          ],
          includes: { verdicts: { attributes: ['appealDate'] } },
        },
        verdictAppealCase: { attributes: ['appealState'] },
      })
    })
  })
})

// The columns of a list that holds cases come back from the court of
// appeals beside cases that never went there. What tells the rows apart is
// whether the row carries a completed verdict appeal, which is settled when
// the row is built - see caseTable.types - so here the row is handed over
// with it or without it.
describe('case number, ruling date and ruling type after a verdict appeal', () => {
  const officeUser = {
    role: UserRole.PUBLIC_PROSECUTOR_STAFF,
    institution: { type: InstitutionType.PUBLIC_PROSECUTORS_OFFICE },
  } as User

  const row = (overrides: Record<string, unknown> = {}) =>
    ({
      policeCaseNumbers: ['007-2022-45678'],
      courtCaseNumber: 'S-301/2022',
      court: { name: 'Héraðsdómur Reykjavíkur' },
      indictmentRulingDecision: CaseIndictmentRulingDecision.RULING,
      defendants: [{ id: 'defendant_1', verdicts: [], appealVerdicts: [] }],
      ...overrides,
    } as unknown as CaseTableRowCase)

  const completed = (appeal: Partial<AppealCase> = {}) =>
    ({
      appealState: AppealCaseState.COMPLETED,
      appealCaseNumber: '2041/2022',
      // The defendant of the row is party to the appeal.
      appealEventLogs: [
        {
          defendantId: 'defendant_1',
          eventType: AppealEventType.APPEALED,
          userRole: UserRole.DEFENDER,
        },
      ],
      ...appeal,
    } as AppealCase)

  describe('case number', () => {
    const numbers = (c: CaseTableRowCase) =>
      (
        caseTableCellGenerators.caseNumberAfterVerdictAppeal.generate(
          c,
          officeUser,
        ).value as { strList: string[] }
      ).strList

    it('shows all three numbers for a row that carries a completed verdict appeal', () => {
      expect(numbers(row({ completedVerdictAppeal: completed() }))).toEqual([
        '2041/2022',
        'HDR: S-301/2022',
        '007-2022-45678',
      ])
    })

    it('leaves the court of appeals number out for a row without one', () => {
      expect(numbers(row())).toEqual(['', 'HDR: S-301/2022', '007-2022-45678'])
    })

    // The row's own appeal is not what this column reads: on these lists it
    // would be a case-level appeal, which says nothing about a verdict come
    // back from the court of appeals.
    it('does not show the number of the appeal the row is about', () => {
      expect(
        numbers(row({ appeal: { appealCaseNumber: '1111/2022' } })),
      ).toEqual(['', 'HDR: S-301/2022', '007-2022-45678'])
    })

    it('keeps the check mark of the public prosecution office', () => {
      expect(
        caseTableCellGenerators.caseNumberAfterVerdictAppeal.generate(
          row({
            completedVerdictAppeal: completed(),
            defendants: [
              {
                id: 'defendant_1',
                publicProsecutorIsRegisteredInPoliceSystem: true,
              },
            ],
          }),
          officeUser,
        ).value,
      ).toEqual(expect.objectContaining({ hasCheckMark: true }))
    })

    // The state is what building the row decides on.
    // The event logs say whom the appeal concerns, for a list with a row per
    // defendant.
    it('fetches the number, the state and the event logs of the verdict appeal', () => {
      expect(
        caseTableCellGenerators.caseNumberAfterVerdictAppeal.includes
          ?.verdictAppealCase,
      ).toEqual({
        attributes: ['appealCaseNumber', 'appealState'],
        includes: {
          appealEventLogs: {
            attributes: ['eventType', 'defendantId', 'userRole', 'created'],
          },
        },
      })
    })
  })

  describe('ruling date', () => {
    const districtDate = new Date('2026-03-02T12:00:00Z')
    const appealDate = new Date('2026-11-05T12:00:00Z')

    it.each([
      [
        'the court of appeals date for a party to the completed appeal',
        { completedVerdictAppeal: completed({ appealRulingDate: appealDate }) },
        '5.11.2026',
      ],
      [
        'the district court date for a defendant not party to it',
        {
          completedVerdictAppeal: completed({
            appealRulingDate: appealDate,
            appealEventLogs: [],
          }),
        },
        '2.3.2026',
      ],
      ['the district court date without one', {}, '2.3.2026'],
    ])('shows %s', (_, overrides, expected) => {
      expect(
        caseTableCellGenerators.rulingDateAfterVerdictAppeal.generate(
          row({ rulingDate: districtDate, ...overrides }),
          officeUser,
        ).value,
      ).toEqual({ str: expected })
    })
  })

  describe('ruling type', () => {
    const type = (c: CaseTableRowCase) =>
      caseTableCellGenerators.rulingTypeAfterVerdictAppeal.generate(
        c,
        officeUser,
      ).value

    it.each([
      [AppealRulingType.VERDICT, { color: 'darkerBlue', text: 'Dómur' }],
      [AppealRulingType.RULING, { color: 'blueberry', text: 'Úrskurður' }],
    ])(
      'shows how the court of appeals concluded with %s',
      (appealRulingType, expected) => {
        expect(
          type(
            row({
              // A fine by the district court: the row is not about it.
              indictmentRulingDecision: CaseIndictmentRulingDecision.FINE,
              completedVerdictAppeal: completed({ appealRulingType }),
            }),
          ),
        ).toEqual(expected)
      },
    )

    it('is empty while the court of appeals has recorded no type', () => {
      expect(type(row({ completedVerdictAppeal: completed() }))).toBeUndefined()
    })

    it.each([
      [
        CaseIndictmentRulingDecision.RULING,
        { color: 'darkerBlue', text: 'Dómur' },
      ],
      [
        CaseIndictmentRulingDecision.FINE,
        { color: 'darkerBlue', text: 'Viðurlagaákvörðun' },
      ],
    ])(
      'answers as the ruling type column for a row without a completed verdict appeal - %s',
      (indictmentRulingDecision, expected) => {
        const c = row({ indictmentRulingDecision })

        expect(type(c)).toEqual(expected)
        expect(type(c)).toEqual(
          caseTableCellGenerators.rulingType.generate(c, officeUser).value,
        )
      },
    )

    it('fetches the type beside what the ruling type column fetches', () => {
      expect(
        caseTableCellGenerators.rulingTypeAfterVerdictAppeal.includes,
      ).toEqual({
        ...caseTableCellGenerators.rulingType.includes,
        verdictAppealCase: {
          ...caseTableCellGenerators.rulingType.includes?.verdictAppealCase,
          attributes: ['appealState', 'appealRulingType'],
        },
      })
    })
  })
})
