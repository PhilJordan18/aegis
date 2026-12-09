import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { queryKeys } from '../../api/queryKeys'
import { useAppearance } from '../../features/appearance/useAppearance'
import type { AppearancePreference } from '../../features/appearance/appearance'
import { ChangePasswordDialog } from '../../features/account/ChangePasswordDialog'
import { useAuthGateway } from '../../features/auth/AuthGatewayContext'
import type { UserProfile } from '../../features/auth/contract'
import { useSession } from '../../features/auth/session'
import type { DisplayPreferences } from '../../features/display/display'
import { useDisplay } from '../../features/display/useDisplay'
import { LANGUAGE_NAMES, LOCALES } from '../../i18n/locale'
import { useI18n, useLocale } from '../../i18n/useI18n'
import { Icon, type IconName } from '../../ui/Icon'
import { pathOf } from '../routes'

interface PanelProps {
  readonly id: string
  readonly open: boolean
  readonly profile: UserProfile
  readonly initials: string
  readonly onClose: () => void
  readonly onSignOut: () => void
}

/**
 * The account panel behind the avatar (#266, boards « Compte » and « Compte · Affichage »): who is signed in, then
 * Langue, Affichage ›, État du service, Changer le mot de passe, Site public (new tab, the session stays) and
 * Se déconnecter. « Affichage » replaces the list in the same panel and slides in from the right.
 */
export function AccountPanel({ id, open, profile, initials, onClose, onSignOut }: PanelProps) {
  const { m } = useI18n()
  const [view, setView] = useState<'account' | 'display'>('account')
  const [passwordOpen, setPasswordOpen] = useState(false)
  const displayEntry = useRef<HTMLButtonElement>(null)
  const displayBack = useRef<HTMLButtonElement>(null)
  const returnFocus = useRef(false)

  // Closing the panel brings it back to the account list for the next opening (state adjusted while rendering).
  const [wasOpen, setWasOpen] = useState(open)
  if (wasOpen !== open) {
    setWasOpen(open)
    if (!open) setView('account')
  }
  useEffect(() => {
    if (!open) return
    if (view === 'display') displayBack.current?.focus()
    else if (returnFocus.current) displayEntry.current?.focus()
    returnFocus.current = false
  }, [view, open])

  return (
    <>
      <div id={id} className={view === 'display' ? 'ag-menu ag-menu--display' : 'ag-menu'} role="group" aria-label={view === 'display' ? m.display.title : m.account.label} hidden={!open}>
        {view === 'account' ? (
          <AccountList
            profile={profile}
            initials={initials}
            displayRef={displayEntry}
            onDisplay={() => setView('display')}
            onPassword={() => setPasswordOpen(true)}
            onSignOut={onSignOut}
          />
        ) : (
          <DisplaySettings
            backRef={displayBack}
            onBack={() => {
              returnFocus.current = true
              setView('account')
            }}
            onClose={onClose}
          />
        )}
      </div>
      <ChangePasswordDialog open={passwordOpen} onClose={() => setPasswordOpen(false)} />
    </>
  )
}

function Row({ icon, label, value, ...rest }: { readonly icon: IconName; readonly label: string; readonly value?: ReactNode } & Record<string, unknown>) {
  return (
    <>
      <span className="ag-mi__label">
        <Icon name={icon} />
        {label}
      </span>
      {value !== undefined && <span className="ag-mi__value" {...rest}>{value}</span>}
    </>
  )
}

function AccountList({
  profile,
  initials,
  displayRef,
  onDisplay,
  onPassword,
  onSignOut,
}: {
  readonly profile: UserProfile
  readonly initials: string
  readonly displayRef: React.RefObject<HTMLButtonElement | null>
  readonly onDisplay: () => void
  readonly onPassword: () => void
  readonly onSignOut: () => void
}) {
  const { m } = useI18n()
  const { locale, setLocale } = useLocale()
  const session = useSession()
  const pending = session.status === 'authenticated' && session.signOut === 'pending'
  const next = LOCALES.find((candidate) => candidate !== locale) ?? locale
  const service = useServiceState()

  return (
    <>
      <div className="ag-me">
        <span className="ag-me__avatar" aria-hidden="true">
          {initials}
        </span>
        <span className="ag-me__who">
          <span className="ag-me__name">{profile.displayName}</span>
          <span className="ag-me__mail">
            {m.shell.administratorRole} · {profile.email}
          </span>
        </span>
      </div>
      <button
        type="button"
        className="ag-mi"
        aria-label={m.account.languageSwitch({ current: LANGUAGE_NAMES[locale], next: LANGUAGE_NAMES[next] })}
        onClick={() => setLocale(next)}
      >
        <Row icon="globe" label={m.account.language} value={<span lang={locale}>{LANGUAGE_NAMES[locale]}</span>} />
      </button>
      <button ref={displayRef} type="button" className="ag-mi" onClick={onDisplay}>
        <Row icon="moon" label={m.account.display} value="›" aria-hidden="true" />
      </button>
      <button type="button" className="ag-mi" aria-label={m.account.serviceRecheck({ state: service.label })} onClick={service.recheck}>
        <Row icon="pulse" label={m.account.service} value={<span className={`ag-mi__state ag-mi__state--${service.tone}`}>{service.label}</span>} />
      </button>
      <button type="button" className="ag-mi" onClick={onPassword}>
        <Row icon="key" label={m.account.password} />
      </button>
      {/* A new tab of the same origin: the Manager tab and its session are left as they are. */}
      <a className="ag-mi" href={pathOf('landing')} target="_blank" rel="noopener" aria-label={m.account.publicSiteLabel}>
        <Row icon="external" label={m.account.publicSite} value={m.account.newTab} />
      </a>
      <button type="button" className="ag-mi ag-mi--out" aria-disabled={pending || undefined} onClick={pending ? undefined : onSignOut}>
        <Row icon="signout" label={m.account.signOut} />
      </button>
    </>
  )
}

