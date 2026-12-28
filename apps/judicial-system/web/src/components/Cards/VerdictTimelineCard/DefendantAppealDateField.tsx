import type { FC } from 'react'
import { motion } from 'motion/react'

import { Box, Button } from '@judicial/island-ui/core'
import * as styles from '@judicial/judicial-system-web/src/components/Cards/IconCard/IconCard.css'
import DateTime from '@judicial/judicial-system-web/src/components/DateTime/DateTime'

import { strings } from './VerdictTimelineCard.strings'

export const collapsibleRowVariants = {
  visible: { opacity: 1, height: 'auto' },
  exit: { opacity: 0, height: 0 },
}

interface Props {
  onDateChange: (date: Date | undefined, valid: boolean) => void
  onSubmit: () => void
  isSubmitDisabled: boolean
}

/**
 * The row on a verdict card where the public prosecution office enters the
 * date a defendant appealed the verdict. Render it inside AnimatePresence, so
 * that it closes as smoothly as it opens.
 */
const DefendantAppealDateField: FC<Props> = (props) => {
  const { onDateChange, onSubmit, isSubmitDisabled } = props

  return (
    <motion.div
      variants={{
        visible: {
          ...collapsibleRowVariants.visible,
          transition: { opacity: { delay: 0.3 } },
        },
        exit: collapsibleRowVariants.exit,
      }}
      initial="exit"
      animate="visible"
      exit="exit"
    >
      <Box className={styles.dataContainer}>
        <DateTime
          name="defendantAppealDate"
          datepickerLabel={strings.defendantAppealDateLabel}
          datepickerPlaceholder={strings.defendantAppealDatePlaceholder}
          size="sm"
          onChange={onDateChange}
          maxDate={new Date()}
          blueBox={false}
          dateOnly
        />
        <Button onClick={onSubmit} disabled={isSubmitDisabled}>
          {strings.defendantAppealDateButtonText}
        </Button>
      </Box>
    </motion.div>
  )
}

export default DefendantAppealDateField
