/**
 * Contract with the SDK: pinned version and what we expect from each piece we use.
 * `contract.test.ts` checks it against the installed SDK; when updating IWSDK these tests run first
 * (see docs/guides/sdk.md).
 */

/** IWSDK version pinned in package.json. `if_config_presepe` overrides are checked against it. */
export const IWSDK_PINNED = '1.1.0'

export type ExportKind = 'function' | 'object'

/** What we use from IWSDK and which kind of value we expect (classes and functions are 'function'). */
export const CONTRACT: Readonly<Record<string, ExportKind>> = {
  World: 'function',
  SessionMode: 'object',
  VisibilityState: 'object',
  createSystem: 'function',
  createComponent: 'function',
  Types: 'object',
  InputSystem: 'function',
  GazeSystem: 'function',
  Interactable: 'object',
  Hovered: 'object',
  Pressed: 'object',
  RayInteractable: 'object',
  PokeInteractable: 'object',
  GrabSystem: 'function',
  OneHandGrabbable: 'object',
  TwoHandsGrabbable: 'object',
  DistanceGrabbable: 'object',
  MovementMode: 'object',
  Grabbed: 'object',
  SceneUnderstandingSystem: 'function',
  XRPlane: 'object',
  XRMesh: 'object',
  XRAnchor: 'object',
  EnvironmentRaycastSystem: 'function',
  EnvironmentRaycastTarget: 'object',
  PanelUI: 'object',
  PanelUISystem: 'function',
  AudioSource: 'object',
  AudioSystem: 'function',
  PhysicsSystem: 'function',
  PhysicsBody: 'object',
  PhysicsShape: 'object',
  PhysicsShapeType: 'object',
  PhysicsState: 'object',
}
