function platform() {
  return typeof navigator === "undefined" ? "" : navigator.platform
}

export function isMacOS() {
  return /Mac/i.test(platform())
}

export function isWindows() {
  return /Win/i.test(platform())
}
