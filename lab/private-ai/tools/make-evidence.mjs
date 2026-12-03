// Generates the synthetic evidence set used by the demo.
// Every person, company, address and event here is invented.
// Run: node lab/private-ai/tools/make-evidence.mjs
// Output is deterministic (seeded RNG), so the file hash stays stable.

import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const OUT = join(here, "..", "..", "..", "public", "lab", "private-ai", "data", "synthetic-construction-delay.csv");
const TOTAL = 300;
const YEAR = 2026;

// Invented cast. Roles are in parentheses so answers read clearly.
const P = {
  dana: "Dana Ruiz (GC project manager)",
  tom: "Tom Becker (GC superintendent)",
  marcus: "Marcus Hale (owner's rep)",
  priya: "Priya Nair (steel sub)",
  lena: "Lena Ortiz (architect)",
  sam: "Sam Cho (mechanical sub)",
  ray: "Ray Okafor (elevator sub)",
};
const GROUP = "Project group";

let seed = 20260212;
function rand() {
  // mulberry32
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const between = (a, b) => a + Math.floor(rand() * (b - a + 1));

function ts(month, day, hh, mm) {
  const p = (n) => String(n).padStart(2, "0");
  return `${YEAR}-${p(month)}-${p(day)} ${p(hh)}:${p(mm)}`;
}

// The story. These messages carry the facts the demo questions are about.
const key = [
  [2, 2, 7, 45, "dana", GROUP, "Welcome to the Building C group thread. (Synthetic demo data: every name and event here is invented.) Contract substantial completion is September 30. Liquidated damages are $1,500 per day after that."],
  [2, 2, 7, 52, "dana", GROUP, "Reminder that the contract (section 8.3) requires written notice of any delay within 7 calendar days of the event. Send me anything that might slip."],
  [2, 4, 10, 12, "lena", "dana", "Per spec 05 12 00 the steel shop drawings are due February 9."],
  [2, 9, 16, 40, "priya", "dana", "Shop drawings will be a few days late. Our detailer was out sick. Sorry about that."],
  [2, 13, 9, 5, "priya", "dana", "Steel shop drawings submitted through the portal this morning."],
  [2, 16, 8, 30, "dana", "lena", "Can we get the steel shop drawing review back by February 23? Priya's fabrication slot depends on it."],
  [2, 24, 14, 2, "dana", "lena", "Any update on the steel review? The fab slot is at risk."],
  [2, 25, 9, 48, "lena", "dana", "Our reviewer was out last week. Expect it early next week."],
  [3, 5, 15, 20, "lena", "dana", "Steel shop drawings returned, approved as noted. Two comments on the connection at grid C/4."],
  [3, 6, 8, 15, "priya", "dana", "Got the approved drawings. We lost our March 2 fab slot. Next slot is March 16."],
  [3, 12, 11, 3, "priya", "dana", "Bad news. The mill is late on the W12 beams. Delivery moves from March 18 to April 8. I'll send the mill letter."],
  [3, 12, 11, 10, "dana", "priya", "That's three weeks. Please send the letter today."],
  [3, 13, 8, 2, "priya", "dana", "Mill letter attached. They are citing a furnace outage."],
  [3, 13, 8, 40, "dana", "marcus", "FYI, steel mill delay letter attached. Delivery is now April 8. I'll update the schedule."],
  [3, 13, 9, 15, "dana", "tom", "Steel is slipping to April 8. Let's resequence: pull underground plumbing and the elevator pit forward."],
  [3, 14, 6, 50, "tom", "dana", "Can do. Plumbing crew can start Monday."],
  [3, 20, 13, 30, "marcus", "dana", "Owner wants to add rooftop unit RTU-4 for a future restaurant tenant. Can the roof steel handle it?"],
  [3, 20, 13, 55, "dana", "marcus", "It needs structural review. Added dunnage steel will likely change the steel order. I'll get a price and a time impact."],
  [3, 21, 9, 0, "dana", "lena", "Owner is adding RTU-4. Can your structural engineer check the roof framing?"],
  [3, 26, 16, 10, "lena", "dana", "Engineer says two roof beams upsize to W14. Revised sheet S-301 is coming."],
  [3, 27, 8, 20, "dana", "priya", "Two roof beams change to W14 per revised S-301. What's the impact?"],
  [3, 28, 10, 45, "priya", "dana", "The W14s add 9 working days on our end, plus $18,400."],
  [3, 30, 15, 30, "tom", "dana", "Underground plumbing complete and inspected."],
  [4, 1, 9, 12, "dana", "marcus", "CO-07 for RTU-4: $18,400 steel plus $6,200 our costs, and 9 working days added. Please review."],
  [4, 2, 16, 5, "dana", "marcus", "Formal notice of delay sent by email today. It covers the mill delay from March 12 and the RTU-4 change."],
  [4, 3, 10, 30, "marcus", "dana", "Received. Owner will review CO-07 next week."],
  [4, 6, 7, 5, "tom", GROUP, "Rained out today. No work on the deck."],
  [4, 7, 6, 55, "tom", GROUP, "Rained out again. Crew sent home."],
  [4, 8, 14, 20, "priya", "dana", "Steel delivered today except the two W14 roof beams."],
  [4, 9, 7, 0, "tom", GROUP, "Rain day. Site closed."],
  [4, 13, 15, 45, "tom", "dana", "Steel erection started today."],
  [4, 14, 7, 10, "tom", GROUP, "Rained out. Erection crew on standby."],
  [4, 15, 6, 58, "tom", GROUP, "Another rain day. Nothing on the deck."],
  [4, 17, 11, 25, "marcus", "dana", "Owner approved CO-07 for the money but not the 9 days. They say the time runs concurrent with the mill delay."],
  [4, 17, 11, 50, "dana", "marcus", "We disagree. The W14s couldn't be fabricated until S-301 was revised on March 26. I'll put that in writing."],
  [4, 21, 7, 2, "tom", GROUP, "Rain day. That makes six since April 6."],
  [4, 22, 13, 40, "tom", "dana", "Inspection failed. Anchor bolts at grid C/4 are out of tolerance. Inspector wants an engineer's fix."],
  [4, 22, 13, 52, "dana", "lena", "We need an engineered fix for the anchor bolts at C/4 as soon as possible."],
  [4, 24, 10, 5, "lena", "dana", "Engineer's fix issued: epoxy dowels and a modified base plate."],
  [4, 27, 9, 30, "priya", "dana", "Modified base plates are ready."],
  [4, 29, 16, 0, "tom", "dana", "C/4 rework done. Reinspection Thursday."],
  [4, 30, 11, 15, "tom", GROUP, "Reinspection passed at C/4."],
  [4, 30, 15, 10, "dana", "marcus", "We are now about 31 days behind. To recover we'd need Saturday crews for six weeks, roughly $42,000 in premium time."],
  [5, 1, 8, 22, "marcus", "dana", "Go ahead with Saturday crews, we'll sort the cost later. Owner wants the restaurant open by Thanksgiving."],
  [5, 1, 8, 40, "dana", "marcus", "Thanks. Starting Saturday May 2. I'll track the premium time separately."],
  [5, 2, 15, 30, "tom", "dana", "First Saturday crew: 14 workers."],
  [5, 8, 10, 0, "ray", "dana", "Elevator rails are on backorder, about 3 weeks. Forwarding the supplier email."],
  [5, 9, 15, 10, "tom", "dana", "Saturday crew: 16 workers."],
  [5, 12, 9, 5, "dana", "ray", "Can you get partial rails so you can start?"],
  [5, 13, 11, 40, "ray", "dana", "Yes. Rails for the first two floors by May 20."],
  [5, 15, 16, 30, "dana", "marcus", "Pay app #5 submitted. It includes CO-07 and the first two weeks of Saturday premium time."],
  [5, 16, 15, 0, "tom", "dana", "Saturday crew: 15 workers."],
  [5, 20, 14, 0, "ray", "dana", "Partial rails delivered. Starting floors 1 and 2."],
  [5, 22, 10, 10, "marcus", "dana", "Owner is holding pay app #5. They didn't approve the Saturday premium. I said go ahead with the schedule, not that they'd pay for it."],
  [5, 22, 10, 35, "dana", "marcus", "Your May 1 text said go ahead with Saturday crews and we'd sort the cost later. We relied on that."],
  [5, 23, 9, 0, "marcus", "dana", "Let's discuss at the OAC meeting. Don't stop the Saturday crews yet."],
  [5, 23, 15, 20, "tom", "dana", "Saturday crew: 13 workers."],
  [5, 27, 13, 15, "marcus", "dana", "Also, the owner notes your delay notice for the mill came 21 days after the event. Section 8.3 requires 7."],
  [5, 27, 13, 50, "dana", "marcus", "I forwarded Priya's mill letter to you on March 13, the day after. You had actual notice."],
  [5, 30, 15, 5, "tom", "dana", "Saturday crew: 14 workers."],
  [6, 3, 8, 0, "dana", GROUP, "Updated schedule: substantial completion is now projected for October 31."],
  [6, 6, 15, 15, "tom", "dana", "Saturday crew: 12 workers. Last planned Saturday."],
  [6, 10, 11, 0, "sam", "dana", "RTU-4 curb doesn't match the revised steel. We need a field fix, about 2 days."],
  [6, 12, 14, 30, "marcus", "dana", "Owner will pay 50% of the Saturday premium if completion is no later than October 31. Written proposal coming."],
  [6, 15, 9, 40, "dana", "marcus", "We can work with 50% if the 9 days for CO-07 are granted."],
  [6, 19, 16, 20, "marcus", "dana", "Owner accepts the 9 days for CO-07. Revised completion date for liquidated damages is October 13."],
  [6, 22, 10, 0, "dana", "marcus", "Agreed in principle. Please send the written amendment."],
  [6, 26, 12, 10, "marcus", "dana", "Amendment drafted. Owner's counsel is reviewing."],
  [6, 30, 16, 45, "dana", GROUP, "Steel topped out today. Thanks, everyone."],
];

const rainDays = new Set(["4-6", "4-7", "4-9", "4-14", "4-15", "4-21"]);

// One-off exchanges. Each inner list is a short back-and-forth, used once.
const once = [
  [["dana", "tom", "Who has the key to the trailer?"], ["tom", "dana", "Under the mat by the door."]],
  [["dana", "tom", "Can you send me the updated look-ahead?"], ["tom", "dana", "Three-week look-ahead sent."]],
  [["sam", "dana", "Ductwork submittal uploaded to the portal."]],
  [["lena", "dana", "RFI 14 response posted to the portal."], ["dana", "lena", "Thanks, got it."]],
  [["marcus", "dana", "Owner's lender wants a site walk next month. I'll propose dates."], ["dana", "marcus", "Any morning that week works for us."]],
  [["priya", "dana", "Sending the updated erection sequence."]],
  [["ray", "dana", "Submitted the elevator cab finish samples."]],
  [["tom", GROUP, "Gate code changes Monday. New code is posted in the trailer."]],
  [["sam", "dana", "Sleeves for the second floor are in."]],
  [["tom", "dana", "Neighbor called about noise before 7. I talked to the crews."], ["dana", "tom", "Thanks for handling that."]],
  [["lena", "dana", "Finish schedule revision 2 issued."]],
  [["ray", "tom", "What time can we get into the pit tomorrow?"], ["tom", "ray", "After 9, once the pumps are off."]],
  [["dana", "sam", "Please send the RTU-4 submittal when you have it."], ["sam", "dana", "Will do, waiting on the manufacturer."]],
  [["priya", "tom", "Bolt-up crew starts at 6:30 tomorrow."], ["tom", "priya", "Gate will be open at 6:15."]],
  [["lena", "dana", "RFI 17 response posted. Use the detail on sheet A-502."]],
  [["sam", "tom", "Our lift operator is out tomorrow. Can we borrow yours for an hour?"], ["tom", "sam", "Yes, before 10."]],
  [["dana", GROUP, "Holiday schedule: site closed Memorial Day."]],
  [["tom", "dana", "Found a cracked sidewalk panel at the east entrance. Photos in the folder. Not ours, it was there before mobilization."], ["dana", "tom", "Good catch. Send me the pre-construction photo too."]],
  [["ray", "dana", "Elevator machine room door hardware is wrong on the submittal. Resubmitting."]],
  [["marcus", "dana", "Owner asked whether the lobby tile can be upgraded. Price only for now."], ["dana", "marcus", "I'll get a number from the tile sub."]],
  [["sam", "dana", "Test and balance contractor booked for August."]],
];

// Routine chatter with small variations. Repeats are expected on a real job.
const routine = () => {
  const day = pick(["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]);
  return pick([
    ["tom", GROUP, `Concrete truck arriving ${pick(["7:00", "7:30", "8:00"])}. Please keep the ${pick(["north", "east"])} gate clear.`],
    ["tom", GROUP, `Safety meeting at 7 tomorrow. Toolbox talk is ${pick(["ladders", "fall protection", "heat stress", "housekeeping", "silica dust", "hand tools"])}.`],
    ["tom", GROUP, "Photos from today's walk are in the shared folder."],
    ["tom", GROUP, `Dumpster swap requested for ${day}.`],
    ["tom", GROUP, `Portable toilet service moved to ${day}.`],
    ["dana", GROUP, `OAC meeting ${day} at 10 in the trailer.`],
    ["dana", GROUP, `Running about ${pick(["10", "15"])} minutes late to the OAC meeting.`],
    ["tom", GROUP, "Street sweeper scheduled per the city permit."],
    ["dana", GROUP, "Reminder: hard hats and vests at all times past the gate."],
    ["tom", GROUP, "Water truck on site for dust control."],
    ["tom", GROUP, "Fire extinguishers checked and tagged."],
    ["sam", "tom", `Can we get the lift ${day} afternoon?`],
    ["marcus", "dana", "Can you send the latest photos for the owner's monthly report?"],
    ["dana", "marcus", "Sent a link to the photo folder."],
    ["tom", GROUP, "Crane inspection passed this morning."],
    ["dana", GROUP, `Minutes from ${day}'s OAC meeting are in the shared folder.`],
  ]);
};

const rows = [];
for (const [m, d, hh, mm, from, to, text] of key) {
  rows.push({ t: ts(m, d, hh, mm), from: P[from], to: to === GROUP ? GROUP : P[to], text });
}

// Daily logs on weekdays that weren't rain days, Feb 2 to Jun 30.
const logs = [];
for (let date = new Date(Date.UTC(YEAR, 1, 2)); date <= new Date(Date.UTC(YEAR, 5, 30)); date.setUTCDate(date.getUTCDate() + 1)) {
  const dow = date.getUTCDay();
  const m = date.getUTCMonth() + 1;
  const d = date.getUTCDate();
  if (dow === 0 || dow === 6 || rainDays.has(`${m}-${d}`)) continue;
  const base = m < 4 ? 18 : m < 5 ? 24 : 31;
  const crew = base + between(-4, 5);
  const notes = pick([
    "No incidents.",
    "No incidents. Deliveries on time.",
    "No incidents. One visitor sign-in.",
    "Minor delay waiting on the lift. No incidents.",
    "No incidents. Housekeeping good.",
  ]);
  logs.push({ t: ts(m, d, 16, between(5, 55)), from: P.tom, to: P.dana, text: `Daily log for ${m}/${d}: ${crew} workers on site. ${notes}` });
}

// Fill to TOTAL: every daily log, each one-off exchange, then routine chatter.
const used = new Set(rows.map((r) => r.t));
function randomSlot() {
  for (;;) {
    const m = between(2, 6);
    const d = between(m === 2 ? 2 : 1, m === 2 ? 28 : m === 4 || m === 6 ? 30 : 31);
    const dow = new Date(Date.UTC(YEAR, m - 1, d)).getUTCDay();
    if (dow === 0 || dow === 6) continue;
    const hh = between(6, 16);
    const mm = between(0, 40);
    if (!used.has(ts(m, d, hh, mm))) return { m, d, hh, mm };
  }
}
for (const l of logs) if (rows.length < TOTAL) rows.push(l);
for (const ex of once) {
  if (rows.length >= TOTAL) break;
  let { m, d, hh, mm } = randomSlot();
  for (const [from, to, text] of ex) {
    const t = ts(m, d, hh, mm);
    used.add(t);
    rows.push({ t, from: P[from], to: to === GROUP ? GROUP : P[to], text });
    mm += between(3, 15);
  }
}
while (rows.length < TOTAL) {
  const { m, d, hh, mm } = randomSlot();
  const [from, to, text] = routine();
  const t = ts(m, d, hh, mm);
  used.add(t);
  rows.push({ t, from: P[from], to: to === GROUP ? GROUP : P[to], text });
}

rows.sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0));

const esc = (s) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
const lines = ["id,timestamp,from,to,text"];
rows.forEach((r, i) => {
  const id = `M-${String(i + 1).padStart(4, "0")}`;
  lines.push([id, r.t, r.from, r.to, r.text].map(esc).join(","));
});
writeFileSync(OUT, lines.join("\n") + "\n");
console.log(`wrote ${rows.length} messages to ${OUT}`);
