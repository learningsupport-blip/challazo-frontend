import { describe, expect, it } from 'vitest'
import { navFor, pageTitleFor } from '../navItems'
import { hasPermission, PERMISSIONS } from '../../../utils/access'

const labels = (user) =>
  navFor(user).flatMap((item) => (item.children ? item.children : [item]))

const find = (user, label) => labels(user).find((item) => item.label === label)

describe('Resources in the sidebar', () => {
  it('shows Super Admin the Resources screen under /super-admin', () => {
    const user = { role: 'super_admin' }
    expect(find(user, 'Resources')?.to).toBe('/super-admin/resources')
    expect(hasPermission(user, PERMISSIONS.RESOURCES)).toBe(true)
    expect(pageTitleFor(user, '/super-admin/resources')).toBe('Resources')
  })

  it('hides it from Admin', () => {
    const user = { role: 'admin' }
    expect(find(user, 'Resources')).toBeUndefined()
    expect(hasPermission(user, PERMISSIONS.RESOURCES)).toBe(false)
  })

  it('hides it from a custom role, even one saved with the key', () => {
    const user = { role: 'custom', permissions: ['overview', 'resources'] }
    expect(find(user, 'Resources')).toBeUndefined()
    expect(hasPermission(user, PERMISSIONS.RESOURCES)).toBe(false)
  })

  it('gives every student a Resources page', () => {
    expect(find({ role: 'student' }, 'Resources')?.to).toBe('/student/resources')
  })

  it('does not add it for evaluators', () => {
    expect(find({ role: 'evaluator' }, 'Resources')).toBeUndefined()
  })
})
