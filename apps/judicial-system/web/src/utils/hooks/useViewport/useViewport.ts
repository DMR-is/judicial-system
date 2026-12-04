import { useContext } from 'react'

import type { Rect } from '@judicial/judicial-system-web/src/components'
import { ViewportContext } from '@judicial/judicial-system-web/src/components'

export const useViewport = (): Rect => useContext<Rect>(ViewportContext)

export default useViewport
