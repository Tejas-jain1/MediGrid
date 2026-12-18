const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || '').trim().replace(/\/$/, '');
const SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

export const API_BASE = (
  import.meta.env.VITE_API_BASE_URL ||
  (SUPABASE_URL ? `${SUPABASE_URL}/functions/v1/api` : '/api')
).replace(/\/$/, '');

export function getStoredToken() {
  try {
    return localStorage.getItem('medigrid-token') || sessionStorage.getItem('medigrid-token') || '';
  } catch {
    return '';
  }
}

export function getStoredRefreshToken() {
  try {
    return (
      localStorage.getItem('medigrid-refresh-token') ||
      sessionStorage.getItem('medigrid-refresh-token') ||
      ''
    );
  } catch {
    return '';
  }
}

export function setStoredToken(token, rememberMe = true, refreshToken = undefined) {
  try {
    localStorage.removeItem('medigrid-token');
    sessionStorage.removeItem('medigrid-token');
    if (refreshToken !== undefined) {
      localStorage.removeItem('medigrid-refresh-token');
      sessionStorage.removeItem('medigrid-refresh-token');
    }
    if (token) {
      const storage = rememberMe ? localStorage : sessionStorage;
      storage.setItem('medigrid-token', token);
      if (refreshToken) {
        storage.setItem('medigrid-refresh-token', refreshToken);
      }
    }
  } catch {
    // ignore storage errors
  }
}

