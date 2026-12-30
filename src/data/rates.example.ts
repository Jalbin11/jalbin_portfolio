// Prices for the /scope/ page: a free prototype, then a one-time setup fee
// (half to start, half when it's live and working) and a monthly fee that
// covers hosting, fixes and small changes. Size adds fixed amounts; nothing
// multiplies. To try other numbers without committing them, copy this file
// to src/data/rates.ts (gitignored): the build uses that one when it exists.

export type ProjectType = {
  key: string;
  label: string;
  hint: string;
  setup: number;            // dollars, one time; 0 = free
  monthly: number;          // dollars a month; 0 = none
  weeks: [number, number];  // to go live, after the prototype
  build: string[];          // what the first version includes
};

export type Bump = { key: string; label: string; setup: number; monthly?: number };

export type Rates = {
  types: ProjectType[];
  people: Bump[];
  systems: Bump[];
  timing: Bump[];
  private: { setup: number; monthly: number };  // runs on their own machines
  cancelAfterMonths: number;
};

export const rates: Rates = {
  types: [
    {
      key: 'prototype', label: 'Just the prototype', hint: 'A working demo on your sample data, to decide if it is worth building',
      setup: 0, monthly: 0, weeks: [0, 0],
      build: ['One working screen or flow on your sample data', 'A short list of what the full version would need'],
    },
    {
      key: 'automate', label: 'Automate a manual task', hint: 'Copying between spreadsheets, emails, forms, reports',
      setup: 1500, monthly: 200, weeks: [2, 3],
      build: ['The task running on a schedule or a button press', 'A log of every run, and an alert when one fails', 'A person approves anything that goes out'],
    },
    {
      key: 'connect', label: 'Connect two systems', hint: 'So the same thing never gets typed in twice',
      setup: 1500, monthly: 200, weeks: [2, 3],
      build: ['Records sync between the two systems', 'Mismatches flagged for a person instead of overwritten', 'A log of what changed and when'],
    },
    {
      key: 'tool', label: 'An internal tool or dashboard', hint: 'One place for the team to enter, track or see the numbers',
      setup: 2500, monthly: 350, weeks: [3, 5],
      build: ['The screens your team uses every day', 'Sign-in and roles for who can see and change what', 'Exports to the spreadsheets you already use'],
    },
    {
      key: 'assistant', label: 'AI over your documents', hint: 'Ask questions of your files, email or records and get cited answers',
      setup: 4000, monthly: 600, weeks: [4, 6],
      build: ['Your documents loaded and searchable', 'Answers that cite the page or message they came from', 'A test set of real questions so quality is measured, not guessed'],
    },
    {
      key: 'portal', label: 'A customer-facing app or portal', hint: 'Quotes, orders, status or booking for your customers',
      setup: 7500, monthly: 900, weeks: [6, 10],
      build: ['The customer flow, start to finish, on phone and desktop', 'An admin side for your team', 'Email or text notifications'],
    },
  ],
  people: [
    { key: 'p1', label: '1–5', setup: 0 },
    { key: 'p2', label: '6–25', setup: 500 },
    { key: 'p3', label: '26–100', setup: 1000, monthly: 100 },
    { key: 'p4', label: '100+', setup: 2000, monthly: 250 },
  ],
  systems: [
    { key: 's0', label: 'None or one', setup: 0 },
    { key: 's2', label: '2–3', setup: 750 },
    { key: 's4', label: '4 or more', setup: 1500, monthly: 100 },
  ],
  timing: [
    { key: 'flex', label: 'No rush', setup: 0 },
    { key: 'month', label: 'Within a month', setup: 0 },
    { key: 'asap', label: 'As soon as possible', setup: 500 },
  ],
  private: { setup: 1000, monthly: 0 },
  cancelAfterMonths: 3,
};
