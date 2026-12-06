# Emulador de Android para pruebas, sobre la imagen de compilación.
# Necesita KVM (docker run --device /dev/kvm): Docker Desktop con WSL 2 lo da.
# El emulador y la imagen del sistema se descargan al volumen del SDK la
# primera vez (ver emulator.sh), no aquí.
FROM tvdirecto-android

RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      libpulse0 libnss3 libxcomposite1 libxcursor1 libxdamage1 libxi6 libxtst6 \
      libxrandr2 libxkbfile1 libxss1 libgl1 libgbm1 libdrm2 libdbus-1-3 libasound2t64 \
      libbsd0 libx11-xcb1 libxcb-cursor0 libfontconfig1 libtinfo6 \
 && rm -rf /var/lib/apt/lists/*
