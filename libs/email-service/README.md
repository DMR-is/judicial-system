# Email Service

## About

This library defines the emailService, which allows its users to send email using nodemailer.

The service currently supports the following transports:

- AWS SES
- Nodemailer's test account
- NodemailerApp

You can easily be extended to include other transports supported by nodemailer.

## NestJS Standalone - not recommended

Add `EmailModule` to your Module imports:

```typescript
@Module({
  imports: [EmailModule],
})
```

Add `emailModuleConfig` to your App Module imports:

```typescript
@Module(
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [emailModuleConfig],
    }),
  ]
)
```

## Test account

You can get a preview link in the console by setting the following environment variable:

```bash
EMAIL_USE_TEST_ACCOUNT=true
```

When using the `sendEmail` method, the email will use [Ethereal](https://ethereal.email/) and return a link where you will be able to preview the email on their website.

## NodemailerApp

You can use the [nodemailer app](https://nodemailer.com/app/) to preview the emails sent on your local environment. When using the `sendEmail` method, the emails sent will be visible in the UI.

![NodemailerApp example](https://user-images.githubusercontent.com/937328/123276714-f310b800-d4f4-11eb-88ad-1299ae7f75f5.png)

To use the app:

- Install the NodemailerApp from the link above
- Add the following environnement variable:

```bash
USE_NODEMAILER_APP=true
```

## Code owners and maintainers

- [Kolibri](https://github.com/orgs/island-is/teams/kolibri/members)
