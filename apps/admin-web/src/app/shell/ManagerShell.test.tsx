import { cleanup, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { adminProfile } from '../../features/auth/testFixtures'
import { installMatchMedia } from '../../test/matchMedia'
import { renderWithProviders } from '../../test/renderApp'
import { DISPLAY_STORAGE_KEY } from '../../features/display/display'
import { ManagerShell } from './ManagerShell'
import { GROUPS } from './navigation'

function renderShell(onSignOut = vi.fn()) {
  const result = renderWithProviders(
    <ManagerShell currentPath="/apercu/equipements" profile={adminProfile} onSignOut={onSignOut}>
      <main id="contenu" tabIndex={-1}>
        <h1>Équipements</h1>
      </main>
    </ManagerShell>,
  )
  return { ...result, onSignOut }
}

beforeEach(() => {
  installMatchMedia(window, false)
  localStorage.clear()
})

afterEach(() => {
  cleanup()
  localStorage.clear()
})

describe('ManagerShell', () => {
  it('starts with the skip link to the main content', async () => {
    renderShell()
    await userEvent.setup().tab()
    const skip = screen.getByRole('link', { name: 'Aller au contenu principal' })
    expect(document.activeElement).toBe(skip)
    expect(skip.getAttribute('href')).toBe('#contenu')
  })

  it('shows three entries in the bar, the current one marked, and reaches every former section in at most two clicks', () => {
    renderShell()
    const nav = screen.getByRole('navigation', { name: 'Sections' })
    const entries = within(nav).getAllByRole('link')
    expect(entries.map((link) => link.textContent)).toEqual(["Aujourd'hui", 'Parc', 'Activité'])
    expect(entries.map((link) => link.getAttribute('href'))).toEqual(['/vue-d-ensemble', '/apercu/equipements', '/reservations-prets'])
    // Équipements belongs to Parc: the entry says where the page is, the sub-tab inside the page says which page.
    expect(entries.find((link) => link.getAttribute('aria-current'))?.textContent).toBe('Parc')
    // Each group's entry opens its first section; every other section is one sub-tab further.
    const reachable = GROUPS.flatMap((group) => group.sections.map((section, index) => ({ section: section.id, clicks: index === 0 ? 1 : 2 })))
    expect(reachable.map((item) => item.section).sort()).toEqual(['anomalies', 'audit', 'equipment', 'lockers', 'overview', 'reservationsLoans'])
    expect(Math.max(...reachable.map((item) => item.clicks))).toBeLessThanOrEqual(2)
  })

  it('puts the bar in the page banner: the logo leads to Today', () => {
    renderShell()
    const banner = screen.getByRole('banner')
    expect(within(banner).getByRole('link', { name: 'Aegis Manager, accueil' }).getAttribute('href')).toBe('/vue-d-ensemble')
    expect(within(banner).getByRole('navigation', { name: 'Sections' })).toBeDefined()
  })

  it('opens the account panel with its six rows, and the public site in a new tab', async () => {
    renderShell()
    const user = userEvent.setup()
    const trigger = screen.getByRole('button', { name: /Administratrice Test/ })
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    await user.click(trigger)
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    const panel = document.getElementById(trigger.getAttribute('aria-controls') ?? '') as HTMLElement
    expect(panel.hidden).toBe(false)
    expect(panel.textContent).toContain(adminProfile.email)
    const rows = Array.from(panel.querySelectorAll('.ag-mi')).map((row) => row.querySelector('.ag-mi__label')?.textContent)
    expect(rows).toEqual(['Langue', 'Affichage', 'État du service', 'Changer le mot de passe', 'Site public', 'Se déconnecter'])
    const site = panel.querySelector('a.ag-mi') as HTMLAnchorElement
    expect(site.getAttribute('target')).toBe('_blank')
    expect(site.getAttribute('rel')).toContain('noopener')
  })

  it('opens Affichage in the panel, applies each setting at once, keeps it, and goes back with focus restored', async () => {
    renderShell()
    const user = userEvent.setup()
    const trigger = screen.getByRole('button', { name: /Administratrice Test/ })
    await user.click(trigger)
    const panel = document.getElementById(trigger.getAttribute('aria-controls') ?? '') as HTMLElement
    const entry = within(panel).getByRole('button', { name: /Affichage/ })
    await user.click(entry)
    expect(within(panel).getByRole('heading', { name: 'Affichage' })).toBeDefined()

    await user.click(within(panel).getByRole('radio', { name: 'Sombre' }))
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(localStorage.getItem('aegis.manager.appearance')).toBe('dark')

    await user.click(within(panel).getByRole('radio', { name: 'Réduites' }))
    expect(within(panel).getByRole('radio', { name: 'Fixe' })).toHaveProperty('checked', true)
    await user.click(within(panel).getByRole('radio', { name: 'En mouvement' }))
    await user.click(within(within(panel).getByRole('group', { name: 'Recomposition au défilement' })).getByRole('radio', { name: 'Arrêtée' }))
    await user.click(within(within(panel).getByRole('group', { name: 'Transitions entre les pages' })).getByRole('radio', { name: 'Arrêtées' }))
    const root = document.documentElement.dataset
    expect([root.motion, root.ambient, root.scrollMotion, root.transitions]).toEqual(['reduced', 'moving', 'off', 'off'])
    expect(JSON.parse(localStorage.getItem(DISPLAY_STORAGE_KEY) ?? '{}')).toEqual({ motion: 'reduced', ambient: 'moving', scroll: 'off', transitions: 'off' })

    await user.click(within(panel).getByRole('button', { name: 'Retour au compte' }))
    expect(document.activeElement?.textContent).toContain('Affichage')
  })

  it('closes the panel with Escape and gives focus back to the avatar', async () => {
    renderShell()
    const user = userEvent.setup()
    const trigger = screen.getByRole('button', { name: /Administratrice Test/ })
    await user.click(trigger)
    await user.keyboard('{Escape}')
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(trigger)
  })

  it('closes the account disclosure on an outside click and signs out from it', async () => {
    const { onSignOut } = renderShell()
    const user = userEvent.setup()
    const trigger = screen.getByRole('button', { name: /Administratrice Test/ })
    await user.click(trigger)
    await user.click(screen.getByRole('heading', { name: 'Équipements' }))
    expect(trigger.getAttribute('aria-expanded')).toBe('false')

    await user.click(trigger)
    const panel = document.getElementById(trigger.getAttribute('aria-controls') ?? '') as HTMLElement
    await user.click(within(panel).getByRole('button', { name: 'Se déconnecter' }))
    expect(onSignOut).toHaveBeenCalledTimes(1)
  })

  it('puts the entries behind a menu button that opens and closes the drawer (board « Tiroir »)', async () => {
    const user = userEvent.setup()
    renderShell()
    const toggle = screen.getByRole('button', { name: 'Ouvrir le menu' })
    const nav = screen.getByRole('navigation', { name: 'Sections' })
    expect(toggle.getAttribute('aria-controls')).toBe(nav.id)
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(nav.classList.contains('ag-nav3--open')).toBe(false)

    await user.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(toggle.getAttribute('aria-label')).toBe('Fermer le menu')
    expect(nav.classList.contains('ag-nav3--open')).toBe(true)

    await user.keyboard('{Escape}')
    expect(nav.classList.contains('ag-nav3--open')).toBe(false)
    expect(document.activeElement).toBe(toggle)

    await user.click(toggle)
    await user.click(document.querySelector('.ag-drawer-scrim') as HTMLElement)
    expect(nav.classList.contains('ag-nav3--open')).toBe(false)

    await user.click(toggle)
    await user.click(within(nav).getByRole('link', { name: 'Parc' }))
    expect(nav.classList.contains('ag-nav3--open')).toBe(false)
  })
})
