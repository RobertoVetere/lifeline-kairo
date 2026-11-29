/* Minimal <math.h> for the freestanding WebAssembly build: only what the core uses. */
#ifndef LIFELINE_WASM_MATH_H
#define LIFELINE_WASM_MATH_H
#define sqrtf __builtin_sqrtf
#define floorf __builtin_floorf
#define fabsf __builtin_fabsf
#define lrintf(x) ((long)__builtin_rintf(x))
float sinf(float x);
static inline float fmodf(float a, float b) { return a - b * __builtin_truncf(a / b); }
#endif
