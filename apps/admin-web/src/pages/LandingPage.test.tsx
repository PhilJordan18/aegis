import { act, cleanup, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SECTION_IDS } from '../features/landing/sections'
import { PART_IDS } from '../features/landing/tourTimeline'
import { en } from '../i18n/messages/en'
import { fr } from '../i18n/messages/fr'
import { renderWithProviders } from '../test/renderApp'
import { LandingPage } from './LandingPage'

beforeEach(() => {
  window.history.replaceState(null, '', '/')
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('LandingPage', () => {
  it('has one h1, the five sections and a sign-in link to /connexion in French', () => {
    renderWithProviders(<LandingPage />)
    const heading = screen.getByRole('heading', { level: 1 })
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(heading.textContent).toBe(`Aegis. ${fr.landing.tour.title}`)
    for (const id of SECTION_IDS) expect(document.getElementById(id), id).not.toBeNull()
    expect(screen.getByRole('link', { name: fr.landing.signIn }).getAttribute('href')).toBe('/connexion')
  })

  it('renders the same structure in English', () => {
    renderWithProviders(<LandingPage />, { locale: 'en' })
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(`Aegis. ${en.landing.tour.title}`)
    expect(screen.getByRole('heading', { level: 2, name: en.landing.readiness.title })).toBeDefined()
    expect(screen.queryByText(fr.landing.readiness.title)).toBeNull()
  })

  it('shows the accent word of the title in its own span', () => {
    renderWithProviders(<LandingPage />)
    const accent = screen.getByRole('heading', { level: 1 }).querySelector('.lp-tour__accent')
    expect(accent?.textContent).toBe(fr.landing.tour.titleAccent)
  })

  it('keeps every tour chapter in the document as a heading, whatever the scroll', () => {
    renderWithProviders(<LandingPage />)
    const tour = document.getElementById('produit') as HTMLElement
    expect(within(tour).getByRole('heading', { level: 2, name: fr.landing.tour.connect.title })).toBeDefined()
    for (const id of PART_IDS) expect(within(tour).getByRole('heading', { level: 2, name: fr.landing.tour.chapters[id].title })).toBeDefined()
    expect(within(tour).getByRole('link', { name: fr.landing.tour.finaleCta }).getAttribute('href')).toBe('#inscription')
  })

  it('hides the frames and the decorative labels from assistive technology', () => {
    renderWithProviders(<LandingPage />)
    const tour = document.getElementById('produit') as HTMLElement
    expect(tour.querySelector('canvas')?.getAttribute('aria-hidden')).toBe('true')
    expect(tour.querySelector('.lp-tour__callouts')?.getAttribute('aria-hidden')).toBe('true')
    expect(tour.querySelector('.lp-tour__rail')?.getAttribute('aria-hidden')).toBe('true')
  })

  it('lists the three readiness answers with their reason codes, and the five checkout steps', () => {
    renderWithProviders(<LandingPage />)
    const readiness = document.getElementById('readiness') as HTMLElement
    expect(within(readiness).getAllByRole('listitem')).toHaveLength(3)
    expect(within(readiness).getByText('CALIBRATION_EXPIRED')).toBeDefined()
    expect(within(readiness).getByText('NO_RECENT_READ')).toBeDefined()
    const steps = within(document.getElementById('parcours') as HTMLElement).getAllByRole('listitem')
    expect(steps.map((step) => within(step).getByRole('heading', { level: 3 }).textContent)).toEqual(Object.values(fr.landing.how.steps).map((step) => step.title))
  })

  it('marks the current entry of the build log and gives each date a machine-readable form', () => {
    renderWithProviders(<LandingPage />)
    const entries = within(document.getElementById('progres') as HTMLElement).getAllByRole('listitem')
    expect(entries.map((entry) => entry.getAttribute('aria-current'))).toEqual([null, 'step', null])
    expect(entries.map((entry) => entry.querySelector('time')?.getAttribute('datetime'))).toEqual(['2026-09', '2026-11-25', '2026-12-23'])
  })

  it('links the header sign-up to the sign-up section, whose form stays closed without an endpoint', () => {
    renderWithProviders(<LandingPage />)
    expect(screen.getByRole('link', { name: fr.landing.signUp }).getAttribute('href')).toBe('#inscription')
    const join = document.getElementById('inscription') as HTMLElement
    expect(within(join).getByRole('heading', { level: 2 }).textContent).toBe(`${fr.landing.join.title} ${fr.landing.join.titleAccent}`)
    expect((within(join).getByLabelText(fr.landing.join.label) as HTMLInputElement).disabled).toBe(true)
    expect(within(join).getByRole('status').textContent).toBe(fr.landing.join.closed)
  })

  it('turns the logo word into the mark after a moment', () => {
    vi.useFakeTimers()
    renderWithProviders(<LandingPage />)
    const logo = screen.getByRole('link', { name: fr.landing.logoLabel })
    expect(logo.className).not.toContain('is-flipped')
    act(() => vi.advanceTimersByTime(1500))
    expect(logo.className).toContain('is-flipped')
    vi.useRealTimers()
  })

  it('opens the section sheet below 1024 px and closes it with Escape, returning focus', async () => {
    const user = userEvent.setup()
    renderWithProviders(<LandingPage />)
    const toggle = screen.getByRole('button', { name: fr.landing.sectionsMenu })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    await user.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    await user.keyboard('{Escape}')
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(toggle)
  })

  it('moves focus to the section named by the hash on load', () => {
    window.history.replaceState(null, '', '/#parcours')
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    renderWithProviders(<LandingPage />)
    expect(document.activeElement?.id).toBe('parcours')
    expect(scroll).toHaveBeenCalledTimes(1)
  })

  it('ignores an unknown or malformed hash instead of failing', () => {
    window.history.replaceState(null, '', '/#%E0%A4%A')
    renderWithProviders(<LandingPage />)
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(document.activeElement).toBe(document.body)
  })
})
