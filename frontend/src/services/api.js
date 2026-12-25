// =====================================================================
// Frontend API Client for LegalCase Management System
// Connects to Node.js / Express Backend (Local / Live via .env)
// =====================================================================

const API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api'

export function notifyApiWriteError(endpoint, method, status, message) {
  if (typeof window !== 'undefined' && method && method !== 'GET' && method !== 'HEAD') {
    window.dispatchEvent(
      new CustomEvent('legalcase-api-error', {
        detail: { endpoint, method, status, message },
      })
    )
  }
}

// Login session saved by AuthContext; `token` proves the login to the backend
const SESSION_KEY = 'legalcase_user'

function getToken() {
  try {
    return JSON.parse(sessionStorage.getItem(SESSION_KEY))?.token || ''
  } catch {
    return ''
  }
}

// fetch() with the login token attached; reports an expired or missing login
async function authFetch(url, options = {}) {
  const token = getToken()
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  })
  // Ignore late replies to requests sent before the current login
  if (res.status === 401 && token === getToken()) {
    const body = await res.clone().json().catch(() => null)
    if (body?.code === 'AUTH_REQUIRED') {
      window.dispatchEvent(new Event('legalcase-auth-required'))
    }
  }
  return res
}

// A failed read returns null. A failed save/delete shows the error banner and throws,
// so the caller can undo the change on screen.
async function request(endpoint, options = {}) {
  const method = String(options.method || 'GET').toUpperCase()
  const fail = (status, message) => {
    notifyApiWriteError(endpoint, method, status, message)
    if (method === 'GET') return null
    throw Object.assign(new Error(message), { status, notified: true })
  }

  let res
  try {
    res = await authFetch(`${API_BASE}${endpoint}`, {
      cache: 'no-store',
      ...options,
    })
    if (res.ok) return await res.json()
  } catch (err) {
    console.warn(`API request ${endpoint} error:`, err.message)
    return fail(0, `Network/Server error during ${method} ${endpoint}: ${err.message}`)
  }

  console.warn(`API ${endpoint} responded with status ${res.status}`)
  const body = await res.json().catch(() => null)
  return fail(res.status, body?.error ? `Not saved: ${body.error}` : `Database sync failed (${res.status}) for ${method} ${endpoint}`)
}

