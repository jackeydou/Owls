import type { AskAnswer } from '@owlto/sdk/core/browser/types.js'
import {
  type BrowserAsk,
  type BrowserSettings,
  siteRuleFor
} from '@owlto/sdk/shared/browser-panel.js'

export type SiteRulesDeps = {
  settings: () => BrowserSettings
  /** Shows the ask on the tab and resolves with the user's answer. */
  ask: (tabId: string, ask: Omit<BrowserAsk, 'id'>) => Promise<AskAnswer>
  /** Whether the browser holds cookies for the URL, which is how a sign-in shows. */
  signedIn: (tabId: string, url: string) => Promise<boolean>
}

/**
 * Settings → Browser's site rules for a worker's top-level navigations, as on the Mac: a
 * blocked site never loads, an "ask" site waits for the user once per worker, and a form
 * post on a site the user is signed in to waits for them too.
 */
export class SiteRules {
  /** Hosts a worker may open after the user allowed them once, by worker key. */
  private readonly allowedOnce = new Map<string, Set<string>>()

  constructor(private readonly deps: SiteRulesDeps) {}

  forgetWorker(key: string): void {
    this.allowedOnce.delete(key)
  }

  async allows(tab: { tabId: string; key: string }, url: string, method: string): Promise<boolean> {
    let host: string
    try {
      host = new URL(url).host.toLowerCase()
    } catch {
      return false
    }
    const settings = this.deps.settings()
    const rule = siteRuleFor(settings.sites, host)
    if (rule === 'block') return false
    const allowed = this.allowedOnce.get(tab.key) ?? new Set<string>()
    if (rule === 'ask' && !allowed.has(host)) {
      if ((await this.deps.ask(tab.tabId, { kind: 'open', host })) !== 'allow') return false
      allowed.add(host)
      this.allowedOnce.set(tab.key, allowed)
    }
    // A site the user listed as allowed posts without asking.
    if (method === 'POST' && settings.askBeforeSubmit && rule !== 'allow') {
      if (
        (await this.deps.signedIn(tab.tabId, url)) &&
        (await this.deps.ask(tab.tabId, { kind: 'submit', host })) !== 'allow'
      )
        return false
    }
    return true
  }
}
