import { FieldType } from '../forms/entities/form-field.entity';

/*
 * Sample content for the shared demo account. Answers are produced by a
 * seeded pseudo-random generator, so every seed of a form looks the same
 * apart from the dates, which are spread over the days before "now" so the
 * analytics charts have something to show.
 */

export interface DemoFieldTemplate {
  label: string;
  fieldType: FieldType;
  required: boolean;
  /** Choices for radio / checkbox / dropdown fields (no commas). */
  options?: readonly string[];
}

export interface DemoPerson {
  name: string;
  email: string;
  slug: string;
}

export type Random = () => number;

/** Answers keyed by field label; a missing label means "left blank". */
export type DemoAnswers = Record<string, string>;

export interface DemoFormTemplate {
  name: string;
  description: string;
  seed: number;
  submissionCount: number;
  fields: readonly DemoFieldTemplate[];
  answer: (rng: Random, person: DemoPerson, now: Date) => DemoAnswers;
}

export interface DemoSubmission {
  submittedAt: Date;
  answers: DemoAnswers;
}

export interface DemoForm {
  name: string;
  description: string;
  createdAt: Date;
  fields: readonly DemoFieldTemplate[];
  submissions: DemoSubmission[];
}

const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

/** Submissions are spread over this many days, today included. */
export const DEMO_HISTORY_DAYS = 14;

// ---------------------------------------------------------------------------
// Small deterministic helpers
// ---------------------------------------------------------------------------