/** GET /system/health (09 §10.1) while the panel is open. Unknown is said as such, never as « en service ». */
function useServiceState(): { readonly label: string; readonly tone: 'up' | 'down' | 'unknown'; readonly recheck: () => void } {
  const { m } = useI18n()
  const gateway = useAuthGateway()
  const query = useQuery({
    queryKey: queryKeys.system.health(),
    queryFn: async ({ signal }) => {
      const result = await gateway.serviceHealth(signal)
      if (result.kind === 'ok') return result.value.up
      // A 503 is the service saying it is down; anything else is an unknown state.
      if (result.kind === 'httpProblem' && result.status === 503) return false
      throw new Error('health unknown')
    },
    retry: false,
    staleTime: 15_000,
  })
  const recheck = () => void query.refetch()
  if (query.isFetching && query.data === undefined) return { label: m.account.serviceChecking, tone: 'unknown', recheck }
  if (query.isError || query.data === undefined) return { label: m.account.serviceUnknown, tone: 'unknown', recheck }
  return query.data ? { label: m.account.serviceUp, tone: 'up', recheck } : { label: m.account.serviceDown, tone: 'down', recheck }
}

type SegKey = 'theme' | keyof DisplayPreferences

function Seg<V extends string>({
  name,
  legend,
  hint,
  value,
  options,
  onChange,
}: {
  readonly name: SegKey
  readonly legend: string
  readonly hint?: string
  readonly value: V
  readonly options: readonly { readonly value: V; readonly label: string }[]
  readonly onChange: (value: V) => void
}) {
  const groupName = `${useId()}-${name}`
  const hintId = useId()
  return (
    <fieldset className="ag-dsp__grp" aria-describedby={hint ? hintId : undefined}>
      <legend className="ag-dsp__gl">{legend}</legend>
      <div className="ag-seg">
        {options.map((option) => (
          <label key={option.value} className="ag-seg__option">
            <input type="radio" name={groupName} value={option.value} checked={value === option.value} onChange={() => onChange(option.value)} />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
      {hint && (
        <p id={hintId} className="ag-dsp__gh">
          {hint}
        </p>
      )}
    </fieldset>
  )
}

function DisplaySettings({ backRef, onBack, onClose }: { readonly backRef: React.RefObject<HTMLButtonElement | null>; readonly onBack: () => void; readonly onClose: () => void }) {
  const { m } = useI18n()
  const t = m.display
  const appearance = useAppearance()
  const display = useDisplay()
  return (
    <>
      <div className="ag-dsp__head">
        <button ref={backRef} type="button" className="ag-dsp__back" aria-label={t.backLabel} onClick={onBack}>
          <Icon name="chevron-left" />
          {t.back}
        </button>
        <h2 className="ag-dsp__title">{t.title}</h2>
        <button type="button" className="ag-dsp__close" aria-label={t.close} onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>
      <Seg<AppearancePreference>
        name="theme"
        legend={t.theme}
        value={appearance.preference}
        options={[
          { value: 'dark', label: t.themeDark },
          { value: 'light', label: t.themeLight },
          { value: 'system', label: t.themeSystem },
        ]}
        onChange={appearance.setPreference}
      />
      <Seg
        name="motion"
        legend={t.motion}
        hint={t.motionHint}
        value={display.motion}
        options={[
          { value: 'full', label: t.motionFull },
          { value: 'reduced', label: t.motionReduced },
        ]}
        onChange={(value) => display.set('motion', value)}
      />
      <Seg
        name="ambient"
        legend={t.ambient}
        hint={t.ambientHint}
        value={display.ambient}
        options={[
          { value: 'moving', label: t.ambientMoving },
          { value: 'still', label: t.ambientStill },
        ]}
        onChange={(value) => display.set('ambient', value)}
      />
      <Seg
        name="scroll"
        legend={t.scroll}
        value={display.scroll}
        options={[
          { value: 'on', label: t.scrollOn },
          { value: 'off', label: t.scrollOff },
        ]}
        onChange={(value) => display.set('scroll', value)}
      />
      <Seg
        name="transitions"
        legend={t.transitions}
        value={display.transitions}
        options={[
          { value: 'on', label: t.transitionsOn },
          { value: 'off', label: t.transitionsOff },
        ]}
        onChange={(value) => display.set('transitions', value)}
      />
      <p className="ag-dsp__foot">{t.footer}</p>
    </>
  )
}
