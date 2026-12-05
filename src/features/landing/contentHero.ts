/**
 * Copy + data of the hero and the features showcase (agent H). Types come from content.ts; nothing here is rendered
 * with any text of its own in the components.
 *
 * HONESTY: every line below restates the approved store description (publish_store_hub/ios.txt). No numbers, prices,
 * discount percentages, customers or other products. Location is "recorded when staff punch and while the app is open".
 */
import type { Feature, FloatCard, GlanceChip, Screen } from './content';

// ── hero ────────────────────────────────────────────────────────────────────────────────────────────────────────────

export const heroContent = {
  trialChip: '1-month free trial',
  headlineLead: 'Attendance, payroll and your whole team.',
  headlineAccent: 'In one app.',
  sub: 'Face-verified punch-in, team locations on a map, salary sheets, requests and chat. Built for owners, managers and staff.',
  secondaryCta: 'See how it works',
  secondaryCtaTarget: 'how-it-works' as const,
  visualLabel: 'Clockyn app screens: dashboard, face-verified punch and staff location',
};

export const heroPhones = {
  centre: { src: '/landing/phone-dashboard.webp', alt: "Clockyn dashboard with today's staff overview and quick actions" },
  left: { src: '/landing/phone-punch.webp', alt: 'Clockyn punch screen with a face-verified Punch In button' },
  right: { src: '/landing/phone-location.webp', alt: 'Clockyn staff location screen with a map' },
};

export const heroFloatCards: FloatCard[] = [
  { title: 'Face verified', text: 'Punch-in confirmed', icon: 'scan-face' },
  { title: 'Team location', text: 'Your team on the map', icon: 'map-pin' },
  { title: 'Salary sheet ready', text: 'Built from attendance', icon: 'banknote' },
];

export interface GlanceItem extends GlanceChip {
  text: string;
}

export const glanceTitle = 'At a glance';

export const glanceChips: GlanceItem[] = [
  { label: 'Face-verified punch', text: 'One tap, checked by face', icon: 'scan-face' },
  { label: 'GPS location check', text: 'Know where a punch happened', icon: 'map-pin' },
  { label: 'Payroll', text: 'Salary sheets from attendance', icon: 'banknote' },
  { label: 'Reports', text: 'Download and share', icon: 'bar-chart' },
];

// ── showcase ────────────────────────────────────────────────────────────────────────────────────────────────────────

export const showcaseHeading = {
  eyebrow: 'Features',
  title: 'Everything your team needs, in one place',
  sub: 'Pick a feature to see it in the real app.',
  tablistLabel: 'Clockyn features',
  learnMore: 'Learn more',
};

/** A feature with the extras the showcase needs: eyebrow, longer modal list and an optional graphic card instead of a screenshot. */
export interface ShowcaseFeature extends Feature {
  eyebrow: string;
  /** One short sentence under the headline in the tab panel (the modal shows `detail`). */
  summary: string;
  /** 4-5 bullets for the Feature modal. */
  modalBullets: string[];
  /**
   * Set when no honest screenshot exists (Leads, Expenses) or the capture states a discount percentage (Refer & Earn):
   * the phone then shows a clean graphic card (icon, title, lines) instead of an image. `screen` stays a real fallback.
   */
  graphic?: { kicker: string; lines: string[] };
}

const phone = (name: string, alt: string): Screen => ({ src: `/landing/phone-${name}.webp`, alt, width: 640, height: 1385 });

