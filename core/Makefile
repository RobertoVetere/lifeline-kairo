# Host build of the portable core (tests and session recorder).
CC ?= cc
CFLAGS ?= -std=c11 -O2 -Wall -Wextra -Werror -Wpedantic -Wshadow -Wconversion -Wno-sign-conversion
LDLIBS = -lm

.PHONY: test clean plant

test: build/test_arbiter
	./build/test_arbiter

build/test_arbiter: test_arbiter.c arbiter.c sim.c arbiter.h sim.h | build
	$(CC) $(CFLAGS) -o $@ test_arbiter.c arbiter.c sim.c $(LDLIBS)

build:
	mkdir -p build

clean:
	rm -rf build

build/plant_host: plant_host.c arbiter.c sim.c arbiter.h sim.h wire.h | build
	$(CC) -std=c11 -O2 -Wall -Wextra -Werror -o $@ plant_host.c arbiter.c sim.c $(LDLIBS)

plant: build/plant_host
