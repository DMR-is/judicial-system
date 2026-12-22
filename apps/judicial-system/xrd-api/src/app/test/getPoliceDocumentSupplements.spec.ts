import fetch from 'isomorphic-fetch'
import { v4 as uuid } from 'uuid'

import { BadRequestException } from '@nestjs/common'

import { getRulingInstructionItems } from '@judicial/judicial-system/formatters'
import {
  InformationForDefendant,
  PoliceFileTypeCode,
} from '@judicial/judicial-system/types'

import appModuleConfig from '../app.config'
import { createTestingAppModule } from './createTestingAppModule'

jest.mock('isomorphic-fetch')

const config = appModuleConfig()

describe('AppController - Get police document supplements', () => {
  const policeDocumentId = uuid()
  let appController: Awaited<ReturnType<typeof createTestingAppModule>>

  beforeEach(async () => {
    jest.clearAllMocks()
    appController = await createTestingAppModule()
  })

  it.each([
    { fileTypeCode: PoliceFileTypeCode.VERDICT, route: 'verdict' },
    {
      fileTypeCode: PoliceFileTypeCode.APPEAL_VERDICT,
      route: 'appeal-verdict',
    },
  ])(
    'reads $fileTypeCode from the backend $route route',
    async ({ fileTypeCode, route }) => {
      const serviceInformationForDefendant = [
        InformationForDefendant.INFORMATION_ON_APPEAL_TO_SUPREME_COURT,
      ]
      ;(fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: jest
          .fn()
          .mockResolvedValueOnce({ serviceInformationForDefendant }),
      })

      const result = await appController.getDocumentSupplements(
        policeDocumentId,
        fileTypeCode,
      )

      expect(fetch).toHaveBeenCalledWith(
        `${config.backend.url}/api/internal/${route}/${policeDocumentId}`,
        expect.objectContaining({ method: 'GET' }),
      )
      expect(result).toEqual({
        groups: [
          {
            label: 'Mikilvægar upplýsingar til dómfellda',
            items: getRulingInstructionItems(serviceInformationForDefendant),
          },
        ],
      })
    },
  )

  it.each([PoliceFileTypeCode.SUBPOENA, PoliceFileTypeCode.APPEAL_SUMMONS])(
    'returns no supplements for %s without calling the backend',
    async (fileTypeCode) => {
      const result = await appController.getDocumentSupplements(
        policeDocumentId,
        fileTypeCode,
      )

      expect(result).toEqual({ groups: [] })
      expect(fetch).not.toHaveBeenCalled()
    },
  )

  it('rejects an unknown file type code', async () => {
    await expect(
      appController.getDocumentSupplements(
        policeDocumentId,
        'UNKNOWN' as PoliceFileTypeCode,
      ),
    ).rejects.toBeInstanceOf(BadRequestException)
  })
})
