import {
  DEFENDER_INDICTMENT_CASE_APPEAL_ADD_FILES_ROUTE,
  DEFENDER_INDICTMENT_CASE_ROUTE,
  PROSECUTION_INDICTMENT_CASE_APPEAL_ADD_FILES_ROUTE,
  PROSECUTION_INDICTMENT_CASE_OVERVIEW_ROUTE,
} from '@judicial/judicial-system/consts'
import {
  canProsecutorAddVerdictAppealAdditionalFiles,
  Feature,
  isCourtOfAppealsUser,
  isDefenceUser,
  isProsecutionUser,
  isPublicProsecutionOfficeUser,
  isVerdictAppealOpenForAdditionalFiles,
  verdictAppealAdditionalFileCategories,
} from '@judicial/judicial-system/types'
import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import {
  type CaseFile,
  CaseFileCategory,
  type User,
} from '@judicial/judicial-system-web/src/graphql/schema'
import {
  type DefenceUserPartyIds,
  getDefenceUserAppealConfirmedPartyIds,
} from '@judicial/judicial-system-web/src/utils/utils'

import { canDefenceUserAccessVerdictAppealFiles } from '../VerdictAppealFiles/VerdictAppealFiles.logic'

/**
 * The additional files (viðbótargögn) the parties have added to the verdict
 * appeal. They belong to the appeal as a whole, so everyone who may open
 * verdict appeal files gets all of them, whoever added them.
 */
export const getVerdictAppealAdditionalFiles = (
  workingCase: Pick<WorkingCase, 'caseFiles' | 'defendants' | 'civilClaimants'>,
  user: User | undefined,
): CaseFile[] => {
  const canRole =
    isPublicProsecutionOfficeUser(user) ||
    isCourtOfAppealsUser(user) ||
    isProsecutionUser(user) ||
    canDefenceUserAccessVerdictAppealFiles(workingCase, user)

  if (!canRole) {
    return []
  }

  return (workingCase.caseFiles ?? []).filter(
    (file) =>
      Boolean(
        file.category &&
          verdictAppealAdditionalFileCategories.includes(file.category),
      ) && (file.rulingFileId ?? null) === null,
  )
}

export interface VerdictAppealAdditionalFilesUpload {
  category: CaseFileCategory
  // The parties an advocate may add the files for. Empty for the prosecution,
  // whose files name no party.
  parties: DefenceUserPartyIds[]
}

/**
 * What this user adds to the verdict appeal, or undefined when they add
 * nothing: the appeal prosecutor once the court of appeals has registered its
 * case number, and an advocate the court of appeals has confirmed, for as long
 * as the appeal is open. The backend enforces all of it again.
 */
export const getVerdictAppealAdditionalFilesUpload = (
  workingCase: Pick<
    WorkingCase,
    | 'type'
    | 'defendants'
    | 'civilClaimants'
    | 'appealProsecutor'
    | 'verdictAppealCase'
  >,
  user: User | undefined,
  features: Feature[],
): VerdictAppealAdditionalFilesUpload | undefined => {
  if (
    !features.includes(Feature.INDICTMENT_APPEAL) ||
    !isVerdictAppealOpenForAdditionalFiles(workingCase.verdictAppealCase)
  ) {
    return undefined
  }

  if (isDefenceUser(user)) {
    const parties = getDefenceUserAppealConfirmedPartyIds(workingCase, user)

    return parties.length > 0
      ? {
          category: CaseFileCategory.DEFENDANT_VERDICT_APPEAL_ADDITIONAL_FILE,
          parties,
        }
      : undefined
  }

  return canProsecutorAddVerdictAppealAdditionalFiles(
    user,
    workingCase.appealProsecutor?.id,
    workingCase.verdictAppealCase,
  )
    ? {
        category: CaseFileCategory.PROSECUTOR_VERDICT_APPEAL_ADDITIONAL_FILE,
        parties: [],
      }
    : undefined
}

// The page where this user adds the files, and the overview it returns to.
export const getVerdictAppealAdditionalFilesRoutes = (
  user: User | undefined,
): { addFiles: string; overview: string } =>
  isDefenceUser(user)
    ? {
        addFiles: DEFENDER_INDICTMENT_CASE_APPEAL_ADD_FILES_ROUTE,
        overview: DEFENDER_INDICTMENT_CASE_ROUTE,
      }
    : {
        addFiles: PROSECUTION_INDICTMENT_CASE_APPEAL_ADD_FILES_ROUTE,
        overview: PROSECUTION_INDICTMENT_CASE_OVERVIEW_ROUTE,
      }

const getPartyName = (
  workingCase: Pick<WorkingCase, 'defendants' | 'civilClaimants'>,
  party: DefenceUserPartyIds,
): string | undefined =>
  (party.defendantId
    ? workingCase.defendants?.find(({ id }) => id === party.defendantId)?.name
    : workingCase.civilClaimants?.find(({ id }) => id === party.civilClaimantId)
        ?.name) ?? undefined

// An advocate of several parties says whose files they are adding.
export const getVerdictAppealAdditionalFilesPartyOptions = (
  workingCase: Pick<WorkingCase, 'defendants' | 'civilClaimants'>,
  parties: DefenceUserPartyIds[],
): { label: string; value: string }[] =>
  parties.map((party, index) => ({
    label:
      getPartyName(workingCase, party) ??
      (party.defendantId ? 'Dómfelldi' : 'Bótakröfuhafi'),
    value: `${index}`,
  }))

// Who the "sendi inn" line of a file names. The defence category serves the
// civil claimants too, so the party the file names decides.
export const getVerdictAppealAdditionalFileRoleTitle = (
  workingCase: Pick<WorkingCase, 'civilClaimants'>,
  file: Pick<CaseFile, 'category' | 'civilClaimantId'>,
): string => {
  if (
    file.category === CaseFileCategory.PROSECUTOR_VERDICT_APPEAL_ADDITIONAL_FILE
  ) {
    return 'Ákæruvald'
  }

  if (!file.civilClaimantId) {
    return 'Verjandi'
  }

  const civilClaimant = workingCase.civilClaimants?.find(
    ({ id }) => id === file.civilClaimantId,
  )

  return civilClaimant?.appealSpokespersonIsLawyer ??
    civilClaimant?.spokespersonIsLawyer
    ? 'Lögmaður'
    : 'Réttargæslumaður'
}
