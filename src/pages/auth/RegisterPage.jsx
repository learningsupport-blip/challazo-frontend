import { Link } from 'react-router-dom'
import AuthShell from '../../components/layout/AuthShell'
import StudentRegisterForm from '../../components/auth/StudentRegisterForm'
import { LoadingBlock } from '../../components/ui/Spinner'
import { LINK_INLINE } from '../../components/drop/theme'
import { authApi } from '../../api/auth'
import { authV2Api } from '../../api/authV2'
import { useAuth } from '../../hooks/useAuth'

export default function RegisterPage() {
  // Super Admin's "Use new auth service" decides where sign-up goes. Wait for
  // it, so a session is never started on one service and finished on the other.
  const { authServiceOn, authServiceReady } = useAuth()

  return (
    <AuthShell wide>
      <div className="stack-md register-page">
        <div>
          <h1>Create your account</h1>
        </div>
        {authServiceReady ? (
          <StudentRegisterForm api={authServiceOn ? authV2Api : authApi} />
        ) : (
          <LoadingBlock label="Loading…" />
        )}
        <p className="text-sm text-center text-muted">
          Already have an account?{' '}
          <Link to="/login" className={LINK_INLINE}>
            Sign in
          </Link>
        </p>
      </div>
    </AuthShell>
  )
}
