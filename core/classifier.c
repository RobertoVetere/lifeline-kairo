/* Lifeline occupant classifier. See classifier.h. */
#include "classifier.h"

#include <math.h>

#define MIN_LAG 6   /* 80 breaths per minute */
#define MAX_LAG 40  /* 12 breaths per minute */

ll_class ll_classify(const int8_t wave[LL_WAVE_LEN]) {
    ll_class r = {LL_OCC_NONE, 0.0f, 0.0f, 0.0f, 0.0f};
    float x[LL_WAVE_LEN];
    float mean = 0.0f;
    for (int i = 0; i < LL_WAVE_LEN; i++) {
        x[i] = (float)wave[i] * LL_WAVE_STEP_MM;
        mean += x[i];
    }
    mean /= (float)LL_WAVE_LEN;
    float energy = 0.0f;
    for (int i = 0; i < LL_WAVE_LEN; i++) {
        x[i] -= mean;
        energy += x[i] * x[i];
    }
    r.rms_mm = sqrtf(energy / (float)LL_WAVE_LEN);
    if (r.rms_mm < LL_CLS_PRESENT_RMS_MM) {
        r.confidence = 1.0f - r.rms_mm / LL_CLS_PRESENT_RMS_MM;
        return r;
    }

    /* Normalised autocorrelation; keep the first strong local maximum (the fundamental period). */
    float best = 0.0f;
    int best_lag = 0;
    float prev2 = 0.0f, prev1 = 0.0f;
    for (int lag = MIN_LAG - 1; lag <= MAX_LAG + 1; lag++) {
        float num = 0.0f, ea = 0.0f, eb = 0.0f;
        for (int i = 0; i + lag < LL_WAVE_LEN; i++) {
            num += x[i] * x[i + lag];
            ea += x[i] * x[i];
            eb += x[i + lag] * x[i + lag];
        }
        float c = (ea > 0.0f && eb > 0.0f) ? num / sqrtf(ea * eb) : 0.0f;
        int peak_lag = lag - 1;
        if (peak_lag >= MIN_LAG && peak_lag <= MAX_LAG && prev1 >= prev2 && prev1 >= c && prev1 > best + 0.05f) {
            best = prev1;
            best_lag = peak_lag;
        }
        prev2 = prev1;
        prev1 = c;
    }
    r.periodicity = best > 0.0f ? best : 0.0f;

    if (best_lag == 0 || r.periodicity < LL_CLS_PERIODIC) {
        r.occupant = LL_OCC_OBJECT;
        r.confidence = 1.0f - r.periodicity;
        return r;
    }
    r.breaths_per_min = 60.0f * (float)LL_WAVE_HZ / (float)best_lag;
    /* Rate separates children and pets; chest amplitude confirms adults and rejects slow periodic sway. */
    if (r.breaths_per_min >= LL_CLS_CHILD_BPM) r.occupant = LL_OCC_CHILD;
    else if (r.breaths_per_min >= LL_CLS_PET_BPM) r.occupant = LL_OCC_PET;
    else r.occupant = r.rms_mm >= LL_CLS_ADULT_RMS_MM ? LL_OCC_ADULT : LL_OCC_OBJECT;
    if (r.occupant == LL_OCC_OBJECT) {
        r.breaths_per_min = 0.0f;
        r.confidence = 1.0f - r.periodicity * 0.5f;
        return r;
    }
    r.confidence = r.periodicity;
    return r;
}
