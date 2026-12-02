const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-supabase-api-version',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
}

const tableNames = [
  'profiles',
  'wallets',
  'wallet_transactions',
  'investment_positions',
  'investment_assets',
  'auctions',
  'auction_rounds',
  'auction_entries',
  'auction_results',
  'referral_rewards',
  'reward_events',
  'platform_ledger',
  'payment_requests',
  'loan_applications',
  'paystack_mpesa_deposits',
] as const

class HttpError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders })
}

function requiredEnv(name: string): string {
  const value = Deno.env.get(name)?.trim()
  if (!value) throw new HttpError(`${name} is not configured for the admin dashboard.`, 500)
  return value
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

async function keysMatch(provided: string, expected: string): Promise<boolean> {
  const encoder = new TextEncoder()
  const providedHash = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(provided)))
  const expectedHash = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(expected)))
  let difference = 0
  for (let index = 0; index < providedHash.length; index += 1) {
    difference |= providedHash[index] ^ expectedHash[index]
  }
  return difference === 0
}

async function markWithdrawalSuccessful(
  requestId: string,
  baseUrl: string,
  serviceRoleKey: string,
): Promise<Record<string, unknown>> {
  const url = new URL('/rest/v1/payment_requests', baseUrl)
  url.searchParams.set('id', `eq.${requestId}`)
  url.searchParams.set('request_type', 'eq.withdraw')
  url.searchParams.set('status', 'eq.pending')
  url.searchParams.set('select', 'id,status,reviewed_at')

  const response = await fetch(url, {
    method: 'PATCH',
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: JSON.stringify({ status: 'success', reviewed_at: new Date().toISOString() }),
  })
  const result: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const message = isRecord(result) && typeof result.message === 'string'
      ? result.message
      : `Database returned ${response.statusText || 'an error'} while updating the payment request.`
    throw new HttpError(message, 502)
  }
  if (!Array.isArray(result) || !isRecord(result[0])) {
    throw new HttpError('This withdrawal is no longer pending, or the request ID is invalid. Refresh the dashboard.', 409)
  }
  return result[0]
}

async function setWalletBalance(
  userId: string,
  expectedBalance: number,
  balance: number,
  baseUrl: string,
  serviceRoleKey: string,
): Promise<Record<string, unknown>> {
  const response = await fetch(new URL('/rest/v1/rpc/admin_set_wallet_balance', baseUrl), {
    method: 'POST',
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      p_user_id: userId,
      p_expected_balance: expectedBalance,
      p_balance: balance,
    }),
  })
  const result: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const message = isRecord(result) && typeof result.message === 'string'
      ? result.message
      : `Database returned ${response.statusText || 'an error'} while updating the wallet.`
    throw new HttpError(message, 502)
  }
  if (!Array.isArray(result) || !isRecord(result[0])) {
    throw new HttpError('The wallet update returned an invalid response.', 502)
  }
  return result[0]
}

async function loadTable(tableName: string, baseUrl: string, serviceRoleKey: string): Promise<Record<string, unknown>[]> {
  const rows: Record<string, unknown>[] = []
  const pageSize = 1000
  for (let offset = 0; ; offset += pageSize) {
    const url = new URL(`/rest/v1/${tableName}`, baseUrl)
    url.searchParams.set('select', '*')
    const response = await fetch(url, {
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
        'Range-Unit': 'items',
        Range: `${offset}-${offset + pageSize - 1}`,
      },
    })
    const body: unknown = await response.json().catch(() => null)
    if (!response.ok || !Array.isArray(body)) {
      throw new HttpError(`Could not load ${tableName}: ${response.statusText || 'database request failed'}`, 502)
    }
    rows.push(...body as Record<string, unknown>[])
    if (body.length < pageSize) return rows
  }
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return jsonResponse({ error: 'Method not allowed.' }, 405)

  try {
    const body: unknown = await request.json().catch(() => null)
    if (!isRecord(body) || typeof body.accessKey !== 'string') {
      throw new HttpError('Enter the admin key.', 401)
    }

    const expectedKey = requiredEnv('ADMIN_ACCESS_KEY')
    if (!await keysMatch(body.accessKey, expectedKey)) throw new HttpError('Incorrect admin key.', 401)

    const baseUrl = requiredEnv('SUPABASE_URL').replace(/\/$/, '')
    const serviceRoleKey = requiredEnv('SUPABASE_SERVICE_ROLE_KEY')
    if (body.action === 'mark_withdrawal_success') {
      if (typeof body.requestId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.requestId)) {
        throw new HttpError('A valid payment request ID is required.', 400)
      }
      const request = await markWithdrawalSuccessful(body.requestId, baseUrl, serviceRoleKey)
      return jsonResponse(request)
    }
    if (body.action === 'set_wallet_balance') {
      if (typeof body.userId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.userId)) {
        throw new HttpError('A valid wallet user ID is required.', 400)
      }
      if (typeof body.balance !== 'number' && typeof body.balance !== 'string') {
        throw new HttpError('Enter a wallet balance between 0 and 999999999999.99.', 400)
      }
      const balance = Number(body.balance)
      if (String(body.balance).trim() === '' || !Number.isFinite(balance) || balance < 0 || balance > 999999999999.99) {
        throw new HttpError('Enter a wallet balance between 0 and 999999999999.99.', 400)
      }
      if (typeof body.expectedBalance !== 'number' && typeof body.expectedBalance !== 'string') {
        throw new HttpError('Refresh the dashboard to load the current wallet balance before editing.', 400)
      }
      const expectedBalance = Number(body.expectedBalance)
      if (
        String(body.expectedBalance).trim() === ''
        || !Number.isFinite(expectedBalance)
        || expectedBalance < 0
        || expectedBalance > 999999999999.99
      ) {
        throw new HttpError('The current wallet balance is invalid. Refresh the dashboard and try again.', 400)
      }
      const wallet = await setWalletBalance(body.userId, expectedBalance, balance, baseUrl, serviceRoleKey)
      return jsonResponse(wallet)
    }
    if (body.action !== undefined && body.action !== 'load') {
      throw new HttpError('Unknown admin dashboard action.', 400)
    }
    const tables = await Promise.all(tableNames.map(async (tableName) => [
      tableName,
      await loadTable(tableName, baseUrl, serviceRoleKey),
    ] as const))
    return jsonResponse(Object.fromEntries(tables))
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 500
    const message = error instanceof Error ? error.message : 'Unexpected admin dashboard error.'
    if (status === 500) console.error('Admin dashboard request failed.', error)
    return jsonResponse({ error: message }, status)
  }
})
