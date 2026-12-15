import type { OwltoAPI } from '@owlto/sdk/shared/app.js'

declare global {
  interface Window {
    owlto: OwltoAPI
    owltoPlatform: 'darwin' | 'win32' | 'linux' | 'other'
  }
}
