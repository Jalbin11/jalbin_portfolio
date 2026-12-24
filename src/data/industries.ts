// Industry versions of the homepage: /?for=<key>, e.g. /?for=construction.
// The hero line and buttons stay; the eyebrow, the paragraph beside the
// headline, and a short "what I'd build for you" strip change.
// Keep these generic. Anything about one specific client goes in public/p/.

export type Industry = {
  key: string;
  label: string;        // used in "for <label>" phrases, lower case
  eyebrow: string;
  lede: string;
  examples: { title: string; body: string }[];
  lead?: 'caseflow' | 'chairs' | 'existlist'; // project to show first under Selected work
  pack?: 'bible' | 'enron';                   // document set the hero demo opens on
};

export const industries: Industry[] = [
  {
    key: 'construction',
    label: 'construction',
    eyebrow: 'AI and automation for contractors · Dallas',
    lede: "Estimates, change orders, daily reports and photos are where a contractor's week disappears. I build small tools that take that paperwork off the crew's plate, show where every number came from, and leave the price and the call with you.",
    examples: [
      { title: 'Estimates in minutes', body: 'Measurements or an address go in; a line-item estimate in your own prices comes out, ready to send.' },
      { title: 'Daily reports from a voice note', body: 'The foreman talks for a minute on the drive home; the office gets a dated report with photos attached.' },
      { title: "Change orders that don't get lost", body: 'Every change is logged with who asked, what it costs and the photo, so nothing is argued about at the final invoice.' },
    ],
  },
  {
    key: 'legal',
    label: 'law firms',
    eyebrow: 'Private AI for law firms · Dallas',
    lede: 'I build AI for evidence that has to stay private: it runs on your machines, cites the exact message or page behind every answer, and logs every step so the work can be checked later. The lawyer still decides what goes in the production.',
    examples: [
      { title: 'First-pass review', body: 'A local model reads the phone extraction or the email set and flags what matters, with a citation on every flag.' },
      { title: 'Timelines from the record', body: 'Who said what, and when, pulled straight from the documents and linked back to each source.' },
      { title: 'Intake that fills itself', body: 'New-client forms and conflict checks filled from the first call, for a person to confirm.' },
    ],
    lead: 'caseflow',
    pack: 'enron',
  },
  {
    key: 'healthcare',
    label: 'clinics and labs',
    eyebrow: 'Careful automation for clinics and labs · Dallas',
    lede: "Patient records can't be sent anywhere for a chatbot to read. I build tools that run on your own hardware, keep a record of what they did, and stop at a clinician's sign-off. Sometimes the right answer has no AI in it at all.",
    examples: [
      { title: 'Intake and prior-auth paperwork', body: 'Forms read and pre-filled from what the patient already gave you, checked by staff before anything is sent.' },
      { title: 'Scan and case planning', body: 'Like the surgical-guide tool I built for a dental lab: geometry and a sign-off step, no network calls.' },
      { title: 'Front-desk follow-ups', body: 'Reminders, recalls and no-show follow-ups that run on a schedule and log every message.' },
    ],
  },
  {
    key: 'logistics',
    label: 'warehouses and fleets',
    eyebrow: 'Operations automation for warehouses and fleets · Dallas',
    lede: "I came up through warehouse control systems at Nike and school-bus operations at BusRight. I build the reports, alerts and small tools that keep a floor or a fleet running, and I tie every number back to the system it came from.",
    examples: [
      { title: 'Weekly KPIs without the spreadsheet', body: 'Pulled from the WMS or TMS on a schedule and sent to the people who need them, with the query behind each number.' },
      { title: 'Exception alerts', body: 'Late trucks, stuck orders and down equipment flagged as they happen, not at the Monday meeting.' },
      { title: 'Incident write-ups', body: 'Notes from the floor turned into a consistent incident log you can search later.' },
    ],
  },
];
