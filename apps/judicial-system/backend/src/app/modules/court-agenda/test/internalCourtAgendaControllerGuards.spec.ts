import { TokenGuard } from '@judicial/judicial-system/auth'

import { InternalCourtAgendaController } from '../internalCourtAgenda.controller'

describe('InternalCourtAgendaController - guards', () => {
  it('should only admit callers with the backend access token', () => {
    expect(
      Reflect.getMetadata('__guards__', InternalCourtAgendaController),
    ).toEqual([TokenGuard])
  })
})
