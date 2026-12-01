import { supabase } from '../lib/supabase'

async function portalCrypto(action, clientId, values) {
  if (!clientId) throw new Error('Portal şifreleme işlemi için müşteri kimliği gerekli.')
  const { data: { session } } = await supabase.auth.getSession()
  if (!session?.access_token) throw new Error('Portal şifreleme işlemi için oturum gerekli.')
  const response = await fetch('/api/portal-crypto', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
    body: JSON.stringify({ action, clientId, values })
  })
  const result = await response.json().catch(() => ({}))
  if (!response.ok || result.ok !== true) throw new Error(result.error || 'Portal şifreleme servisi kullanılamıyor.')
  return result.values || {}
}

export async function encryptCredentials(creds, clientId) {
  return portalCrypto('encrypt', clientId, creds)
}

export async function decryptCredentials(creds, clientId) {
  return portalCrypto('decrypt', clientId, creds)
}
