import type { FC } from 'react'
import { useContext } from 'react'

import Conclusion from '@judicial/judicial-system-web/src/components/Conclusion/Conclusion'
import { FormContext } from '@judicial/judicial-system-web/src/components/FormProvider/FormProvider'

import { getVerdictAppealConclusion } from './VerdictAppealConclusion.logic'

const VerdictAppealConclusion: FC = () => {
  const { workingCase } = useContext(FormContext)
  const conclusion = getVerdictAppealConclusion(workingCase)

  if (!conclusion) {
    return null
  }

  return (
    <Conclusion title={conclusion.title} conclusionText={conclusion.text} />
  )
}

export default VerdictAppealConclusion
