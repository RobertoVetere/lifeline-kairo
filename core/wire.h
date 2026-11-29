/*
 * Lifeline wire format between the vehicle side (plant or zonal gateway) and the QNX central computer.
 * Little-endian, fixed size, versioned by a magic number. Shared by every program that speaks it.
 */
#ifndef LIFELINE_WIRE_H
#define LIFELINE_WIRE_H

#include <stdint.h>

#define LL_WIRE_FRAME_MAGIC 0x31464C4Cu  /* "LLF1": sensor frame, vehicle -> QNX */
#define LL_WIRE_REPORT_MAGIC 0x31524C4Cu /* "LLR1": decision report, QNX -> vehicle */

#define LL_PORT_FRAME 5100   /* arbiterd listens here */
#define LL_PORT_REPORT 5101  /* vehicle side listens here */
#define LL_PORT_CHAOS 5102   /* infotainmentd listens here for fault injection */

#define LL_F_LOCKED 0x01u
#define LL_F_KEY_NEARBY 0x02u
#define LL_F_DOOR_OPENED 0x04u
#define LL_F_CARER_ACK 0x08u
#define LL_F_RADAR_LOST 0x10u   /* the gateway lost the cabin radar ECU */

#pragma pack(push, 1)
/** Sensor frame: everything the arbiter may know about the car for one tick. */
typedef struct {
    uint32_t magic;
    uint32_t seq;
    uint32_t t_ms;
    float cabin_temp_c;
    float outside_temp_c;
    float co_ppm;
    float soc_pct;
    float battery_kwh;
    float radar_motion_mm;
    float breaths_per_min;
    uint8_t occupant;
    uint8_t occupant_conf_pct;
    uint8_t flags;
    uint8_t vehicle;
    uint8_t place;
    uint8_t pad[3];
    int8_t radar_wave[64];    /* 8 s of chest micro-motion at 8 Hz, 0.05 mm steps (LL_WAVE_*) */
} ll_wire_frame;

/** Decision report: the arbiter's outputs plus the timing evidence of the tick that produced them. */
typedef struct {
    uint32_t magic;
    uint32_t tick;
    uint32_t frame_seq;       /* last frame used */
    uint32_t t_ms;            /* scenario time of that frame */
    uint8_t stage;
    uint8_t hvac;
    uint8_t windows_pct;
    uint8_t bits;             /* 1 notify, 2 horn, 4 lights, 8 engine, 16 ecall, 32 stale sensors */
    float hvac_setpoint_c;
    float minutes_to_harm;
    float minutes_of_energy;
    uint16_t reason;
    uint16_t interlocks;
    uint32_t wake_late_us;    /* period jitter: |actual interval - nominal period| */
    uint32_t exec_us;         /* time spent deciding */
    uint32_t worst_late_us;   /* worst period jitter in this session */
    uint32_t deadline_misses; /* ticks that missed their slot or overran their period */
    uint32_t period_us;
    uint8_t occupant;         /* classifier verdict (ll_occupant) */
    uint8_t occupant_conf_pct;
    uint8_t periodicity_pct;
    uint8_t classifier_ok;    /* 0 when classifierd did not answer this tick */
    float breaths_per_min;
    float motion_rms_mm;
    uint32_t classifier_us;   /* round trip of the MsgSend to classifierd */
} ll_wire_report;
#pragma pack(pop)

#define LL_RB_NOTIFY 0x01u
#define LL_RB_HORN 0x02u
#define LL_RB_LIGHTS 0x04u
#define LL_RB_ENGINE 0x08u
#define LL_RB_ECALL 0x10u
#define LL_RB_STALE 0x20u

#endif /* LIFELINE_WIRE_H */
