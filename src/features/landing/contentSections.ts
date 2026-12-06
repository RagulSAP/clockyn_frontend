/**
 * Copy and data of the content sections (How it works, Who it's for, Benefits, Security, Refer & Earn, FAQ, Final CTA,
 * Footer, Contact modal, Privacy-at-a-glance modal). Owner: agent S. Typed with the types of content.ts.
 *
 * Facts come from publish_store_hub/ios.txt, privacy_policy.html and delete-account.html. HONESTY RULES: no prices, no
 * discount percentages, no numbers about customers, no competitor names; background GPS is Android-only.
 */
import type { Benefit, Faq, Role, SecurityPoint, SectionId, Step } from './content';
import type { IconName } from './components/Icon';

// ── how it works ────────────────────────────────────────────────────────────────────────────────────────────────────

export const howItWorksCopy = {
  eyebrow: 'How it works',
  title: 'From sign-up to payday in four steps',
  sub: 'Set up in minutes. After that, attendance runs itself and payroll starts from real hours.',
  steps: [
    {
      title: 'Create your company',
      text: 'Sign in with a one-time code and set up your company in minutes. Every new company starts with a 1-month free trial.',
      icon: 'building',
    },
    {
      title: 'Add branches, shifts and staff',
      text: 'Set up branches, departments, shifts and holidays your way, then invite your team.',
      icon: 'users',
    },
    {
      title: 'Staff punch with face and location',
      text: 'One tap to punch in or out. Face verification and a location check help make sure the right person is at the right place.',
      icon: 'scan-face',
    },
    {
      title: 'Approve, pay and report',
      text: 'Approve leave and requests in one tap, build salary sheets from real attendance and share reports.',
      icon: 'banknote',
    },
  ] satisfies Step[],
};

// ── who it's for ────────────────────────────────────────────────────────────────────────────────────────────────────

export const rolesCopy = {
  eyebrow: "Who it's for",
  title: 'One app, the right screens for everyone',
  sub: 'Owners, managers and staff each see what fits their role.',
  roles: [
    {
      id: 'owners',
      title: 'Owners & HR',
      icon: 'briefcase',
      tagline: 'Run the whole company from one place.',
      points: [
        'See who is present, late and absent, every day',
        'Build salary sheets from real attendance',
        'Add managers and decide what each one can do',
      ],
      where: 'Mobile app + browser',
    },
    {
      id: 'managers',
      title: 'Managers',
      icon: 'clipboard-check',
      tagline: 'Keep your team on track.',
      points: [
        'Approve or reject leave, permission and shift requests',
        "Check your team's attendance and locations on a map",
        'Chat one-to-one or in groups with your team',
      ],
      where: 'Mobile app',
    },
    {
      id: 'staff',
      title: 'Staff & employees',
      icon: 'smartphone',
      tagline: 'Punch in, ask for leave, stay in the loop.',
      points: [
        'Punch in and out with one tap and a face check',
        'Request leave, permission and shift changes',
        'Chat with your team and read announcements',
      ],
      where: 'Android and iOS app',
    },
  ] satisfies Role[],
  notes: {
    owners: 'Use the mobile app, or sign in from the browser with Admin Login.',
    managers: 'The owner decides what each manager can do.',
    staff: 'Employees use the Clockyn app on Android or iPhone.',
  } as Record<string, string>,
  webNote: 'The browser is for company admins.',
};

// ── benefits ────────────────────────────────────────────────────────────────────────────────────────────────────────

export const benefitsCopy = {
  eyebrow: 'Benefits',
  title: 'Less chasing. More running your business.',
  sub: 'The daily work of attendance, leave and salary, handled in one app.',
  benefits: [
    {
      title: 'Face-verified attendance',
      text: 'Staff punch in and out with one tap. Face verification helps make sure the right person is punching.',
      icon: 'scan-face',
    },
    {
      title: 'Location check',
      text: 'Punches are checked against your work locations. Locations are recorded when staff punch and while the app is open.',
      icon: 'map-pin',
    },
    {
      title: 'One-tap approvals',
      text: 'Leave, permission and shift-change requests arrive in one place. Approve or reject in a tap.',
      icon: 'check-circle',
    },
    {
      title: 'Salary sheets made for you',
      text: 'Built from real attendance: wages, overtime, incentives and bonus in one place.',
      icon: 'banknote',
    },
    {
      title: 'Chat and announcements',
      text: 'One-to-one and group chat for the whole team, plus announcements everyone sees.',
      icon: 'message',
    },
    {
      title: 'Help when you need it',
      text: 'Company admins can chat with our support team inside the app, with help guides and short videos too.',
      icon: 'headset',
    },
  ] satisfies Benefit[],
};

