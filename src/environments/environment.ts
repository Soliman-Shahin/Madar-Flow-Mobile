// This file can be replaced during build by using the `fileReplacements` array.
// `ng build` replaces `environment.ts` with `environment.prod.ts`.
// The list of file replacements can be found in `angular.json`.

export const environment = {
  production: false,
  // Browser REST calls stay same-origin and are routed by proxy.conf.js.
  browserApiUrl: '/api/v1',
  // Native Capacitor calls use the absolute URL. On a device or emulator, forward the port:
  // `adb reverse tcp:3000 tcp:3000`.
  nativeApiUrl: 'http://localhost:3000/v1',
  // Non-REST connections (for example Socket.IO) use the absolute origin.
  backendOrigin: 'http://localhost:3000',
  /** @deprecated Use browserApiUrl, nativeApiUrl, or backendOrigin explicitly. */
  apiUrl: '/api/v1',

  // Encryption settings
  // NOTE: Full payload encryption for login/signup requests
  // Backend supports both full payload and field-level encryption
  enableEncryption: true, // Encryption is now working correctly!

  // Google OAuth
  google: {
    webClientId:
      '353235771010-hrhbu0k5v93qbjqpuirdh4pcatb1sdvg.apps.googleusercontent.com',
    // Its reversed form must be a URL scheme in ios/App/App/Info.plist. Empty: Google sign-in is not offered on iOS.
    iosClientId:
      '353235771010-v5gphsqqfnia6eji0773d2nt74qhng6u.apps.googleusercontent.com',
  },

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
      active: true, // Enable/disable encryption feature
    },
    offlineMode: {
      active: true, // Enable/disable offline support
    },
  },
};

/*
 * For easier debugging in development mode, you can import the following file
 * to ignore zone related error stack frames such as `zone.run`, `zoneDelegate.invokeTask`.
 *
 * This import should be commented out in production mode because it will have a negative impact
 * on performance if an error is thrown.
 */
// import 'zone.js/plugins/zone-error';  // Included with Angular CLI.
