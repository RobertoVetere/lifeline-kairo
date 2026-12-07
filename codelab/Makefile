# Codelab: a periodic real-time task on QNX OS 8.0. Requires: source <sdp>/qnxsdp-env.sh
# ARCH=x86_64 (QEMU, default) or ARCH=aarch64le (Raspberry Pi).
ARCH ?= x86_64
ifeq ($(ARCH),aarch64le)
  VARIANT = gcc_ntoaarch64le
else
  VARIANT = gcc_ntox86_64
endif
CC = qcc -V$(VARIANT)
CFLAGS = -std=gnu11 -O2 -Wall -Wextra
OUT = build/$(ARCH)

.PHONY: all clean
all: $(OUT)/tick $(OUT)/hog

$(OUT):
	mkdir -p $@

$(OUT)/tick: tick.c | $(OUT)
	$(CC) $(CFLAGS) -o $@ tick.c

$(OUT)/hog: hog.c | $(OUT)
	$(CC) $(CFLAGS) -o $@ hog.c

clean:
	rm -rf build
