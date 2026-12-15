declare const __OWLTO_SERVER_VERSION__: string

/** Owlto's version, the same CalVer as the Mac app it is built with. */
export const SERVER_VERSION =
  typeof __OWLTO_SERVER_VERSION__ === 'string' ? __OWLTO_SERVER_VERSION__ : '0.0.0-dev'
