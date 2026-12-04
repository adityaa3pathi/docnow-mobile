// Expo's Metro config plus Sentry's debug IDs, so a crash in a store build or an over-the-air
// update maps back to the real file and line once its source maps are uploaded.
// https://docs.sentry.io/platforms/react-native/manual-setup/expo/
const { getSentryExpoConfig } = require('@sentry/react-native/metro');

module.exports = getSentryExpoConfig(__dirname);
