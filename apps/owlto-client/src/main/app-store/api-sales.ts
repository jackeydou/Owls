import { promisify } from 'node:util'
import { gunzip } from 'node:zlib'
import type { AscSalesDay } from '../../shared/app-store.js'
import { type AscClient, resources, text } from './client.js'

/** Daily sales reports (Sales and Trends, summary), summed for one app. */

const unzip = promisify(gunzip)

/** One report line, reduced to what the panel sums. */
export type AscSalesRow = {
  appleId: string
  parentId: string
  productType: string
  units: number
  proceeds: number
  currency: string
}

/** Parses a summary sales report: tab-separated, a header line, one line per product and price. */
export function parseSalesReport(tsv: string): AscSalesRow[] {
  const lines = tsv.split(/\r?\n/).filter((line) => line.trim())
  const header = lines.shift()?.split('\t') ?? []
  const column = (name: string) => header.indexOf(name)
  const at = {
    appleId: column('Apple Identifier'),
    parentId: column('Parent Identifier'),
    productType: column('Product Type Identifier'),
    units: column('Units'),
    proceeds: column('Developer Proceeds'),
    currency: column('Currency of Proceeds')
  }
  if (at.appleId < 0 || at.units < 0 || at.productType < 0) return []
  return lines.map((line) => {
    const cells = line.split('\t')
    const cell = (index: number) => (index < 0 ? '' : (cells[index] ?? '').trim())
    const number = (index: number) => {
      const value = Number.parseFloat(cell(index))
      return Number.isFinite(value) ? value : 0
    }
    return {
      appleId: cell(at.appleId),
      parentId: cell(at.parentId),
      productType: cell(at.productType),
      units: number(at.units),
      proceeds: number(at.proceeds),
      currency: cell(at.currency)
    }
  })
}

export type ProductKind = 'download' | 'update' | 'redownload' | 'purchase' | 'other'

/**
 * Apple's product type identifiers: 1 for a first download (F1 on Mac, 1T on iPad, 1F
 * universal, 1E custom), 7 for an update, 3 for a redownload, IA and FI for in-app purchases.
 * A `-B` suffix marks an app bundle.
 */
export function productKind(type: string): ProductKind {
  const base = type.replace(/-B$/, '')
  if (/^(1|1F|1T|1E|1EP|1EU|F1)$/.test(base)) return 'download'
  if (/^(7|7F|7T|F7)$/.test(base)) return 'update'
  if (/^(3|3F|3T|F3)$/.test(base)) return 'redownload'
  if (/^(IA|FI)/.test(base)) return 'purchase'
  return 'other'
}

/** Sums one day for an app: its own lines, plus purchases whose parent is the app's SKU. */
export function sumSalesDay(
  date: string,
  rows: AscSalesRow[] | null,
  app: { id: string; sku: string },
  proceeds: Map<string, number>
): AscSalesDay {
  const day: AscSalesDay = {
    date,
    available: rows !== null,
    downloads: 0,
    updates: 0,
    redownloads: 0,
    purchases: 0
  }
  for (const row of rows ?? []) {
    const own = row.appleId === app.id
    const child = Boolean(app.sku) && row.parentId === app.sku
    if (!own && !child) continue
    const kind = productKind(row.productType)
    if (kind === 'download') day.downloads += row.units
    else if (kind === 'update') day.updates += row.units
    else if (kind === 'redownload') day.redownloads += row.units
    else if (kind === 'purchase') day.purchases += row.units
    if (row.currency && row.proceeds)
      proceeds.set(row.currency, (proceeds.get(row.currency) ?? 0) + row.proceeds * row.units)
  }
  return day
}

/** One day's summary report for a vendor, or null when Apple has none (yet) for that day. */
export async function dailySalesReport(
  client: AscClient,
  vendorNumber: string,
  date: string
): Promise<AscSalesRow[] | null> {
  const file = await client.report('/v1/salesReports', {
    'filter[frequency]': 'DAILY',
    'filter[reportDate]': date,
    'filter[reportSubType]': 'SUMMARY',
    'filter[reportType]': 'SALES',
    'filter[vendorNumber]': vendorNumber,
    'filter[version]': '1_1'
  })
  if (!file) return null
  return parseSalesReport((await unzip(file)).toString('utf8'))
}

/** The app's SKU, which in-app purchase lines name as their parent. */
export async function appSku(client: AscClient, appId: string): Promise<string> {
  const document = await client.get(`/v1/apps/${encodeURIComponent(appId)}`, {
    'fields[apps]': 'sku'
  })
  return text(resources(document)[0], 'sku')
}

/** The last `days` report dates, oldest first, ending the day before `now` in Pacific time. */
export function reportDates(now: Date, days: number): string[] {
  const pacific = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(now)
  const today = new Date(`${pacific}T00:00:00Z`)
  return Array.from({ length: days }, (_, index) => {
    const date = new Date(today)
    date.setUTCDate(today.getUTCDate() - (days - index))
    return date.toISOString().slice(0, 10)
  })
}
