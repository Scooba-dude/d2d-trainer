import { useEffect, useRef } from 'react'
import { ConfirmProvider } from './components/ConfirmDialog'
import { TabBar } from './components/TabBar'
import { UpdateBar } from './components/UpdateBar'
import { LabScreen } from './lab/LabScreen'
import { useRoute } from './lib/route'
import { ComingSoon } from './screens/ComingSoon'
import { Home } from './screens/Home'
import { Settings } from './screens/Settings'

export function App() {
  const route = useRoute()
  const main = useRef<HTMLElement>(null)

  // Each screen starts at the top.
  useEffect(() => {
    main.current?.scrollTo(0, 0)
  }, [route])

  let screen
  switch (route) {
    case 'checkin':
      screen = <ComingSoon title="Check-in" phase="Phase 2" what="Log doors, sales, houses entered and scripts given at the end of the day, with history and charts." />
      break
    case 'routine':
      screen = <ComingSoon title="Routine" phase="Phases 3 and 4" what="Your struggle areas and the 15-minute pre-knocking practice session." />
      break
    case 'learn':
      screen = <ComingSoon title="Learn" phase="Phase 5" what="Turn your scripts and rebuttals into audio you can listen to while driving." />
      break
    case 'settings':
      screen = <Settings />
      break
    case 'lab':
      screen = <LabScreen />
      break
    default:
      screen = <Home />
  }

  return (
    <ConfirmProvider>
      <div className="app">
        <UpdateBar />
        <main className="screen" ref={main}>
          {screen}
        </main>
        <TabBar current={route} />
      </div>
    </ConfirmProvider>
  )
}
