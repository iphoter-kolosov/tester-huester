// Pairing this browser with a person on the board (/browsers on the dashboard). Pure helpers, unit-tested.

export type PairedUser = { id: string; name: string; projects: { id: string; name: string }[] }

/** What a person types — any case, with or without the dash or spaces — to the 8 characters the board stores. */
export function normalizeCode(v: string): string | null {
  const s = String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  return s.length === 8 ? s : null
}

/** One line for the popup: where this browser's notes go. */
export function describeProjects(projects: { name: string }[]): string {
  if (!projects.length) return 'Проекты не выбраны — замечания не примут, напишите владельцу доски.'
  return `Замечания идут в: ${projects.map((p) => p.name).join(', ')}`
}
