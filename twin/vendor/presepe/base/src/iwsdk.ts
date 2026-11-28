/**
 * THE ONLY DOOR TO META'S SDK (IWSDK).
 *
 * This is the only file in all of presepe (framework and games) that imports from `@iwsdk/*`; the lint enforces it.
 * It exports a CLOSED, named list of what we use: if Meta renames or changes something in an update, it breaks
 * here and in the contract tests, not in the games.
 *
 * To use something new from the SDK: add it here (in its group) and to `CONTRACT` in `contract.ts`.
 * To change the SDK's behaviour: its code is NEVER edited. Create our own file in `overrides/` with the
 * `if_config_presepe` header (see docs/guides/sdk.md).
 */

export {
  // Actual installed version (compared with the pinned one in the contract tests)
  VERSION as IWSDK_VERSION,

  // World, session and ECS
  World,
  SessionMode,
  VisibilityState,
  createSystem,
  createComponent,
  Types,

  // Input and pointers (hands, controllers, gaze)
  InputSystem,
  GazeSystem,
  Interactable,
  Hovered,
  Pressed,
  RayInteractable,
  PokeInteractable,

  // Grabbing
  GrabSystem,
  OneHandGrabbable,
  TwoHandsGrabbable,
  DistanceGrabbable,
  MovementMode,
  Grabbed,

  // Room understanding
  SceneUnderstandingSystem,
  XRPlane,
  XRMesh,
  XRAnchor,
  EnvironmentRaycastSystem,
  EnvironmentRaycastTarget,

  // Spatial UI
  PanelUI,
  PanelUISystem,

  // Audio and physics
  AudioSource,
  AudioSystem,
  PhysicsSystem,
  PhysicsBody,
  PhysicsShape,
  PhysicsShapeType,
  PhysicsState,
} from '@iwsdk/core'
