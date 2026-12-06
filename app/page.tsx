import { AuthGate } from '@/components/AuthGate'
import { Viewer } from '@/components/Viewer'

export default function Page() {
  return (
    <AuthGate>
      <Viewer />
    </AuthGate>
  )
}
