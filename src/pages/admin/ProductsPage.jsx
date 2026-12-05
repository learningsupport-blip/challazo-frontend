import { useId, useState } from 'react'
import { AUTH_ERROR, authErrorCode, authErrorMessage } from '../../api/authErrors'
import { PRODUCT_CATEGORIES, PRODUCT_CATEGORY_LABELS, productsApi } from '../../api/products'
import { useAsync } from '../../hooks/useAsync'
import { invalidateQueries } from '../../lib/queryCache'
import { queryKeys } from '../../lib/queryKeys'
import { WRAP_APP } from '../../components/drop/theme'
import PageHeader from '../../components/layout/PageHeader'
import Alert from '../../components/ui/Alert'
import Badge from '../../components/ui/Badge'
import Button from '../../components/ui/Button'
import Card, { CardBody } from '../../components/ui/Card'
import EmptyState from '../../components/ui/EmptyState'
import Icon from '../../components/ui/Icon'
import Input, { Select } from '../../components/ui/Input'
import Modal from '../../components/ui/Modal'
import { LoadingBlock } from '../../components/ui/Spinner'

const EMPTY_FORM = {
  name: '',
  category: PRODUCT_CATEGORIES.NIAT,
  associate_all_niat_campuses: false,
  profile_verification_enabled: false,
  is_active: true,
}

/** A product write failing reads differently from a delete failing. */
const SAVE_MESSAGES = {
  [AUTH_ERROR.PRODUCT_HAS_USERS]:
    'Students already use this product, so its category cannot change.',
}

const saveMessage = (err) =>
  SAVE_MESSAGES[authErrorCode(err)] || authErrorMessage(err, 'Unable to save this product.')

const deleteMessage = (err) => authErrorMessage(err, 'Unable to delete this product.')

/** On/off switch: a labelled checkbox, so it works with a keyboard and screen readers. */
function Toggle({ label, hint, checked, onChange, disabled = false }) {
  const id = useId()
  return (
    <div className="flex items-start justify-between gap-4 rounded-drop border border-hairline px-3 py-2.5">
      <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer">
        <span className="block text-[14px] font-medium text-ink">{label}</span>
        {hint && <span className="mt-0.5 block text-[12.5px] text-muted">{hint}</span>}
      </label>
      <input
        id={id}
        type="checkbox"
        role="switch"
        className="mt-1 size-5 shrink-0 cursor-pointer accent-volt disabled:cursor-not-allowed"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
    </div>
  )
}

const yesNo = (value) => (value ? 'Yes' : 'No')

/**
 * Product catalogue: the NxtWave products students pick from at sign-up.
 *
 * Only one General product exists (non-NxtWave students are put on it); it
 * cannot change category, be turned off or be deleted. A product students use
 * cannot be deleted — turn it off instead, which hides it from sign-up.
 *
 * Written without try/finally so the React Compiler can memoise the table.
 */
