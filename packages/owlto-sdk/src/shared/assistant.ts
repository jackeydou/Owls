import { z } from 'zod'

/**
 * Each device that runs Owlto is one assistant: the user talks to it by name, and it only
 * works on what lives on that device. The device stays in the picture as where it runs.
 * An avatar is one of four doodle owls with one of three expressions, each on its own
 * background color.
 */
export const ASSISTANT_AVATARS = [
  'router-open',
  'router-wink',
  'router-happy',
  'barn-open',
  'barn-wink',
  'barn-happy',
  'snowy-open',
  'snowy-wink',
  'snowy-happy',
  'scops-open',
  'scops-wink',
  'scops-happy'
] as const
export type AssistantAvatar = (typeof ASSISTANT_AVATARS)[number]
export const assistantAvatarSchema = z.enum(ASSISTANT_AVATARS)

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
 * This device's assistant as the user set it. A missing name or avatar takes the default:
 * `defaultName` `device` shows the device's own name, which keeps a device that had no
 * assistant before looking as it did; `random` picks from the built-in names, for new installs.
 */
export const assistantSettingsSchema = z.object({
  name: assistantNameSchema.nullable(),
  avatar: assistantAvatarSchema.nullable(),
  defaultName: z.enum(['device', 'random'])
})
export type AssistantSettings = z.infer<typeof assistantSettingsSchema>
export const defaultAssistantSettings: AssistantSettings = {
  name: null,
  avatar: null,
  defaultName: 'device'
}

/** A device's assistant as everyone sees it, with the device it runs on. */
export const assistantIdentitySchema = z.object({
  name: z.string().max(100),
  avatar: assistantAvatarSchema,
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

/** The avatar of an assistant the user did not pick one for, the same on every device. */
export function defaultAssistantAvatar(key: string): AssistantAvatar {
  return ASSISTANT_AVATARS[hashIndex(key, ASSISTANT_AVATARS.length)]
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
  return {
    name,
    avatar: settings.avatar ?? defaultAssistantAvatar(deviceId),
    deviceName
  }
}

/**
 * The assistant of a device that has not said who it is, such as an older Owlto or a Mac
 * known only from the relay account: its device name and default avatar.
 */
export function fallbackAssistant(deviceId: string, deviceName: string): AssistantIdentity {
  return { name: deviceName, avatar: defaultAssistantAvatar(deviceId), deviceName }
}