export const showcaseFeatures: ShowcaseFeature[] = [
  {
    id: 'attendance',
    name: 'Attendance',
    eyebrow: 'Attendance',
    summary: 'Staff punch in and out from their phone, and you see the whole day at a glance.',
    icon: 'scan-face',
    headline: 'One tap to punch in, checked by face and place',
    bullets: [
      'Face verification and a location check on every punch',
      'See who is present, late and absent at a glance',
      'Branches, departments, shifts and holidays set up your way',
    ],
    detail:
      'Staff punch in and out from their phone. Clockyn checks the face and the location, so the right person is at the right place, and you see the day at a glance without chasing anyone by phone.',
    modalBullets: [
      'Staff punch in and out with one tap',
      'Face verification confirms who is punching',
      'A location check confirms where',
      'Present, late and absent counts for every day',
      'Branches, departments, shifts and holidays set up your way',
    ],
    screen: phone('punch', 'Clockyn punch screen with a face-verified Punch In button and the shift details'),
  },
  {
    id: 'location',
    name: 'Team location',
    eyebrow: 'Team location',
    summary: 'Open the map and see where your staff are.',
    icon: 'map-pin',
    headline: 'See where your team is, on a map',
    bullets: [
      'Staff locations on a map, by branch and date',
      'Recorded when staff punch and while the app is open',
      'Spot recent and older updates at a glance',
    ],
    detail:
      'Open the map to see where your staff are. Locations are recorded when staff punch and while the app is open, and you can filter by branch and date.',
    modalBullets: [
      'Staff locations on a map',
      'Filter by branch and by date',
      'Recorded when staff punch and while the app is open',
      'See which updates are recent and which are older',
      'Switch between map and satellite view',
    ],
    screen: phone('location', 'Clockyn staff location screen with branch and date filters and a map'),
  },
  {
    id: 'payroll',
    name: 'Payroll',
    eyebrow: 'Payroll',
    summary: "Clockyn builds the month's salary sheet from the attendance you already have.",
    icon: 'banknote',
    headline: 'Salary sheets built from real attendance',
    bullets: [
      'Wages, overtime, incentives and bonus in one place',
      'A salary sheet for every month, built from attendance',
      'Export the sheet and share it',
    ],
    detail:
      'No more rebuilding the month in a spreadsheet. Clockyn builds the salary sheet from real attendance, with wages, overtime, incentives and bonus in one place, ready to export.',
    modalBullets: [
      'Salary sheets built from real attendance',
      'Wages, overtime, incentives and bonus in one place',
      'Month by month, for every staff member',
      'Export the sheet to download and share',
      'Expenses, allowances and reimbursements tracked alongside',
    ],
    screen: phone('payroll', 'Clockyn staff salary screen listing employees for the month with an Export button'),
  },
  {
    id: 'requests',
    name: 'Requests',
    eyebrow: 'Requests',
    summary: 'Staff ask from their phone. You decide in one tap.',
    icon: 'clipboard-check',
    headline: 'Leave, permission and shift changes in one tap',
    bullets: [
      'Staff request leave, permission and shift changes from their phone',
      'Owners and managers approve or reject in one tap',
      'Device change requests keep attendance honest',
    ],
    detail:
      'Requests land with the people who decide. Staff ask from their phone, owners and managers see what is pending and approve or reject in one tap.',
    modalBullets: [
      'Leave, permission and shift change requests',
      'Pending counts at a glance',
      'Approve or reject in one tap',
      'Device change requests, so nobody can punch in for someone else',
      'Owners and managers handle them from the same app',
    ],
    screen: phone('requests', 'Clockyn requests screen with leave, permission, shift change and device change requests'),
  },
  {
    id: 'reports',
    name: 'Reports',
    eyebrow: 'Reports',
    summary: 'Generate attendance and salary reports whenever you need them.',
    icon: 'bar-chart',
    headline: 'Reports that are ready to share',
    bullets: [
      'Attendance reports: monthly summary, staff-wise, late and overtime',
      'Salary reports by month and by staff member',
      'Download them and share',
    ],
    detail:
      'Generate attendance and salary reports whenever you need them, then download and share. The numbers come from the same attendance your team already punches.',
    modalBullets: [
      'Monthly attendance summary and staff-wise detail',
      'Late and overtime reports',
      'Monthly salary and staff salary reports',
      'Employee details reports',
      'Download and share',
    ],
    screen: phone('reports', 'Clockyn reports screen with attendance, salary and employee report lists'),
  },
  {
    id: 'chat',
    name: 'Team chat',
    eyebrow: 'Team chat',
    summary: 'Keep the conversation where the work already happens.',
    icon: 'message',
    headline: 'Chat and announcements, in the same app',
    bullets: [
      'One-to-one and group chat for your whole team',
      'Announcements everyone sees',
      'No separate messaging app to set up',
    ],
    detail:
      'Keep the conversation where the work is. Chat one to one or in groups, and send announcements that everyone sees.',
    modalBullets: [
      'One-to-one chat',
      'Group chat for any team you set up',
      'Announcements that everyone sees',
      'Unread counts so nothing is missed',
    ],
    screen: phone('chat', 'Clockyn group chat list with unread counts'),
  },
  {
    id: 'leads',
    name: 'Leads (CRM)',
    eyebrow: 'Leads (CRM)',
    summary: 'Teams that sell keep leads and follow-ups in the app they already use.',
    icon: 'briefcase',
    headline: 'Leads and follow-ups, built in',
    bullets: [
      'Keep track of leads in the built-in CRM',
      'Customer follow-ups in one place',
      'Same app and same team as attendance',
    ],
    detail:
      'Teams that sell can keep leads and customer follow-ups in the built-in CRM, in the same app they already use for attendance.',
    modalBullets: [
      'Track leads in the built-in CRM',
      'Keep customer follow-ups in one place',
      'A CRM tab right in the app',
      'Same sign-in and same team as attendance',
    ],
    graphic: { kicker: 'Built-in CRM', lines: ['Track your leads', 'Customer follow-ups', 'One app for the team'] },
    screen: phone('dashboard', 'Clockyn dashboard with the CRM tab in the app navigation'),
  },
  {
    id: 'expenses',
    name: 'Expenses',
    eyebrow: 'Expenses',
    summary: 'The money around salaries lives in the same app as payroll.',
    icon: 'receipt',
    headline: 'Expenses, allowances and reimbursements',
    bullets: [
      'Track expenses, allowances and reimbursements',
      'Kept next to wages, overtime, incentives and bonus',
      'Fewer spreadsheets to keep in sync',
    ],
    detail:
      'Money around salaries should not live in a separate spreadsheet. Track expenses, allowances and reimbursements in the same app as payroll.',
    modalBullets: [
      'Track expenses',
      'Allowances and reimbursements',
      'Kept alongside wages, overtime, incentives and bonus',
      'One app instead of scattered spreadsheets',
    ],
    graphic: { kicker: 'Payroll extras', lines: ['Expenses', 'Allowances', 'Reimbursements'] },
    screen: phone('payroll', 'Clockyn staff salary screen'),
  },
  {
    id: 'refer',
    name: 'Refer & Earn',
    eyebrow: 'Refer & Earn',
    summary: 'Know another business owner who needs Clockyn? Share your code.',
    icon: 'gift',
    headline: 'Share your code. You both save.',
    bullets: [
      'Share your referral code from inside the app',
      'You and your friend both get a discount on eligible plans',
      'Share by WhatsApp, SMS or any app you like',
    ],
    detail:
      'Know another business owner who needs Clockyn? Share your referral code from the app. You and your friend both get a discount on eligible plans.',
    modalBullets: [
      'Your own referral code in the app',
      'Share by WhatsApp, SMS or copy the code',
      'You and your friend both get a discount',
      'Applies to eligible plans',
    ],
    graphic: { kicker: 'Referral code', lines: ['Share your code', 'They sign up', 'You both save'] },
    screen: phone('dashboard', 'Clockyn dashboard'),
  },
];

