// Ballpark numbers for the /scope/ page. These are placeholders to negotiate
// from, not a rate card. To use your own numbers without putting them in the
// public repo, copy this file to src/data/rates.ts (gitignored) and edit it.

export type ProjectType = {
  key: string;
  label: string;
  hint: string;
  low: number;              // dollars, smallest sensible version
  high: number;             // dollars, fuller first version
  weeks: [number, number];
  monthly?: [number, number]; // hosting + support after launch, if it keeps running
  build: string[];          // what the first version includes
};

export type Rates = {
  types: ProjectType[];
  people: { key: string; label: string; factor: number }[];
  systems: { key: string; label: string; factor: number }[];
  timing: { key: string; label: string; factor: number }[];
  privateFactor: number;    // runs on their own machines instead of the cloud
  roundTo: number;
};

export const rates: Rates = {
  types: [
    {
      key: 'prototype', label: 'A quick prototype', hint: 'Something to click through this week and decide if it is worth building',
      low: 1500, high: 4000, weeks: [1, 2],
      build: ['One working screen or flow on real sample data', 'A short list of what the full version would need'],
    },
    {
      key: 'automate', label: 'Automate a manual task', hint: 'Copying between spreadsheets, emails, forms, reports',
      low: 2500, high: 7000, weeks: [2, 4], monthly: [50, 200],
      build: ['The task running on a schedule or a button press', 'A log of every run, and an alert when one fails', 'A person approves anything that goes out'],
    },
    {
      key: 'connect', label: 'Connect two systems', hint: 'So the same thing never gets typed in twice',
      low: 3000, high: 8000, weeks: [2, 4], monthly: [50, 200],
      build: ['Records sync between the two systems', 'Mismatches flagged for a person instead of overwritten', 'A log of what changed and when'],
    },
    {
      key: 'tool', label: 'An internal tool or dashboard', hint: 'One place for the team to enter, track or see the numbers',
      low: 5000, high: 14000, weeks: [3, 6], monthly: [50, 250],
      build: ['The screens your team uses every day', 'Sign-in and roles for who can see and change what', 'Exports to the spreadsheets you already use'],
    },
    {
      key: 'assistant', label: 'AI over your documents', hint: 'Ask questions of your files, email or records and get cited answers',
      low: 8000, high: 22000, weeks: [4, 8], monthly: [100, 500],
      build: ['Your documents loaded and searchable', 'Answers that cite the page or message they came from', 'A test set of real questions so quality is measured, not guessed'],
    },
    {
      key: 'portal', label: 'A customer-facing app or portal', hint: 'Quotes, orders, status or booking for your customers',
      low: 12000, high: 32000, weeks: [6, 12], monthly: [150, 600],
      build: ['The customer flow, start to finish, on phone and desktop', 'An admin side for your team', 'Email or text notifications'],
    },
  ],
  people: [
    { key: 'p1', label: '1–5', factor: 1 },
    { key: 'p2', label: '6–25', factor: 1.2 },
    { key: 'p3', label: '26–100', factor: 1.5 },
    { key: 'p4', label: '100+', factor: 2 },
  ],
  systems: [
    { key: 's0', label: 'None or one', factor: 1 },
    { key: 's2', label: '2–3', factor: 1.2 },
    { key: 's4', label: '4 or more', factor: 1.45 },
  ],
  timing: [
    { key: 'flex', label: 'No rush', factor: 1 },
    { key: 'month', label: 'Within a month', factor: 1 },
    { key: 'asap', label: 'As soon as possible', factor: 1.15 },
  ],
  privateFactor: 1.2,
  roundTo: 500,
};
