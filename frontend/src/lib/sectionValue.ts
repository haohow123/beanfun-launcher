export interface SectionValue {
  text: string
  isWarning?: boolean
}

export function warning(text: string): SectionValue {
  return { text, isWarning: true }
}
