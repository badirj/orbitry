/** What's new, newest first. The sidebar counts entries newer than the last one seen. */
export interface ChangelogEntry {
  id: string;
  date: string;
  title: string;
  tag: 'New' | 'Improved' | 'Fixed';
  points: string[];
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    id: '2026-12-17-qa-fixes',
    date: '2026-12-17',
    title: 'Connect anything from anywhere, and fewer surprises',
    tag: 'Fixed',
    points: [
      'YouTube, Instagram, TikTok, Postiz and the ad libraries can now be connected from any app page. They are shared by every app.',
      'Every card on Connectors has a Connect button, and search (Ctrl K) finds sources, settings and the theme switch.',
      'After you connect a source, Orbitry says so and shows it in the list. Sources can now be removed.',
      'A source that stays broken shows one card in Insights instead of a new one every day, and the card closes once it syncs again.',
      'Deleting a goal, a keyword, a link or an invite asks first.',
      'Rules read in plain words, and the budget change only shows when the rule changes a budget.',
    ],
  },
  {
    id: '2026-12-13-new-sidebar',
    date: '2026-12-13',
    title: 'A light theme and a new sidebar',
    tag: 'Improved',
    points: [
      'Orbitry now starts in a light theme. Switch to dark with the moon on the sidebar rail or in your account menu; dark uses deep plum tones instead of black.',
      'The page you are on lights up and joins a rail of quick actions: new post, search, what’s new, ideas.',
      'Settings pages open as a small tree under Settings.',
      'Collapse the sidebar to icons with the arrow at the top. Orbitry remembers your choice.',
      'On the Free plan, a ring shows how close you are to your limit.',
    ],
  },
  {
    id: '2026-12-13-clearer-pages',
    date: '2026-12-13',
    title: 'Every page explains itself',
    tag: 'Improved',
    points: [
      'Each page says what it is for, shows the services it reads from, and has a short "How this works".',
      'Performance tells you which post, platform and weekday did best.',
      'Reviews are tagged by topic (crashes, price, ads, login, ideas, praise), with a suggested reply for each, and say whether your rating is moving.',
      'Empty pages show what will appear there and the one step to fill them.',
      'Real logos for AdMob, Unity, Snapchat, Mixpanel, Stripe and Postiz. Rules and campaign numbers use plain names.',
    ],
  },
  {
    id: '2026-12-13-clearer-home',
    date: '2026-12-13',
    title: 'A Home that explains itself',
    tag: 'Improved',
    points: [
      '"The short version" tells your numbers in plain sentences, and warns when ad spend grows faster than revenue.',
      'Every number has an "i" that says what it means. Move over a chart to see any single day.',
      'Pick 7, 14, 30 or 90 days.',
      'New accounts confirm their email, which also keeps someone else from claiming it.',
    ],
  },
  {
    id: '2026-12-12-market-moves',
    date: '2026-12-12',
    title: 'Market moves, plans and Google sign-in',
    tag: 'New',
    points: [
      'Home shows what moved in your market: competitors launching ads, shipping versions, changing screenshots or prices, rating spikes, and keyword climbs and drops, yours included.',
      'Continue with Google, and a "Forgot your password?" email.',
      'Invites arrive by email.',
      'Plans and billing in Settings.',
    ],
  },
  {
    id: '2026-12-12-sources',
    date: '2026-12-12',
    title: '10 new data sources',
    tag: 'New',
    points: [
      'AppLovin MAX and AdMob ad revenue, with an Ad revenue group and ad ARPDAU. ROAS now counts ad revenue.',
      'AppLovin, Unity and Snapchat ads. Adapty and Stripe revenue. Mixpanel and Hardal analytics.',
      'Custom source: drop a CSV or push rows from a script, for any tool without its own connector.',
    ],
  },
  {
    id: '2026-12-12-product',
    date: '2026-12-12',
    title: 'Metrics by source and a setup checklist',
    tag: 'Improved',
    points: [
      'The app page groups numbers by where they come from, with sparklines, and shows what each missing source would add.',
      'A getting-started checklist on Home, account and app settings, and a sync status on every connection.',
    ],
  },
  {
    id: '2026-12-11-goals',
    date: '2026-12-11',
    title: 'Goals, budgets and insights',
    tag: 'New',
    points: [
      'Monthly targets and spend limits with a month-end forecast.',
      'Orbitry noticed: anomalies, tired creatives and stale sources, plus a weekly report in Slack.',
    ],
  },
  {
    id: '2026-12-11-aso',
    date: '2026-12-11',
    title: 'App Store keywords and competitor ads',
    tag: 'New',
    points: ['Daily keyword ranks with difficulty, listing change history, and every live ad of your competitors with a swipe file.'],
  },
];

export const LATEST_CHANGE = CHANGELOG[0]!.id;
const SEEN_KEY = 'orbitry:changelog-seen';

/** How many entries are newer than the last one this browser opened. */
export function unseenChanges(): number {
  if (typeof window === 'undefined') return 0;
  const seen = window.localStorage.getItem(SEEN_KEY);
  const i = CHANGELOG.findIndex((c) => c.id === seen);
  return i === -1 ? CHANGELOG.length : i;
}

export function markChangesSeen() {
  window.localStorage.setItem(SEEN_KEY, LATEST_CHANGE);
  window.dispatchEvent(new Event('orbitry:changelog-seen'));
}
