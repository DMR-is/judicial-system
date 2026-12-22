import {
  formatAppealCaseName,
  formatNationalId,
  resolveAppealCaseName,
} from '@judicial/judicial-system/formatters'
import { AppealSummonsAppellantSide } from '@judicial/judicial-system/types'
import type { WorkingCase } from '@judicial/judicial-system-web/src/components'
import type {
  AppealSummons,
  CivilClaimant,
} from '@judicial/judicial-system-web/src/graphql/schema'
import type { StandingAppealSummonsDefendant } from '@judicial/judicial-system-web/src/utils/standingVerdictAppeals'

type PrefillDefendant = {
  name?: string | null
  nationalId?: string | null
  address?: string | null
}

type PrefillCivilClaimant = {
  name?: string | null
  nationalId?: string | null
}

const DEFENCE_CLAIMS =
  'Ákærði krefst þess aðallega að hann verði sýknaður, en til vara að refsing og önnur viðurlög verði felld niður og til þrautavara að tildæmd refsing verði lækkuð verulega. Þá er þess krafist að allur sakarkostnaður verði lagður á ríkissjóð.'

const prosecutionClaims = (defendant: PrefillDefendant): string =>
  `Málinu er áfrýjað gagnvart ákærða, ${
    defendant.name ?? ''
  }, kennitala ${formatNationalId(defendant.nationalId)}, ${
    defendant.address ?? ''
  }. Ákæruvaldið krefst þess að ákærði verði sakfelldur fyrir þá háttsemi sem honum er gefin að sök í ákæru, og dæmdur til refsingar. Þá er þess krafist að ákærða verði gert að greiða allan sakarkostnað.`

const civilClaimantLines = (civilClaimants: PrefillCivilClaimant[]): string => {
  if (civilClaimants.length === 0) {
    return ''
  }

  const heading =
    civilClaimants.length === 1
      ? 'Dæmda einkaréttarkröfu á:'
      : 'Dæmdar einkaréttarkröfur eiga:'

  const awarded = civilClaimants
    .map(
      (claimant) =>
        `${claimant.name ?? ''}, kennitala ${formatNationalId(
          claimant.nationalId,
        )}, heimilisfang.`,
    )
    .join('\n')

  const raised = civilClaimants
    .map(
      (claimant) =>
        `${claimant.name ?? ''} hafði uppi einkaréttarkröfu fyrir héraðsdómi.`,
    )
    .join('\n')

  return `\n\n${heading}\n${awarded}\n\n${raised}`
}

export const prefillAppealSummonsClaims = (
  appellantSide: AppealSummonsAppellantSide,
  defendant: PrefillDefendant,
  civilClaimants: PrefillCivilClaimant[] = [],
): string => {
  const base =
    appellantSide === AppealSummonsAppellantSide.PROSECUTION
      ? prosecutionClaims(defendant)
      : DEFENCE_CLAIMS

  return `${base}${civilClaimantLines(civilClaimants)}`
}

export type AppealSummonsFormSection = {
  defendantId: string
  name?: string | null
  appellantSide: AppealSummonsAppellantSide
  claims: string
  included: boolean
}

/**
 * Civil claimants linked to a defendant for claims prefill. Empty / missing
 * defendantIds means the claim applies to every defendant (same rule as
 * subpoena packaging).
 */
export const civilClaimantsForDefendant = (
  civilClaimants: Pick<CivilClaimant, 'name' | 'nationalId' | 'defendantIds'>[],
  defendantId: string,
): Pick<CivilClaimant, 'name' | 'nationalId' | 'defendantIds'>[] =>
  civilClaimants.filter(
    (claimant) =>
      !claimant.defendantIds?.length ||
      claimant.defendantIds.includes(defendantId),
  )

export const buildAppealSummonsFormSections = (
  standing: StandingAppealSummonsDefendant[],
  civilClaimants: Pick<
    CivilClaimant,
    'name' | 'nationalId' | 'defendantIds'
  >[] = [],
  existingSummons?: Pick<AppealSummons, 'defendants'> | null,
  caseDefendants: Pick<
    NonNullable<WorkingCase['defendants']>[number],
    'id' | 'name'
  >[] = [],
): AppealSummonsFormSection[] => {
  const existingByDefendant = new Map(
    (existingSummons?.defendants ?? []).map((row) => [row.defendantId, row]),
  )
  const standingIds = new Set(
    standing.map((defendant) => defendant.defendantId),
  )
  const nameById = new Map(
    caseDefendants.map((defendant) => [defendant.id, defendant.name]),
  )

  const sections = standing.map((defendant) => {
    const existing = existingByDefendant.get(defendant.defendantId)

    return {
      defendantId: defendant.defendantId,
      name: defendant.name,
      appellantSide: defendant.appellantSide,
      included: existingSummons
        ? existingByDefendant.has(defendant.defendantId)
        : true,
      claims:
        existing?.claims ??
        prefillAppealSummonsClaims(
          defendant.appellantSide,
          defendant,
          civilClaimantsForDefendant(civilClaimants, defendant.defendantId),
        ),
    }
  })

  // Keep defendants already on the summons even if their appeal was withdrawn,
  // so an edit does not silently drop them from the update payload. Staff can
  // still remove them with Fjarlægja.
  for (const row of existingSummons?.defendants ?? []) {
    if (
      !row.defendantId ||
      !row.appellantSide ||
      standingIds.has(row.defendantId)
    ) {
      continue
    }

    sections.push({
      defendantId: row.defendantId,
      name: nameById.get(row.defendantId),
      appellantSide: row.appellantSide,
      included: true,
      claims: row.claims ?? '',
    })
  }

  return sections
}

/**
 * Prefill for "Heiti máls": decline each defendant name into þágufall via
 * Beygla and wrap as "Ákæruvaldið gegn …". Users can amend the field when
 * Beygla guesses wrong.
 */
export const prefillAppealCaseName = (
  names: (string | undefined | null)[],
): string => formatAppealCaseName(names, { decline: true })

/**
 * Value shown in the Heiti máls field: a stored name when the appeal already
 * has one, otherwise the Beygla-declined prefill.
 */
export const resolveAppealSummonsCaseName = (
  storedCaseName: string | undefined | null,
  defendantNames: (string | undefined | null)[],
): string =>
  resolveAppealCaseName(storedCaseName, defendantNames, { decline: true })

export const isAppealSummonsFormReady = (
  sections: Pick<AppealSummonsFormSection, 'included' | 'claims'>[],
  caseName: string,
): boolean => {
  const included = sections.filter((section) => section.included)

  return (
    caseName.trim().length > 0 &&
    included.length > 0 &&
    included.every((section) => section.claims.trim().length > 0)
  )
}

export const appellantSideLabel = (
  appellantSide: AppealSummonsAppellantSide,
): string =>
  appellantSide === AppealSummonsAppellantSide.PROSECUTION
    ? 'Ákæruvaldið áfrýjaði dómi'
    : 'Ákærði áfrýjaði dómi'

export type AppealSummonsDefendantInput = {
  defendantId: string
  claims: string
}

export const toAppealSummonsDefendantInputs = (
  sections: AppealSummonsFormSection[],
): AppealSummonsDefendantInput[] =>
  sections
    .filter((section) => section.included)
    .map(({ defendantId, claims }) => ({
      defendantId,
      claims: claims.trim(),
    }))
