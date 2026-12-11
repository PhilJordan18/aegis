import { expect, test } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { openCatalog, waitForCatalogState } from './catalogFakes.ts'
import { openLockers, waitForLockerState, type LockerMode } from './lockerFakes.ts'
import { SCENARIOS, THEMES, VIEWPORTS } from './matrix.ts'
import {
  APPEARANCE_STORAGE_KEY,
  PREVIEW_EMAIL,
  PREVIEW_PASSWORD,
  expectNoAxeViolations,
  expectNoHorizontalScroll,
  settle,
  submitSignIn,
} from './support.ts'

// Full matrix: ignored folder, never design evidence (see e2e/evidence.spec.ts for the curated set).
const CAPTURE_DIR = fileURLToPath(new URL('../test-results/captures/', import.meta.url))

for (const viewport of VIEWPORTS) {
  for (const theme of THEMES) {
    if (theme.viewports !== 'all' && !theme.viewports.includes(viewport.name)) continue

    test.describe(`${viewport.name} ${theme.name}`, () => {
      test.use({
        viewport: { width: viewport.width, height: viewport.height },
        deviceScaleFactor: viewport.deviceScaleFactor,
        colorScheme: theme.colorScheme,
        ...(theme.forcedColors ? { forcedColors: theme.forcedColors } : {}),
      })

      if (theme.preference !== null) {
        const preference = theme.preference
        test.beforeEach(async ({ page }) => {
          await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [APPEARANCE_STORAGE_KEY, preference] as const)
        })
      }

      for (const scenario of SCENARIOS) {
        const name = `${scenario.route}-${scenario.state}-${viewport.name}-${theme.name}`

        test(name, async ({ page }, testInfo) => {
          await page.goto(scenario.path)
          await settle(page)
          await scenario.reach?.(page)

          await expect(page.locator('html')).toHaveAttribute('lang', 'fr-CA')
          await expect(page.locator('html')).toHaveAttribute('data-theme', theme.expectedTheme)
          await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)

          // Capture before asserting, so a state with a defect still leaves evidence to review.
          if (testInfo.project.metadata.capture === true) {
            await page.screenshot({ path: `${CAPTURE_DIR}${name}.png`, fullPage: true, animations: 'disabled' })
          }
          await expectNoHorizontalScroll(page)
          await expectNoAxeViolations(page)
        })
      }
    })
  }
}

