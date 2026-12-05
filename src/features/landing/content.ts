/**
 * ALL marketing copy of the web landing page, as typed data. Components render this; they hold no copy of their own
 * (except tiny aria labels), so wording changes happen here only.
 *
 * Ownership: types + nav / hero / footer / store copy = agent F. The two marked regions below belong to
 * H (hero & showcase) and S (content sections); never edit another agent's region.
 *
 * HONESTY RULES (store review + trust): no invented numbers, customers, ratings, awards, prices or discount percentages,
 * no competitor names. Background GPS is Android-only: say "recorded when staff punch and while the app is open".
 * Employees use the Android / iOS app; admins can also use the browser.
 */
import type { IconName } from './components/Icon';

// ── types ───────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Section anchor ids used by the nav, the hero scroll link and `useLandingNav().scrollToSection`. */
export type SectionId = 'features' | 'how-it-works' | 'who-its-for' | 'security' | 'faq' | 'download';

export interface NavItem {
  id: SectionId;
  label: string;
}

/** A product screen. `src` is a URL under /landing/ (see public/landing: phone-*.webp 640x1385, web-*.webp 1400x1867). */
export interface Screen {
  src: string;
  alt: string;
  /** Intrinsic size of the file (reserves space, no layout shift). */
  width: number;
  height: number;
}

/** A product capability shown in the showcase tabs and in its "Learn more" modal. */
export interface Feature {
  id: string;
  /** Short tab / card label, e.g. "Attendance". */
  name: string;
  icon: IconName;
  /** One-line headline for the panel. */
  headline: string;
  /** Three short benefits. */
  bullets: string[];
  /** Longer text for the Feature modal (2-3 sentences). */
  detail: string;
  screen: Screen;
}

/** A step of the "How it works" section. */
export interface Step {
  title: string;
  text: string;
  icon: IconName;
}

/** A "Who it's for" card. */
export interface Role {
  id: string;
  title: string;
  icon: IconName;
  tagline: string;
  points: string[];
  /** Where this role works, e.g. "Mobile app + browser". */
  where: string;
}

/** A tile of the benefits grid. */
export interface Benefit {
  title: string;
  text: string;
  icon: IconName;
}

/** A point of the security & privacy section. */
export interface SecurityPoint {
  title: string;
  text: string;
  icon: IconName;
}

export interface Faq {
  id: string;
  question: string;
  /** Paragraphs of plain text (no HTML). */
  answer: string[];
}

/** A capability chip of the "at a glance" strip. */
export interface GlanceChip {
  label: string;
  icon: IconName;
}

/** A floating glass card of the hero visual. */
export interface FloatCard {
  title: string;
  text: string;
  icon: IconName;
}

export interface FooterColumn {
  title: string;
  links: { label: string; href: string; external?: boolean }[];
}

// ── nav / hero / footer / store copy (F) ────────────────────────────────────────────────────────────────────────────

export const navItems: NavItem[] = [
  { id: 'features', label: 'Features' },
  { id: 'how-it-works', label: 'How it works' },
  { id: 'who-its-for', label: "Who it's for" },
  { id: 'security', label: 'Security' },
  { id: 'faq', label: 'FAQ' },
];

export const navCopy = {
  downloadLabel: 'Download app',
  adminLoginLabel: 'Admin Login',
  employeeLoginLabel: 'Employee login',
  menuLabel: 'Menu',
  menuTitle: 'Menu',
  menuOpenAria: 'Open menu',
  menuCloseAria: 'Close menu',
  homeAria: 'Clockyn, back to top',
  skipToContent: 'Skip to content',
} as const;

export const heroCopy = {
  eyebrow: 'Attendance, payroll and team management',
  headline: 'Attendance, payroll and your whole team. In one app.',
  sub: 'Face-verified punch-in, team locations on a map, salary sheets, requests and chat. Built for owners, managers and staff.',
  trialChip: '1-month free trial',
  secondaryCta: 'See how it works',
  secondaryCtaTarget: 'how-it-works' as SectionId,
} as const;

export const storeCopy = {
  android: { small: 'Get it on', name: 'Google Play', aria: 'Get Clockyn on Google Play' },
  ios: { small: 'Download on the', name: 'App Store', aria: 'Download Clockyn on the App Store' },
  soonSmall: 'Coming soon on',
  soonAria: (store: string) => `${store}: coming soon`,
  trialNote: 'Free 1-month trial for every new company.',
} as const;

export const downloadModalCopy = {
  title: 'Get the Clockyn app',
  text: 'Staff punch in with their face and location from the Android or iOS app. Owners and managers run the whole team from the same app.',
  textSoon: 'The Clockyn app is on its way to Google Play and the App Store. Admins can already sign in from the browser.',
  adminLead: 'Admin?',
  adminLink: 'Sign in from the browser',
} as const;

export const footerCopy = {
  blurb: 'Attendance, payroll and team management in one app, for owners, managers and staff.',
  productTitle: 'Product',
  legalTitle: 'Legal',
  contactTitle: 'Contact',
  privacyLabel: 'Privacy Policy',
  deleteLabel: 'Delete account',
  supportLabel: 'Support',
  salesLabel: 'Sales',
  adminLoginLabel: 'Admin Login',
  appsTitle: 'Get the app',
} as const;

// ── hero & showcase ── (agent H only: Hero.tsx, Showcase.tsx, FeatureModal.tsx) ─────────────────────────────────────────

/** Capability chips of the "at a glance" strip under the hero (H fills it: four truthful chips). */
export const glanceChips: GlanceChip[] = [];

/** Floating glass cards over the hero phones (H fills it). */
export const heroFloatCards: FloatCard[] = [];

/** Showcase tabs, in display order (H fills it: Attendance, Team location, Payroll, Requests, Reports, Team chat, Leads, Expenses, Refer & Earn). */
export const features: Feature[] = [];

/** Copy of the "Also on the web for admins" band (H fills it). */
export const webBand = {
  eyebrow: '',
  title: '',
  text: '',
  bullets: [] as string[],
  cta: '',
  screen: null as Screen | null,
};

// ── sections ── (agent S only: HowItWorks, Roles, Benefits, Security, Referral, Faq, FinalCta, Footer) ──────────────────

export const howItWorks = {
  eyebrow: '',
  title: '',
  sub: '',
  steps: [] as Step[],
};

export const rolesSection = {
  eyebrow: '',
  title: '',
  sub: '',
  roles: [] as Role[],
  /** Honest note for employees, shown when web employee login is off (production). */
  employeeNote: '',
};

export const benefitsSection = {
  eyebrow: '',
  title: '',
  sub: '',
  benefits: [] as Benefit[],
};

export const securitySection = {
  eyebrow: '',
  title: '',
  sub: '',
  points: [] as SecurityPoint[],
  privacyCta: '',
};

export const referralSection = {
  eyebrow: '',
  title: '',
  text: '',
  bullets: [] as string[],
  cta: '',
};

export const faqSection = {
  eyebrow: '',
  title: '',
  sub: '',
  faqs: [] as Faq[],
};

export const finalCta = {
  title: '',
  text: '',
  adminLink: '',
};

export const footerColumns: FooterColumn[] = [];
