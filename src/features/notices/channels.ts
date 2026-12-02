export const NOTICE_CHANNELS = [
  'verified_mail',
  'certified_mail',
  'first_class_mail',
  'newspaper',
  'public_posting',
  'website',
  'bulletin_board',
  'on_property_sign',
] as const

export type NoticeChannel = (typeof NOTICE_CHANNELS)[number]

export const NOTICE_CHANNEL_LABELS: Record<NoticeChannel, string> = {
  verified_mail: 'Verified mail',
  certified_mail: 'Certified mail',
  first_class_mail: 'First class mail',
  newspaper: 'Newspaper',
  public_posting: 'Public posting',
  website: 'Town website',
  bulletin_board: 'Bulletin board',
  on_property_sign: 'Sign on the property',
}

export const NOTICE_ACT_IN_TOWN_OFFICE: Record<NoticeChannel, boolean> = {
  verified_mail: false,
  certified_mail: false,
  first_class_mail: false,
  newspaper: false,
  public_posting: false,
  website: false,
  bulletin_board: true,
  on_property_sign: false,
}

export function channelLabel(channel: string): string {
  return (NOTICE_CHANNEL_LABELS as Record<string, string>)[channel] ?? channel
}