test.describe('flow:', () => {
  test.use({ viewport: { width: 1280, height: 800 } })

  test('flow: keyboard-only sign-in reaches the equipment preview with focus on its heading', async ({ page }) => {
    await page.goto('/connexion?apercu=connecte')
    await settle(page)
    await expect(page.getByLabel('Adresse courriel')).toBeFocused()
    await page.keyboard.type(PREVIEW_EMAIL)
    await page.keyboard.press('Tab')
    await expect(page.getByLabel('Mot de passe', { exact: true })).toBeFocused()
    await page.keyboard.type(PREVIEW_PASSWORD)
    await page.keyboard.press('Tab')
    await expect(page.getByRole('button', { name: 'Afficher le mot de passe' })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(page.getByRole('button', { name: 'Se connecter' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/apercu\/equipements$/)
    await expect(page).toHaveTitle('Équipements — Aegis Manager')
    await expect(page.getByRole('heading', { level: 1, name: 'Équipements' })).toBeFocused()
  })

  test('flow: sign-in tab order is the brand, « Site public », the language switch, then the email field', async ({ page }) => {
    await page.goto('/connexion')
    await settle(page)
    await page.getByRole('link', { name: 'Aegis Manager, accueil' }).focus()
    await page.keyboard.press('Tab')
    await expect(page.getByRole('link', { name: 'Site public', exact: true })).toBeFocused()
    await page.keyboard.press('Tab')
    // One tab stop for the whole radio group: the checked option (French here, from the browser language).
    await expect(page.getByRole('radio', { name: 'Français' })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(page.getByLabel('Adresse courriel')).toBeFocused()
  })

  test('flow: a technician account is refused, the form is replaced, and no request follows', async ({ page }) => {
    const requests: string[] = []
    page.on('request', (request) => requests.push(request.url()))
    await page.goto('/connexion?apercu=role-non-autorise')
    await settle(page)
    const before = requests.length
    await submitSignIn(page)
    const heading = page.getByRole('heading', { level: 1, name: 'Accès réservé aux administrateurs' })
    await expect(heading).toBeFocused()
    await expect(page.getByRole('alert')).toContainText("Ce compte technicien s'utilise dans Aegis Mobile.")
    await expect(page.locator('form')).toHaveCount(0)
    expect(requests.slice(before)).toEqual([])
    await page.getByRole('button', { name: 'Se connecter avec un autre compte' }).click()
    await expect(page.getByLabel('Adresse courriel')).toBeFocused()
    await expect(page.getByLabel('Adresse courriel')).toHaveValue('')
  })

  test('flow: the preview switcher shows a state through the real form', async ({ page }) => {
    await page.goto('/connexion')
    await settle(page)
    await page.getByLabel('État').selectOption('identifiants-refuses')
    await expect(page.getByRole('alert')).toContainText('Adresse courriel ou mot de passe incorrect.')
    await expect(page).toHaveURL(/apercu=identifiants-refuses/)
    await page.getByLabel('Thème').selectOption('dark')
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  })

  test('flow: the appearance preference is applied before first paint and persisted alone', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' })
    await page.goto('/apercu/equipements')
    await settle(page)
    await page.getByRole('banner').getByRole('button', { name: /Administrateur Démo/ }).click()
    // V3: the theme sits in « Affichage », next to the motion switches, inside the account panel.
    await page.getByRole('button', { name: /^Affichage/ }).click()
    await page.getByRole('radio', { name: 'Sombre' }).check()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('button', { name: /Administrateur Démo/ })).toBeFocused()

    await page.reload()
    // Set by the inline boot script, before React mounts.
    expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark')
    expect(await page.evaluate(() => ({ ...window.localStorage }))).toEqual({ [APPEARANCE_STORAGE_KEY]: 'dark' })
  })

  test('flow: nothing but the appearance preference reaches browser storage after a sign-in', async ({ page }) => {
    await page.goto('/connexion?apercu=connecte')
    await settle(page)
    await submitSignIn(page)
    await expect(page).toHaveURL(/\/apercu\/equipements$/)
    const storage = await page.evaluate(() => ({ local: { ...localStorage }, session: { ...sessionStorage }, cookie: document.cookie }))
    expect(storage).toEqual({ local: {}, session: {}, cookie: '' })
  })

  test('flow: fonts are served from the bundle, no CDN', async ({ page, baseURL }) => {
    // The app's own origin follows AEGIS_E2E_PORT (playwright.config.ts), so it is read from the config, not hardcoded.
    const origin = new URL(baseURL!).origin
    const fonts: string[] = []
    const foreign: string[] = []
    page.on('request', (request) => {
      const url = new URL(request.url())
      if (url.origin !== origin) foreign.push(request.url())
      if (request.resourceType() === 'font') fonts.push(url.pathname)
    })
    await page.goto('/connexion?apercu=erreur-service')
    await settle(page)
    await submitSignIn(page)
    await page.locator('code').waitFor()
    expect(foreign).toEqual([])
    expect(fonts.some((path) => path.includes('geist-latin-wght-normal'))).toBe(true)
    expect(fonts.some((path) => path.includes('geist-mono-latin-wght-normal'))).toBe(true)
    expect(await page.evaluate(() => document.fonts.check('600 16px "Geist Variable"'))).toBe(true)
  })

  test('flow: a blurred backdrop (glass) is used only on the surfaces V3 names', async ({ page }) => {
    // V3 (#266) reverses the earlier « no glass » rule: glass is the identity, but only on these surfaces, never on
    // the page itself or on running text.
    const GLASS = /(^| )(ag-card|ag-glass|ag-subnav|ag-seg|ag-bar__icon|ag-nav3__pill|ag-nav3|ag-menu|ag-lang|lp-head__menu|ag-signin__card|ag-account__trigger|ag-btn)( |$)/
    for (const path of ['/', '/connexion', '/apercu/equipements']) {
      await page.goto(path)
      await settle(page)
      const blurred = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('*')].filter((element) => getComputedStyle(element).backdropFilter !== 'none').map((element) => element.className),
      )
      expect(blurred.filter((name) => !GLASS.test(name)), `${path}: glass outside the V3 surfaces`).toEqual([])
      expect(await page.evaluate(() => getComputedStyle(document.body).backdropFilter)).toBe('none')
    }
  })

  test('flow: reduced motion stops the busy indicator', async ({ page }) => {
    await page.goto('/connexion?apercu=envoi')
    await settle(page)
    await submitSignIn(page)
    // V3: the busy state is a sheen over the button's readable label; under reduced motion it stands still.
    const button = page.getByRole('button', { name: 'Se connecter' })
    await expect(button).toHaveAttribute('aria-busy', 'true')
    await expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(await button.evaluate((element) => getComputedStyle(element, '::after').animationName)).toBe('none')
  })

  test('flow: on a phone the entries open in a drawer, and the account panel closes with Escape and returns focus', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/apercu/equipements')
    await settle(page)
    const nav = page.getByRole('navigation', { name: 'Sections' })
    await expect(nav).toBeHidden()
    const menu = page.getByRole('button', { name: 'Ouvrir le menu' })
    await menu.click()
    await expect(nav.getByRole('link')).toHaveText([/Aujourd.hui/, 'Parc', /Activité/])
    await expect(nav.getByRole('link', { name: 'Parc' })).toHaveAttribute('aria-current', 'true')
    // Modal while open (QA #268): the page is inert and Tab wraps between the menu button and the three entries.
    const main = page.locator('.ag-shell__main')
    await expect(main).toHaveJSProperty('inert', true)
    const close = page.getByRole('button', { name: 'Fermer le menu' })
    await close.focus()
    for (const name of [/Aujourd.hui/, 'Parc', /Activité/]) {
      await page.keyboard.press('Tab')
      await expect(nav.getByRole('link', { name })).toBeFocused()
    }
    await page.keyboard.press('Tab')
    await expect(close).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(nav.getByRole('link', { name: /Activité/ })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(nav).toBeHidden()
    await expect(page.getByRole('button', { name: 'Ouvrir le menu' })).toBeFocused()
    await expect(main).toHaveJSProperty('inert', false)
    // The preview session lives on this page only, so the entry's address is checked rather than followed.
    await page.getByRole('button', { name: 'Ouvrir le menu' }).click()
    await expect(nav.getByRole('link', { name: /Activité/ })).toHaveAttribute('href', '/reservations-prets')
    await nav.getByRole('link', { name: 'Parc' }).click()
    await expect(nav).toBeHidden()

    const trigger = page.getByRole('button', { name: /Administrat/ })
    await trigger.click()
    await expect(trigger).toHaveAttribute('aria-expanded', 'true')
    await page.keyboard.press('Tab')
    await page.keyboard.press('Escape')
    await expect(trigger).toHaveAttribute('aria-expanded', 'false')
    await expect(trigger).toBeFocused()
  })

  test('flow: the skip link is the first focus stop of the shell and reaches the main content', async ({ page }) => {
    await page.goto('/apercu/equipements')
    await settle(page)
    // The preview-only strip sits above the product; from its last control, the next stop is the skip link.
    await page.getByLabel('Thème').focus()
    await page.keyboard.press('Tab')
    const skip = page.getByRole('link', { name: 'Aller au contenu principal' })
    await expect(skip).toBeFocused()
    await expect(skip).toBeInViewport()
    await page.keyboard.press('Enter')
    await expect(page.locator('#contenu')).toBeFocused()
  })
})

