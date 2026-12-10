import { lazy, Suspense, useDeferredValue, useEffect, type ComponentType } from 'react'
import { SignInPage } from '../features/auth/SignInPage'
import { AnomaliesPage } from '../pages/AnomaliesPage'
import { AuditPage } from '../pages/AuditPage'
import { EquipmentPage } from '../pages/EquipmentPage'
import { LandingPage } from '../pages/LandingPage'
import { LockersPage } from '../pages/LockersPage'
import { NotFoundPage } from '../pages/NotFoundPage'
import { OverviewPage } from '../pages/OverviewPage'
import { ReservationsLoansPage } from '../pages/ReservationsLoansPage'
import { useI18n } from '../i18n/useI18n'
import { useSignInPreviewScenario } from '../preview/PreviewContext'
import { RequireAdminSession } from './RequireAdminSession'
import { useLocation } from './router'
import { matchRoute, pathOf, type RouteId } from './routes'

// `__AEGIS_PREVIEW__` is a build-time literal: production builds drop these chunks.
const EquipmentPreviewPage: ComponentType | null = __AEGIS_PREVIEW__ ? lazy(() => import('../preview/EquipmentPreviewPage')) : null
const PreviewStrip: ComponentType | null = __AEGIS_PREVIEW__ ? lazy(() => import('../preview/PreviewStrip')) : null

// Q7 (handoff §14): the static equipment preview in design-review builds, the protected Équipements page otherwise.
const AFTER_SIGN_IN_PATH = pathOf(__AEGIS_PREVIEW__ ? 'equipmentPreview' : 'equipment')

const MANAGER_ROUTES: ReadonlySet<RouteId> = new Set<RouteId>(['overview', 'equipment', 'reservationsLoans', 'lockers', 'anomalies', 'audit', 'equipmentPreview'])

export function App() {
  const { pathname } = useLocation()
  const deferredPathname = useDeferredValue(pathname)
  const currentRouteId = matchRoute(pathname, __AEGIS_PREVIEW__)
  const deferredRouteId = matchRoute(deferredPathname, __AEGIS_PREVIEW__)
  // Between manager pages, the next page renders as a deferred value so React slices the work
  // instead of blocking input for 100 ms or more on slower machines (#268 QA). Every other move,
  // a sign-out or session expiry above all, stays synchronous: the protected page must go at once.
  const routeId = MANAGER_ROUTES.has(currentRouteId) && MANAGER_ROUTES.has(deferredRouteId) ? deferredRouteId : currentRouteId
  const { m } = useI18n()
  const title = m.pageTitle[routeId]

  // The title follows both the route and the language.
  useEffect(() => {
    document.title = title
  }, [title])

  return (
    <>
      {PreviewStrip && (
        <Suspense fallback={null}>
          <PreviewStrip />
        </Suspense>
      )}
      <Page routeId={routeId} />
    </>
  )
}

function Page({ routeId }: { readonly routeId: RouteId }) {
  // Preview only: a new scenario remounts the sign-in page so it starts from that arrival state.
  const scenario = useSignInPreviewScenario()
  switch (routeId) {
    case 'landing':
      return <LandingPage />
    case 'signIn':
      return <SignInPage key={scenario ?? 'default'} afterSignInPath={AFTER_SIGN_IN_PATH} />
    case 'overview':
      return <RequireAdminSession>{(profile) => <OverviewPage sessionProfile={profile} />}</RequireAdminSession>
    case 'equipment':
      return <RequireAdminSession>{(profile) => <EquipmentPage sessionProfile={profile} />}</RequireAdminSession>
    case 'reservationsLoans':
      return <RequireAdminSession>{(profile) => <ReservationsLoansPage sessionProfile={profile} />}</RequireAdminSession>
    case 'lockers':
      return <RequireAdminSession>{(profile) => <LockersPage sessionProfile={profile} />}</RequireAdminSession>
    case 'anomalies':
      return <RequireAdminSession>{(profile) => <AnomaliesPage sessionProfile={profile} />}</RequireAdminSession>
    case 'audit':
      return <RequireAdminSession>{(profile) => <AuditPage sessionProfile={profile} />}</RequireAdminSession>
    case 'equipmentPreview':
      return EquipmentPreviewPage ? (
        <Suspense fallback={null}>
          <EquipmentPreviewPage />
        </Suspense>
      ) : (
        <NotFoundPage />
      )
    case 'notFound':
      return <NotFoundPage />
  }
}
