import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react'
import { Link } from '../app/Link'
import { buttonClass, type ButtonLook as Look } from './buttonClass'
import './button.css'

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> &
  Look & {
    readonly ref?: Ref<HTMLButtonElement>
    /**
     * Busy: a sheen and a bottom line over the readable label, `aria-disabled` and `aria-busy`, focus kept. A click
     * while busy is swallowed here, so no caller can send a second request (#266).
     */
    readonly busy?: boolean
    /** Outcome written by the caller in the label: confirmed or refused (board « Boutons et mouvement »). */
    readonly outcome?: 'ok' | 'ko'
    /** Inert but focusable (`aria-disabled`), styled as disabled; the caller ignores activation. */
    readonly inert?: boolean
    /**
     * Preview action: `aria-disabled`, normal look, described by the « Aperçu
     * visuel » bar (handoff §6). Activation does nothing.
     */
    readonly previewInert?: boolean
    readonly children: ReactNode
  }

export function Button({
  variant,
  size,
  block,
  busy = false,
  inert = false,
  previewInert = false,
  outcome,
  className,
  children,
  type = 'button',
  onClick,
  ...rest
}: ButtonProps) {
  const unavailable = busy || inert || previewInert
  return (
    <button
      {...rest}
      type={type}
      aria-disabled={unavailable || undefined}
      aria-busy={busy || undefined}
      onClick={
        busy
          ? (event) => {
              // A submit button would still submit its form: stop it as well.
              event.preventDefault()
            }
          : onClick
      }
      className={buttonClass(
        { variant, size, block },
        [busy && 'is-busy', inert && 'is-inert', outcome === 'ok' && 'is-ok', outcome === 'ko' && 'is-ko', className].filter(Boolean).join(' '),
      )}
    >
      {children}
    </button>
  )
}

export function ButtonLink({ to, children, className, ...look }: Look & { readonly to: string; readonly children: ReactNode; readonly className?: string }) {
  return (
    <Link to={to} className={buttonClass(look, className)}>
      {children}
    </Link>
  )
}
