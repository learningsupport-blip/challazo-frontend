import { useEffect, useState } from 'react'
import { hackathonsApi } from '../../api/hackathons'
import Alert from '../ui/Alert'
import Button from '../ui/Button'
import Icon from '../ui/Icon'
import { LoadingBlock } from '../ui/Spinner'
import { participationErrorMessage } from './errorCodes'
import RegistrationEligibilityFields from './RegistrationEligibilityFields'
import {
  registrationBlocker,
  registrationFormFrom,
  registrationPayload,
} from './registrationRules'
import styles from './HackathonVisibilityPanel.module.css'

function optionsFrom(payload) {
  return {
    products: Array.isArray(payload?.products) ? payload.products : [],
    campuses: Array.isArray(payload?.universities) ? payload.universities : [],
  }
}

/**
 * Settings → Registration: whether students must register, and which products,
 * NIAT campuses and batches may. GET registration-settings brings the saved
 * values and the options; one PUT saves them and its answer replaces the form.
 * 422 codes (CAMPUS_NOT_NIAT, UNKNOWN_BATCH, BATCH_NOT_IN_CAMPUSES,
 * INVALID_PRODUCTS) show as plain messages.
 *
 * Written without try/finally so the React Compiler can optimise it.
 */
export default function RegistrationSettingsPanel({ hackathonId }) {
  const [options, setOptions] = useState({ products: [], campuses: [] })
  const [form, setForm] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [message, setMessage] = useState('')

  const apply = (payload) => {
    setOptions(optionsFrom(payload))
    setForm(registrationFormFrom(payload))
  }

  useEffect(() => {
    const controller = new AbortController()
    let active = true

    hackathonsApi
      .registrationSettings(hackathonId, { signal: controller.signal })
      .then((payload) => {
        if (!active) return
        apply(payload)
        setLoading(false)
      })
      .catch((error) => {
        if (!active || error?.name === 'AbortError') return
        setLoadError(error?.message || 'Unable to load registration settings.')
        setLoading(false)
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [hackathonId])

  const change = (next) => {
    setMessage('')
    setSaveError('')
    setForm(next)
  }

  const save = async () => {
    setSaving(true)
    setSaveError('')
    setMessage('')

    const payload = await hackathonsApi
      .updateRegistrationSettings(
        hackathonId,
        registrationPayload(form, options.products, options.campuses),
      )
      .catch((error) => {
        setSaveError(participationErrorMessage(error, 'Unable to save registration settings.'))
        return null
      })

    setSaving(false)
    if (!payload) return

    apply(payload)
    setMessage('Registration settings saved.')
  }

  if (loading) return <LoadingBlock label="Loading registration settings…" />

  if (loadError || !form) {
    return (
      <Alert variant="danger" title="Unable to load registration settings">
        {loadError || 'Unable to load registration settings.'}
      </Alert>
    )
  }

  const blocker = registrationBlocker(form, options.products, options.campuses)

  return (
    <div className="stack-md">
      {saveError && <Alert variant="danger">{saveError}</Alert>}
      {message && <Alert variant="success">{message}</Alert>}

      <RegistrationEligibilityFields
        form={form}
        onChange={change}
        products={options.products}
        campuses={options.campuses}
        disabled={saving}
      />

      <div className={styles.footer}>
        {blocker && (
          <p className={styles.blocker} aria-live="polite">
            <Icon name="alert" size={15} />
            {blocker}
          </p>
        )}
        <Button variant="accent" loading={saving} disabled={Boolean(blocker)} onClick={save}>
          Save registration
        </Button>
      </div>
    </div>
  )
}
