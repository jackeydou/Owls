import { defineConfig } from 'drizzle-kit'

export default defineConfig({
  schema: './src/core/app/schema.ts',
  out: './migrations',
  dialect: 'sqlite'
})
