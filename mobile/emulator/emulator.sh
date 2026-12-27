#!/bin/sh
# Se ejecuta dentro del contenedor del emulador (ver scripts/emulator.js).
# Arranca un Android 15 (x86_64) sin ventana y espera a que termine de iniciar.
set -e
IMG="system-images;android-35;google_apis;x86_64"
export ANDROID_AVD_HOME=/cache/avd
mkdir -p $ANDROID_AVD_HOME
if [ ! -x $ANDROID_HOME/emulator/emulator ] || [ ! -d "$ANDROID_HOME/system-images/android-35/google_apis/x86_64" ]; then
  echo "Descargando emulador e imagen de Android (solo la primera vez)…"
  sdkmanager --install emulator "$IMG" > /dev/null
fi
if [ ! -d $ANDROID_AVD_HOME/tv.avd ]; then
  echo no | avdmanager create avd -n tv -k "$IMG" -d pixel_7 > /dev/null
  printf 'hw.keyboard=yes\nhw.ramSize=3072\ndisk.dataPartition.size=6G\n' >> $ANDROID_AVD_HOME/tv.avd/config.ini
fi
# Candados que deja un emulador cerrado de golpe (si no, se niega a arrancar)
rm -rf $ANDROID_AVD_HOME/tv.avd/*.lock
# Vídeo decodificado dentro de Android (el decodificador del anfitrión, por GPU,
# cierra el emulador en Docker). -gpu guest: con swiftshader_indirect se cerraba
# a menudo con vídeo o webs pesadas. Registro en /cache/emulator.log.
( $ANDROID_HOME/emulator/emulator -avd tv -no-window -no-audio -no-boot-anim \
  -gpu guest -no-snapshot -accel on -feature -HardwareDecoder > /cache/emulator.log 2>&1
  echo "emulador cerrado (código $?)" >> /cache/emulator.log ) &
adb wait-for-device
until [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ]; do sleep 2; done
adb shell settings put global window_animation_scale 0
adb shell settings put global transition_animation_scale 0
adb shell settings put global animator_duration_scale 0
echo "Emulador listo"
# Mantiene vivo el contenedor mientras el emulador siga en marcha
wait
