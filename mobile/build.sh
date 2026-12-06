#!/bin/sh
# Se ejecuta dentro del contenedor (ver scripts/android.js en la raíz).
set -e
cd /work/mobile
npm install --no-audit --no-fund --loglevel=error
node copy-web.js
[ -d android ] || npx cap add android
npx cap sync android

# Motor libre de Acestream (Outpace) para Android, versión y huellas fijas.
# Va como «biblioteca» (liboutpace.so) porque Android solo deja ejecutar
# programas que vienen dentro de la app.
OUTPACE=1.5.1
for abi in "arm64-v8a aarch64-linux-android aab07c887df4a6c80b118f99a198123803f80e3d981b8ff5fd4c1c99f94d7974"            "armeabi-v7a armv7-linux-androideabi 0eb7f85faf5325642f9f2112a62ff6e6949147486d3c6b833e68dc5382da8c81"            "x86_64 x86_64-linux-android 3907144131772425625a84cfa5537e7c81f00663e790b73a0d7f5b5ffcf85a4e"; do
  set -- $abi
  dir=android/app/src/main/jniLibs/$1
  if [ "$(cat $dir/VERSION 2>/dev/null)" != "$OUTPACE" ]; then
    name=outpace-$OUTPACE-$2
    curl -fsSLo /tmp/$name.tar.gz https://github.com/outpace-stream/outpace-engine/releases/download/v$OUTPACE/$name.tar.gz
    echo "$3  /tmp/$name.tar.gz" | sha256sum -c - > /dev/null
    mkdir -p $dir && tar -xzf /tmp/$name.tar.gz -C /tmp
    cp /tmp/$name/outpace $dir/liboutpace.so
    echo $OUTPACE > $dir/VERSION
    mkdir -p android/app/src/main/assets/outpace && cp /tmp/$name/LICENSE /tmp/$name/README.md android/app/src/main/assets/outpace/
  fi
done

# Iconos de la app a partir del de escritorio
for d in mdpi:48 hdpi:72 xhdpi:96 xxhdpi:144 xxxhdpi:192; do
  n=${d%%:*}; px=${d##*:}
  for f in ic_launcher ic_launcher_round; do
    convert /work/build/icon.png -resize ${px}x${px} android/app/src/main/res/mipmap-$n/$f.png
  done
  fg=$((px * 9 / 4))
  convert /work/build/icon.png -resize $((fg * 2 / 3))x$((fg * 2 / 3)) -gravity center -background none -extent ${fg}x${fg} android/app/src/main/res/mipmap-$n/ic_launcher_foreground.png
done

# Banner de Android TV (320x180)
mkdir -p android/app/src/main/res/drawable
convert -size 320x180 xc:'#0D0F14' \( /work/build/icon.png -resize 120x120 \) -gravity center -composite android/app/src/main/res/drawable/banner.png

# Clave de firma: se crea una vez y se guarda fuera del repositorio
if [ ! -f /keys/keystore.properties ]; then
  P=$(head -c 24 /dev/urandom | base64 | tr -d '/+=')
  keytool -genkeypair -noprompt -keystore /keys/release.jks -alias tvdirecto -keyalg RSA -keysize 4096 \
    -validity 36500 -storepass "$P" -keypass "$P" -dname "CN=TV en Directo" > /dev/null
  printf 'storeFile=/keys/release.jks\nalias=tvdirecto\npassword=%s\n' "$P" > /keys/keystore.properties
  echo "Clave de firma creada en la carpeta .tvdirecto-android de tu usuario: guárdala bien"
fi

cd android
./gradlew --no-daemon -q assembleRelease
mkdir -p /work/dist
cp app/build/outputs/apk/release/app-release.apk "/work/dist/TV-en-Directo-${APP_VERSION}.apk"
# Con nombre fijo para la release: la web enlaza a releases/latest/download/TV-en-Directo.apk
cp app/build/outputs/apk/release/app-release.apk /work/dist/TV-en-Directo.apk
echo "APK: dist/TV-en-Directo-${APP_VERSION}.apk"
