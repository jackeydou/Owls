import { z } from 'zod'

/**
 * Each device that runs Owlto is one assistant: the user talks to it by name, and it only
 * works on what lives on that device. The device stays in the picture as where it runs.
 * Its avatar is one of four doodle owls on a background color, each picked by the user.
 */
export const ASSISTANT_OWLS = ['router', 'barn', 'snowy', 'scops'] as const
export type AssistantOwl = (typeof ASSISTANT_OWLS)[number]
export const assistantOwlSchema = z.enum(ASSISTANT_OWLS)

/** The avatar background colors, from the app's own avatar palette. */
export const ASSISTANT_COLORS = {
  gray: '#8E96A3',
  blue: '#7C8CFF',
  sky: '#6CC4FF',
  green: '#2FAE8F',
  mint: '#5FB3A1',
  yellow: '#F2B544',
  butter: '#FFD66B',
  coral: '#E8785A',
  pink: '#FF9DB8',
  lavender: '#CFC8F2',
  navy: '#1F2A44'
} as const
export type AssistantColor = keyof typeof ASSISTANT_COLORS
const COLOR_IDS = Object.keys(ASSISTANT_COLORS) as [AssistantColor, ...AssistantColor[]]
export const assistantColorSchema = z.enum(COLOR_IDS)

export const ASSISTANT_NAME_LIMIT = 20

/** Names a new device picks from, and the "Pick another" button draws from. */
const NAMES = {
  'zh-CN': [
    '小墨',
    '栗子',
    '米粒',
    '木木',
    '团团',
    '阿福',
    '小满',
    '可可',
    '糯米',
    '青柠',
    '芝麻',
    '南瓜',
    '年糕',
    '小雪',
    '阿橙',
    '毛毛',
    '布丁',
    '柚子',
    '豆芽',
    '小松',
    '麦穗',
    '星星',
    '汤圆',
    '拾一'
  ],
  en: [
    'Miso',
    'Pip',
    'Juniper',
    'Maple',
    'Olive',
    'Pepper',
    'Hazel',
    'Basil',
    'Clover',
    'Indigo',
    'Juno',
    'Kiwi',
    'Luna',
    'Mochi',
    'Nutmeg',
    'Otto',
    'Pixel',
    'Quill',
    'Rowan',
    'Sage',
    'Tofu',
    'Wren',
    'Ziggy',
    'Echo'
  ]
} as const
export type AssistantLanguage = keyof typeof NAMES

export const assistantNameSchema = z.string().trim().min(1).max(ASSISTANT_NAME_LIMIT)

/**
 * This device's assistant as the user set it. A missing name, owl, or color takes the default:
 * `defaultName` `device` shows the device's own name, which keeps a device that had no
 * assistant before looking as it did; `random` picks from the built-in names, for new installs.
 */
export const assistantSettingsSchema = z.object({
  name: assistantNameSchema.nullable(),
  owl: assistantOwlSchema.nullable(),
  color: assistantColorSchema.nullable(),
  defaultName: z.enum(['device', 'random'])
})
export type AssistantSettings = z.infer<typeof assistantSettingsSchema>
export const defaultAssistantSettings: AssistantSettings = {
  name: null,
  owl: null,
  color: null,
  defaultName: 'device'
}

/** A device's assistant as everyone sees it, with the device it runs on. */
export const assistantIdentitySchema = z.object({
  name: z.string().max(100),
  owl: assistantOwlSchema,
  color: assistantColorSchema,
  deviceName: z.string().max(100)
})
export type AssistantIdentity = z.infer<typeof assistantIdentitySchema>

/** A stable, well-spread index for a key, so a device keeps its defaults. */
function hashIndex(key: string, size: number): number {
  let hash = 2166136261
  for (let index = 0; index < key.length; index++) {
    hash ^= key.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0) % size
}

/** The owl and color of an assistant the user did not pick them for, the same on every device. */
export function defaultAssistantLook(key: string): { owl: AssistantOwl; color: AssistantColor } {
  return {
    owl: ASSISTANT_OWLS[hashIndex(key, ASSISTANT_OWLS.length)],
    color: COLOR_IDS[hashIndex(`color:${key}`, COLOR_IDS.length)]
  }
}

/** The built-in name a device gets before the user names its assistant. */
export function defaultAssistantName(key: string, language: AssistantLanguage): string {
  const names = NAMES[language]
  return names[hashIndex(key, names.length)]
}

/** A built-in name other than `current`, for the "Pick another" button. */
export function randomAssistantName(
  language: AssistantLanguage,
  current: string,
  random: () => number = Math.random
): string {
  const names = NAMES[language].filter((name) => name !== current)
  return names[Math.floor(random() * names.length) % names.length]
}

/** The assistant a device shows, from its settings, its id, and its own name. */
export function resolveAssistant(
  settings: AssistantSettings,
  deviceId: string,
  deviceName: string,
  language: AssistantLanguage
): AssistantIdentity {
  const name =
    settings.name ??
    (settings.defaultName === 'random' ? defaultAssistantName(deviceId, language) : deviceName)
  const look = defaultAssistantLook(deviceId)
  return {
    name,
    owl: settings.owl ?? look.owl,
    color: settings.color ?? look.color,
    deviceName
  }
}

/**
 * The assistant of a device that has not said who it is, such as an older Owlto or a Mac
 * known only from the relay account: its device name and default avatar.
 */
export function fallbackAssistant(deviceId: string, deviceName: string): AssistantIdentity {
  return { name: deviceName, ...defaultAssistantLook(deviceId), deviceName }
}
