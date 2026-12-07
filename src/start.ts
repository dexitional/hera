import { createStart } from '@tanstack/react-start'
import { friendlyErrorsMiddleware } from './middleware/errorMiddleware'
import { pageShieldMiddleware } from './middleware/pageShieldMiddleware'

// App-wide TanStack Start configuration.
export const startInstance = createStart(() => ({
  requestMiddleware: [pageShieldMiddleware],
  functionMiddleware: [friendlyErrorsMiddleware],
}))
