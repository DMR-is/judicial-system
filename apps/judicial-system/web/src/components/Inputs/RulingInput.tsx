import type { FC } from 'react'

import { Input } from '@judicial/island-ui/core'
import { ruling as m } from '@judicial/judicial-system-web/messages'
import { useDebouncedInput } from '@judicial/judicial-system-web/src/utils/hooks'

interface Props {
  rows?: number
  disabled?: boolean
  label?: string
  placeholder?: string
  required?: boolean
}

const RulingInput: FC<Props> = ({
  rows,
  disabled = false,
  label,
  placeholder,
  required = false,
}) => {
  const rulingInput = useDebouncedInput('ruling', [])

  return (
    <Input
      data-testid="ruling"
      name="ruling"
      label={label || m.label}
      placeholder={placeholder || m.placeholder}
      value={rulingInput.value ?? ''}
      required={required}
      onChange={(evt) => rulingInput.onChange(evt.target.value)}
      textarea
      rows={rows ?? 16}
      disabled={disabled}
    />
  )
}

export default RulingInput
