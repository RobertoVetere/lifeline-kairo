/* Minimal bare-metal support for the Lifeline ECUs (STM32L552). */
#ifndef LIFELINE_HAL_H
#define LIFELINE_HAL_H

#include <stdbool.h>
#include <stdint.h>

typedef struct {
    uint16_t id;
    uint8_t len;
    uint8_t data[64];
} can_frame;

/** Starts the 1 ms time base. */
void hal_init(void);
/** Milliseconds since hal_init. */
uint32_t hal_ms(void);
/** Sleeps until the next interrupt (at most 1 ms). */
void hal_sleep(void);

/** Configures FDCAN1 for CAN FD with bit-rate switching, accepting every frame. */
void can_init(void);
/** Queues a frame; false when the Tx FIFO is full. */
bool can_send(uint16_t id, const void *data, uint8_t len);
/** Pops a received frame; false when none is pending. */
bool can_recv(can_frame *f);

/** Enables USART1 (gateway host link). */
void uart_init(void);
void uart_put(uint8_t b);
/** Next received byte, or -1. */
int uart_get(void);

#endif
