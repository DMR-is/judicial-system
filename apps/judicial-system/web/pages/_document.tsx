import Document, { Head, Html, Main, NextScript } from 'next/document'

import { buildPublicRuntimeEnv } from '@judicial/judicial-system-web/environments/runtimeEnvironment'
import { RuntimeEnv } from '@judicial/next/utils'

export default class MyDocument extends Document {
  render() {
    return (
      <Html lang="is">
        <Head>
          <RuntimeEnv env={buildPublicRuntimeEnv()} />
        </Head>
        <body>
          <div id="main">
            <Main />
          </div>
          <NextScript />
        </body>
      </Html>
    )
  }
}
