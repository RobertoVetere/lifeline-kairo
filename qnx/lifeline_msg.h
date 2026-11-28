/* Messages between Lifeline processes on QNX (native message passing). */
#ifndef LIFELINE_MSG_H
#define LIFELINE_MSG_H

#include <stdint.h>
#include <sys/iomsg.h>

#include "../core/classifier.h"

#define LL_CLASSIFIER_NAME "lifeline-classifier"
#define LL_MSG_CLASSIFY (_IO_MAX + 1)

typedef struct {
    struct {
        uint16_t type;
        uint16_t subtype;
    } hdr;
    int8_t wave[LL_WAVE_LEN];
} ll_msg_classify;

typedef struct {
    ll_class result;
} ll_msg_class_reply;

#endif
