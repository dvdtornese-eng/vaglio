// Parole e date per l'Analisi.
const at = (date: string) => new Date(`${date}T12:00:00Z`);

/** «12/1»: sotto le colonne, dove lo spazio è poco. */
export const tickDate = (date: string): string => at(date).toLocaleDateString('it-IT', { timeZone: 'UTC', day: 'numeric', month: 'numeric' });
/** «lun 12 gen». */
export const longDate = (date: string): string => at(date).toLocaleDateString('it-IT', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });

export const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
export const money = (n: number): string => n.toLocaleString('it-IT', { useGrouping: 'always' });