test.describe('flow: équipements (production page, routed fakes)', () => {
  test.use({ viewport: { width: 1280, height: 800 } })

  async function openEquipment(page: import('@playwright/test').Page, mode: 'nominal' | 'paged' | 'long') {
    await page.goto('/connexion')
    await settle(page)
    const requests = await openCatalog(page, mode)
    await waitForCatalogState(page, mode)
    return requests
  }

  test('flow: the list is read from the API, the first unit is selected and the page asks nothing else', async ({ page }) => {
    const requests = await openEquipment(page, 'nominal')
    await expect(page).toHaveTitle('Équipements — Aegis Manager')
    await expect(page.getByRole('heading', { level: 2, name: '2 exemplaires' })).toBeVisible()
    const rows = page.locator('.ag-fleet__grid a.ag-tile')
    await expect(rows).toHaveCount(2)
    await expect(rows.first()).toHaveAttribute('aria-current', 'true')
    await expect(page.getByRole('heading', { level: 2, name: /Multimètre 1 · MM-001/ })).toBeVisible()
    // No invented readiness or presence.
    await expect(page.locator('main')).not.toContainText(/\bPrêt\b/)
    await expect(page.locator('main')).toContainText('Présence inconnue')
    await expect(page.locator('main')).toContainText('Aucun placement connu')
    // Only reads through the routed fakes: the two catalog routes and the unit's identifier history (09 §12.3).
    expect(requests.every((request) => /^GET \/api\/v1\/admin\/assets(\/[0-9a-f-]{36}(\/identifiers)?)?(\?|$)/.test(request))).toBe(true)
    expect(requests.some((request) => request.endsWith('/identifiers'))).toBe(true)
  })

  test('flow: keyboard selection with Tab and Enter changes the dossier, keeps the focus on the row and announces it', async ({ page }) => {
    await openEquipment(page, 'nominal')
    const second = page.locator('.ag-fleet__grid a.ag-tile').nth(1)
    await page.locator('.ag-fleet__grid a.ag-tile').first().focus()
    await page.keyboard.press('Tab')
    await expect(second).toBeFocused()
    // The focus ring is drawn, not removed.
    expect(await second.evaluate((element) => getComputedStyle(element).outlineStyle)).not.toBe('none')
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/equipements\?exemplaire=00000000-0000-4000-8000-000000000002$/)
    await expect(second).toHaveAttribute('aria-current', 'true')
    await expect(second).toBeFocused()
    await expect(page.getByRole('heading', { level: 2, name: /Multimètre 2 · MM-002/ })).toBeVisible()
    await expect(page.locator('main')).toContainText('Calibration expirée depuis le 8 sept. 2026, 00 h 00 HAE')
    await expect(page.getByRole('status').filter({ hasText: 'Exemplaire sélectionné : Multimètre 2, MM-002.' })).toHaveCount(1)
    await page.goBack()
    await expect(page.locator('.ag-fleet__grid a.ag-tile').first()).toHaveAttribute('aria-current', 'true')
  })

  test('flow: on a stacked layout a selection moves the focus to the dossier', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await openEquipment(page, 'nominal')
    await page.locator('.ag-fleet__grid a.ag-tile').nth(1).click()
    await expect(page.getByRole('group', { name: /Multimètre 2 · MM-002/ })).toBeFocused()
  })

  test('flow: a stale dossier keeps the unit, says it is not up to date and retries from the keyboard', async ({ page }) => {
    await page.goto('/connexion')
    await settle(page)
    const requests = await openCatalog(page, 'staleDossier')
    await waitForCatalogState(page, 'staleDossier')
    const dossier = page.locator('.ag-dossier')
    await expect(dossier.getByRole('alert')).toContainText('Données non actualisées.')
    await expect(dossier.getByRole('heading', { level: 2, name: /Multimètre 1 · MM-001/ })).toBeVisible()
    // The list is not stale: only the dossier's refresh failed.
    await expect(page.locator('.ag-fleet__units').getByRole('alert')).toHaveCount(0)
    const retry = dossier.getByRole('button', { name: 'Réessayer' })
    // Reached by keyboard, so the focus ring is the one a keyboard user sees.
    await page.locator('.ag-fleet-dossier__body').focus()
    await page.keyboard.press('Tab')
    await expect(retry).toBeFocused()
    expect(await retry.evaluate((element) => getComputedStyle(element).outlineStyle)).not.toBe('none')
    const before = requests.filter((request) => /assets\/[0-9a-f-]{36}$/.test(request)).length
    await page.keyboard.press('Enter')
    await expect.poll(() => requests.filter((request) => /assets\/[0-9a-f-]{36}$/.test(request)).length).toBeGreaterThan(before)
    // This retry fails too: focus stays on the button, and the status region says so because the alert does not speak twice.
    await expect(dossier.getByRole('status')).toHaveText('Données non actualisées.')
    await expect(retry).toBeFocused()
    await expect(retry).not.toHaveAttribute('aria-disabled')
  })

  test('flow: pagination keeps the address, resets the selection and keeps focus on the pager', async ({ page }) => {
    const requests = await openEquipment(page, 'paged')
    await expect(page.getByRole('heading', { level: 2, name: '25 exemplaires' })).toBeVisible()
    await expect(page.locator('.ag-fleet__grid a.ag-tile')).toHaveCount(20)
    const pager = page.getByRole('navigation', { name: 'Pagination des exemplaires' })
    await expect(pager.getByText('Page 1 sur 2')).toBeVisible()
    await expect(pager.getByRole('button', { name: 'Précédent' })).toHaveAttribute('aria-disabled', 'true')
    await pager.getByRole('button', { name: 'Suivant' }).click()
    await expect(page).toHaveURL(/\/equipements\?page=2$/)
    await expect(pager.getByText('Page 2 sur 2')).toBeVisible()
    await expect(page.locator('.ag-fleet__grid a.ag-tile')).toHaveCount(5)
    await expect(pager.getByRole('button', { name: 'Suivant' })).toBeFocused()
    await expect(pager.getByRole('button', { name: 'Suivant' })).toHaveAttribute('aria-disabled', 'true')
    expect(requests.some((request) => request.includes('page=1&size=20&sort=assetCode%2Casc'))).toBe(true)
  })

  test('flow: changes go through explicit actions only, and opening the page writes nothing', async ({ page }) => {
    const requests = await openEquipment(page, 'nominal')
    // V3 adds the grid's « Ajouter un exemplaire » tile: it opens the same creation dialog as « Nouvel exemplaire ».
    await expect(page.locator('main').getByRole('button')).toHaveText(['Actualiser', 'Nouvel exemplaire', 'Ajouter un exemplaire', 'Modifier', 'Modifier le placement', 'Attribuer un identifiant', 'Archiver'])
    // The search box (#109) is the only field: it filters a read, it never writes.
    await expect(page.locator('main').locator('input, select, textarea')).toHaveCount(1)
    await expect(page.locator('main').getByRole('search').getByRole('searchbox')).toHaveCount(1)
    expect(requests.every((request) => request.startsWith('GET '))).toBe(true)
  })

  test('flow: the « Modèles » tab is a real link to the models view', async ({ page }) => {
    await openEquipment(page, 'nominal')
    const tabs = page.getByRole('navigation', { name: 'Vues des équipements' })
    await expect(tabs.getByRole('link', { name: 'Exemplaires' })).toHaveAttribute('aria-current', 'page')
    await expect(tabs.getByRole('link', { name: 'Modèles' })).toHaveAttribute('href', '/equipements?vue=modeles')
    await expect(tabs.getByRole('link', { name: 'Modèles' })).not.toHaveAttribute('aria-current', 'page')
  })

  test('flow: long French content wraps without clipping or horizontal scroll at 200 % zoom', async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 400 })
    await openEquipment(page, 'long')
    await expectNoHorizontalScroll(page)
    const clipped = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('main a.ag-item, main .ag-dossier__scroll *')].filter((element) => element.scrollWidth > element.clientWidth + 1 && getComputedStyle(element).overflowX !== 'visible').length,
    )
    expect(clipped).toBe(0)
  })
})

