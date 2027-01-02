/// <reference types="vite/client" />

declare const __BUILD__: string;

interface ImportMetaEnv {
  readonly VITE_FIREBASE_API_KEY?: string;
  readonly VITE_FIREBASE_PROJECT_ID?: string;
  readonly VITE_FIREBASE_APP_ID?: string;
  /** Set only for the end-to-end tests (.env.e2e). */
  readonly VITE_FIREBASE_EMULATORS?: string;
}
