// The repo has no @types/react-dom (no new dependencies allowed). The landing only needs `createPortal` (web only, Modal.tsx).
declare module 'react-dom' {
  import type { ReactNode, ReactPortal } from 'react';
  export function createPortal(children: ReactNode, container: Element | DocumentFragment, key?: string | null): ReactPortal;
}