// ── security & privacy ──────────────────────────────────────────────────────────────────────────────────────────────

export const securityCopy = {
  eyebrow: 'Security & privacy',
  title: 'Privacy and security, in plain words',
  sub: 'Clockyn collects only what is needed to run attendance and team management for your company. We do not sell personal information.',
  points: [
    {
      title: 'One-time-code sign-in',
      text: 'Sign in with a one-time code sent by SMS or e-mail.',
      icon: 'key',
    },
    {
      title: 'One device per staff account',
      text: 'Each staff account is tied to one registered device, so nobody can punch in for someone else.',
      icon: 'smartphone',
    },
    {
      title: 'Location and camera for attendance',
      text: 'Location and camera are used for attendance and for photos you choose to share.',
      icon: 'map-pin',
    },
    {
      title: 'Face template, for matching only',
      text: 'A face template is a mathematical description, not a photo. It is used only to recognise the person punching.',
      icon: 'scan-face',
    },
    {
      title: 'Data removed on request',
      text: 'A company owner can ask for the company account and its data to be deleted, from inside the app.',
      icon: 'trash',
    },
    {
      title: 'Encrypted in transit',
      text: 'Data travels between the app and our servers over encrypted connections, and access to company data is limited by role.',
      icon: 'lock',
    },
  ] satisfies SecurityPoint[],
  privacyCta: 'Read our Privacy Policy',
  glanceCta: 'Privacy at a glance',
  deleteLink: 'How to delete your account',
};

/** "Privacy at a glance" modal: a plain-language summary derived from privacy_policy.html (the policy itself is the authority). */
export const privacyGlance = {
  title: 'Privacy at a glance',
  intro:
    'A short, plain-language summary. It does not replace the full Privacy Policy, which is the document that applies.',
  rows: [
    {
      icon: 'user',
      what: 'Account and sign-in',
      detail: 'Name, mobile number, e-mail address, role and branch.',
      why: 'To sign you in with a one-time code and give you the right screens.',
    },
    {
      icon: 'clock',
      what: 'Attendance',
      detail: 'Punch times, shifts, leave and request records.',
      why: 'To mark attendance, calculate working hours and support payroll.',
    },
    {
      icon: 'map-pin',
      what: 'Location',
      detail: 'Your location when you punch. On Android, also while the app is in the background if your company turns tracking on and you allow it.',
      why: 'To check that a punch happens at a work location. Admins and managers of your company can see it.',
    },
    {
      icon: 'scan-face',
      what: 'Face data',
      detail: 'A photo at punch time and, once you enrol, a face template (a mathematical description, not a photo).',
      why: 'Only to verify who is punching. Not used for advertising and not shared with other companies.',
    },
    {
      icon: 'message',
      what: 'Chat and support messages',
      detail: 'Messages, files and photos you send, and messages to Clockyn support.',
      why: 'To deliver chat and announcements and to answer your questions.',
    },
    {
      icon: 'smartphone',
      what: 'Device and usage',
      detail: 'A device identifier, notification token, device model and which screens are used. What you type is not recorded.',
      why: 'To keep your account on one device, send notifications and fix problems.',
    },
  ] satisfies { icon: IconName; what: string; detail: string; why: string }[],
  sharing:
    'We do not sell personal information. Your company sees the data its role allows. We share data with the service providers that run Clockyn (for example hosting, push notifications, SMS and payments) and where the law requires it.',
  rights:
    'A company owner can request deletion of the company account and its data in the app. Managers and staff can ask their company admin to remove them.',
  policyCta: 'Read the full Privacy Policy',
  close: 'Close',
};

// ── refer & earn + free trial ───────────────────────────────────────────────────────────────────────────────────────

export const referralCopy = {
  eyebrow: 'Refer & Earn',
  title: 'Share Clockyn. You both save.',
  text: 'Share your referral code with another business. You and your friend both get a discount on eligible plans.',
  bullets: [
    'Every new company starts with a 1-month free trial',
    'Find your referral code in the app and share it in a few taps',
    'You and your friend both get a discount on eligible plans',
  ],
  cta: 'Start your free trial',
  ctaTarget: 'download' as SectionId,
  visual: {
    label: 'Your referral code',
    code: 'YOUR CODE',
    you: 'You get a discount',
    friend: 'Your friend gets a discount',
    foot: 'On eligible plans',
    aria: 'Illustration: your referral code, and a discount for you and your friend on eligible plans',
  },
};

// ── FAQ ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** An FAQ entry. `link` adds one link under the answer; `supportEmail` appends the configured support address (when any). */
export interface FaqEntry extends Faq {
  link?: { kind: 'delete' | 'privacy'; label: string };
  supportEmail?: boolean;
}

