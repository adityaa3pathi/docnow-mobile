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

Each build only receives over-the-air updates published to its own channel.

### Version numbers

- **`version` in `app.json`** (for example `1.2.0`) is the version people see. Raise it for every store release.
- **Build numbers** (Android `versionCode`, iOS `buildNumber`) are kept by EAS, not in git (`appVersionSource: remote` in `eas.json`). Production builds raise them automatically. Don't add them back to `app.json`. To see or fix them: `eas build:version:get` and `eas build:version:set`.

### Over-the-air updates (JavaScript only)

The runtime version follows the app version (`runtimeVersion.policy: appVersion`). An update published from a `1.2.0` checkout reaches only `1.2.0` builds, so an update can never land on a build whose native code doesn't match it.

The app checks at each launch and, at most once an hour, when it comes back to the foreground. It downloads updates in the background and applies them on the next start. It never restarts a running app.

```bash
eas update --channel preview --message "Fix the slot picker"      # testers first
eas update --channel production --message "Fix the slot picker"
```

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

### Releasing a new version

1. Raise `version` in `app.json` and merge to `master`.
2. `eas build --profile production --platform all`, then `eas submit`.
3. Once the stores have it, raise `MOBILE_MIN_VERSION_*` on the backend only if older builds must stop working.
4. Fixes to that release that are JavaScript-only: `eas update --channel production`.
