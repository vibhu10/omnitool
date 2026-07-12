import { useMemo, useState } from 'react'
import { DashboardLayout } from './layouts/DashboardLayout'
import { routes } from './app/routes'
import './App.css'

function App() {
  const [activeRouteId, setActiveRouteId] = useState(routes[0].id)

  const activeRoute = useMemo(
    () => routes.find((route) => route.id === activeRouteId) ?? routes[0],
    [activeRouteId],
  )

  const ActivePage = activeRoute.component

  return (
    <DashboardLayout
      activeRouteId={activeRoute.id}
      routes={routes}
      onNavigate={setActiveRouteId}
    >
      <ActivePage />
    </DashboardLayout>
  )
}

export default App
