# Lifeline ECU firmware (STM32L552, Cortex-M33, bare metal). One ELF per role.
CC = arm-none-eabi-gcc
CFLAGS = -mcpu=cortex-m33 -mthumb -mfloat-abi=soft -std=c11 -O2 -g -Wall -Wextra -Werror \
         -ffunction-sections -fdata-sections -ffreestanding
LDFLAGS = -T link.ld -nostartfiles -Wl,--gc-sections --specs=nano.specs
ROLES = radar climate body power gateway
OUT = build

.PHONY: all clean
all: $(ROLES:%=$(OUT)/ecu-%.elf)

$(OUT):
	mkdir -p $@

$(OUT)/ecu-%.elf: main.c hal.c hal.h canmap.h ../core/wire.h link.ld | $(OUT)
	$(CC) $(CFLAGS) -DROLE_$(shell echo $* | tr a-z A-Z) $(LDFLAGS) -o $@ main.c hal.c
	arm-none-eabi-size $@

clean:
	rm -rf $(OUT)
