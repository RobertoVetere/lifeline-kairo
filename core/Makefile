# Host build of the portable core (tests and session recorder).
CC ?= cc
CFLAGS ?= -std=c11 -O2 -Wall -Wextra -Werror -Wpedantic -Wshadow -Wconversion -Wno-sign-conversion
LDLIBS = -lm

.PHONY: test clean plant hil wasm

test: build/test_arbiter
	./build/test_arbiter

build/test_arbiter: test_arbiter.c arbiter.c sim.c classifier.c arbiter.h sim.h classifier.h | build
	$(CC) $(CFLAGS) -o $@ test_arbiter.c arbiter.c sim.c classifier.c $(LDLIBS)

build:
	mkdir -p build

clean:
	rm -rf build

build/plant_host: plant_host.c arbiter.c sim.c classifier.c arbiter.h sim.h wire.h classifier.h | build
	$(CC) -std=c11 -O2 -Wall -Wextra -Werror -o $@ plant_host.c arbiter.c sim.c classifier.c $(LDLIBS)

plant: build/plant_host

build/hil_host: hil_host.c arbiter.c sim.c classifier.c arbiter.h sim.h wire.h classifier.h ../ecu/canmap.h | build
	$(CC) -std=c11 -O2 -Wall -Wextra -Werror -o $@ hil_host.c arbiter.c sim.c classifier.c $(LDLIBS)

hil: build/hil_host

# The decision core for the twin's sandbox panel (freestanding wasm32, no libc). The output is committed so the
# twin builds anywhere without clang.
WASM_OUT = ../twin/public/sandbox/lifeline.wasm
wasm: $(WASM_OUT)

$(WASM_OUT): arbiter.c sim.c classifier.c wasm.c arbiter.h sim.h classifier.h wasm/math.h
	mkdir -p $(dir $@)
	clang --target=wasm32 -std=c11 -O2 -Wall -Wextra -Werror -ffreestanding -nostdlib -Iwasm \
	  -fno-builtin-memset -fno-builtin-memcpy -Wl,--no-entry -Wl,--export-dynamic -Wl,--strip-all \
	  -o $@ arbiter.c sim.c classifier.c wasm.c
