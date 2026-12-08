import axios from 'axios'

const baseURL = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000').replace(/\/$/, '')

const API = axios.create({
  baseURL,
  timeout: 20000,
})

export const getBackendStatus = async () => (await API.get('/api/status')).data
export const getNetwork = async () => (await API.get('/api/network')).data
export const getModelMetrics = async () => (await API.get('/api/model/metrics')).data
export const getLatestPredictions = async () =>
  (await API.get('/api/predictions/latest', { timeout: 180000 })).data
export const getLatestResults = async () =>
  (await API.get('/api/results/latest', { timeout: 180000 })).data
export const getResearchResults = async () => (await API.get('/api/research/results')).data
export const compareSimulation = async (request) =>
  (await API.post('/api/compare', request, { timeout: 180000 })).data
export const getNavigationStatus = async () =>
  (await API.get('/api/navigation/status', { timeout: 60000 })).data
export const getNavigationNetwork = async () =>
  (await API.get('/api/navigation/network', { timeout: 120000 })).data
export const searchNavigationLocations = async (query) =>
  (await API.get('/api/navigation/search', {
    params: { query },
    timeout: 20000,
  })).data
export const planCityRoute = async (request) =>
  (await API.post('/api/navigation/route', request, { timeout: 180000 })).data
export const simulateCityPlan = async (planId) =>
  (await API.post('/api/navigation/simulation', { plan_id: planId }, { timeout: 600000 })).data
export const deleteCityPlan = async (planId) =>
  (await API.delete(`/api/navigation/plan/${planId}`, { timeout: 20000 })).data

export function getErrorMessage(error) {
  const detail = error.response?.data?.detail
  if (Array.isArray(detail)) {
    return detail.map((item) => `${item.loc?.join('.') || 'request'}: ${item.msg}`).join('; ')
  }
  if (detail && typeof detail === 'object') return JSON.stringify(detail)
  return detail || error.message || 'The request could not be completed.'
}

export default API