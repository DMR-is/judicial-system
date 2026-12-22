import { defineConfig } from '@judicial/nest/config'

// The courts' published data service (GoPro: agenda, cases, verdicts) is
// reached over X-Road as our usual client, like the district court service,
// but has its own service path and credentials. Those are optional so the
// backend boots wherever they have not been provisioned yet; the client then
// reports itself unavailable.
export const courtPublicationsClientModuleConfig = defineConfig({
  name: 'CourtPublicationsClientModule',
  load: (env) => ({
    tlsBasePathWithEnv: env.required('XROAD_TLS_BASE_PATH_WITH_ENV', ''),
    clientCert: env.required('XROAD_CLIENT_CERT', ''),
    clientKey: env.required('XROAD_CLIENT_KEY', ''),
    clientPem: env.required('XROAD_CLIENT_PEM', ''),
    courtMemberCode: env.required('XROAD_COURT_MEMBER_CODE', ''),
    clientId: env.required('XROAD_CLIENT_ID', ''),
    apiPath: env.optional('XROAD_COURT_PUBLICATIONS_API_PATH') ?? '',
    username: env.optional('COURT_PUBLICATIONS_USERNAME') ?? '',
    password: env.optional('COURT_PUBLICATIONS_PASSWORD') ?? '',
    blocked: (env.optional('BLOCKED_API_INTEGRATION') ?? '')
      .split(',')
      .includes('COURT_PUBLICATIONS'),
  }),
})