/** mulberry32: tiny, fast and good enough for sample data. */
export function createRandom(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const int = (rng: Random, min: number, max: number): number =>
  min + Math.floor(rng() * (max - min + 1));

const pick = <T>(rng: Random, items: readonly T[]): T =>
  items[Math.floor(rng() * items.length)];

const chance = (rng: Random, probability: number): boolean =>
  rng() < probability;

/** Picks one key, weighted by its value. */
function weighted(rng: Random, weights: Record<string, number>): string {
  const entries = Object.entries(weights);
  const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
  let roll = rng() * total;
  for (const [key, weight] of entries) {
    roll -= weight;
    if (roll < 0) return key;
  }
  return entries[entries.length - 1][0];
}

/** A random subset (in option order), joined the way the frontend stores checkbox answers. */
function some(
  rng: Random,
  options: readonly string[],
  min: number,
  max: number,
): string {
  const count = int(rng, min, Math.min(max, options.length));
  const chosen = new Set<string>();
  while (chosen.size < count) chosen.add(pick(rng, options));
  return options.filter((option) => chosen.has(option)).join(',');
}

function shuffle<T>(rng: Random, items: readonly T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

const isoDate = (date: Date): string => date.toISOString().slice(0, 10);

// ---------------------------------------------------------------------------
// Sample people (fictional; emails use the reserved example.com domain)
// ---------------------------------------------------------------------------

const NAMES = [
  'Amara Okafor',
  'Liam Chen',
  'Sofia Rossi',
  'Noah Patel',
  'Thandiwe Mokoena',
  'Lucas Martin',
  'Priya Sharma',
  'Ethan Walker',
  'Zanele Dlamini',
  'Mateo Garcia',
  'Hannah Schmidt',
  'Kwame Mensah',
  'Yuki Tanaka',
  'Olivia Brown',
  'Sipho Nkosi',
  'Isabella Silva',
  'Daniel Kim',
  'Fatima Haddad',
  'Jonas Berg',
  'Chloe Dubois',
  'Aiden Murphy',
  'Leila Nasser',
  'Ravi Iyer',
  'Emma Johansson',
];

export const DEMO_PEOPLE: readonly DemoPerson[] = NAMES.map((name) => {
  const [first, last] = name.toLowerCase().split(' ');
  return {
    name,
    email: `${first}.${last}@example.com`,
    slug: `${first}-${last}`,
  };
});

// ---------------------------------------------------------------------------
// Form templates
// ---------------------------------------------------------------------------

const SATISFACTION = ['Very satisfied', 'Satisfied', 'Neutral', 'Dissatisfied'];
const FEATURES = [
  'Form builder',
  'Analytics dashboard',
  'CSV export',
  'Shareable links',
];
const SOURCES = [
  'Search engine',
  'Social media',
  'A friend or colleague',
  'Conference or meetup',
  'Other',
];
const POSITIVE_COMMENTS = [
  'The form builder is really intuitive.',
  'The analytics charts save me a lot of time every week.',
  'CSV export works nicely with our spreadsheets.',
  'Setting up my first form took less than five minutes.',
  'Would love conditional questions in a future version.',
];
const CRITICAL_COMMENTS = [
  'The analytics page felt a bit slow with many responses.',
  'I would like more field types, for example a star rating.',
  'Please add a way to duplicate an existing form.',
];

const customerFeedback: DemoFormTemplate = {
  name: 'Customer Feedback',
  description:
    'Help us improve Formify. This short survey takes about two minutes.',
  seed: 101,
  submissionCount: 14,
  fields: [
    { label: 'Full name', fieldType: FieldType.TEXT, required: true },
    { label: 'Email', fieldType: FieldType.EMAIL, required: true },
    {
      label: 'Overall satisfaction',
      fieldType: FieldType.RADIO,
      required: true,
      options: SATISFACTION,
    },
    {
      label: 'How likely are you to recommend us? (0-10)',
      fieldType: FieldType.NUMBER,
      required: true,
    },
    {
      label: 'Which features do you use?',
      fieldType: FieldType.CHECKBOX,
      required: false,
      options: FEATURES,
    },
    {
      label: 'How did you hear about us?',
      fieldType: FieldType.DROPDOWN,
      required: false,
      options: SOURCES,
    },
    {
      label: 'Anything else you would like to tell us?',
      fieldType: FieldType.TEXT,
      required: false,
    },
  ],
  answer: (rng, person) => {
    const satisfaction = weighted(rng, {
      'Very satisfied': 5,
      Satisfied: 6,
      Neutral: 2,
      Dissatisfied: 1,
    });
    const score = {
      'Very satisfied': int(rng, 9, 10),
      Satisfied: int(rng, 7, 9),
      Neutral: int(rng, 5, 7),
      Dissatisfied: int(rng, 2, 5),
    }[satisfaction];
    const answers: DemoAnswers = {
      'Full name': person.name,
      Email: person.email,
      'Overall satisfaction': satisfaction,
      'How likely are you to recommend us? (0-10)': String(score),
    };
    if (chance(rng, 0.9)) {
      answers['Which features do you use?'] = some(rng, FEATURES, 1, 3);
    }
    if (chance(rng, 0.85)) {
      answers['How did you hear about us?'] = pick(rng, SOURCES);
    }
    if (chance(rng, 0.55)) {
      answers['Anything else you would like to tell us?'] = pick(
        rng,
        satisfaction === 'Neutral' || satisfaction === 'Dissatisfied'
          ? CRITICAL_COMMENTS
          : POSITIVE_COMMENTS,
      );
    }
    return answers;
  },
};

const TICKETS = ['General admission', 'Student', 'Speaker'];
const WORKSHOPS = [
  'Angular signals in practice',
  'Accessible forms',
  'Testing with Playwright',
  'Charts and dashboards',
];
const DIETS = ['None', 'Vegetarian', 'Vegan', 'Gluten-free', 'Halal'];
const COMPANIES = [
  'Northwind Traders',
  'Contoso',
  'Fabrikam',
  'Tailspin Toys',
  'Wide World Importers',
  'Adventure Works',
  'Freelance',
];

const eventRegistration: DemoFormTemplate = {
  name: 'Event Registration',
  description:
    'Register for our monthly developer meetup: talks, workshops and pizza.',
  seed: 202,
  submissionCount: 11,
  fields: [
    { label: 'Full name', fieldType: FieldType.TEXT, required: true },
    { label: 'Email', fieldType: FieldType.EMAIL, required: true },
    { label: 'Company', fieldType: FieldType.TEXT, required: false },
    {
      label: 'Ticket type',
      fieldType: FieldType.RADIO,
      required: true,
      options: TICKETS,
    },
    {
      label: 'Workshops you would like to attend',
      fieldType: FieldType.CHECKBOX,
      required: false,
      options: WORKSHOPS,
    },
    {
      label: 'Dietary requirements',
      fieldType: FieldType.DROPDOWN,
      required: true,
      options: DIETS,
    },
    { label: 'Number of guests', fieldType: FieldType.NUMBER, required: false },
  ],
  answer: (rng, person) => {
    const answers: DemoAnswers = {
      'Full name': person.name,
      Email: person.email,
      'Ticket type': weighted(rng, {
        'General admission': 7,
        Student: 3,
        Speaker: 1,
      }),
      'Dietary requirements': weighted(rng, {
        None: 6,
        Vegetarian: 2,
        Vegan: 1,
        'Gluten-free': 1,
        Halal: 1,
      }),
    };
    if (chance(rng, 0.7)) answers['Company'] = pick(rng, COMPANIES);
    if (chance(rng, 0.85)) {
      answers['Workshops you would like to attend'] = some(
        rng,
        WORKSHOPS,
        1,
        2,
      );
    }
    if (chance(rng, 0.8)) {
      answers['Number of guests'] = String(pick(rng, [0, 0, 0, 1, 1, 2]));
    }
    return answers;
  },
};

const POSITIONS = [
  'Junior Full-Stack Developer',
  'Frontend Developer',
  'QA Engineer',
];
const ARRANGEMENTS = ['Remote', 'Hybrid', 'On-site'];
const SKILLS = ['TypeScript', 'Angular', 'Node.js', 'SQL', 'Automated testing'];

const jobApplication: DemoFormTemplate = {
  name: 'Job Application',
  description:
    'Apply to join our product team. We reply to every application within a week.',
  seed: 303,
  submissionCount: 9,
  fields: [
    { label: 'Full name', fieldType: FieldType.TEXT, required: true },
    { label: 'Email', fieldType: FieldType.EMAIL, required: true },
    {
      label: 'Position',
      fieldType: FieldType.DROPDOWN,
      required: true,
      options: POSITIONS,
    },
    {
      label: 'Years of experience',
      fieldType: FieldType.NUMBER,
      required: true,
    },
    {
      label: 'Earliest start date',
      fieldType: FieldType.DATE,
      required: false,
    },
    {
      label: 'Preferred work arrangement',
      fieldType: FieldType.RADIO,
      required: true,
      options: ARRANGEMENTS,
    },
    {
      label: 'Skills',
      fieldType: FieldType.CHECKBOX,
      required: true,
      options: SKILLS,
    },
    {
      label: 'Portfolio or GitHub URL',
      fieldType: FieldType.TEXT,
      required: false,
    },
  ],
  answer: (rng, person, now) => {
    const answers: DemoAnswers = {
      'Full name': person.name,
      Email: person.email,
      Position: weighted(rng, {
        'Junior Full-Stack Developer': 5,
        'Frontend Developer': 3,
        'QA Engineer': 2,
      }),
      'Years of experience': String(int(rng, 0, 6)),
      'Preferred work arrangement': weighted(rng, {
        Remote: 4,
        Hybrid: 5,
        'On-site': 1,
      }),
      Skills: some(rng, SKILLS, 2, 4),
    };
    if (chance(rng, 0.8)) {
      answers['Earliest start date'] = isoDate(
        new Date(now.getTime() + int(rng, 14, 75) * DAY_MS),
      );
    }
    if (chance(rng, 0.7)) {
      answers['Portfolio or GitHub URL'] =
        `https://example.com/portfolio/${person.slug}`;
    }
    return answers;
  },
};

export const DEMO_FORM_TEMPLATES: readonly DemoFormTemplate[] = [
  customerFeedback,
  eventRegistration,
  jobApplication,
];

/**
 * Materialises a template relative to `now`: the form appears to have been
 * created a few weeks ago and its submissions are spread over the last
 * DEMO_HISTORY_DAYS days, always in the past.
 */
export function buildDemoForm(template: DemoFormTemplate, now: Date): DemoForm {
  const rng = createRandom(template.seed);
  const people = shuffle(rng, DEMO_PEOPLE).slice(0, template.submissionCount);
  const index = DEMO_FORM_TEMPLATES.indexOf(template);

  const submissions = people
    .map((person) => ({
      submittedAt: new Date(
        now.getTime() -
          int(rng, 0, DEMO_HISTORY_DAYS - 1) * DAY_MS -
          int(rng, 15, 10 * 60) * MINUTE_MS,
      ),
      answers: template.answer(rng, person, now),
    }))
    .sort((a, b) => a.submittedAt.getTime() - b.submittedAt.getTime());

  return {
    name: template.name,
    description: template.description,
    createdAt: new Date(now.getTime() - (21 + Math.max(index, 0)) * DAY_MS),
    fields: template.fields,
    submissions,
  };
}
