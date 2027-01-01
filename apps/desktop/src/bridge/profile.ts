export type LocalProfile = {
  fullName: string
  preferredName: string
  birthday: string
  occupation: string
  country: string
  timeZone: string
  language: string
  about: string
}

type ProfileResult = { profile: LocalProfile } | { error: string }

export type ProfileBridge = {
  load(): Promise<ProfileResult>
  save(profile: LocalProfile): Promise<ProfileResult>
}
