export const MINUTE = 60_000
export const HOUR = 60 * MINUTE
export const DAY = 24 * HOUR

/** A length of time in words: `4 min`, `3 h 5 min`, `2 d 4 h`. */
export function span(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / MINUTE))
  if (minutes < 60) return `${minutes} min`

  const hours = Math.floor(minutes / 60)
  const [big, small] = hours < 48 ? [`${hours} h`, minutes % 60] : [`${Math.floor(hours / 24)} d`, hours % 24]
  return small === 0 ? big : `${big} ${small} ${hours < 48 ? 'min' : 'h'}`
}
