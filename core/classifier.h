/*
 * Lifeline occupant classifier: decides from the cabin radar's micro-motion waveform whether the car holds a
 * child, an adult, a pet, an object or nobody. Portable, deterministic, fixed cost (no heap, no I/O).
 *
 * Input: LL_WAVE_LEN samples of chest displacement at LL_WAVE_HZ, int8 in steps of LL_WAVE_STEP_MM.
 * Method: RMS for presence, normalised autocorrelation for periodicity (breathing vs. sway), and the lag of the
 * autocorrelation peak for the breathing rate.
 */
#ifndef LIFELINE_CLASSIFIER_H
#define LIFELINE_CLASSIFIER_H

#include <stdint.h>

#include "arbiter.h"

#ifdef __cplusplus
extern "C" {
#endif

#define LL_WAVE_LEN 64
#define LL_WAVE_HZ 8
#define LL_WAVE_STEP_MM 0.05f

/** Classifier result and the features behind it. */
typedef struct {
    ll_occupant occupant;
    float confidence;      /* 0..1 */
    float rms_mm;          /* motion energy */
    float periodicity;     /* autocorrelation at the best lag, 0..1 */
    float breaths_per_min; /* 0 when not periodic */
} ll_class;

/** Classifies one waveform window. */
ll_class ll_classify(const int8_t wave[LL_WAVE_LEN]);

/** Thresholds, public so the twin and the docs can show them. */
#define LL_CLS_PRESENT_RMS_MM 0.15f
#define LL_CLS_PERIODIC 0.8f
#define LL_CLS_CHILD_BPM 27.0f
#define LL_CLS_PET_BPM 19.0f
#define LL_CLS_ADULT_RMS_MM 2.0f

#ifdef __cplusplus
}
#endif

#endif /* LIFELINE_CLASSIFIER_H */
