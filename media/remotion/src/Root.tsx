import React from 'react'
import { Composition } from 'remotion'
import { CAN_SECONDS, CanBus, END_SECONDS, EndCard, OPEN_SECONDS, Opening, QNX_BOOT_SECONDS, QnxBoot, RESULTS_SECONDS, Results } from './Lifeline'
import { fontCss } from './theme'

const FPS = 60
const withFonts = (C: React.FC): React.FC => () => (
  <>
    <style>{fontCss}</style>
    <C />
  </>
)
const comp = (id: string, C: React.FC, seconds: number) => (
  <Composition id={id} component={withFonts(C)} durationInFrames={Math.round(seconds * FPS)} fps={FPS} width={1920} height={1080} />
)

export const Root: React.FC = () => (
  <>
    {comp('opening', Opening, OPEN_SECONDS)}
    {comp('qnx-boot', QnxBoot, QNX_BOOT_SECONDS)}
    {comp('can-bus', CanBus, CAN_SECONDS)}
    {comp('results', Results, RESULTS_SECONDS)}
    {comp('end-card', EndCard, END_SECONDS)}
  </>
)
