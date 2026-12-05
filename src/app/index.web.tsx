// Web only: Expo Router resolves `index.web.tsx` before `index.tsx` on the web platform, so `/` is the marketing landing page.
// Android and iOS keep using `index.tsx` (the role-chooser WelcomeScreen).
//
// Metro's `require.context` for the router bundles every file under src/app on EVERY platform (a `.web.tsx` file is only
// skipped when routes are resolved, not when modules are collected). To keep the landing code out of the Android / iOS
// bundles, the import below sits behind `process.env.EXPO_OS`: Expo inlines it per platform and Metro drops the dead
// `require`, so src/features/landing never enters the native dependency graph. Verified with `expo export --platform ios`.
import type { ComponentType } from 'react';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const Landing: ComponentType = process.env.EXPO_OS === 'web' ? require('@/features/landing/LandingPage').default : () => null;

export default Landing;
