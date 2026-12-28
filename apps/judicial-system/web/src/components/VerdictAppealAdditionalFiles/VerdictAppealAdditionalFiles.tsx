import type { FC } from 'react'
import { useContext } from 'react'
import { AnimatePresence } from 'motion/react'
import { useRouter } from 'next/router'

import { Box, Button } from '@judicial/island-ui/core'
import { FeatureContext } from '@judicial/judicial-system-web/src/components/FeatureProvider/FeatureProvider'
import { FormContext } from '@judicial/judicial-system-web/src/components/FormProvider/FormProvider'
import FileNotFoundModal from '@judicial/judicial-system-web/src/components/Modals/FileNotFoundModal/FileNotFoundModal'
import SectionHeading from '@judicial/judicial-system-web/src/components/SectionHeading/SectionHeading'
import { CaseFileTable } from '@judicial/judicial-system-web/src/components/Table'
import { UserContext } from '@judicial/judicial-system-web/src/components/UserProvider/UserProvider'
import { useFileList } from '@judicial/judicial-system-web/src/utils/hooks'
import { stack } from '@judicial/judicial-system-web/src/utils/styles/recipes.css'

import {
  getVerdictAppealAdditionalFileRoleTitle,
  getVerdictAppealAdditionalFiles,
  getVerdictAppealAdditionalFilesRoutes,
  getVerdictAppealAdditionalFilesUpload,
} from './VerdictAppealAdditionalFiles.logic'

/**
 * The "Innsend gögn" section of a verdict appeal: the additional files the
 * appeal prosecutor and the confirmed advocates have added, and the way in
 * for those who may add more. Renders nothing for someone who has neither a
 * file to read nor anything to add.
 *
 * The rows offer no deletion: once added, a file stays.
 */
const VerdictAppealAdditionalFiles: FC = () => {
  const { workingCase } = useContext(FormContext)
  const { user } = useContext(UserContext)
  const { features } = useContext(FeatureContext)
  const router = useRouter()
  const { onOpen, fileNotFound, dismissFileNotFound } = useFileList({
    caseId: workingCase.id,
  })

  const files = getVerdictAppealAdditionalFiles(workingCase, user)
  const canAddFiles = Boolean(
    getVerdictAppealAdditionalFilesUpload(workingCase, user, features),
  )

  if (files.length === 0 && !canAddFiles) {
    return null
  }

  return (
    <Box component="section" dataTestId="verdictAppealAdditionalFiles">
      <SectionHeading title="Innsend gögn" variant="h3" marginBottom={3} />
      <div className={stack({ gap: 3 })}>
        <div>
          <CaseFileTable
            caseFiles={files}
            onOpenFile={onOpen}
            canRejectFiles={false}
            getRoleTitle={(file) =>
              getVerdictAppealAdditionalFileRoleTitle(workingCase, file)
            }
          />
        </div>
        {canAddFiles && (
          <Box display="flex" justifyContent="flexEnd">
            <Button
              size="small"
              icon="add"
              onClick={() =>
                router.push(
                  `${getVerdictAppealAdditionalFilesRoutes(user).addFiles}/${
                    workingCase.id
                  }`,
                )
              }
            >
              Bæta við gögnum
            </Button>
          </Box>
        )}
      </div>
      <AnimatePresence>
        {fileNotFound && <FileNotFoundModal dismiss={dismissFileNotFound} />}
      </AnimatePresence>
    </Box>
  )
}

export default VerdictAppealAdditionalFiles
