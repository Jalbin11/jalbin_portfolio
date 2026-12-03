// Private intro links: jacob.albinautomation.com/#to-<slug>
//
// Each entry is encrypted at build time with a key derived from its slug, so the
// public page only contains ciphertext. Someone who guesses a slug can read that
// note, so keep notes to things you'd be fine with anyone seeing, and pick slugs
// that aren't just the company name (e.g. "acme-platform-k7").
//
// lead: which featured project moves to the top for this visitor.

export type Intro = {
  slug: string;
  team: string;
  note: string;
  lead?: 'caseflow' | 'chairs' | 'existlist';
};

export const intros: Intro[] = [
  {
    slug: 'example',
    team: 'Example Co. platform team',
    note: 'Thanks for taking a look. For this role, CaseFlow and the evals behind XII Chairs are the most relevant, so I moved them up. Happy to walk through either one live.',
    lead: 'caseflow',
  },
];
