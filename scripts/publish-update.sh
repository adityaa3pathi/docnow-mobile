#!/usr/bin/env bash
# Publishes an over-the-air update and uploads its source maps to Sentry, so crashes in the update
# show real file names. Usage: npm run update -- preview "Fix the slot picker"
set -euo pipefail

channel="${1:?usage: npm run update -- <preview|production> \"<message>\"}"
message="${2:?usage: npm run update -- <preview|production> \"<message>\"}"

# --environment loads that EAS environment's EXPO_PUBLIC_* values (API URL, Sentry DSN) into the bundle.
eas update --channel "$channel" --environment "$channel" --message "$message"

if [ -n "${SENTRY_AUTH_TOKEN:-}" ]; then
  npx sentry-expo-upload-sourcemaps dist
else
  echo "warning: SENTRY_AUTH_TOKEN is not set, so this update's source maps were not uploaded." >&2
  echo "         Crashes in it will show bundle line numbers. Set it and run: npx sentry-expo-upload-sourcemaps dist" >&2
fi
