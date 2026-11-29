import { describe, expect, it } from 'vitest'
import callouts from './tourCallouts.json'
import { anchorAt, FRAME_COUNT, FRAME_SIZE, frameFit, PART_IDS, smooth, tourState } from './tourTimeline'

describe('tourState', () => {
  it('maps the scroll to the frame the render made for it, clamped to the sequence', () => {
    expect(tourState(-1).frame).toBe(0)
    expect(tourState(0).frame).toBe(0)
    expect(tourState(0.5).frame).toBe(120)
    expect(tourState(1).frame).toBe(FRAME_COUNT - 1)
    expect(tourState(2).frame).toBe(FRAME_COUNT - 1)
  })

  it('shows the hero at the top only, and the finale at the end only', () => {
    expect(tourState(0)).toMatchObject({ hero: 1, finale: 0 })
    expect(tourState(0.5)).toMatchObject({ hero: 0, finale: 0 })
    expect(tourState(1)).toMatchObject({ hero: 0, finale: 1 })
  })

  it('focuses one chapter at a time, in tour order, with its rail item and callout', () => {
    PART_IDS.forEach((_, index) => {
      const state = tourState(0.4 + index * 0.09 + 0.045)
      expect(state.focus).toBe(index)
      expect(state.chapters.map((value) => (value > 0.99 ? 1 : 0))).toEqual(PART_IDS.map((__, i) => (i === index ? 1 : 0)))
      expect(state.callouts[index]).toBeGreaterThan(0.99)
    })
  })

  it('shows every callout during the exploded overview, and none in the hero', () => {
    expect(tourState(0.38).callouts.every((value) => value > 0.99)).toBe(true)
    expect(tourState(0).callouts.every((value) => value === 0)).toBe(true)
  })

  it('eases between 0 and 1 without overshoot', () => {
    expect([smooth(0, 1, -1), smooth(0, 1, 0.5), smooth(0, 1, 2)]).toEqual([0, 0.5, 1])
  })
})

describe('frame placement', () => {
  it('covers a landscape stage and keeps the frame ratio', () => {
    const fit = frameFit(1600, 800)
    expect(fit.scale).toBe(1.25)
    expect(fit.x).toBe(0)
    expect(fit.y).toBe((800 - FRAME_SIZE.height * 1.25) / 2)
  })

  it('maps a view-space anchor to stage pixels, y measured from the bottom of the frame', () => {
    const fit = frameFit(1280, 720)
    expect(anchorAt(fit, [0, 0])).toEqual([0, 720])
    expect(anchorAt(fit, [1, 1])).toEqual([1280, 0])
  })

  it('has one anchor per part for every frame', () => {
    expect(callouts.codes).toHaveLength(PART_IDS.length)
    expect(callouts.frames).toHaveLength(FRAME_COUNT)
    for (const anchors of callouts.frames) expect(anchors).toHaveLength(PART_IDS.length)
  })
})
