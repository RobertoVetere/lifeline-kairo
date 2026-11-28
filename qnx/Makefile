# QNX OS 8.0 build. Requires the QNX SDP 8.0 environment: source <sdp>/qnxsdp-env.sh
# Targets: x86_64 (QEMU) by default; ARCH=aarch64le for a Raspberry Pi.
ARCH ?= x86_64
ifeq ($(ARCH),aarch64le)
  VARIANT = gcc_ntoaarch64le
else
  VARIANT = gcc_ntox86_64
endif
CC = qcc -V$(VARIANT)
CFLAGS = -std=gnu11 -O2 -Wall -Wextra -Werror -I../core
OUT = build/$(ARCH)

.PHONY: all clean

all: $(OUT)/lifeline-classifierd $(OUT)/lifeline-arbiterd $(OUT)/lifeline-infotainmentd $(OUT)/lifelined

$(OUT):
	mkdir -p $@

$(OUT)/lifeline-classifierd: classifierd.c lifeline_msg.h ../core/classifier.c ../core/classifier.h | $(OUT)
	$(CC) $(CFLAGS) -o $@ classifierd.c ../core/classifier.c -lm

$(OUT)/lifeline-arbiterd: arbiterd.c lifeline_msg.h ../core/arbiter.c ../core/arbiter.h ../core/wire.h | $(OUT)
	$(CC) $(CFLAGS) -o $@ arbiterd.c ../core/arbiter.c -lsocket -lm

$(OUT)/lifeline-infotainmentd: infotainmentd.c ../core/wire.h | $(OUT)
	$(CC) $(CFLAGS) -o $@ infotainmentd.c -lsocket

$(OUT)/lifelined: lifelined.c | $(OUT)
	$(CC) $(CFLAGS) -o $@ lifelined.c

clean:
	rm -rf build
