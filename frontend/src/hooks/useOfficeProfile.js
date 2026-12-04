import { useState, useEffect } from 'react'
import { OFFICE, setOfficeProfile } from '../data/menu.js'
import { api } from '../services/api.js'

let syncedOnce = false

/**
 * React hook returning the live Advocate / Chamber profile (`name`, `chamber`, `address`, `phone`).
 * Hydrates from MySQL `/api/advocate-profile` and stays synced across all open views on update.
 */
export function useOfficeProfile() {
  const [profile, setProfile] = useState(() => ({ ...OFFICE }))

  useEffect(() => {
    const handleUpdate = () => setProfile({ ...OFFICE })
    const handleStorage = (e) => {
      if (e.key === 'legalcase_office_profile' && e.newValue) {
        try {
          setOfficeProfile(JSON.parse(e.newValue))
        } catch {
          // ignore
        }
      }
    }

    window.addEventListener('legalcase_office_updated', handleUpdate)
    window.addEventListener('storage', handleStorage)

    if (!syncedOnce) {
      syncedOnce = true
      api.getAdvocateProfile().then((remote) => {
        if (remote && remote.name) {
          setOfficeProfile(remote)
        }
      }).catch(() => {})
    }

    return () => {
      window.removeEventListener('legalcase_office_updated', handleUpdate)
      window.removeEventListener('storage', handleStorage)
    }
  }, [])

  return profile
}
