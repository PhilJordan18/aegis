import { useId } from 'react'
import { LANGUAGE_NAMES, LOCALES, parseLocale, type Locale } from '../../i18n/locale'
import { useI18n, useLocale } from '../../i18n/useI18n'
import './language-switch.css'

const CODES: Readonly<Record<Locale, string>> = { fr: 'FR', en: 'EN' }

/**
 * V3 language control of the entry screens (#266 boards « Connexion » and « Landing »): a compact glass pill FR | EN,
 * a native radio group applied at once. The code is what is seen; each option is named in its own language for
 * assistive technologies. `round` is the phone variant: one round button showing the active language, which switches.
 */
export function LanguagePill({ round = false, className }: { readonly round?: boolean; readonly className?: string }) {
  const { locale, setLocale } = useLocale()
  const { m } = useI18n()
  const name = useId()
  if (round) {
    const next = LOCALES.find((candidate) => candidate !== locale) ?? locale
    return (
      <button
        type="button"
        className={className ? `ag-lang1 ${className}` : 'ag-lang1'}
        aria-label={m.account.languageSwitch({ current: LANGUAGE_NAMES[locale], next: LANGUAGE_NAMES[next] })}
        onClick={() => setLocale(next)}
      >
        <span aria-hidden="true">{CODES[locale]}</span>
      </button>
    )
  }
  return (
    <fieldset className={className ? `ag-lang ${className}` : 'ag-lang'}>
      <legend className="ag-sr-only">{m.language.legend}</legend>
      {LOCALES.map((option) => (
        <label key={option} className="ag-lang__option">
          <input
            type="radio"
            name={name}
            value={option}
            checked={locale === option}
            onChange={(event) => {
              const next = parseLocale(event.target.value)
              if (next) setLocale(next)
            }}
          />
          <span aria-hidden="true">{CODES[option]}</span>
          <span className="ag-sr-only" lang={option}>
            {LANGUAGE_NAMES[option]}
          </span>
        </label>
      ))}
    </fieldset>
  )
}
