'use strict';
const fs = require('node:fs');
const path = require('node:path');

const W = 960;
const H = 540;
const C = {
  ink: '#21163c',
  muted: '#716985',
  paper: '#fbf8ff',
  white: '#ffffff',
  violet: '#7047eb',
  lilac: '#eee8ff',
  coral: '#ff8b70',
  yellow: '#ffd166'
};
function rgb(hex) {
  const value = hex.replace('#', '');
  return [0, 2, 4].map(index => (parseInt(value.slice(index, index + 2), 16) / 255).toFixed(3)).join(' ');
}
function escapeText(value) {
  return String(value).replace(/[^\x20-\x7e]/g, '-').replace(/[\\()]/g, '\\$&');
}
function rect(x, y, width, height, color) {
  return rgb(color) + ' rg ' + x + ' ' + y + ' ' + width + ' ' + height + ' re f\n';
}
function text(value, x, y, size, color) {
  return rgb(color) + ' rg\nBT /F1 ' + size + ' Tf 1 0 0 1 ' + x + ' ' + y + ' Tm (' + escapeText(value) + ') Tj ET\n';
}
function wrap(value, limit) {
  const words = value.split(/\s+/);
  const lines = [];
  let line = '';
  for (const word of words) {
    const next = line ? line + ' ' + word : word;
    if (next.length > limit && line) { lines.push(line); line = word; }
    else line = next;
  }
  if (line) lines.push(line);
  return lines;
}
function paragraph(value, x, y, size, color, limit, leading) {
  let output = '';
  let cursor = y;
  for (const line of wrap(value, limit)) {
    output += text(line, x, cursor, size, color);
    cursor -= leading;
  }
  return output;
}
function cover(deck) {
  let s = rect(0, 0, W, H, C.paper);
  s += rect(0, 526, W, 14, C.violet);
  s += rect(50, 442, 48, 48, C.violet);
  s += text('V', 66, 457, 20, C.white);
  s += text('VENTURESPRIG  /  EDUCATIONAL REFERENCE', 112, 466, 11, C.violet);
  s += text(deck.category.toUpperCase() + '  -  FICTIONAL EXAMPLE', 54, 380, 12, C.muted);
  s += text(deck.name, 50, 310, 44, C.ink);
  paragraph(deck.tagline, 54, 270, 18, C.muted, 67, 27).split('\n').join('\n');
  s += paragraph(deck.tagline, 54, 270, 18, C.muted, 67, 27);
  s += rect(50, 112, 560, 58, C.yellow);
  s += text('Use this as a structure, not as verified research.', 70, 146, 14, C.ink);
  s += text('Replace assumptions with evidence from your own users.', 70, 125, 12, C.ink);
  s += rect(705, 176, 175, 175, C.lilac);
  s += rect(750, 220, 86, 86, C.coral);
  s += text('SAMPLE', 764, 257, 16, C.ink);
  s += text('Not a real company or measured result.', 54, 46, 10, C.muted);
  return s;
}
function slide(deck, page, index, total) {
  let s = rect(0, 0, W, H, C.paper);
  s += rect(0, 526, W, 14, C.violet);
  s += rect(50, 474, 22, 22, C.violet);
  s += text('V', 57, 480, 10, C.white);
  s += text('VENTURESPRIG  /  ' + deck.name.toUpperCase(), 84, 481, 10, C.muted);
  s += text(page.title, 50, 423, 30, C.ink);
  const leadLines = wrap(page.lead, 98);
  let leadY = 393;
  for (const line of leadLines.slice(0, 2)) { s += text(line, 52, leadY, 13, C.muted); leadY -= 19; }
  const cards = page.cards.slice(0, 4);
  cards.forEach((card, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const x = col === 0 ? 50 : 500;
    const y = row === 0 ? 278 : 151;
    const fill = i % 3 === 0 ? C.lilac : C.white;
    s += rect(x, y, 410, 105, fill);
    s += rect(x, y + 96, 410, 9, i % 2 === 0 ? C.coral : C.yellow);
    s += text(card.title, x + 18, y + 72, 14, C.violet);
    wrap(card.body, 55).slice(0, 3).forEach((line, lineIndex) => {
      s += text(line, x + 18, y + 49 - lineIndex * 16, 11, C.ink);
    });
  });
  s += rect(50, 75, 860, 43, C.yellow);
  wrap(page.callout, 120).slice(0, 2).forEach((line, i) => {
    s += text(line, 67, 96 - i * 14, 11, C.ink);
  });
  s += text('FICTIONAL EDUCATIONAL EXAMPLE - ADD YOUR OWN VALIDATED DATA', 50, 38, 9, C.muted);
  s += text(String(index + 1).padStart(2, '0') + ' / ' + String(total).padStart(2, '0'), 854, 38, 9, C.muted);
  return s;
}
function makePdf(streams) {
  const objects = [];
  const pageIds = [];
  const contentIds = [];
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
  for (let i = 0; i < streams.length; i++) {
    const pageId = 4 + i * 2;
    const contentId = pageId + 1;
    pageIds.push(pageId);
    contentIds.push(contentId);
    objects[pageId] = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + W + ' ' + H + '] /Resources << /Font << /F1 3 0 R >> >> /Contents ' + contentId + ' 0 R >>';
    const data = streams[i];
    objects[contentId] = '<< /Length ' + Buffer.byteLength(data, 'ascii') + ' >>\nstream\n' + data + 'endstream';
  }
  objects[2] = '<< /Type /Pages /Kids [' + pageIds.map(id => id + ' 0 R').join(' ') + '] /Count ' + pageIds.length + ' >>';
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (let id = 1; id < objects.length; id++) {
    offsets[id] = Buffer.byteLength(pdf, 'ascii');
    pdf += id + ' 0 obj\n' + objects[id] + '\nendobj\n';
  }
  const xrefOffset = Buffer.byteLength(pdf, 'ascii');
  pdf += 'xref\n0 ' + objects.length + '\n0000000000 65535 f \n';
  for (let id = 1; id < objects.length; id++) pdf += String(offsets[id]).padStart(10, '0') + ' 00000 n \n';
  pdf += 'trailer\n<< /Size ' + objects.length + ' /Root 1 0 R >>\nstartxref\n' + xrefOffset + '\n%%EOF\n';
  return Buffer.from(pdf, 'ascii');
}
const decks = [
  {
    file: 'studyloop-reference.pdf',
    category: 'Education',
    name: 'StudyLoop',
    tagline: 'A peer study matching concept for learners who want a focused partner.',
    slides: [
      { title: 'The learner problem', lead: 'Start with a specific situation your audience recognizes.', cards: [{ title: 'Pain point', body: 'Students want peer support but may not know who studies the same subject.' }, { title: 'Current workaround', body: 'Friends, class chats, and informal study groups can be hard to coordinate.' }, { title: 'Research prompt', body: 'Ask learners when they last needed help and what they tried.' }], callout: 'Replace these assumptions with interview notes and observed examples.' },
      { title: 'The proposed solution', lead: 'StudyLoop helps students find a compatible study partner.', cards: [{ title: 'Match', body: 'Choose a subject, schedule, and preferred study style.' }, { title: 'Meet', body: 'Plan a focused session with a shared learning goal.' }, { title: 'Reflect', body: 'Share a short recap and decide whether to meet again.' }], callout: 'Show a prototype or simple user journey instead of making unsupported claims.' },
      { title: 'Who it is for', lead: 'Describe the first group you could reach and learn from.', cards: [{ title: 'First audience', body: 'Example: students in one school, course, or subject community.' }, { title: 'Early adopters', body: 'Learners who already seek peer support or run study groups.' }, { title: 'Decision maker', body: 'Check whether learners, schools, clubs, or families would adopt it.' }], callout: 'Pick a narrow pilot audience before estimating a larger market.' },
      { title: 'First launch plan', lead: 'Start small, learn quickly, and keep the first experiment manageable.', cards: [{ title: 'Recruit', body: 'Invite a small group through a class, club, or student community.' }, { title: 'Pilot', body: 'Test matching with a form, calendar, and guided study session.' }, { title: 'Measure', body: 'Track completed sessions, repeat use, and learner feedback.' }], callout: 'These are proposed experiments, not results. Add dates and owners.' },
      { title: 'Model and next ask', lead: 'Treat business-model ideas as hypotheses until users respond.', cards: [{ title: 'Possible model', body: 'Explore school partnerships, freemium tools, or club subscriptions.' }, { title: 'Next milestone', body: 'Run interviews and a short pilot before building more features.' }, { title: 'The ask', body: 'Request pilot learners, educator feedback, or a product mentor.' }], callout: 'State exactly what help you need and what you will do next.' }
    ]
  },
  {
    file: 'greensteps-reference.pdf',
    category: 'Sustainability',
    name: 'GreenSteps',
    tagline: 'A neighborhood challenge concept for making local climate actions visible.',
    slides: [
      { title: 'The local challenge', lead: 'Explain the everyday barrier your community experiences.', cards: [{ title: 'Possible barrier', body: 'People may want to act locally but lack a clear shared starting point.' }, { title: 'Existing options', body: 'Community groups and local events can be difficult to discover.' }, { title: 'Research prompt', body: 'Ask residents what action they tried and what got in the way.' }], callout: 'Use local observations and interviews; do not present assumptions as facts.' },
      { title: 'The proposed solution', lead: 'GreenSteps helps neighbors choose and celebrate small shared actions.', cards: [{ title: 'Choose', body: 'Pick a local action that fits a person, group, or neighborhood.' }, { title: 'Join', body: 'Find a nearby activity or invite others to participate.' }, { title: 'Reflect', body: 'Share progress and what the community learned.' }], callout: 'Keep environmental impact claims tied to a clear measurement method.' },
      { title: 'Who it serves', lead: 'Begin with one reachable community and one practical need.', cards: [{ title: 'First audience', body: 'Example: residents in one neighborhood or a campus community.' }, { title: 'Partners', body: 'Explore community groups, schools, libraries, or local organizers.' }, { title: 'User need', body: 'Learn which actions people want help starting or sustaining.' }], callout: 'Avoid broad population estimates until you have credible sources.' },
      { title: 'Pilot and learning', lead: 'A pilot can test whether neighbors return and act together.', cards: [{ title: 'Prototype', body: 'Use a simple event page or group chat before building an app.' }, { title: 'Invite', body: 'Work with one local partner to recruit participants.' }, { title: 'Measure', body: 'Track attendance, repeat participation, and participant feedback.' }], callout: 'Set a baseline and define exactly what counts as an action.' },
      { title: 'Sustainability and ask', lead: 'Explore how the idea could remain useful over time.', cards: [{ title: 'Possible support', body: 'Consider grants, local sponsorship, or partner memberships.' }, { title: 'Next milestone', body: 'Run a small event and learn from participant feedback.' }, { title: 'The ask', body: 'Request a community partner, pilot volunteers, or mentor review.' }], callout: 'Make clear which resources you need and how you will use them.' }
    ]
  },
  {
    file: 'secondserve-reference.pdf',
    category: 'Social impact',
    name: 'SecondServe',
    tagline: 'A local food rescue coordination concept for cafes and community fridges.',
    slides: [
      { title: 'The coordination gap', lead: 'Show the handoff problem between surplus food and local need.', cards: [{ title: 'Possible pain point', body: 'Useful surplus may be difficult to coordinate with nearby groups.' }, { title: 'Current workaround', body: 'Calls, messages, and changing pickup times can create friction.' }, { title: 'Research prompt', body: 'Speak with cafe staff and community groups about current workflows.' }], callout: 'Food safety rules differ by place. Verify local requirements before proposing operations.' },
      { title: 'The proposed solution', lead: 'SecondServe organizes offers, pickup windows, and confirmations.', cards: [{ title: 'Offer', body: 'A cafe lists food type, quantity, and safe pickup window.' }, { title: 'Coordinate', body: 'A community partner confirms availability and collection.' }, { title: 'Close the loop', body: 'Record what was collected and what needs improvement.' }], callout: 'Design around food safety, accessibility, and reliable handoffs.' },
      { title: 'Who it serves', lead: 'Start with a small network where partners can speak directly.', cards: [{ title: 'First area', body: 'Example: one neighborhood with a cafe and a community partner.' }, { title: 'Users', body: 'Cafe staff, food-rescue volunteers, and community coordinators.' }, { title: 'Partner needs', body: 'Check storage, timing, transport, and food-safety responsibilities.' }], callout: 'Get consent and clear responsibilities from each pilot partner.' },
      { title: 'Pilot and measures', lead: 'Test coordination before building a full marketplace.', cards: [{ title: 'Pilot tool', body: 'Use a shared form and schedule for a limited trial.' }, { title: 'Operations', body: 'Write down pickup steps, safety checks, and fallback plans.' }, { title: 'Measures', body: 'Track accepted offers, completed pickups, and partner feedback.' }], callout: 'Do not claim meals saved or emissions avoided without a validated method.' },
      { title: 'Model and next ask', lead: 'Explore a durable way to coordinate without adding partner burden.', cards: [{ title: 'Possible support', body: 'Consider community grants, local sponsors, or institutional partners.' }, { title: 'Next milestone', body: 'Run a small, safety-reviewed pilot with willing partners.' }, { title: 'The ask', body: 'Request a cafe introduction, community partner, or operations mentor.' }], callout: 'Name the next milestone and the specific introduction or support you need.' }
    ]
  }
];
const outputDirectory = path.join(__dirname, '..', 'reference-decks');
fs.mkdirSync(outputDirectory, { recursive: true });
for (const deck of decks) {
  const pages = [cover(deck), ...deck.slides.map((page, index) => slide(deck, page, index + 1, deck.slides.length + 1))];
  fs.writeFileSync(path.join(outputDirectory, deck.file), makePdf(pages));
}
console.log('Generated three fictional educational reference pitch decks.');


