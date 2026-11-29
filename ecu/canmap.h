/*
 * Lifeline CAN matrix: every frame on the vehicle bus, shared by the ECU firmware, the gateway and the host tools.
 * Standard 11-bit identifiers, CAN FD where the payload is larger than 8 bytes. Little-endian payloads.
 */
#ifndef LIFELINE_CANMAP_H
#define LIFELINE_CANMAP_H

#include <stdint.h>

/* HIL restbus: the plant model stands in for the physical sensors (as on an automotive HIL rig). */
#define CAN_HIL_RADAR_RAW 0x700u   /* 64 B: radar micro-motion samples (int8, 0.05 mm, 8 Hz) */
#define CAN_HIL_CABIN 0x701u       /* 8 B: cabin temperature f32, outside temperature f32 */
#define CAN_HIL_POWER 0x702u       /* 16 B: state of charge f32, CO ppm f32, battery kWh f32, vehicle u8, place u8 */
#define CAN_HIL_BODY 0x703u        /* 8 B: locked, key nearby, door opened, carer ack, scenario time ms u32 */
#define CAN_HIL_FAULT 0x7F0u       /* 1 B: fault injection, target ECU (1 = cabin radar goes silent) */

/* ECU status frames. */
#define CAN_RADAR_WINDOW 0x120u    /* 64 B: validated radar window */
#define CAN_RADAR_STATUS 0x121u    /* 8 B: window sequence u32, rms in 0.01 mm u16, health u8 */
#define CAN_CLIMATE_STATUS 0x210u  /* 12 B: cabin f32, outside f32, mode u8, setpoint u8, compressor % u8, fan % u8 */
#define CAN_BODY_STATUS 0x311u     /* 12 B: horn, lights, window %, locked, door, ack, eCall, notifications u8, time u32 */
#define CAN_POWER_STATUS 0x410u    /* 16 B: soc f32, CO f32, battery kWh f32, engine u8, vehicle u8, place u8, refused u8 */

/* Commands from the central computer (QNX), sent on the bus by the gateway. */
#define CAN_CMD_CLIMATE 0x300u     /* 2 B: mode, setpoint °C */
#define CAN_CMD_BODY 0x310u        /* 4 B: horn, lights, window target %, eCall + notify bits */
#define CAN_CMD_POWER 0x320u       /* 1 B: engine start request */

/* Records on the gateway's host link (SLIP framed): one type byte, then the content. */
#define LINK_REC_CAN 'C'           /* id u16, len u8, data: a CAN frame, in either direction */
#define LINK_REC_ETH 'E'           /* Ethernet payload to or from the central computer (ll_wire_frame / report) */

#define SLIP_END 0xC0u
#define SLIP_ESC 0xDBu
#define SLIP_ESC_END 0xDCu
#define SLIP_ESC_ESC 0xDDu

#endif /* LIFELINE_CANMAP_H */