// ── "also on the web" band ──────────────────────────────────────────────────────────────────────────────────────────

export interface WebBandView {
  id: string;
  label: string;
  screen: Screen;
}

const web = (name: string, alt: string): Screen => ({ src: `/landing/web-${name}.webp`, alt, width: 1400, height: 1867 });

export const webBandContent = {
  eyebrow: 'Also on the web, for admins',
  title: 'Run it from a big screen too',
  text: 'Owners and admins can also sign in from any browser to manage staff, review attendance and download reports. Your team keeps punching in from the Android or iOS app.',
  bullets: ['Same account, same data as the app', 'Staff, branches and approvals on a wide screen', 'Attendance, salary and reports in your browser'],
  cta: 'Admin Login',
  note: 'Employees use the Android or iOS app to punch in.',
  url: 'clockyn admin',
  viewsLabel: 'Choose an admin screen',
};

export const webBandViews: WebBandView[] = [
  { id: 'dashboard', label: 'Dashboard', screen: web('dashboard', 'Clockyn admin dashboard in the browser with staff overview and quick actions') },
  { id: 'location', label: 'Staff location', screen: web('location', 'Clockyn admin staff location map in the browser') },
  { id: 'payroll', label: 'Salary', screen: web('payroll', 'Clockyn admin salary sheet in the browser') },
  { id: 'reports', label: 'Reports', screen: web('reports', 'Clockyn admin reports in the browser') },
];
