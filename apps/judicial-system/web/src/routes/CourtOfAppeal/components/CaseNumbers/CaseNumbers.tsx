import type { FC } from 'react'
import { useContext } from 'react'

import { Box, Text } from '@judicial/island-ui/core'
import { FormContext } from '@judicial/judicial-system-web/src/components'
import { useTargetAppealCaseByAppealCaseId } from '@judicial/judicial-system-web/src/utils/hooks'

const CaseNumbers: FC = () => {
  const { workingCase } = useContext(FormContext)
  const targetAppealCase = useTargetAppealCaseByAppealCaseId()

  if (!targetAppealCase?.appealCaseNumber) {
    return (
      <Text as="h3" variant="default" fontWeight="semiBold" marginBottom={1}>
        Málsnr. Héraðsdóms {workingCase.courtCaseNumber}
      </Text>
    )
  }

  return (
    <Box marginBottom={7}>
      <Text as="h2" variant="h2">
        Mál nr. {targetAppealCase.appealCaseNumber}
      </Text>
      <Text as="h3" variant="default" fontWeight="semiBold">
        Málsnr. Héraðsdóms {workingCase.courtCaseNumber}
      </Text>
    </Box>
  )
}

export default CaseNumbers
