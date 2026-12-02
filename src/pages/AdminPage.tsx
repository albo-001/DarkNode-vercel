import { useMemo, useState, type FormEvent } from 'react'
import { Check, LoaderCircle, RefreshCw, ShieldAlert } from 'lucide-react'
import {
  loadBackendAdminData,
  markBackendWithdrawalSuccessful,
  setBackendAdminWalletBalance,
  type AdminTableData,
  type AdminTableName,
} from '../lib/backend'

const tableLabels: Record<AdminTableName, string> = {
  profiles: 'Profiles',
  wallets: 'Wallets',
  wallet_transactions: 'Wallet transactions',
  investment_positions: 'Investment positions',
  investment_assets: 'Investment assets',
  auctions: 'Auctions',
  auction_rounds: 'Auction rounds',
  auction_entries: 'Auction entries',
  auction_results: 'Auction results',
  referral_rewards: 'Referral rewards',
  reward_events: 'Reward events',
  platform_ledger: 'Platform ledger',
  payment_requests: 'Payment requests',
  loan_applications: 'Loan applications',
  paystack_mpesa_deposits: 'Paystack M-Pesa deposits',
}

const emptyRows: Record<string, unknown>[] = []

function formatValue(value: unknown): string {
  if (value === null || value === undefined) return '-'
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

export default function AdminPage() {
  const [enteredKey, setEnteredKey] = useState('')
  const [accessKey, setAccessKey] = useState('')
  const [keyAccepted, setKeyAccepted] = useState(false)
  const [loading, setLoading] = useState(false)
  const [updatingPaymentRequestId, setUpdatingPaymentRequestId] = useState<string | null>(null)
  const [updatingWalletUserId, setUpdatingWalletUserId] = useState<string | null>(null)
  const [walletBalanceDrafts, setWalletBalanceDrafts] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [data, setData] = useState<AdminTableData | null>(null)
  const [selectedTable, setSelectedTable] = useState<AdminTableName>('profiles')

  const loadData = async (key: string) => {
    setLoading(true)
    setError('')
    try {
      const loadedData = await loadBackendAdminData(key)
      setData(loadedData)
      setWalletBalanceDrafts({})
      setAccessKey(key)
      setKeyAccepted(true)
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load backend data.')
    } finally {
      setLoading(false)
    }
  }

  const rows = data?.[selectedTable] ?? emptyRows
  const isPaymentRequests = selectedTable === 'payment_requests'
  const isWallets = selectedTable === 'wallets'
  const columns = useMemo(() => {
    const names = new Set<string>()
    for (const row of rows) for (const key of Object.keys(row)) names.add(key)
    return Array.from(names)
  }, [rows])

  const markWithdrawalSuccessful = async (row: Record<string, unknown>) => {
    if (typeof row.id !== 'string') {
      setError('This payment request has no valid ID.')
      return
    }
    if (!window.confirm('Only mark this withdrawal successful after you have paid it. Continue?')) return

    setUpdatingPaymentRequestId(row.id)
    setError('')
    try {
      await markBackendWithdrawalSuccessful(accessKey, row.id)
      setData((current) => current && ({
        ...current,
        payment_requests: current.payment_requests.map((request) => request.id === row.id
          ? { ...request, status: 'success', reviewed_at: new Date().toISOString() }
          : request),
      }))
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : 'Could not update the payment request.')
    } finally {
      setUpdatingPaymentRequestId(null)
    }
  }

  const saveWalletBalance = async (row: Record<string, unknown>) => {
    if (typeof row.user_id !== 'string') {
      setError('This wallet has no valid user ID.')
      return
    }

    const userId = row.user_id
    const balanceText = walletBalanceDrafts[userId] ?? String(row.balance ?? '')
    const balance = Number(balanceText)
    if (!balanceText.trim() || !Number.isFinite(balance) || balance < 0 || balance > 999999999999.99) {
      setError('Enter a wallet balance between 0 and 999999999999.99.')
      return
    }

    const previousBalance = Number(row.balance)
    if (!Number.isFinite(previousBalance)) {
      setError('The current wallet balance is invalid.')
      return
    }
    if (balance === previousBalance) {
      setWalletBalanceDrafts((current) => ({ ...current, [userId]: previousBalance.toFixed(2) }))
      return
    }
    if (!window.confirm(
      `Set this wallet balance from ${previousBalance.toFixed(2)} to ${balance.toFixed(2)}? The difference will be recorded in wallet transactions.`,
    )) return

    setUpdatingWalletUserId(userId)
    setError('')
    try {
      const update = await setBackendAdminWalletBalance(accessKey, userId, previousBalance, balance)
      setData((current) => current && ({
        ...current,
        wallets: current.wallets.map((wallet) => wallet.user_id === userId
          ? { ...wallet, balance: update.balance, updated_at: update.updatedAt }
          : wallet),
        wallet_transactions: update.transaction
          ? [{
            id: update.transaction.id,
            user_id: userId,
            category: update.transaction.category,
            description: update.transaction.description,
            amount: update.transaction.amount,
            created_at: update.transaction.createdAt,
            reference_id: null,
          }, ...current.wallet_transactions]
          : current.wallet_transactions,
      }))
      setWalletBalanceDrafts((current) => ({ ...current, [userId]: update.balance.toFixed(2) }))
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : 'Could not update the wallet balance.')
    } finally {
      setUpdatingWalletUserId(null)
    }
  }

  if (!keyAccepted) {
    const unlock = (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault()
      void loadData(enteredKey)
    }

    return (
      <section className="page-content admin-page">
        <form className="admin-key-card" onSubmit={unlock}>
          <ShieldAlert size={30} />
          <h1>Admin access</h1>
          <p>Enter the admin key to continue.</p>
          <input
            className="admin-key-input"
            type="password"
            value={enteredKey}
            onChange={(event) => setEnteredKey(event.target.value)}
            placeholder="Admin key"
            autoComplete="off"
            autoFocus
          />
          {error && <div className="admin-error" role="alert">{error}</div>}
          <button className="primary-button" type="submit" disabled={loading}>
            {loading ? <><LoaderCircle className="spin" size={16} /> Checking key…</> : 'Unlock dashboard'}
          </button>
        </form>
      </section>
    )
  }

  return (
    <section className="page-content admin-page">
      <header className="page-heading admin-heading">
        <div>
          <p className="admin-eyebrow">Secure dashboard</p>
          <h1>Admin dashboard</h1>
          <p>Backend database records</p>
        </div>
        <button className="secondary-button" type="button" disabled={loading} onClick={() => void loadData(accessKey)}>
          <RefreshCw className={loading ? 'spin' : ''} size={16} />
          {loading ? <LoaderCircle className="spin" size={16} /> : 'Refresh'}
        </button>
      </header>

      {error && <div className="admin-error" role="alert">{error}</div>}

      <div className="admin-table-tabs" role="tablist" aria-label="Backend tables">
        {(Object.keys(tableLabels) as AdminTableName[]).map((tableName) => (
          <button
            key={tableName}
            type="button"
            role="tab"
            aria-selected={selectedTable === tableName}
            className={selectedTable === tableName ? 'active' : ''}
            onClick={() => setSelectedTable(tableName)}
          >
            {tableLabels[tableName]}
            {data ? <span>{data[tableName].length}</span> : null}
          </button>
        ))}
      </div>

      <div className="admin-table-card">
        <div className="admin-table-title">
          <h2>{tableLabels[selectedTable]}</h2>
          <span>{rows.length} rows</span>
        </div>
        {loading && !data ? (
          <div className="admin-loading"><LoaderCircle className="spin" size={22} /> Loading backend data…</div>
        ) : rows.length === 0 ? (
          <div className="empty-state"><strong>No records</strong></div>
        ) : (
          <div className="admin-table-scroll">
            <table className="admin-table">
              <thead>
                <tr>
                  {columns.map((column) => <th key={column}>{column}</th>)}
                  {(isPaymentRequests || isWallets) && <th>Action</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, rowIndex) => {
                  const walletUserId = typeof row.user_id === 'string' ? row.user_id : null
                  return (
                    <tr key={rowIndex}>
                      {columns.map((column) => (
                        <td key={column} title={formatValue(row[column])}>
                          {isWallets && column === 'balance' && walletUserId !== null ? (
                            <input
                              className="admin-balance-input"
                              type="number"
                              min="0"
                              max="999999999999.99"
                              step="0.01"
                              aria-label={`Set wallet balance for ${walletUserId}`}
                              value={walletBalanceDrafts[walletUserId] ?? String(row.balance ?? '')}
                              onChange={(event) => setWalletBalanceDrafts((current) => ({
                                ...current,
                                [walletUserId]: event.target.value,
                              }))}
                            />
                          ) : formatValue(row[column])}
                        </td>
                      ))}
                      {isPaymentRequests && (
                        <td className="admin-action-cell">
                          {row.request_type === 'withdraw' && row.status === 'pending' ? (
                            <button
                              className="admin-success-button"
                              type="button"
                              aria-label="Mark withdrawal successful"
                              title="Mark paid withdrawal as successful"
                              disabled={updatingPaymentRequestId !== null}
                              onClick={() => void markWithdrawalSuccessful(row)}
                            >
                              {updatingPaymentRequestId === row.id
                                ? <LoaderCircle className="spin" size={16} />
                                : <Check size={17} />}
                            </button>
                          ) : row.request_type === 'withdraw' && row.status === 'success' ? (
                            <span className="admin-success-status"><Check size={15} /> Success</span>
                          ) : '-'}
                        </td>
                      )}
                      {isWallets && (
                        <td className="admin-action-cell">
                          <button
                            className="admin-success-button"
                            type="button"
                            aria-label="Save wallet balance"
                            title="Save balance and record the adjustment"
                            disabled={updatingWalletUserId !== null || walletUserId === null}
                            onClick={() => void saveWalletBalance(row)}
                          >
                            {walletUserId !== null && updatingWalletUserId === walletUserId
                              ? <LoaderCircle className="spin" size={16} />
                              : <Check size={17} />}
                          </button>
                        </td>
                      )}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  )
}