export default function ProductsPage() {
  const { data, loading, error, reload } = useAsync((options) => productsApi.adminList(options), {
    key: queryKeys.productsAdmin,
    staleTime: 30_000,
  })
  const products = Array.isArray(data) ? data : []

  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(null)

  const isGeneralEdit = editing?.category === PRODUCT_CATEGORIES.GENERAL
  const isNiat = form.category === PRODUCT_CATEGORIES.NIAT

  const set = (key) => (value) => {
    setForm((current) => ({ ...current, [key]: value }))
    setFormError('')
  }

  const openCreate = () => {
    setEditing({})
    setForm(EMPTY_FORM)
    setFormError('')
  }

  const openEdit = (product) => {
    setEditing(product)
    setForm({
      name: product.name || '',
      category: product.category || PRODUCT_CATEGORIES.NIAT,
      associate_all_niat_campuses: Boolean(product.associate_all_niat_campuses),
      profile_verification_enabled: Boolean(product.profile_verification_enabled),
      is_active: product.is_active !== false,
    })
    setFormError('')
  }

  /** Both the admin list and the public sign-up list change on every write. */
  const refreshLists = () => {
    invalidateQueries(queryKeys.products)
    reload({ force: true })
  }

  const save = async () => {
    const name = form.name.trim()
    if (!name) {
      setFormError('Product name is required.')
      return
    }
    setSaving(true)
    setFormError('')
    const payload = {
      name,
      category: form.category,
      // Allowed only on NIAT (ASSOCIATE_ALL_NIAT_ONLY otherwise).
      associate_all_niat_campuses: isNiat && form.associate_all_niat_campuses,
      profile_verification_enabled: form.profile_verification_enabled,
      is_active: form.is_active,
    }
    const saved = await (editing?.id
      ? productsApi.update(editing.id, payload)
      : productsApi.create(payload)
    ).catch((err) => {
      setFormError(saveMessage(err))
      return null
    })
    setSaving(false)
    if (!saved) return
    setEditing(null)
    refreshLists()
  }

  const remove = async () => {
    if (!deleting) return
    setSaving(true)
    setFormError('')
    const done = await productsApi.remove(deleting.id).then(
      () => true,
      (err) => {
        setFormError(deleteMessage(err))
        return false
      },
    )
    setSaving(false)
    if (!done) return
    setDeleting(null)
    refreshLists()
  }

  const createButton = (
    <Button variant="accent" onClick={openCreate} leftIcon={<Icon name="plus" size={17} />}>
      Create product
    </Button>
  )

  return (
    <div className={`${WRAP_APP} py-7 md:py-10`}>
      <PageHeader
        title="Product Management"
        description="NxtWave products students choose from when they sign up."
        actions={createButton}
      />

      {error && (
        <div className="mb-6">
          <Alert variant="danger" title="Unable to load products">
            {error.message}
          </Alert>
        </div>
      )}

      {loading && !data ? (
        <LoadingBlock label="Loading products…" />
      ) : products.length ? (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Category</th>
                <th>Active</th>
                <th>All NIAT campuses</th>
                <th>Profile verification</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {products.map((product) => {
                const general = product.category === PRODUCT_CATEGORIES.GENERAL
                return (
                  <tr key={product.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{product.name}</div>
                      {general && (
                        <div className="text-xs text-muted">Students who answer No at sign-up</div>
                      )}
                    </td>
                    <td>{PRODUCT_CATEGORY_LABELS[product.category] || product.category}</td>
                    <td>
                      <Badge variant={product.is_active ? 'success' : 'neutral'} dot>
                        {product.is_active ? 'Active' : 'Off'}
                      </Badge>
                    </td>
                    <td>
                      {product.category === PRODUCT_CATEGORIES.NIAT
                        ? yesNo(product.associate_all_niat_campuses)
                        : '—'}
                    </td>
                    <td>{yesNo(product.profile_verification_enabled)}</td>
                    <td style={{ textAlign: 'right' }}>
                      <div className="row" style={{ justifyContent: 'flex-end', gap: 6 }}>
                        <button
                          type="button"
                          className="icon-btn"
                          onClick={() => openEdit(product)}
                          aria-label={`Edit ${product.name}`}
                        >
                          <Icon name="edit" size={17} />
                        </button>
                        {!general && (
                          <button
                            type="button"
                            className="icon-btn icon-btn--danger"
                            onClick={() => {
                              setFormError('')
                              setDeleting(product)
                            }}
                            aria-label={`Delete ${product.name}`}
                          >
                            <Icon name="trash" size={17} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : !error ? (
        <Card>
          <CardBody>
            <EmptyState
              icon="gift"
              title="No products yet"
              description="Create one so NxtWave students can pick it at sign-up."
              action={createButton}
            />
          </CardBody>
        </Card>
      ) : null}

      <Modal
        open={!!editing}
        onClose={() => !saving && setEditing(null)}
        title={editing?.id ? 'Edit product' : 'Create product'}
        footer={
          <>
            <Button variant="ghost" disabled={saving} onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button variant="accent" loading={saving} onClick={save}>
              {editing?.id ? 'Save changes' : 'Create product'}
            </Button>
          </>
        }
      >
        <div className="stack-md">
          {formError && <Alert variant="danger">{formError}</Alert>}
          <Select
            label="Category"
            required
            value={form.category}
            onChange={(event) => set('category')(event.target.value)}
            disabled={isGeneralEdit}
            hint={isGeneralEdit ? 'The General product always stays General.' : undefined}
          >
            <option value={PRODUCT_CATEGORIES.NIAT}>NIAT</option>
            <option value={PRODUCT_CATEGORIES.NON_NIAT}>Non NIAT</option>
            <option value={PRODUCT_CATEGORIES.GENERAL}>General</option>
          </Select>
          <Input
            label="Product name"
            required
            maxLength={100}
            value={form.name}
            onChange={(event) => set('name')(event.target.value)}
            placeholder="NxtWave Academy"
          />
          {isNiat && (
            <Toggle
              label="Associate all NIAT campuses"
              hint="Every NIAT campus belongs to this product."
              checked={form.associate_all_niat_campuses}
              onChange={set('associate_all_niat_campuses')}
            />
          )}
          <Toggle
            label="Enable profile verification"
            hint="Saved for the NxtWave portal check. It has no effect yet."
            checked={form.profile_verification_enabled}
            onChange={set('profile_verification_enabled')}
          />
          <Toggle
            label="Active"
            hint={
              isGeneralEdit
                ? 'The General product is always active.'
                : 'Only active products are shown at sign-up.'
            }
            checked={form.is_active}
            onChange={set('is_active')}
            disabled={isGeneralEdit}
          />
        </div>
      </Modal>

      <Modal
        open={!!deleting}
        onClose={() => !saving && setDeleting(null)}
        title="Delete product"
        footer={
          <>
            <Button variant="ghost" disabled={saving} onClick={() => setDeleting(null)}>
              Cancel
            </Button>
            <Button variant="danger" loading={saving} onClick={remove}>
              Delete product
            </Button>
          </>
        }
      >
        <div className="stack-md">
          {formError && <Alert variant="danger">{formError}</Alert>}
          <p>
            Delete <strong>{deleting?.name}</strong>? It will no longer be offered at sign-up. A
            product that students already use cannot be deleted; turn it off instead.
          </p>
        </div>
      </Modal>
    </div>
  )
}
