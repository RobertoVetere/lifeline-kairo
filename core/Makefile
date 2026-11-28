# Host build of the portable core (tests and session recorder).
CC ?= cc
CFLAGS ?= -std=c11 -O2 -Wall -Wextra -Werror -Wpedantic -Wshadow -Wconversion -Wno-sign-conversion
LDLIBS = -lm

.PHONY: test clean plant hil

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
