// android.json: qué versión es de verdad el APK de la release (cada release
// nace con el APK de la anterior). La app de Android lo lee para actualizarse.
const { createHash } = require("node:crypto");

function apkManifest(version, bytes) {
  const [x, y, z] = version.split(".").map(Number);
  return {
    version,
    code: x * 10000 + y * 100 + z, // versionCode, como en mobile/android/app/build.gradle
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
}
module.exports = { apkManifest };