export const api = {
  // Practice Overview Summary (Fast real-time SQL aggregation)
  getOverview: () => request('/overview'),

  // Snapshot sync for all modules
  getSync: () => request('/sync'),

  // Clients (ClientMaster)
  getClients: () => request('/clients'),
  createClient: (data) => request('/clients', { method: 'POST', body: JSON.stringify(data) }),
  updateClient: (id, data) => request(`/clients/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteClient: (id) => request(`/clients/${id}`, { method: 'DELETE' }),

  // Cases (CaseMaster)
  getCases: () => request('/cases'),
  createCase: (data) => request('/cases', { method: 'POST', body: JSON.stringify(data) }),
  createBulkCases: (data) => request('/cases/bulk', { method: 'POST', body: JSON.stringify(data) }),
  updateCase: (id, data) => request(`/cases/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteCase: (id) => request(`/cases/${id}`, { method: 'DELETE' }),

  // Next Dates / Reminders (CaseNext)
  getReminders: () => request('/reminders'),
  createReminder: (data) => request('/reminders', { method: 'POST', body: JSON.stringify(data) }),
  updateReminder: (id, data) => request(`/reminders/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteReminder: (id) => request(`/reminders/${id}`, { method: 'DELETE' }),

  // Billing (Billing)
  getBills: () => request('/bills'),
  createBill: (data) => request('/bills', { method: 'POST', body: JSON.stringify(data) }),
  updateBill: (id, data) => request(`/bills/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteBill: (id) => request(`/bills/${id}`, { method: 'DELETE' }),

  // Payments (Payment)
  getPayments: () => request('/payments'),
  createPayment: (data) => request('/payments', { method: 'POST', body: JSON.stringify(data) }),
  updatePayment: (id, data) => request(`/payments/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deletePayment: (id) => request(`/payments/${id}`, { method: 'DELETE' }),

  // Direct Consultancy Fees (No Case ID - ClientMaster ConFees & Payment)
  getConsultancyFees: () => request('/consultancy-fees'),
  createConsultancyFee: (data) => request('/consultancy-fees', { method: 'POST', body: JSON.stringify(data) }),
  updateConsultancyFee: (id, data) => request(`/consultancy-fees/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteConsultancyFee: (id) => request(`/consultancy-fees/${id}`, { method: 'DELETE' }),

  // Extra Brief for Court to Other Advocate (Evidence)
  getExtraBriefs: () => request('/extra-briefs'),
  createExtraBrief: (data) => request('/extra-briefs', { method: 'POST', body: JSON.stringify(data) }),
  updateExtraBrief: (id, data) => request(`/extra-briefs/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteExtraBrief: (id) => request(`/extra-briefs/${id}`, { method: 'DELETE' }),

  // ID-Wise Document Upload Repository
  getDocuments: (filterOrParams) => {
    if (!filterOrParams) return request('/documents')
    if (typeof filterOrParams === 'object') {
      const q = new URLSearchParams(filterOrParams).toString()
      return request(`/documents${q ? `?${q}` : ''}`)
    }
    return request(`/documents?filterId=${encodeURIComponent(filterOrParams)}`)
  },
  getDocumentById: (id) => request(`/documents/${id}`),
  uploadDocument: (data) => request('/documents', { method: 'POST', body: JSON.stringify(data) }),
  createDocument: (data) => request('/documents', { method: 'POST', body: JSON.stringify(data) }),
  deleteDocument: (id) => request(`/documents/${id}`, { method: 'DELETE' }),

  // Expense Heads (ExpenseHeadMaster)
  getExpenseHeads: () => request('/expense-heads'),
  createExpenseHead: (data) => request('/expense-heads', { method: 'POST', body: JSON.stringify(data) }),
  updateExpenseHead: (id, data) => request(`/expense-heads/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteExpenseHead: (id) => request(`/expense-heads/${id}`, { method: 'DELETE' }),

  // Expenses (Expense)
  getExpenses: () => request('/expenses'),
  createExpense: (data) => request('/expenses', { method: 'POST', body: JSON.stringify(data) }),
  updateExpense: (id, data) => request(`/expenses/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteExpense: (id) => request(`/expenses/${id}`, { method: 'DELETE' }),

  // Waiting List (WaitingList)
  getWaitingList: (date) => request(`/waiting-list${date ? `?date=${encodeURIComponent(date)}` : ''}`),
  createWaitingListEntry: (data) => request('/waiting-list', { method: 'POST', body: JSON.stringify(data) }),
  updateWaitingListEntry: (id, data) => request(`/waiting-list/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  recallWaitingListEntry: (id) => request(`/waiting-list/${id}/recall`, { method: 'POST' }),
  deleteWaitingListEntry: (id) => request(`/waiting-list/${id}`, { method: 'DELETE' }),

  // Chamber Assistants (Dropdown for Waiting List)
  getAssistants: () => request('/assistants'),
  createAssistant: (data) => request('/assistants', { method: 'POST', body: JSON.stringify(data) }),
  updateAssistant: (id, data) => request(`/assistants/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteAssistant: (id) => request(`/assistants/${id}`, { method: 'DELETE' }),

  // Announcements (Announcements)
  getAnnouncements: () => request('/announcements'),
  createAnnouncement: (data) => request('/announcements', { method: 'POST', body: JSON.stringify(data) }),
  deleteAnnouncement: (id) => request(`/announcements/${id}`, { method: 'DELETE' }),

  // Advocate Profile & Auth Settings
  getAdvocateProfile: () => request('/advocate-profile'),
  updateAdvocateProfile: async (data) => {
    const res = await authFetch(`${API_BASE}/advocate-profile`, {
      method: 'PUT',
      body: JSON.stringify(data),
    })
    return res.json()
  },
  updateAdvocatePassword: async (data) => {
    const res = await authFetch(`${API_BASE}/advocate-password`, {
      method: 'PUT',
      body: JSON.stringify(data),
    })
    return res.json()
  },
  login: async (data) => {
    const res = await fetch(`${API_BASE}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    })
    return res.json()
  },
}
