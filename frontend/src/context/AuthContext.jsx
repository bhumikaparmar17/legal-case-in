import { createContext, useContext, useEffect, useState } from 'react'
import { api } from '../services/api.js'
import { clearClientData, syncAfterLogin } from '../services/storageService.js'

const AuthContext = createContext(null)
const KEY = 'legalcase_user'

// Clear any legacy persistent login from localStorage so browser always opens on login page first
try {
  localStorage.removeItem(KEY)
} catch {
  /* ignore */
}

// Demo credentials. The offline fallback below works only in local development (npm run dev)
// eslint-disable-next-line react-refresh/only-export-components
export const DEMO_USER = { username: 'admin', password: 'admin123' }

function readUser() {
  try {
    // SessionStorage ensures each newly opened browser session requires login first
    const raw = sessionStorage.getItem(KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(readUser)

  const persistSession = (u) => {
    try {
      sessionStorage.setItem(KEY, JSON.stringify(u))
    } catch {
      /* ignore */
    }
    setUser(u)
  }

  const login = async (username, password) => {
    const cleanUser = username.trim()
    try {
      const res = await api.login({ username: cleanUser, password })
      if (res && res.ok) {
        const u = { username: res.user?.username || cleanUser, name: res.user?.name || 'Anupam Maity', token: res.token, loginAt: Date.now() }
        persistSession(u)
        syncAfterLogin()
        return { ok: true }
      }
      if (res && res.ok === false) {
        return { ok: false, message: res.message || 'Invalid username or password' }
      }
    } catch {
      // Fallback to local check only when backend is unreachable
    }

    if (!import.meta.env.DEV) {
      return { ok: false, message: 'Cannot reach the server. Please try again.' }
    }

    if (cleanUser === DEMO_USER.username && password === DEMO_USER.password) {
      const u = { username: cleanUser, name: 'Anupam Maity', loginAt: Date.now() }
      persistSession(u)
      return { ok: true }
    }
    return { ok: false, message: 'Invalid username or password' }
  }

  const updateUserName = (newName) => {
    if (!user || !newName) return
    const updated = { ...user, name: newName }
    persistSession(updated)
  }

  const logout = () => {
    // Only when someone was logged in: an already logged-out tab must not clear another tab's data
    if (readUser()) clearClientData()
    try {
      sessionStorage.removeItem(KEY)
      localStorage.removeItem(KEY)
    } catch {
      /* ignore */
    }
    setUser(null)
  }

  // The backend rejected the login token (expired or missing): return to the login page
  useEffect(() => {
    window.addEventListener('legalcase-auth-required', logout)
    return () => window.removeEventListener('legalcase-auth-required', logout)
  }, [])

  return (
    <AuthContext.Provider value={{ user, login, logout, updateUserName }}>
      {children}
    </AuthContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export const useAuth = () => useContext(AuthContext)
