/** Returns true when chat input should pop open the visual GM panel. */
export function isOpenGmPanelCommand(raw: string): boolean {
  return /^\/gm(?:\s+panel)?$/i.test(raw.trim());
}
