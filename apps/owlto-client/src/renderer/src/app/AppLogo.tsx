import type { AppLogo } from '@owlto/sdk/shared/app'
import circle from '../../../../resources/app-logos/circle.png'
import duoCream from '../../../../resources/app-logos/duo-cream.png'
import duoNight from '../../../../resources/app-logos/duo-night.png'
import duoWhite from '../../../../resources/app-logos/duo-white.png'
import flip from '../../../../resources/app-logos/flip.png'
import leanCream from '../../../../resources/app-logos/lean-cream.png'
import leanNight from '../../../../resources/app-logos/lean-night.png'
import leanWhite from '../../../../resources/app-logos/lean-white.png'
import peek from '../../../../resources/app-logos/peek.png'

export const appLogoIcons: Record<AppLogo, string> = {
  circle,
  peek,
  flip,
  'duo-white': duoWhite,
  'duo-night': duoNight,
  'duo-cream': duoCream,
  'lean-white': leanWhite,
  'lean-night': leanNight,
  'lean-cream': leanCream
}