async function request(path, options = {}) {
  const token = getStoredToken();
  const res = await fetch(`${API_BASE}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(SUPABASE_ANON_KEY ? { apikey: SUPABASE_ANON_KEY } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
    ...options,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.approvalStatus = data.approvalStatus;
    err.verificationStatus = data.verificationStatus;
    err.rejectionReason = data.rejectionReason;
    throw err;
  }
  return data;
}

export const api = {
  // Health & Auth
  getHealth: () => request('/health'),
  getDemoAccounts: () => request('/auth/demo-accounts'),
  login: (payload) => request('/auth/login', { method: 'POST', body: JSON.stringify(payload) }),
  register: (payload) => request('/auth/register', { method: 'POST', body: JSON.stringify(payload) }),
  logout: () => request('/auth/logout', { method: 'POST' }),
  forgotPassword: (email) =>
    request('/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) }),
  resetPassword: (payload) =>
    request('/auth/reset-password', { method: 'POST', body: JSON.stringify(payload) }),
  getMe: () => request('/auth/me'),

  // Profile & Super Admin User Management
  getPublicPhcs: () => request('/phcs/public'),
  getProfile: () => request('/users/profile'),
  updateProfile: (payload) =>
    request('/users/profile', { method: 'PATCH', body: JSON.stringify(payload) }),
  changePassword: (payload) =>
    request('/users/change-password', { method: 'POST', body: JSON.stringify(payload) }),
  getAdminSummary: () => request('/users/admin/summary'),
  getUsers: () => request('/users'),
  getPendingUsers: () => request('/users/pending'),
  approveUser: (id, payload = {}) =>
    request(`/users/${id}/approve`, { method: 'POST', body: JSON.stringify(payload) }),
  rejectUser: (id, reason = '') =>
    request(`/users/${id}/reject`, { method: 'POST', body: JSON.stringify({ reason }) }),
  suspendUser: (id, reason = '') =>
    request(`/users/${id}/suspend`, { method: 'POST', body: JSON.stringify({ reason }) }),
  reactivateUser: (id, reason = '') =>
    request(`/users/${id}/reactivate`, { method: 'POST', body: JSON.stringify({ reason }) }),
  updateUserAssignment: (id, payload) =>
    request(`/users/${id}/assignment`, { method: 'PATCH', body: JSON.stringify(payload) }),

  // Dashboard & Core Analytics
  getDashboard: (scenario = 'baseline') => request(`/dashboard?scenario=${scenario}`),
  getDashboardStats: (scenario = 'baseline') => request(`/dashboard/stats?scenario=${scenario}`),
  getDashboardAlerts: (scenario = 'baseline') => request(`/dashboard/alerts?scenario=${scenario}`),
  getDashboardStockSummary: (scenario = 'baseline') =>
    request(`/dashboard/stock-summary?scenario=${scenario}`),
  resetDemo: () => request('/dashboard/reset-demo', { method: 'POST' }),

  // PHCs
  getPhcs: (scenario = 'baseline') => request(`/phcs?scenario=${scenario}`),
  getPhcDetail: (id, scenario = 'baseline') => request(`/phcs/${id}?scenario=${scenario}`),
  getPhcInventory: (id, scenario = 'baseline') =>
    request(`/phcs/${id}/inventory?scenario=${scenario}`),
  createPhc: (payload) =>
    request('/phcs', { method: 'POST', body: JSON.stringify(payload) }),
  updatePhc: (id, payload) =>
    request(`/phcs/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deletePhc: (id) => request(`/phcs/${id}`, { method: 'DELETE' }),

  // Medicines & Batches
  getMedicines: (scenario = 'baseline') => request(`/medicines?scenario=${scenario}`),
  getMedicineDetail: (id, scenario = 'baseline') =>
    request(`/medicines/${id}?scenario=${scenario}`),
  createMedicine: (payload) =>
    request('/medicines', { method: 'POST', body: JSON.stringify(payload) }),
  updateMedicine: (id, payload) =>
    request(`/medicines/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deleteMedicine: (id) => request(`/medicines/${id}`, { method: 'DELETE' }),

  getBatches: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/batches${qs ? `?${qs}` : ''}`);
  },
  getBatchesExpiry: () => request('/batches/expiry'),
  getBatchDetail: (id) => request(`/batches/${id}`),
  createBatch: (payload) =>
    request('/batches', { method: 'POST', body: JSON.stringify(payload) }),
  updateBatch: (id, payload) =>
    request(`/batches/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),

  // Expiry & Forecasting
  getExpiryReport: (scenario = 'baseline') => request(`/expiry?scenario=${scenario}`),
  getExpirySummary: (scenario = 'baseline') => request(`/expiry/summary?scenario=${scenario}`),
  getBatchExpiryDetail: (batchId, scenario = 'baseline') =>
    request(`/expiry/${batchId}?scenario=${scenario}`),
  getConsumption: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/consumption${qs ? `?${qs}` : ''}`);
  },
  logConsumption: (payload) =>
    request('/consumption', { method: 'POST', body: JSON.stringify(payload) }),
  getForecasts: (scenario = 'baseline') => request(`/forecasts?scenario=${scenario}`),
  getForecastDetail: (phcId, medicineId, scenario = 'baseline') =>
    request(`/forecasts/${phcId}/${medicineId}?scenario=${scenario}`),

  // Redistribution & AI
  getRedistributions: (scenario = 'baseline') => request(`/redistributions?scenario=${scenario}`),
  recommendRedistributions: (scenario = 'baseline') =>
    request('/redistributions/recommend', {
      method: 'POST',
      body: JSON.stringify({ scenario }),
    }),
  approveRedistribution: (id) =>
    request(`/redistributions/${encodeURIComponent(id)}/approve`, { method: 'POST' }),
  rejectRedistribution: (id, reason = '') =>
    request(`/redistributions/${encodeURIComponent(id)}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  executeRedistributionById: (id, reason = '') =>
    request(`/redistributions/${encodeURIComponent(id)}/execute`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  getRedistributionHistory: (scenario = 'baseline') =>
    request(`/redistributions/history?scenario=${scenario}`),
  executeTransfer: (payload) =>
    request('/redistributions/execute', { method: 'POST', body: JSON.stringify(payload) }),
  dismissTransfer: (payload) =>
    request('/redistributions/dismiss', { method: 'POST', body: JSON.stringify(payload) }),
  explainWithAi: (contextType, payload, opts = {}) =>
    request('/ai/explain', {
      method: 'POST',
      body: JSON.stringify({ contextType, payload, ...opts }),
    }),

  // Requirements & Surplus Offers
  getRequirements: (scope = 'all') => request(`/requirements?scope=${scope}`),
  createRequirement: (payload) =>
    request('/requirements', { method: 'POST', body: JSON.stringify(payload) }),
  updateRequirement: (id, payload) =>
    request(`/requirements/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  cancelRequirement: (id) =>
    request(`/requirements/${id}/cancel`, { method: 'POST' }),

  getOffers: (scope = 'all') => request(`/offers?scope=${scope}`),
  createOffer: (payload) =>
    request('/offers', { method: 'POST', body: JSON.stringify(payload) }),
  updateOffer: (id, payload) =>
    request(`/offers/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  cancelOffer: (id) => request(`/offers/${id}/cancel`, { method: 'POST' }),

  // Matching & Exchange Workflow
  getExchanges: () => request('/exchanges'),
  sendExchangeRequest: (matchId, requestedQuantity) =>
    request(`/exchanges/matches/${matchId}/request`, {
      method: 'POST',
      body: JSON.stringify({ requestedQuantity }),
    }),
  acceptExchange: (id) => request(`/exchanges/${id}/accept`, { method: 'POST' }),
  rejectExchange: (id, reason = '') =>
    request(`/exchanges/${id}/reject`, { method: 'POST', body: JSON.stringify({ reason }) }),
  cancelExchange: (id) => request(`/exchanges/${id}/cancel`, { method: 'POST' }),
  requestExchangeApproval: (id) =>
    request(`/exchanges/${id}/request-approval`, { method: 'POST' }),
  approveExchange: (id) => request(`/exchanges/${id}/approve`, { method: 'POST' }),
  dispatchExchange: (id) => request(`/exchanges/${id}/dispatch`, { method: 'POST' }),
  receiveExchange: (id) => request(`/exchanges/${id}/receive`, { method: 'POST' }),

  // Notifications & Audit
  getNotifications: () => request('/notifications'),
  markNotificationRead: (id) => request(`/notifications/${id}/read`, { method: 'PATCH' }),
  markAllNotificationsRead: () => request('/notifications/read-all', { method: 'PATCH' }),
  getAuditLogs: () => request('/audit'),
};
