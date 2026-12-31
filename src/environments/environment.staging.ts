export const environment = {
  production: true,
  // No staging server exists. `.invalid` never resolves; set the real host here when there is one.
  // This configuration is the default for `npm run build`.
  browserApiUrl: 'https://staging.invalid/v1',
  nativeApiUrl: 'https://staging.invalid/v1',
  backendOrigin: 'https://staging.invalid',
  /** @deprecated Use browserApiUrl, nativeApiUrl, or backendOrigin explicitly. */
  apiUrl: 'https://staging.invalid/v1',

  // Google OAuth
  google: {
    webClientId:
      '353235771010-hrhbu0k5v93qbjqpuirdh4pcatb1sdvg.apps.googleusercontent.com',
    // Its reversed form must be a URL scheme in ios/App/App/Info.plist. Empty: Google sign-in is not offered on iOS.
    iosClientId:
      '353235771010-v5gphsqqfnia6eji0773d2nt74qhng6u.apps.googleusercontent.com',
  },

  // Encryption is handled by backend
  enableEncryption: true,

  // Feature flags
  features: {
    expenses: {
      active: true,
      roles: [],
    },
    categories: {
      active: true,
      roles: [],
    },
    encryption: {
      active: true,
    },
    offlineMode: {
      active: true,
    },
  },
};
