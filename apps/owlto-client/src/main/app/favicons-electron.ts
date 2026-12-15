import type { FaviconGet } from '@owlto/sdk/core/app/favicons.js'
import { net } from 'electron'

/**
 * `FaviconGet` over Chromium's network stack, so the system proxy applies. Redirects are
 * reported, not followed (the caller checks each hop), and no cookies are sent.
 */
export const electronFaviconGet: FaviconGet = (url, { accept, maxBytes, timeoutMs }) =>
  new Promise((resolve, reject) => {
    const request = net.request({
      url,
      redirect: 'manual',
      useSessionCookies: false,
      credentials: 'omit',
      cache: 'no-store'
    })
    let settled = false
    const finish = (fn: () => void) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      fn()
    }
    const timer = setTimeout(() => {
      request.abort()
      finish(() => reject(new Error('Timed out')))
    }, timeoutMs)
    request.setHeader('accept', accept)
    request.on('redirect', (status, _method, location) => {
      request.abort()
      finish(() =>
        resolve({ status, location, contentType: '', body: Buffer.alloc(0), truncated: false })
      )
    })
    request.on('response', (response) => {
      const header = response.headers['content-type']
      const contentType = (Array.isArray(header) ? header[0] : header) ?? ''
      const chunks: Buffer[] = []
      let size = 0
      response.on('data', (chunk) => {
        if (size >= maxBytes) return
        chunks.push(chunk)
        size += chunk.length
        // Enough of the page to find its icons, or an icon too large to use.
        if (size >= maxBytes) {
          request.abort()
          finish(() =>
            resolve({
              status: response.statusCode,
              location: null,
              contentType,
              body: Buffer.concat(chunks).subarray(0, maxBytes),
              truncated: true
            })
          )
        }
      })
      response.on('end', () =>
        finish(() =>
          resolve({
            status: response.statusCode,
            location: null,
            contentType,
            body: Buffer.concat(chunks),
            truncated: false
          })
        )
      )
      response.on('error', (error: Error) => finish(() => reject(error)))
    })
    request.on('error', (error) => finish(() => reject(error)))
    request.on('abort', () => finish(() => reject(new Error('Aborted'))))
    request.end()
  })