test.describe('flow: casiers (production page, routed fakes)', () => {
  test.use({ viewport: { width: 1280, height: 800 } })

  async function openLockerPage(page: import('@playwright/test').Page, mode: LockerMode) {
    await page.goto('/connexion')
    await settle(page)
    const requests = await openLockers(page, mode)
    await waitForLockerState(page, mode)
    return requests
  }

  test('flow: the status is read from the API, shown in the shell, and the page asks nothing else', async ({ page }) => {
    const requests = await openLockerPage(page, 'nominal')
    await expect(page).toHaveTitle('Casiers — Aegis Manager')
    await expect(page.getByRole('navigation', { name: 'Parc' }).getByRole('link', { name: 'Casiers' })).toHaveAttribute('aria-current', 'page')
    await expect(page.getByRole('heading', { level: 2, name: /Laboratoire de démonstration · AEGIS-DEMO-01/ })).toBeVisible()
    const panel = page.getByRole('region', { name: /AEGIS-DEMO-01/ })
    await expect(panel).toContainText('En ligne')
    await expect(panel).toContainText('dernier signal')
    await expect(panel).toContainText('ouvert jusqu’à')
    await expect(panel).toContainText('17 h 00 HNE')
    await expect(panel.locator('ul.ag-lk-cells > li')).toHaveCount(2)
    // Only reads: the catalog list that places the unit, then the locker status, nothing else.
    expect(requests.every((request) => /^GET \/api\/v1\/(admin\/assets\?|lockers\/[0-9a-f-]{36}\/status$)/.test(request))).toBe(true)
    expect(requests.some((request) => request.endsWith('/status'))).toBe(true)
  })

  test('flow: the page offers no control that changes a state, forces a readiness, opens a compartment or sends a command', async ({ page }) => {
    await openLockerPage(page, 'nominal')
    // The only action opens the schedule editor (CFG-02 #28); « Actualiser » only reads, and V3 moves « Aide » to the bar.
    await expect(page.locator('main').getByRole('button')).toHaveText(['Actualiser', 'Modifier l’horaire'])
    await expect(page.locator('main').locator('input, select, textarea, form')).toHaveCount(0)
    await expect(page.locator('main')).toContainText("Aucune commande n'est envoyée au casier depuis cet écran.")
  })

  test('flow: OFFLINE and never-seen say so in words and symbols, and show no healthy compartment', async ({ page }) => {
    await openLockerPage(page, 'offline')
    const panel = page.getByRole('region', { name: /AEGIS-DEMO-01/ })
    await expect(panel).toContainText('Hors ligne')
    await expect(panel).toContainText("Le casier n'envoie plus de signal valide.")
    await expect(panel).not.toContainText('En ligne')
    // The status is a chip with a symbol, not a colour.
    await expect(panel.locator('.ag-lk-card__top .ag-chip').first().locator('svg')).toHaveCount(1)
    // As the server sends it: the cells keep the last heartbeat values, shown as a memory and not as current health.
    await expect(panel).toContainText('dernier état connu')
    const cells = panel.locator('ul.ag-lk-cells')
    await expect(cells).toContainText('Connectée')
    await expect(cells.locator('.ag-chip')).toHaveCount(0)
  })

  test('flow: never seen shows « État inconnu » and no signal', async ({ page }) => {
    await openLockerPage(page, 'unknown')
    const panel = page.getByRole('region', { name: /AEGIS-DEMO-01/ })
    await expect(panel).toContainText('État inconnu')
    await expect(panel).toContainText('Aucun signal reçu')
    await expect(panel).not.toContainText(/En ligne|Connectée|Fermée|Verrouillée/)
  })

  test('flow: a stale status keeps the last good data, says it is not up to date and retries from the keyboard', async ({ page }) => {
    const requests = await openLockerPage(page, 'stale')
    const panel = page.getByRole('region', { name: /AEGIS-DEMO-01/ })
    await expect(panel.getByRole('alert')).toContainText('Données non actualisées.')
    await expect(panel.getByRole('heading', { level: 2, name: /AEGIS-DEMO-01/ })).toBeVisible()
    await expect(panel.locator('ul.ag-lk-cells')).toBeVisible()
    const retry = panel.getByRole('button', { name: 'Réessayer' })
    // From the page heading (V3): « Actualiser », the Parc switch (Équipements, Casiers), then the retry button, with no
    // empty stop; « Aide » now sits in the bar, before the heading.
    await page.getByRole('heading', { level: 1 }).focus()
    await page.keyboard.press('Tab')
    await expect(page.getByRole('button', { name: 'Actualiser' })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(page.locator('main').getByRole('link', { name: /^Équipements/ })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(page.locator('main').getByRole('link', { name: 'Casiers', exact: true })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(retry).toBeFocused()
    expect(await retry.evaluate((element) => getComputedStyle(element).outlineStyle)).not.toBe('none')
    const before = requests.filter((request) => request.endsWith('/status')).length
    await page.keyboard.press('Enter')
    await expect.poll(() => requests.filter((request) => request.endsWith('/status')).length).toBeGreaterThan(before)
  })

  test('flow: 404 says the locker is not found, and the bar still reaches the other sections', async ({ page }) => {
    await openLockerPage(page, 'notFound')
    await expect(page.getByRole('alert')).toContainText('Casier introuvable.')
    await expect(page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: /Activité/ })).toBeVisible()
  })

  test('flow: on a phone the compartments stack as labelled lines, with no horizontal scroll', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 720 })
    await openLockerPage(page, 'long')
    await expectNoHorizontalScroll(page)
    // V3: one card per compartment in a labelled list, each line in words.
    await expect(page.locator('ul.ag-lk-cells > li')).toHaveCount(6)
    await expect(page.locator('ul.ag-lk-cells')).toHaveAttribute('aria-label', /.+/)
    const clipped = await page.evaluate(() =>
      // The visually hidden caption, header row and live regions are clipped on purpose.
      [...document.querySelectorAll<HTMLElement>('main .ag-lk *')].filter(
        (element) => !element.closest('.ag-sr-only, thead') && element.scrollWidth > element.clientWidth + 1 && getComputedStyle(element).overflowX !== 'visible',
      ).length,
    )
    expect(clipped).toBe(0)
  })

  test('flow: long French content wraps without clipping or horizontal scroll at 200 % zoom', async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 400 })
    await openLockerPage(page, 'long')
    await expectNoHorizontalScroll(page)
  })

  test('flow: the list of panels is a tab stop only while it scrolls', async ({ page }) => {
    // Tall enough for the nominal panel with the expected-unit column, the page help and the refresh control.
    await page.setViewportSize({ width: 1280, height: 1400 })
    await openLockerPage(page, 'nominal')
    // Everything fits: no scrolling region, so no stop and no role.
    await expect(page.locator('.ag-lockers')).not.toHaveAttribute('tabindex', /.*/)
    await expect(page.locator('.ag-lockers')).not.toHaveAttribute('role', /.*/)
  })

  // Rendered evidence for the longest valid codes, long cell codes and faults, and the last-known note: the page never
  // scrolls sideways at 320 px, 390 px or at 200 % zoom (640x400). Numbers go to the log; shots and the accessibility read
  // go to test-results/casiers-reflow/ (ignored by Git).
  for (const mode of ['code20', 'code24', 'long', 'codeUnbroken', 'offlineLong', 'offlineErrors'] as const) {
    for (const [width, height, label] of [[320, 720, '320'], [390, 844, '390'], [640, 400, 'zoom200']] as const) {
      test(`flow: reflow evidence, ${mode} at ${label}`, async ({ page }) => {
        await page.setViewportSize({ width, height })
        await openLockerPage(page, mode)
        const widths = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }))
        console.log(`REFLOW ${mode} ${label}: scrollWidth ${widths.scrollWidth} <= clientWidth ${widths.clientWidth}`)
        const dir = fileURLToPath(new URL('../test-results/casiers-reflow/', import.meta.url))
        await page.screenshot({ path: `${dir}${mode}-${label}.png`, fullPage: true, animations: 'disabled' })
        if (mode === 'offlineLong' && label === '320') {
          const { writeFile, mkdir } = await import('node:fs/promises')
          await mkdir(dir, { recursive: true })
          await writeFile(`${dir}offlineLong-320.aria.txt`, await page.locator('main').ariaSnapshot())
        }
        expect(widths.scrollWidth, `${mode} at ${label}`).toBeLessThanOrEqual(widths.clientWidth)
        await expectNoHorizontalScroll(page)
        await expectNoAxeViolations(page)
      })
    }
  }

  test('flow: a long list of cells scrolls the page, never an inner region, so there is no extra tab stop', async ({ page }) => {
    // V3: the page owns the scroll at every width; the list is never a scrolling region of its own.
    for (const size of [{ width: 1280, height: 640 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(size)
      await openLockerPage(page, 'long')
      await expect(page.locator('.ag-lockers')).not.toHaveAttribute('tabindex', /.*/)
      await expectNoHorizontalScroll(page)
    }
  })

  test('flow: AEGIS-DEMO-01 stays on one line on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 720 })
    await openLockerPage(page, 'nominal')
    const code = page.locator('.ag-lk__title .ag-lk__code')
    await expect(code).toHaveText('AEGIS-DEMO-01')
    expect((await code.boundingBox())?.height ?? 99).toBeLessThan(40)
  })

  for (const [mode, width] of [['code20', 320], ['code20', 390], ['code24', 320], ['code24', 390]] as const) {
    test(`flow: a ${mode === 'code20' ? 20 : 24}-character code does not overflow at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 720 })
      await openLockerPage(page, mode)
      await expectNoHorizontalScroll(page)
      const code = page.locator('.ag-lk__title .ag-lk__code')
      const box = await code.boundingBox()
      const panel = await page.locator('.ag-lk').boundingBox()
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual((panel?.x ?? 0) + (panel?.width ?? 0))
    })
  }

  test('flow: at desktop width each compartment is a card naming its link, door, lock, expected unit and reader in words', async ({ page }) => {
    await openLockerPage(page, 'nominal')
    const cards = page.locator('ul.ag-lk-cells > li')
    await expect(cards).toHaveCount(2)
    await expect(cards.first().locator('.ag-lk-cell__code')).toHaveText('A1')
    for (const words of ['Liaison', 'Connectée', 'Porte fermée', 'Verrouillée', 'Équipement attendu', 'lecteur RFID en service', 'cellule activée']) {
      await expect(cards.first()).toContainText(words)
    }
  })
})
