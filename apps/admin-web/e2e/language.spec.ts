import { expect, test, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { openCatalog, waitForCatalogState, type CatalogMode } from './catalogFakes.ts'
import { openLockers, waitForLockerState, type LockerMode } from './lockerFakes.ts'
import { THEMES, VIEWPORTS } from './matrix.ts'
import { expectNoAxeViolations, expectNoHorizontalScroll, settle, PREVIEW_EMAIL } from './support.ts'

/**
 * English pass of the accessibility matrix, plus the language flows (issue #78).
 * The design-review preview is French-only: its strip and its Équipements
 * content are not translated, only the shell around them follows the language.
 */
const CAPTURE_DIR = fileURLToPath(new URL('../test-results/captures/', import.meta.url))
const LANGUAGE_KEY = 'aegis.manager.language' // src/i18n/locale.ts
const APPEARANCE_KEY = 'aegis.manager.appearance'

// A catalog key rendered instead of its text would look like « signIn.heading ».
const KEY_PATH = /\b(?:brand|language|appearance|pageTitle|shell|landing|signIn|equipment|lockers|notFound)\.[a-zA-Z]+/

interface EnglishScenario {
  readonly route: string
  readonly state: string
  readonly path: string
  readonly title: string
  /** The preview pages keep French content; every other page must contain none of the French probes. */
  readonly previewContent?: boolean
  /** A production page in the shell: the language switch sits in the closed account menu. */
  readonly inShell?: boolean
  readonly reach?: (page: Page) => Promise<void>
}

const submit = (expectedState: string) => async (page: Page) => {
  await page.getByLabel('Email address').fill(PREVIEW_EMAIL)
  await page.getByLabel('Password', { exact: true }).fill('valeur-fictive-apercu')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.locator(`form[data-state="${expectedState}"]`).waitFor()
}

const SIGN_IN = 'Sign in — Aegis Manager'

const SCENARIOS: readonly EnglishScenario[] = [
  { route: 'landing', state: 'default', path: '/', title: 'Aegis Manager' },
  { route: 'sign-in', state: 'idle', path: '/connexion', title: SIGN_IN },
  {
    route: 'sign-in',
    state: 'client-validation',
    path: '/connexion',
    title: SIGN_IN,
    reach: async (page) => {
      await page.getByLabel('Email address').fill('admin@aegis')
      await page.getByRole('button', { name: 'Sign in' }).click()
      await page.locator('[aria-invalid="true"]').first().waitFor()
    },
  },
  { route: 'sign-in', state: 'sending', path: '/connexion?apercu=envoi', title: SIGN_IN, reach: submit('submitting') },
  { route: 'sign-in', state: 'invalid-credentials', path: '/connexion?apercu=identifiants-refuses', title: SIGN_IN, reach: submit('invalidCredentials') },
  { route: 'sign-in', state: 'rate-limited', path: '/connexion?apercu=trop-de-tentatives', title: SIGN_IN, reach: submit('rateLimited') },
  { route: 'sign-in', state: 'unreachable', path: '/connexion?apercu=service-injoignable', title: SIGN_IN, reach: submit('unreachable') },
  { route: 'sign-in', state: 'service-error', path: '/connexion?apercu=erreur-service', title: SIGN_IN, reach: submit('serviceError') },
  { route: 'sign-in', state: 'server-validation', path: '/connexion?apercu=validation', title: SIGN_IN, reach: submit('validation') },
  {
    route: 'sign-in',
    state: 'role-not-authorized',
    path: '/connexion?apercu=role-non-autorise',
    title: SIGN_IN,
    reach: async (page) => {
      await page.getByLabel('Email address').fill(PREVIEW_EMAIL)
      await page.getByLabel('Password', { exact: true }).fill('valeur-fictive-apercu')
      await page.getByRole('button', { name: 'Sign in' }).click()
      await page.getByRole('heading', { level: 1, name: 'Access reserved for administrators' }).waitFor()
    },
  },
  { route: 'sign-in', state: 'session-expired', path: '/connexion?apercu=session-expiree', title: SIGN_IN },
  { route: 'sign-in', state: 'session-invalid', path: '/connexion?apercu=session-invalide', title: SIGN_IN },
  { route: 'sign-in', state: 'signed-out', path: '/connexion?apercu=deconnecte', title: SIGN_IN },
  { route: 'preview-equipment', state: 'nominal', path: '/apercu/equipements', title: 'Equipment — Aegis Manager', previewContent: true },
  {
    route: 'preview-equipment',
    state: 'account-menu',
    path: '/apercu/equipements',
    title: 'Equipment — Aegis Manager',
    previewContent: true,
    reach: async (page) => {
      await page.getByRole('banner').getByRole('button', { name: /Administrateur Démo/ }).click()
      await page.getByRole('button', { name: 'Sign out' }).waitFor({ state: 'visible' })
    },
  },
  ...(
    [
      ['nominal', 'nominal'],
      ['long', 'long-content'],
      ['loading', 'loading'],
      ['empty', 'empty'],
      ['serviceError', 'service-error'],
      ['forbidden', 'access-denied'],
      ['unreachable', 'unreachable'],
      ['paged', 'pagination'],
      ['staleDossier', 'stale-dossier'],
    ] as const satisfies readonly (readonly [CatalogMode, string])[]
  ).map(
    ([mode, state]): EnglishScenario => ({
      route: 'equipment',
      state,
      path: '/connexion',
      title: 'Equipment — Aegis Manager',
      inShell: true,
      reach: async (page) => {
        await openCatalog(page, mode, { english: true })
        await waitForCatalogState(page, mode, { english: true })
      },
    }),
  ),
  ...(
    [
      ['nominal', 'nominal'],
      ['offline', 'offline'],
      ['unknown', 'unknown'],
      ['closed', 'closed'],
      ['noSchedule', 'no-schedule'],
      ['faulted', 'exceptions'],
      ['long', 'long-content'],
      ['deviceErrors', 'reported-errors'],
      ['offlineErrors', 'offline-reported-errors'],
      ['empty', 'no-locker'],
      ['loading', 'loading'],
      ['notFound', 'not-found'],
      ['serviceError', 'service-error'],
      ['unreachable', 'unreachable'],
      ['stale', 'stale'],
    ] as const satisfies readonly (readonly [LockerMode, string])[]
  ).map(
    ([mode, state]): EnglishScenario => ({
      route: 'lockers',
      state,
      path: '/connexion',
      title: 'Lockers — Aegis Manager',
      inShell: true,
      reach: async (page) => {
        await openLockers(page, mode, { english: true })
        await waitForLockerState(page, mode, { english: true })
      },
    }),
  ),
  { route: 'not-found', state: 'default', path: '/nulle-part', title: 'Page not found — Aegis Manager' },
]

// Words that only the French catalog contains, for pages that must be fully English.
const FRENCH_PROBES = /Se connecter|Connexion|Adresse courriel|Mot de passe|Accueil|Équipements|Réessayez|Garanties|garanties|Autorisé|Langue|Casier|Hors ligne|En ligne|Dernier signal|Cellule|Serrure|Porte/

test.describe('English accessibility matrix', () => {
  test.use({ locale: 'en-CA' })

  for (const viewport of VIEWPORTS) {
    for (const theme of THEMES) {
      // English follows the same sizes and the two system themes; the forced variants prove an override, not a language.
      if (theme.viewports !== 'all') continue

      test.describe(`${viewport.name} ${theme.name}`, () => {
        test.use({
          viewport: { width: viewport.width, height: viewport.height },
          deviceScaleFactor: viewport.deviceScaleFactor,
          colorScheme: theme.colorScheme,
        })

        for (const scenario of SCENARIOS) {
          const name = `en-${scenario.route}-${scenario.state}-${viewport.name}-${theme.name}`

          test(name, async ({ page }, testInfo) => {
            await page.goto(scenario.path)
            await settle(page)
            await scenario.reach?.(page)

            await expect(page.locator('html')).toHaveAttribute('lang', 'en-CA')
            await expect(page).toHaveTitle(scenario.title)
            await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
            // Outside the shell the switch is a radio group; in the V3 account panel it is one button that names the
            // current language and the one it switches to. The panel is closed in the nominal state.
            if (!scenario.previewContent && !scenario.inShell) {
              await expect(page.getByRole('group', { name: 'Language' }).first()).toBeVisible()
            } else if (scenario.state === 'account-menu') {
              await expect(page.getByRole('button', { name: /^Language/ })).toBeVisible()
            }

            const text = await page.evaluate(() => document.body.innerText)
            expect(text, 'catalog key visible').not.toMatch(KEY_PATH)
            if (!scenario.previewContent) expect(text, 'French text on an English page').not.toMatch(FRENCH_PROBES)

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
})

test.describe('flow: language', () => {
  test.use({ viewport: { width: 1280, height: 800 } })

  test.describe('English browser', () => {
    test.use({ locale: 'en-CA' })

    test('flow: an English browser gets English, and nothing is stored until the user chooses', async ({ page }) => {
      await page.goto('/')
      await expect(page.locator('html')).toHaveAttribute('lang', 'en-CA')
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Aegis. The tool locker that won’t lie to you.')
      expect(await page.evaluate(() => ({ ...window.localStorage }))).toEqual({})
    })

    test('flow: a stored French choice wins over the English browser', async ({ page }) => {
      await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [LANGUAGE_KEY, 'fr'] as const)
      await page.goto('/connexion')
      await expect(page.locator('html')).toHaveAttribute('lang', 'fr-CA')
      await expect(page).toHaveTitle('Connexion — Aegis Manager')
      await expect(page.getByRole('radio', { name: 'Français' })).toBeChecked()
    })

    test('flow: English sign-in announces, validates and focuses in English', async ({ page }) => {
      await page.goto('/connexion?apercu=trop-de-tentatives')
      await settle(page)
      await page.getByLabel('Email address').fill(PREVIEW_EMAIL)
      await page.getByLabel('Password', { exact: true }).fill('valeur-fictive-apercu')
      await page.getByRole('button', { name: 'Sign in' }).click()
      const alert = page.getByRole('alert')
      await expect(alert).toContainText('Too many attempts.')
      await expect(alert).toContainText(/Try again in \d+\s+seconds?\./)
      await expect(page.getByText(/\d+:\d{2}/)).toHaveCount(0)
      await expect(page.getByRole('button', { name: 'Sign in' })).toHaveAttribute('aria-disabled', 'true')
    })

    test('flow: the service error shows the traceId untranslated', async ({ page }) => {
      await page.goto('/connexion?apercu=erreur-service')
      await settle(page)
      await page.getByLabel('Email address').fill(PREVIEW_EMAIL)
      await page.getByLabel('Password', { exact: true }).fill('valeur-fictive-apercu')
      await page.getByRole('button', { name: 'Sign in' }).click()
      await expect(page.getByRole('alert')).toContainText('The service could not process the sign-in.')
      await expect(page.getByRole('alert')).toContainText('Trace ID:')
      await expect(page.locator('code')).toHaveText(/^[0-9a-f-]{8,}$/)
    })
  })

  test.describe('unsupported browser language', () => {
    test.use({ locale: 'es-MX' })

    test('flow: an unsupported browser language falls back to French', async ({ page }) => {
      await page.goto('/')
      await expect(page.locator('html')).toHaveAttribute('lang', 'fr-CA')
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Aegis. Le casier à outils qui ne vous ment pas.')
    })
  })

  test('flow: switching by keyboard applies at once, persists across a reload, and the title follows the route', async ({ page }) => {
    await page.goto('/')
    await settle(page)
    // The landing repeats the switch in its footer; the header one is the first stop.
    const header = page.getByRole('banner')
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr-CA')

    await header.getByRole('radio', { name: 'Français' }).focus()
    await page.keyboard.press('ArrowRight')
    await expect(header.getByRole('radio', { name: 'English' })).toBeChecked()
    await expect(header.getByRole('radio', { name: 'English' })).toBeFocused()
    await expect(page.locator('html')).toHaveAttribute('lang', 'en-CA')
    await expect(header.getByRole('group', { name: 'Language' })).toBeVisible()
    expect(await page.evaluate(() => ({ ...window.localStorage }))).toEqual({ [LANGUAGE_KEY]: 'en' })

    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('lang', 'en-CA')
    await expect(header.getByRole('radio', { name: 'English' })).toBeChecked()

    await page.getByRole('link', { name: 'Sign in' }).first().click()
    await expect(page).toHaveURL(/\/connexion$/)
    await expect(page).toHaveTitle('Sign in — Aegis Manager')
    await expect(page.getByLabel('Email address')).toBeFocused()

    await page.getByRole('radio', { name: 'Français' }).check()
    await expect(page).toHaveTitle('Connexion — Aegis Manager')
    await expect(page.getByLabel('Adresse courriel')).toBeVisible()
  })

  test('flow: each option is written in its own language and carries its own lang, without flags', async ({ page }) => {
    await page.goto('/connexion')
    await settle(page)
    const options = page.getByRole('group', { name: 'Langue' }).locator('label')
    // V3 pill: the code is what is seen, the full name in its own language is what is said.
    await expect(options).toHaveText(['FRFrançais', 'ENEnglish'])
    await expect(page.getByRole('radio', { name: 'Français' })).toBeVisible()
    await expect(page.getByRole('radio', { name: 'English' })).toBeAttached()
    await expect(options.locator('[lang]')).toHaveCount(2)
    expect(await options.locator('[lang]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('lang')))).toEqual(['fr', 'en'])
    await expect(page.getByRole('group', { name: 'Langue' }).locator('img, svg')).toHaveCount(0)
  })

  test('flow: the language and the display are set from the account panel, and each persists alone', async ({ page }) => {
    await page.goto('/apercu/equipements')
    await settle(page)
    const avatar = page.getByRole('banner').getByRole('button', { name: /Administrateur Démo/ })
    await avatar.click()
    await page.getByRole('button', { name: /^Langue/ }).click()
    await expect(page.locator('html')).toHaveAttribute('lang', 'en-CA')
    await expect(page).toHaveTitle('Equipment — Aegis Manager')
    await page.getByRole('button', { name: /^Display/ }).click()
    await page.getByRole('radio', { name: 'Dark' }).check()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    const stored = await page.evaluate(() => ({ ...window.localStorage }))
    expect(stored[LANGUAGE_KEY]).toBe('en')
    expect(stored[APPEARANCE_KEY]).toBe('dark')
    await expect(page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Fleet' })).toHaveAttribute('aria-current', 'true')
    await page.keyboard.press('Escape')
    await expect(avatar).toBeFocused()
  })

  test('flow: the English skip link reaches the main content', async ({ page }) => {
    await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [LANGUAGE_KEY, 'en'] as const)
    await page.goto('/apercu/equipements')
    await settle(page)
    await page.getByLabel('Thème').focus()
    await page.keyboard.press('Tab')
    const skip = page.getByRole('link', { name: 'Skip to main content' })
    await expect(skip).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.locator('#contenu')).toBeFocused()
  })
})

test('flow: on a phone the landing language button never runs under the logo, in either language', async ({ page }) => {
  for (const width of [360, 390]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/')
    await settle(page)
    const word = page.locator('.lp-logo__word')
    const language = page.locator('.lp-head__language')
    for (const label of ['FR', 'EN']) {
      await expect(language).toHaveText(label)
      const logoBox = await word.boundingBox()
      const languageBox = await language.boundingBox()
      expect(logoBox!.x + logoBox!.width, `${width} px, ${label}`).toBeLessThanOrEqual(languageBox!.x)
      expect(await language.evaluate((element) => element.scrollWidth <= element.clientWidth), `${label} is not clipped`).toBe(true)
      if (label === 'FR') await language.click()
    }
    await language.click()
  }
})
