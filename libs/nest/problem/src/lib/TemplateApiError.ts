import { ProblemType, ProviderErrorReason } from '@judicial/shared/problem'
import { StaticText } from '@judicial/shared/types'
import { ProblemError, ProblemOptions } from './ProblemError'

export class TemplateApiError extends ProblemError {
  constructor(
    errorReason:
      | ProviderErrorReason
      | StaticText
      | string
      | ProviderErrorReason[],
    status: number,
    options?: ProblemOptions,
  ) {
    super(
      {
        type: ProblemType.TEMPLATE_API_ERROR,
        title: 'Application TemplateApi Error',
        status,
        errorReason,
      },
      options,
    )
  }
}
