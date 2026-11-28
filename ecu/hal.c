/*
 * Minimal bare-metal support for the STM32L552 ECUs: start-up, SysTick time base, FDCAN1 and USART1.
 * No vendor HAL: registers are programmed directly (RM0438, FDCAN chapter; the L5 message RAM layout is fixed).
 */
#include "hal.h"

#include <string.h>

#define REG(a) (*(volatile uint32_t *)(a))

/* ---- start-up ---------------------------------------------------------------------------------------------- */
extern uint32_t _sidata, _sdata, _edata, _sbss, _ebss, _estack;
int main(void);

__attribute__((naked, noreturn)) void reset_handler(void) {
    __asm volatile("ldr r0, =_estack\n mov sp, r0\n b reset_c");
}

__attribute__((noreturn, used)) void reset_c(void) {
    uint32_t *src = &_sidata;
    for (uint32_t *dst = &_sdata; dst < &_edata;) *dst++ = *src++;
    for (uint32_t *dst = &_sbss; dst < &_ebss;) *dst++ = 0;
    main();
    for (;;) {}
}

static void default_handler(void) {
    for (;;) {}
}

static volatile uint32_t ms_now;

/* 1 ms tick; the main loops sleep with WFI between ticks, like a real low-power ECU. */
static void systick_handler(void) { ms_now++; }

__attribute__((section(".isr_vector"), used)) const void *const vectors[16] = {
    &_estack, (const void *)reset_handler, (const void *)default_handler, (const void *)default_handler,
    (const void *)default_handler, (const void *)default_handler, (const void *)default_handler, 0, 0, 0, 0,
    (const void *)default_handler, (const void *)default_handler, 0, (const void *)default_handler,
    (const void *)systick_handler,
};

/* ---- SysTick: 1 ms time base (Renode clocks SysTick at 1 MHz on this platform) ----------------------------- */
#define SYST_CSR 0xE000E010u
#define SYST_RVR 0xE000E014u
#define SYST_CVR 0xE000E018u
void hal_init(void) {
    REG(SYST_RVR) = 1000u - 1u;
    REG(SYST_CVR) = 0;
    ms_now = 0;
    REG(SYST_CSR) = 3u; /* enable + interrupt, external reference clock (1 MHz) */
    __asm volatile("cpsie i");
}

uint32_t hal_ms(void) { return ms_now; }

void hal_sleep(void) { __asm volatile("wfi"); }

/* ---- FDCAN1 ------------------------------------------------------------------------------------------------ */
#define FDCAN 0x4000A400u
#define CCCR (FDCAN + 0x018u)
#define RXGFC (FDCAN + 0x080u)
#define RXF0S (FDCAN + 0x090u)
#define RXF0A (FDCAN + 0x094u)
#define TXFQS (FDCAN + 0x0C4u)
#define TXBAR (FDCAN + 0x0CCu)
#define MRAM 0x4000AC00u
#define RF0SA (MRAM + 0x0B0u)
#define TBSA (MRAM + 0x278u)
#define ELEM 72u

static const uint8_t DLC_LEN[16] = {0, 1, 2, 3, 4, 5, 6, 7, 8, 12, 16, 20, 24, 32, 48, 64};

static uint32_t len_to_dlc(uint8_t len) {
    for (uint32_t d = 0; d < 16; d++)
        if (DLC_LEN[d] >= len) return d;
    return 15;
}

void can_init(void) {
    REG(CCCR) |= 1u;                     /* INIT */
    while (!(REG(CCCR) & 1u)) {}
    REG(CCCR) |= 2u;                     /* CCE: configuration change enable */
    REG(CCCR) |= (1u << 8) | (1u << 9);  /* FDOE, BRSE: CAN FD with bit-rate switching */
    REG(RXGFC) = 0;                      /* no filters: accept every frame into Rx FIFO 0 */
    REG(CCCR) &= ~3u;                    /* leave initialisation */
}

bool can_send(uint16_t id, const void *data, uint8_t len) {
    uint32_t fqs = REG(TXFQS);
    if (fqs & (1u << 21)) return false;  /* Tx FIFO full */
    uint32_t idx = (fqs >> 16) & 3u;
    volatile uint32_t *e = (volatile uint32_t *)(TBSA + idx * ELEM);
    uint32_t dlc = len_to_dlc(len);
    e[0] = ((uint32_t)id & 0x7FFu) << 18;
    e[1] = (dlc << 16) | (len > 8 ? (1u << 21) | (1u << 20) : 0);
    uint32_t words[16] = {0};
    memcpy(words, data, len);
    for (uint32_t i = 0; i < (DLC_LEN[dlc] + 3u) / 4u; i++) e[2 + i] = words[i];
    REG(TXBAR) = 1u << idx;
    return true;
}

bool can_recv(can_frame *f) {
    uint32_t s = REG(RXF0S);
    if ((s & 0xFu) == 0) return false;
    uint32_t idx = (s >> 8) & 3u;
    volatile uint32_t *e = (volatile uint32_t *)(RF0SA + idx * ELEM);
    uint32_t r0 = e[0], r1 = e[1];
    f->id = (uint16_t)((r0 >> 18) & 0x7FFu);
    f->len = DLC_LEN[(r1 >> 16) & 0xFu];
    uint32_t words[16];
    for (uint32_t i = 0; i < (f->len + 3u) / 4u; i++) words[i] = e[2 + i];
    memcpy(f->data, words, f->len);
    REG(RXF0A) = idx;
    return true;
}

/* ---- USART1 ------------------------------------------------------------------------------------------------ */
#define USART 0x40013800u
#define CR1 (USART + 0x00u)
#define ISR (USART + 0x1Cu)
#define RDR (USART + 0x24u)
#define TDR (USART + 0x28u)

void uart_init(void) { REG(CR1) = (1u << 0) | (1u << 2) | (1u << 3); }

void uart_put(uint8_t b) {
    while (!(REG(ISR) & (1u << 7))) {}
    REG(TDR) = b;
}

int uart_get(void) {
    if (!(REG(ISR) & (1u << 5))) return -1;
    return (int)(REG(RDR) & 0xFFu);
}