export const faqCopy = {
  eyebrow: 'FAQ',
  title: 'Questions, answered',
  sub: 'The short version of what teams ask before they start.',
  faqs: [
    {
      id: 'trial',
      question: 'Is there a free trial?',
      answer: ['Yes. Every new company starts with a 1-month free trial. After that, you choose the plan that fits your team.'],
    },
    {
      id: 'devices',
      question: 'Which devices does Clockyn run on?',
      answer: ['Clockyn is built for Android phones and iPhones. Company admins can also sign in from a web browser.'],
    },
    {
      id: 'employee-app',
      question: 'Do my employees need to install the app?',
      answer: [
        'Yes. Staff and managers use the Clockyn mobile app on Android or iPhone to punch in, request leave and chat with the team. The browser is for company admins.',
      ],
    },
    {
      id: 'browser',
      question: 'Can I sign in from my browser?',
      answer: ['Yes, if you are a company admin: use Admin Login at the top of this page. Staff and managers sign in from the mobile app.'],
    },
    {
      id: 'plans',
      question: 'How do plans and upgrades work?',
      answer: [
        'There are plans for every team size, and every company starts with a free trial.',
        'The iPhone app has no purchase screen. When your trial ends, or you want to change your plan, you contact the Clockyn support team and they arrange it with you.',
      ],
    },
    {
      id: 'face-data',
      question: 'Is my face data stored?',
      answer: [
        'To verify a punch, Clockyn compares a photo taken at punch time with a face template enrolled for that person. The template is a mathematical description of a face, not a photo, and is used only for matching.',
        "It is removed when a staff member is removed and the retention period ends, and when the company's account is deleted. Companies should ask for their staff's consent before enrolling faces.",
      ],
      link: { kind: 'privacy', label: 'Read the Privacy Policy' },
    },
    {
      id: 'location',
      question: 'How does location work on iPhone?',
      answer: [
        'On iPhone, location is recorded when staff punch in or out and while the app is open. Tracking in the background is available on Android only, and only when the company turns it on.',
      ],
    },
    {
      id: 'delete',
      question: 'How do I delete my account and data?',
      answer: [
        'The company owner can request deletion in the app: open More options, then Privacy Policy, then tap Request Account Deletion. We check that the request comes from the owner and then delete the account. Deletion is permanent.',
        'Managers and staff cannot delete a company. To have your own data removed, ask your company admin to remove you.',
      ],
      link: { kind: 'delete', label: 'See the deletion steps' },
    },
    {
      id: 'support',
      question: 'How do I get help?',
      answer: [
        'Company admins can chat with our support team inside the app, in the Support tab under Live Chat. The team is available Mon to Fri, 10 AM to 6 PM IST.',
      ],
      supportEmail: true,
    },
    {
      id: 'provider',
      question: 'Who provides Clockyn?',
      answer: ['Clockyn is provided by AuroCloud Technologies.'],
    },
  ] satisfies FaqEntry[],
  supportEmailLine: (email: string) => `You can also write to us at ${email}.`,
  stillTitle: 'Still have questions?',
  stillText: 'We are happy to help you work out whether Clockyn fits your team.',
  stillTextNoEmail: 'Company admins can reach our support team through Live Chat in the app.',
  stillCta: 'Talk to us',
};

export const contactCopy = {
  title: 'Talk to us',
  text: 'Write to us and we will get back to you. Company admins can also use Live Chat inside the app.',
  supportLabel: 'Support',
  supportHint: 'Help with the app or your account',
  salesLabel: 'Sales',
  salesHint: 'Plans for your team',
  hours: 'In-app Live Chat hours: Mon to Fri, 10 AM to 6 PM IST',
};

// ── final CTA ───────────────────────────────────────────────────────────────────────────────────────────────────────

export const finalCtaCopy = {
  eyebrow: 'Get started',
  title: 'Start your 1-month free trial',
  text: 'Download the app, create your company and invite your team in minutes.',
  adminLead: 'Company admin?',
  adminLink: 'Admin login',
  adminTail: 'to sign in from the browser.',
};

// ── footer ──────────────────────────────────────────────────────────────────────────────────────────────────────────

export const footerSectionCopy = {
  productLinks: [
    { id: 'features', label: 'Features' },
    { id: 'how-it-works', label: 'How it works' },
    { id: 'who-its-for', label: "Who it's for" },
    { id: 'security', label: 'Security & privacy' },
    { id: 'refer', label: 'Refer & Earn' },
    { id: 'faq', label: 'FAQ' },
  ] as { id: SectionId | 'refer'; label: string }[],
  noEmailLine: 'Company admins can reach our support team through Live Chat in the app.',
  backToTop: 'Back to top',
  newTab: ' (opens in a new tab)',
};
