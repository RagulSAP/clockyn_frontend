const COMPANY = 'AuroCloud Technologies';

/** Brand constants. The product is called Clockyn; do not introduce any other product name. */
export const brand = {
  name: 'Clockyn',
  /** The company that provides the app (shown as "Powered by ..." on the sign-in screens and in Settings; also named in the privacy policy). */
  company: COMPANY,
  poweredBy: `Powered by ${COMPANY}`,
  tagline: 'Staff Attendance Management',
  /** Storage namespace prefix for every persisted key (see src/lib/storage). */
  storagePrefix: '@clockyn',
} as const;
