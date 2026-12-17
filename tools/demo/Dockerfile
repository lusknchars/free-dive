# A private Linux desktop for recording the FreeDive Writer demo.
# Built and used by tools/demo/record-writer.sh.
FROM ubuntu:24.04
ENV DEBIAN_FRONTEND=noninteractive LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates curl xz-utils locales python3 \
    xvfb xcompmgr xdotool wmctrl x11-utils x11-xserver-utils openbox dbus-x11 at-spi2-core \
    ffmpeg pulseaudio pulseaudio-utils \
    tesseract-ocr tesseract-ocr-eng \
    libreoffice-writer libreoffice-gtk3 fonts-dejavu fonts-liberation fonts-noto-core fonts-inter \
    libnss3 libatk1.0-0t64 libatk-bridge2.0-0t64 libcups2t64 libdrm2 libgtk-3-0t64 libgbm1 libasound2t64 \
    libxss1 libxtst6 libx11-xcb1 libxkbcommon0 libxshmfence1 libxrandr2 libxcomposite1 libxdamage1 libxfixes3 \
  && sed -i 's/# en_US.UTF-8/en_US.UTF-8/' /etc/locale.gen && locale-gen \
  && rm -rf /var/lib/apt/lists/*
ARG NODE=v24.15.0
ARG TARGETARCH
RUN arch=$([ "$TARGETARCH" = amd64 ] && echo x64 || echo arm64) \
  && curl -fsSLO https://nodejs.org/dist/$NODE/node-$NODE-linux-$arch.tar.xz \
  && curl -fsSL https://nodejs.org/dist/$NODE/SHASUMS256.txt | grep " node-$NODE-linux-$arch.tar.xz\$" | sha256sum -c - \
  && tar -xJf node-$NODE-linux-$arch.tar.xz -C /usr/local --strip-components=1 \
  && rm node-$NODE-linux-$arch.tar.xz
RUN useradd -m -s /bin/bash demo
USER demo
WORKDIR /home/demo
# Mounting the speech cache must not leave ~/.cache owned by root.
RUN mkdir -p /home/demo/.cache/free-dive
