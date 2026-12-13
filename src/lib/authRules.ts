export const FHPS_EMAIL_ERROR = 'FHPS email addresses must include at least one number before @fhps.net.'

export function isFhpsEmail(email: string | null | undefined) {
  if (!email) return false
  const normalized = email.trim().toLowerCase()
  const separator = normalized.lastIndexOf('@')
  if (separator <= 0) return false

  const domain = normalized.slice(separator + 1)
  return domain === 'fhps.net' || domain.endsWith('.fhps.net')
}

export function isBlockedFhpsEmail(email: string | null | undefined) {
  if (!email) return false
  const normalized = email.trim().toLowerCase()
  const separator = normalized.lastIndexOf('@')
  if (separator <= 0) return false

  const localPart = normalized.slice(0, separator)
  return isFhpsEmail(normalized) && !/\d/.test(localPart)
}
