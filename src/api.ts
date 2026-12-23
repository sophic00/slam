/* What /api/entries sends back. The server writes it and the owner's page reads it. */

export interface Entry {
  id: number;
  name: string;
  /** When it was written, as an ISO date. */
  at: string;
  /** The questions as they were asked that day, each with its answer. */
  answers: [question: string, answer: string][];
}

export interface EntriesPage {
  entries: Entry[];
  /** Ask for entries before this id to get the next page. Null on the last page. */
  nextBefore: number | null;
}
