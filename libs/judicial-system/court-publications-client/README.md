# judicial-system-court-publications-client

Client for the courts' published data service (GoPro) over X-Road. The
service covers every court except the Supreme Court and offers the published
agenda (court session bookings), cases, appeal cases and verdicts; this client
implements the agenda so far. The Court of Appeals (Landsréttur) is `landsrettur`.

## Configuration

| Variable                                                      | What                                                          |
| ------------------------------------------------------------- | ------------------------------------------------------------- |
| `XROAD_COURT_PUBLICATIONS_API_PATH`                           | `/<subsystem>/<service code>` under `XROAD_COURT_MEMBER_CODE` |
| `COURT_PUBLICATIONS_USERNAME` / `COURT_PUBLICATIONS_PASSWORD` | The service user's credentials                                |

The client calls as our usual X-Road client (`XROAD_CLIENT_ID`), and shares
the security server address and TLS client certificate with the district
court client (`XROAD_TLS_BASE_PATH_WITH_ENV`, `XROAD_CLIENT_CERT`,
`XROAD_CLIENT_KEY`, `XROAD_CLIENT_PEM`). Dev and prod both use
`/Domstolasyslan-Client/Island-is`. Until `XROAD_CLIENT_ID` and the variables
above are set, or while `BLOCKED_API_INTEGRATION` includes `COURT_PUBLICATIONS`, the client
answers every call with 503.

## Login

The client logs in with `POST /Token`, a form body with `grant_type=password`,
`username` and `password`. The answer is `{ access_token, token_type, expires_in }`,
and the token lasts an hour. The client logs in again a minute before expiry,
and once more if the service rejects a token. `POST /Token` and
`GET /v2/Booking/GetPublishedBookings` are the endpoints the courts opened for
our client. `/v2/Authenticate` exists in the service but is not open to us.

## Client generation

`src/clientConfig.json` is the GoPro "Foris custom services" Swagger document,
trimmed to the endpoints this client implements (authentication and
published bookings). Regenerate with
`yarn nx run judicial-system-court-publications-client:codegen/backend-client`.

Run `nx test judicial-system-court-publications-client` to execute the unit tests.
