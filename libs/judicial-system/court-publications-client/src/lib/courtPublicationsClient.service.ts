import { Agent } from 'https'
import fetch from 'isomorphic-fetch'

import {
  BadGatewayException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common'

import type { Logger } from '@judicial/logging'
import { LOGGER_PROVIDER } from '@judicial/logging'
import type { ConfigType } from '@judicial/nest/config'
import {
  createXRoadAPIPath,
  XRoadMemberClass,
} from '@judicial/shared/utils/server'

import {
  AuthenticationApi,
  Configuration,
  ExtensionPublishedBookingApi,
  GoProSMDataEntitiesDetailedBookingData,
} from '../../gen/fetch'
import { courtPublicationsClientModuleConfig } from './courtPublicationsClient.config'

// The service's identifier for the Court of Appeals (Landsréttur)
export const COURT_OF_APPEALS_PUBLICATIONS_ID = 'landsrettur'

const ITEMS_PER_PAGE = 100

// A guard against a service that never returns an empty page
const MAX_PAGES = 50

// node-fetch has no timeout of its own. Without one, a request the security
// server never answers would hang, and a hung login would block every later
// call, because they all wait on the same login.
const REQUEST_TIMEOUT_MS = 30 * 1000

// Log in again this long before the token's stated expiry
const TOKEN_EXPIRY_MARGIN_MS = 60 * 1000

export interface CourtAgendaBooking {
  bookingId?: string
  caseNumber?: string
  caseTitle?: string
  caseSubType?: string
  court?: string
  courtRoom?: string
  bookingType?: string
  startsAt?: Date
  endsAt?: Date
  closedHearing?: boolean
  judges: { name: string; title?: string; isPresident?: boolean }[]
  lawyers: { name: string; title?: string; side?: string }[]
}

export interface GetPublishedBookingsArgs {
  courts: string[]
  dateFrom: Date
  dateTo?: Date
}

export abstract class CourtPublicationsClientService {
  abstract getPublishedBookings(
    args: GetPublishedBookingsArgs,
  ): Promise<CourtAgendaBooking[]>
}

// The service expects local Icelandic time without a zone designator, e.g.
// 2026-12-15T00:00:00. Iceland keeps UTC all year round.
const formatServiceDate = (date: Date): string =>
  date.toISOString().slice(0, 19)

// The login endpoint answers like an OAuth password grant:
// { access_token, token_type: 'bearer', expires_in: <seconds> }
const readToken = (
  response: object,
): { accessToken: string; expiresInSeconds?: number } => {
  const { access_token: accessToken, expires_in: expiresIn } = response as {
    access_token?: unknown
    expires_in?: unknown
  }

  if (typeof accessToken !== 'string' || accessToken === '') {
    throw new Error('The login response has no access token')
  }

  return {
    accessToken,
    expiresInSeconds: typeof expiresIn === 'number' ? expiresIn : undefined,
  }
}

// The generated client throws the raw response on any non-2xx status
const isResponse = (error: unknown): error is Response =>
  typeof error === 'object' &&
  error !== null &&
  typeof (error as Response).status === 'number' &&
  typeof (error as Response).text === 'function'

const describeError = async (error: unknown): Promise<string> => {
  if (isResponse(error)) {
    // Reading the body can fail too, and must not replace the original error
    const body = await error.text().catch(() => '<unreadable body>')

    return `${error.status} ${error.statusText}: ${body}`
  }

  return error instanceof Error ? error.message : String(error)
}

const toBooking = (
  booking: GoProSMDataEntitiesDetailedBookingData,
): CourtAgendaBooking => ({
  bookingId: booking.bookingId,
  caseNumber: booking.caseNumberRaw,
  caseTitle: booking.caseTitle?.raw,
  caseSubType: booking.caseSubType,
  court: booking.court?.code,
  courtRoom: booking.courtRoom,
  bookingType: booking.bookingType,
  startsAt: booking.scheduleDate,
  endsAt: booking.scheduleToDate,
  closedHearing: booking.closedHearing,
  judges: (booking.judges ?? []).map(({ name, title, isPresident }) => ({
    name,
    title,
    isPresident,
  })),
  lawyers: (booking.lawyers ?? []).map(({ name, title, side }) => ({
    name,
    title,
    side,
  })),
})

@Injectable()
export class CourtPublicationsClientServiceImplementation
  implements CourtPublicationsClientService
{
  private readonly baseConfiguration: {
    basePath: string
    headers: Record<string, string>
    fetchApi: Configuration['fetchApi']
  }
  private readonly authenticationApi: AuthenticationApi
  private authenticationToken?: string
  private tokenExpiresAt?: number
  private loginPromise?: Promise<string>

  constructor(
    @Inject(courtPublicationsClientModuleConfig.KEY)
    private readonly config: ConfigType<
      typeof courtPublicationsClientModuleConfig
    >,
    @Inject(LOGGER_PROVIDER)
    private readonly logger: Logger,
  ) {
    // The security server presents a self-signed certificate issued to its
    // internal host name, not to the address we call, so verification would
    // fail on the host name. This matches the other X-Road clients.
    const agent = new Agent({
      cert: config.clientCert,
      key: config.clientKey,
      ca: config.clientPem,
      rejectUnauthorized: false,
    })

    this.baseConfiguration = {
      basePath: createXRoadAPIPath(
        config.tlsBasePathWithEnv,
        XRoadMemberClass.GovernmentInstitution,
        config.courtMemberCode,
        config.apiPath,
      ),
      headers: {
        'X-Road-Client': config.clientId,
        Accept: 'application/json',
      },
      fetchApi: async (input, init) =>
        (await fetch(
          input as string,
          {
            ...init,
            agent,
            timeout: REQUEST_TIMEOUT_MS,
          } as RequestInit,
        )) as unknown as Response,
    }

    this.authenticationApi = new AuthenticationApi(
      new Configuration(this.baseConfiguration),
    )
  }

  // At most one login is in flight; concurrent callers share its token
  private login(): Promise<string> {
    if (!this.loginPromise) {
      this.loginPromise = (async () => {
        try {
          const { accessToken, expiresInSeconds } = readToken(
            await this.authenticationApi.tokenPost({
              grantType: 'password',
              username: this.config.username,
              password: this.config.password,
            }),
          )

          this.authenticationToken = accessToken
          this.tokenExpiresAt =
            expiresInSeconds === undefined
              ? undefined
              : Date.now() + expiresInSeconds * 1000 - TOKEN_EXPIRY_MARGIN_MS

          return accessToken
        } catch (error) {
          throw new BadGatewayException({
            message: 'Unable to log into the court publications service',
            detail: await describeError(error),
          })
        } finally {
          this.loginPromise = undefined
        }
      })()
    }

    return this.loginPromise
  }

  private bookingApi(token: string): ExtensionPublishedBookingApi {
    return new ExtensionPublishedBookingApi(
      new Configuration({
        ...this.baseConfiguration,
        headers: {
          ...this.baseConfiguration.headers,
          Authorization: `Bearer ${token}`,
        },
      }),
    )
  }

  private hasUsableToken(): boolean {
    return (
      this.authenticationToken !== undefined &&
      (this.tokenExpiresAt === undefined || Date.now() < this.tokenExpiresAt)
    )
  }

  // Tokens are renewed shortly before their stated expiry. A token the
  // service still rejects gets one fresh login and a retry.
  private async authenticatedRequest<T>(
    request: (api: ExtensionPublishedBookingApi) => Promise<T>,
  ): Promise<T> {
    const token =
      this.hasUsableToken() && this.authenticationToken
        ? this.authenticationToken
        : await this.login()

    try {
      return await request(this.bookingApi(token))
    } catch (error) {
      if (!isResponse(error) || error.status !== 401) {
        throw error
      }

      this.logger.info('Court publications token rejected, logging in again')

      const freshToken = await this.login()

      return request(this.bookingApi(freshToken))
    }
  }

  async getPublishedBookings({
    courts,
    dateFrom,
    dateTo,
  }: GetPublishedBookingsArgs): Promise<CourtAgendaBooking[]> {
    // Keyed by booking id: offset paging can repeat a booking across pages
    // when start times tie or the agenda changes between page reads
    const bookings = new Map<string, CourtAgendaBooking>()
    let firstTotal: number | undefined

    try {
      for (let pageNumber = 1; pageNumber <= MAX_PAGES; pageNumber++) {
        const page = await this.authenticatedRequest((api) =>
          api.getPublishedBookingsV2({
            courts,
            dateFrom: formatServiceDate(dateFrom),
            dateTo: dateTo ? formatServiceDate(dateTo) : undefined,
            pageNumber,
            itemsPerPage: ITEMS_PER_PAGE,
            orderBy: 'StartDateTime',
            orderDirection: 'ASC',
          }),
        )

        if (page.succeeded === false) {
          throw new Error(page.message ?? 'The service reported a failure')
        }

        const items = page.items ?? []
        const countBefore = bookings.size
        items
          .map(toBooking)
          .forEach((booking, index) =>
            bookings.set(
              booking.bookingId ?? `page-${pageNumber}-${index}`,
              booking,
            ),
          )

        // Read until a page adds nothing, or the reported total is reached
        const total = page.total ?? 0

        // A total that moves between pages means a booking was added or
        // removed mid-read, and offset paging may then have skipped one
        // that is still on the agenda
        firstTotal = firstTotal ?? total
        if (total !== firstTotal) {
          throw new BadGatewayException({
            message: 'The court agenda could not be read in full',
            detail: `The agenda went from ${firstTotal} to ${total} bookings while it was read`,
          })
        }

        if (total > 0 && bookings.size >= total) {
          return [...bookings.values()]
        }

        if (bookings.size === countBefore) {
          // Offset paging skips a booking when the agenda changes between
          // page reads. A caller that takes what is missing for cancelled
          // must not be handed an agenda with a hole in it.
          if (total > bookings.size) {
            throw new BadGatewayException({
              message: 'The court agenda could not be read in full',
              detail: `Read ${bookings.size} of ${total} bookings`,
            })
          }

          return [...bookings.values()]
        }
      }
    } catch (error) {
      if (error instanceof BadGatewayException) {
        throw error
      }

      throw new BadGatewayException({
        message: 'Error while calling the court publications service',
        detail: await describeError(error),
      })
    }

    // A partial agenda would silently drop the latest bookings
    throw new BadGatewayException({
      message: 'The court agenda is too long to read',
      detail: `More than ${MAX_PAGES} pages of ${ITEMS_PER_PAGE} bookings`,
    })
  }
}

export class CourtPublicationsClientServiceUnavailableImplementation
  implements CourtPublicationsClientService
{
  constructor(private readonly reason: string) {}

  async getPublishedBookings(): Promise<CourtAgendaBooking[]> {
    throw new ServiceUnavailableException(this.reason)
  }
}
