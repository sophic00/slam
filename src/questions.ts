export interface Question {
  id: string;
  /** The question. */
  ask: string;
  /** What the birds write while it is asked, unless they can repeat a short answer to the one before. */
  birds: string;
  /** The longest answer, in characters. */
  max: number;
}

// Edit this list to change the book. The page and the server both read it.
// Keep "name" first. Every other question can be skipped.
export const QUESTIONS: readonly Question[] = [
  { id: "name", ask: "What's your name?", birds: "Vaibhav", max: 40 },
  { id: "word", ask: "Me, in one word?", birds: "hello", max: 40 },
  { id: "drink", ask: "Am I a tea or coffee person?", birds: "chai", max: 60 },
  { id: "first", ask: "What did you first think of me?", birds: "hmm", max: 300 },
  { id: "politics", ask: "Guess my political and ideological beliefs", birds: "left or right", max: 300 },
  { id: "memory", ask: "Our best memory?", birds: "remember", max: 300 },
  { id: "quote", ask: "A quote that reminds you of me?", birds: "as they say", max: 300 },
  { id: "book", ask: "A book I should read?", birds: "once upon", max: 120 },
  { id: "secret", ask: "Something you never told me?", birds: "shh", max: 300 },
];
