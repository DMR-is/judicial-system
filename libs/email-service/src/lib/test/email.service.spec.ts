import { EmailService } from '../email.service'
import { createTestingEmailModule } from './createTestingEmailModule'

const testAccount = {
  smtp: {
    host: 'Test Host',
    port: 'Test Port',
    secure: 'Test Secure',
  },
  user: 'Test User',
  pass: 'Test Pass',
}

const testMessageId = 'Test Message Id'

const mockSendMail = jest.fn(() => ({
  messageId: testMessageId,
}))

const mockCreateTransport = jest.fn(
  (
    account, // eslint-disable-line @typescript-eslint/no-unused-vars
  ) => ({
    sendMail: mockSendMail,
  }),
)

jest.mock('nodemailer', () => ({
  createTestAccount: () => {
    return testAccount
  },
  createTransport: jest.fn((account) => {
    return mockCreateTransport(account)
  }),
  getTestMessageUrl: () => {
    return 'Test Url'
  },
}))

describe('EmailService', () => {
  let emailService: EmailService

  beforeEach(async () => {
    const module = await createTestingEmailModule()
    emailService = module.get(EmailService)
  })

  it('it should send email', async () => {
    const testMessage = { to: 'Test To' }
    const messageId = await emailService.sendEmail(testMessage)

    expect(messageId).toBe(testMessageId)

    expect(mockCreateTransport).toHaveBeenCalledWith({
      host: testAccount.smtp.host,
      port: testAccount.smtp.port,
      secure: testAccount.smtp.secure,
      auth: {
        user: testAccount.user,
        pass: testAccount.pass,
      },
    })

    expect(mockSendMail).toHaveBeenCalledWith(testMessage)
  })
})
