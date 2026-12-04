# Localization

This library provides components to support Internationalization in nextjs and react projects using [Formatjs](https://formatjs.io/).

## Usage in Next.js

### Wrap your App with the `appWithLocale` HOC

```typescript
import { appWithLocale } from '@judicial/localization'

function MyApp({ Component, pageProps }) {
  return <Component {...pageProps} />
}

export default appWithLocale(MyApp)
```

### Fetch namespaces by wrapping your Pages with the `withLocale` HOC

```typescript
import { withLocale } from '@judicial/localization'

const Home = () => {
  const { formatMessage } = useLocale()
  return (
    <p>
      {formatMessage({
        id: 'global:title', // namespace:messageId
        defaultMessage: 'Default title',
        description: 'This is a default title in the global namespace',
      })}
    </p>
  )
}

export default withLocale(['global', 'yourNamespace'])(Home)
```

## Usage in a React application

### Wrap your Application with the `<LocaleProvider>`

```typescript
import { defaultLanguage, LocaleProvider } from '@judicial/localization'

const App = () => {
  return (
    <LocaleProvider locale={defaultLanguage} messages={{}}>
      // your app
    </LocaleProvider>
  )
}
```

### Fetch namespaces by wrapping your component with the `withLocale` HOC or use the `useNamespaces` hook

```typescript
const Home = () => {
  const { loadingMessages } = useNamespaces(['gloable', 'yourNamespace'])
  const { formatMessage } = useLocale()

  if (loadingMessages) return <p>Loading..</p>

  return (
    <p>
      {formatMessage({
        id: 'global:title',
        defaultMessage: 'Default title',
        description: 'This is a default title in the global namespace',
      })}
    </p>
  )
}

export default Home
```

## Message Declaration

To declare a message you have to provide a unique `id`. The `defaultMessage` and `description` fields are optional, but recommended.

You can declare a message by:

- Using `formatMessage` method from the `useLocale` hook

```typescript
const { formatMessage } = useLocale();

return (
  <div>
    {formatMessage({
      id: 'global:welcome',
      defaultMessage: 'Hello {name}',
      description: 'A welcome message',
      values={{
          name: userName,
      }}
    })}
  </div>
)
```

- Using React API `<FormattedMessage />`

```typescript
import { FormattedMessage } from 'react-intl'

return (
  <FormattedMessage
    id="global:welcome"
    defaultMessage="Hello {name}"
    description="A welcome message"
    values={{
      name: userName,
    }}
  />
)
```

- Pre-declaring using `defineMessage` or `defineMessages` for later consumption

```typescript
const greeting = defineMessage({
  id: 'global:greeting',
  defaultMessage: 'Default greeting',
  description: 'This is a default greeting in the global namespace',
})

const messages = defineMessages({
  header: {
    id: 'global:title',
    defaultMessage: 'Default title',
    description: 'This is a default title in the global namespace',
  },
  summary: {
    id: 'global:description',
    defaultMessage: 'Default description',
    description: 'This is a default description in the global namespace',
  },
})

const MyComponent = () => {
  const { formatMessage } = useLocale()
  return (
    <div>
      <p>{formatMessage(greeting)}</p>
      <h1>{formatMessage(messages.header)}</h1>
      <p>{formatMessage(messages.summary)}</p>
    </div>
  )
}
```

## Markdown support

We are supporting both TextField and Markdown for the translations. If you want to define markdown messages, you will need to add a `#markdown` to the end of the string's id. That will show the Markdown editor within Contentful.

{% hint style="warning" %}
We only allow headings from H2 to H4. The rest will be converted as paragraph in Contentful.
{% endhint %}

```typescript
const message = defineMessage({
  id: 'global:title#markdown',
  defaultMessage: 'Some copy with **markdown** in it.',
  description:
    '## Heading followed by a new line.\\n\\nIt will be rendered as _markdown_ in the Contentful UI extension as well',
})
```
