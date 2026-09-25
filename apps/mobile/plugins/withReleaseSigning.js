// Expo config plugin: signs Android release builds with an upload key taken
// from environment variables, so no key or password is ever committed.
//   NOODL_UPLOAD_STORE_FILE      absolute path to the keystore
//   NOODL_UPLOAD_STORE_PASSWORD  keystore password
//   NOODL_UPLOAD_KEY_ALIAS       key alias
//   NOODL_UPLOAD_KEY_PASSWORD    key password
// Without them, release builds keep the debug signature (local testing only).
const { withAppBuildGradle } = require('expo/config-plugins');

const SIGNING = `
        release {
            if (System.getenv('NOODL_UPLOAD_STORE_FILE')) {
                storeFile file(System.getenv('NOODL_UPLOAD_STORE_FILE'))
                storePassword System.getenv('NOODL_UPLOAD_STORE_PASSWORD')
                keyAlias System.getenv('NOODL_UPLOAD_KEY_ALIAS')
                keyPassword System.getenv('NOODL_UPLOAD_KEY_PASSWORD')
            }
        }`;

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (mod) => {
    let gradle = mod.modResults.contents;
    if (!gradle.includes("System.getenv('NOODL_UPLOAD_STORE_FILE')")) {
      gradle = gradle.replace(
        /signingConfigs \{\n(\s+debug \{[\s\S]*?\n\s+\})/,
        (match) => `${match}${SIGNING}`,
      );
      gradle = gradle.replace(
        /(buildTypes \{[\s\S]*?release \{[\s\S]*?)signingConfig signingConfigs\.debug/,
        "$1signingConfig System.getenv('NOODL_UPLOAD_STORE_FILE') ? signingConfigs.release : signingConfigs.debug",
      );
    }
    mod.modResults.contents = gradle;
    return mod;
  });
};
