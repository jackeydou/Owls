// Lets `node --test` run the package's TypeScript source, whose imports name `.js` files.
import { register } from 'node:module'

register('./resolve.mjs', import.meta.url)
