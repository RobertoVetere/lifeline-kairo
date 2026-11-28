# Meta's rules (VRC) — mandatory

**Virtual Reality Checks (VRC)** are the requirements Meta reviews before accepting an app in the Meta Horizon Store.
WebXR PWAs go through the same VRCs as any other app. Single source of truth: the official page
(https://developers.meta.com/horizon/distribute/publish-quest-req/), last updated by Meta on 3 Aug 2026 and reviewed here
on **13 Nov 2026**. Before every launch that page is checked again (the descriptions below are our own summary).

- **Required** = Meta requires it for the immersive store. presepe meets ALL of them, and recommended ones too whenever
  the framework can provide them out of the box.
- **How:** `built-in` = the framework does it · `pending` = a framework package not built yet will do it ·
  `game` = depends on each game (it is on its launch list) · `publishing` = solved when uploading to the store.

## Performance
| VRC | What it requires | Required | How presepe covers it |
| --- | --- | --- | --- |
| Quest.Performance.1 | Keep the allowed refresh rates (72 Hz minimum for interactive games) | yes | built-in: `fw perf` gate (every batch measured on the headset, ≥ 72 FPS per scene); pending (`scene`: live budgets) |
| Quest.Performance.3 | Head-tracked graphics within 4 s of launch, or a loading indicator in VR | yes | pending (`scene`: start with a minimal scene and load the heavy part afterwards); `first_frame` milestone ≤ 4 s in telemetry |
| Quest.Performance.4 | Render scale of at least 85 % for most of the experience | recommended | pending (`xr`: adaptive foveation and resolution never below 85 %) |

## Functional
| VRC | What it requires | Required | How presepe covers it |
| --- | --- | --- | --- |
| Quest.Functional.1 | Install and run without crashes, freezes or long unresponsiveness | yes | built-in (fuzzer, error reports); `game`: full walkthrough on the headset |
| Quest.Functional.2 | Single player: pause when the system asks (headset removed, system menu) | yes | built-in for real-time games: `@presepe/loop` pause reasons (`pause('hidden')` does not cancel the player's own pause); pending (`xr`): wire the XR session visibility to it |
| Quest.Functional.3 | The player can never get stuck | yes | built-in: fuzzer `progress` invariant (turn-based: someone always has a legal action; real-time: the world never freezes while nobody can act) and `termination`; pending (`xr`): leaving mid-phase never hangs the match |
| Quest.Functional.4 | The player never loses their data | yes | pending (`save`: versioned saves with migrations) |
| Quest.Functional.5 | Respond to head position as well as orientation | yes | built-in with IWSDK (6 degrees of freedom) |
| Quest.Functional.6 | No other platforms' headsets or controllers in the title, the store or the game | yes | `game` + `publishing` |
| Quest.Functional.7 | Tell the player when internet is missing and the game needs it | recommended | pending (`platform`: connection notice) |
| Quest.Functional.9 | In local space, the player can reset the forward orientation | yes | pending (`xr`: recenter with the system gesture and a menu option) |
| Quest.Functional.10 | Avoid head-locked menus and UI | recommended | built-in (rule: UI lives in the world or on the hand, never fixed to the head) |
| Quest.Functional.12 | Work fully with several entitled users on the same headset | yes | `game` (per-user saves) |
| Quest.Functional.13 | The user's language by default, English as fallback | recommended | pending (languages: `t('key')`, Spanish and English at least) |
| Quest.Functional.14 | If it launches in passthrough: passthrough loading screens and passthrough launch from the mixed-reality Home | yes | pending (`scene`: passthrough loading for mixed-reality games) |

## Security
| VRC | What it requires | Required | How presepe covers it |
| --- | --- | --- | --- |
| Quest.Security.1 | Entitlement check within 10 s | recommended | pending (`store`) |
| Quest.Security.2 | Request only the minimum permissions and no unsupported ones | yes | built-in (session features requested per game, only those used) + `publishing` |

## Tracking
| VRC | What it requires | Required | How presepe covers it |
| --- | --- | --- | --- |
| Quest.Tracking.1 | Meet what the declared mode requires: sitting, standing or roomscale | yes | `game`: declare seated (presepe's default) and test it; built-in: normalised eye height |
| Quest.Tracking.2 | Meet what the declared input modes require | yes | `game` + `publishing` (declare hands only if the game is hands only) |

## Input
| VRC | What it requires | Required | How presepe covers it |
| --- | --- | --- | --- |
| Quest.Input.1 | In-game menus with the controller menu button | recommended | pending (`xr`: action map) |
| Quest.Input.2 | Pick up objects with the grip button, not the trigger | recommended | built-in with IWSDK (proximity grab with the grip button) |
| Quest.Input.3 | Hands and controllers aligned with the real ones | recommended | built-in with IWSDK |
| Quest.Input.4 | Without focus: keep rendering, hide hands and controllers, ignore input | yes | pending (`xr`: session state with focus) |
| Quest.Input.5 | Hands with correct position, orientation and animation | recommended | built-in with IWSDK |
| Quest.Input.7 | Switch correctly between controllers and hands | yes | pending (`xr`: gesture arbiter and action map; tested in the emulator) |
| Quest.Input.8 | The system gesture (pinch with the palm facing you) is reserved: it must not trigger anything in the game | yes | pending (`xr`: the arbiter blocks that gesture); built-in in the guide: no menu may depend on it |

## Store assets
| VRC | What it requires | Required | How presepe covers it |
| --- | --- | --- | --- |
| Quest.Asset.1 | Logo with a transparent background | yes | `publishing` |
| Quest.Asset.2 | Cover art with clear branding, no extra text, taglines or banners | yes | `publishing` |
| Quest.Asset.3 | No text in the top or bottom 20 % of the cover art | recommended | `publishing` |
| Quest.Asset.4 | Hero art with the branding or title centred | recommended | `publishing` |
| Quest.Asset.5 | Representative screenshots, without added logos, text or icons | yes | built-in: screenshots from shoot mode (`?scene`), without stamp or debug UI |
| Quest.Asset.6 | No other platforms' headsets, controllers or logos in text, screenshots or videos | yes | `publishing` |
| Quest.Asset.7 | Trailer of 2 minutes at most | yes | `publishing` |
| Quest.Asset.8 | Text in the artwork at least 24 pt | recommended | `publishing` |
| Quest.Asset.9 | Immersive layer images with transparent backgrounds | yes | `publishing` |
| Quest.Asset.10 | If something Quest Pro exclusive is shown, say so | recommended | `publishing` |

## Ads (only if the game has ads; presepe does not use them by default)
| VRC | What it requires | Required | How presepe covers it |
| --- | --- | --- | --- |
| Quest.Ads.1–7 | Follow the ads policy; "Contains Ads" label; no stereoscopic or immersive ads; dismissable; not following consecutive actions; no harm to the device; no accidental clicks | yes | `game` (monetisation decision; no ads by default) |

## Accessibility (all recommended; presepe provides them out of the box wherever it can)
| VRC | What it requires | How presepe covers it |
| --- | --- | --- |
| Quest.Accessibility.1 | Playable without sound | `game`: any sound information is also visual |
| Quest.Accessibility.2 | Text and critical controls are legible | pending (`ui`: minimum angular text size) |
| Quest.Accessibility.3 | Guide with visual, audio and/or haptic cues | built-in (event director) |
| Quest.Accessibility.4 | Playable with one hand | pending (`xr`: one-hand mode) |
| Quest.Accessibility.5 | Display settings such as brightness and contrast | pending (`ui`: settings) |
| Quest.Accessibility.6 | Colour-blind options, or cues that are not colour alone | built-in (rule: colour + shape or icon) |
| Quest.Accessibility.7 | Rotate the view without moving the head | pending (`xr`: rotate the scene with the hands or by snap turns) |
| Quest.Accessibility.8 | Several locomotion styles if there is locomotion | `game` |
| Quest.Accessibility.9 | Sitting/standing games: everything reachable from a fixed position | built-in (seated mode by default) |

## Privacy
| VRC | What it requires | Required | How presepe covers it |
| --- | --- | --- | --- |
| Quest.Privacy.1 | Privacy policy URL managed by our team | yes | pending (policy template); `publishing` |
| Quest.Privacy.2 | Explain which data is collected | yes | policy template built from what `telemetry` records |
| Quest.Privacy.3 | Explain what it is used for | yes | same |
| Quest.Privacy.4 | Explain how to request its deletion | yes | pending (`telemetry`: session id visible in settings; deletion = removing that session's files from the game repo's `logs` branch) |
| Quest.Privacy.5 | Pass Meta's data protection checks (Data Use Checkup) | yes | `publishing` |

## Content and publishing
| VRC | What it requires | Required | How presepe covers it |
| --- | --- | --- | --- |
| Content.1 | Follow the content guidelines | yes | `game` |
| Content.2 | Store metadata matches the game | yes | `publishing` |
| Content.3 | With user-generated content: a way to report it | yes | `game` (if applicable) |
| Content.4 | With user-generated content: hide it immediately | recommended | `game` (if applicable) |
| Publishing.1–8 | Valid website, support and terms links; name, descriptions and keywords following the guidelines; correct use of Meta's brands | yes | `publishing` |

## Packaging (PWA)
| VRC | What it requires | Required | How presepe covers it |
| --- | --- | --- | --- |
| Quest.Packaging.1–6 | Release manifest, APK signature v2, no unsupported Android features, supported SDK, APK < 1 GB, 64-bit binaries | yes | `publishing` with Bubblewrap (`--metaquest`) |

Outside the VRCs, also mandatory for PWAs: Digital Asset Links verification (without it the WebXR PWA does not launch
on the headset) and a privacy policy even if the game is free and has no accounts.

## How to use this
- The framework covers out of the box everything marked `built-in`, and everything `pending` once the package exists.
  Every new framework package reviews this table and updates its column.
- Every game copies the `game` part to its launch list (`docs/guides/launch.md`).
- Streaming (Quest.Streaming.1–4) does not apply to our games.
