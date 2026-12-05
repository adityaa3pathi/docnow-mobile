# DocNow mobile

The DocNow app for Android and iOS: lab tests, doctor consultations, the shop and health records. Built with Expo (SDK 58) and expo-router. The backend and website live in [docnowtesting](https://github.com/adityaa3pathi/docnowtesting).

## Run it locally

```bash
npm install
cp .env.example .env    # set EXPO_PUBLIC_API_URL to your backend
npx expo start
```

The app uses native modules (LiveKit, Razorpay, maps), so it needs a development build, not Expo Go: `eas build --profile development`.

Checks (CI runs the same on every pull request):

```bash
npx tsc --noEmit
npx expo lint
npm test
```

## Releases, versions and updates

### Build profiles and update channels

| EAS profile   | Who installs it         | Update channel | Server                 |
| ------------- | ----------------------- | -------------- | ---------------------- |
| `development` | developers              | `development`  | whatever `.env` names  |
| `preview`     | testers, from a link    | `preview`      | staging                |
| `production`  | the stores              | `production`   | production             |
| `production-apk` | people outside the Play Store (an APK) | `production` | production    |

Each build only receives over-the-air updates published to its own channel.

### EAS project

The app is the EAS project [@adityantriks-team/docnow-mobile](https://expo.dev/accounts/adityantriks-team/projects/docnow-mobile) (`extra.eas.projectId` and `owner` in `app.json`). It gives builds their push token and update URL.

If `eas` fails with "Node.js is not compiled with TypeScript support" (Ubuntu's packaged Node), run it as `NODE_OPTIONS=--no-experimental-strip-types npx eas-cli@latest <command>`.

### Environment variables

Builds read their settings from EAS environment variables, one set per environment (`development`, `preview`, `production`); `eas.json` picks the environment for each profile. Set them with `eas env:create` or on expo.dev.

| Variable                       | `preview`               | `production`             | Visibility |
| ------------------------------ | ----------------------- | ------------------------ | ---------- |
| `EXPO_PUBLIC_API_URL`          | the staging server (https) | `https://api.docnow.in` | plain      |
| `GOOGLE_MAPS_ANDROID_API_KEY`  | Maps key                | Maps key                 | secret     |

The staging server should use Razorpay **test** keys and a LiveKit **test** project, so testers never touch real payments or patients.

**Nothing secret goes in an `EXPO_PUBLIC_` variable.** Anyone can read them out of the installed app. The Razorpay secret, the LiveKit API secret and the Healthians keys stay on the server.

**HTTPS only.** Preview and production builds refuse plain-HTTP connections (iOS App Transport Security, Android cleartext traffic off), so their `EXPO_PUBLIC_API_URL` must start with `https://`. Local and development builds can still reach `http://` backends.

### Testers' builds

```bash
eas build --profile preview --platform android   # an APK; share the install link from expo.dev
eas build --profile preview --platform ios       # register testers' iPhones first: eas device:create
```

`production-apk` is the production build as an APK, to hand to someone before the Play listing exists. It uses the store version code counter (each build raises it) and is signed with the upload key, so once Play App Signing is on, a phone with this APK has to uninstall it before installing from Play.

### Push notifications

Call alerts, prescriptions, reminders and offers all arrive by push. The app gets an Expo push token, and Expo delivers through Firebase (Android) and APNs (iOS). One-time setup:

1. **EAS project.** `eas init` links the repo to an expo.dev project and writes `extra.eas.projectId` to `app.json`. Without it the app has no push token and no update URL.
2. **Firebase (Android).** Create a Firebase project with an Android app for `in.docnow.app` and download `google-services.json`. Don't commit it. Upload it as an EAS file variable for both release environments:
   `eas env:create --name GOOGLE_SERVICES_JSON --type file --value ./google-services.json --visibility secret --environment preview --environment production`
   An EAS preview or production Android build without it **stops with an error** (`app.config.ts`, `assertPushConfig`), because push would fail on every phone.
3. **FCM V1 key.** In Firebase: Project settings → Service accounts → Generate new private key. Then `eas credentials` → Android → production → Google Service Account → FCM V1, and upload that key.
4. **APNs (iOS).** `eas credentials` → iOS → Push Notifications: let EAS create the APNs key with your Apple organization account.
5. **Check.** On a preview build on each platform, send one push of every type (see `src/lib/deep-links.ts`) with the app open, in the background and swiped away. The doctor's "call is ringing" push must open the room on a locked phone.

### Android permissions

`app.config.ts` removes permissions that libraries add but the app never uses (`SYSTEM_ALERT_WINDOW`, `READ_EXTERNAL_STORAGE`), and keeps `WRITE_EXTERNAL_STORAGE` only up to Android 9, where taking a photo needs it. The photo library opens through the system picker, which needs no permission, so don't add a media-library permission request back.

### Version numbers

- **`version` in `app.json`** (for example `1.2.0`) is the version people see. Raise it for every store release.
- **Build numbers** (Android `versionCode`, iOS `buildNumber`) are kept by EAS, not in git (`appVersionSource: remote` in `eas.json`). Production builds raise them automatically. Don't add them back to `app.json`. To see or fix them: `eas build:version:get` and `eas build:version:set`.

### Over-the-air updates (JavaScript only)

The runtime version follows the app version (`runtimeVersion.policy: appVersion`). An update published from a `1.2.0` checkout reaches only `1.2.0` builds, so an update can never land on a build whose native code doesn't match it.

The app checks at each launch and, at most once an hour, when it comes back to the foreground. It downloads updates in the background and applies them on the next start. It never restarts a running app.

```bash
npm run update -- preview "Fix the slot picker"       # testers first
npm run update -- production "Fix the slot picker"
```

`npm run update` runs `eas update --channel <c> --environment <c>` (so the bundle gets that environment's `EXPO_PUBLIC_*` values, the Sentry DSN included) and then uploads the update's source maps to Sentry. Export `SENTRY_AUTH_TOKEN`, `SENTRY_ORG` and `SENTRY_PROJECT` first; without the token the update still publishes, but its crashes show bundle line numbers.

Use an update only for JavaScript and asset changes. Anything that changes native code (a new native library, a config plugin, permissions, `app.json` native settings) needs a new `version` and a new store build.

Updates need the EAS project id in `app.json` (`extra.eas.projectId`, written by `eas init`). Without it, builds run the JavaScript they shipped with.

### Forced update

The backend's public `GET /api/app-config` names the oldest supported version per platform. A build below it shows a full-screen "Please update DocNow" screen with a button to the store. If the server can't be reached, the app opens as normal. The app checks at launch and each time it returns to the foreground.

Set these on the backend (docnowtesting `server/.env`) and restart it:

| Variable                     | Example                                                        |
| ---------------------------- | -------------------------------------------------------------- |
| `MOBILE_MIN_VERSION_ANDROID` | `1.2.0` (empty = every version allowed)                        |
| `MOBILE_MIN_VERSION_IOS`     | `1.2.0`                                                        |
| `MOBILE_STORE_URL_ANDROID`   | `https://play.google.com/store/apps/details?id=in.docnow.app`  |
| `MOBILE_STORE_URL_IOS`       | the App Store link, once the listing exists                    |

Raise a minimum only after the new version is live in that store, or people are sent to a store that still has the old one.

Every request also carries `x-app-version` and `x-platform`, so server logs show which build made it.

### Crash reporting (Sentry)

Crashes and the errors the app handles quietly (push registration, payment verification, LiveKit connect, server errors behind a screen's error state) go to Sentry through `src/lib/report.ts`, the one place that decides what may leave the phone:

- The user is known by id only. No name, phone number, email or health data; the signed-in person's own name, phone and email are also redacted from error messages.
- No request or response bodies, headers, query strings or tokens. An API error is sent as method, path (ids replaced by `:id`) and status.
- No screenshots, view hierarchy, session replay or performance tracing; console output is not kept as breadcrumbs.

| Variable                 | Where                                        | What                                                              |
| ------------------------ | -------------------------------------------- | ----------------------------------------------------------------- |
| `EXPO_PUBLIC_SENTRY_DSN` | EAS environment variable, per environment     | The project's DSN. Empty: the app runs normally and sends nothing. |
| `SENTRY_AUTH_TOKEN`      | EAS **secret** (never in git)                 | Lets builds and `npm run update` upload source maps.               |
| `SENTRY_ORG`, `SENTRY_PROJECT` | EAS environment variables               | Where source maps go.                                              |

Development builds and tests never send anything. Every event is tagged with `app_version`, `platform`, `build_profile`, `update_id` and `area` (`call`, `payment`, `checkout`, `push`, `query`, `app`).

A crash shows "Something went wrong" with Retry instead of closing the app: at the root, in consult (booking and payment), shop and tests (checkout), on the family call link, and inside the call itself, where it leaves the video room without ending the consultation.

### Releasing a new version

1. Raise `version` in `app.json` and merge to `master`.
2. `eas build --profile production --platform all`, then `eas submit`.
3. Once the stores have it, raise `MOBILE_MIN_VERSION_*` on the backend only if older builds must stop working.
4. Fixes to that release that are JavaScript-only: `npm run update -- production "<message>"`.
