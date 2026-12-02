create or replace function public.admin_set_wallet_balance(
  p_user_id uuid,
  p_expected_balance numeric,
  p_balance numeric
)
returns table (
  user_id uuid,
  previous_balance numeric,
  balance numeric,
  adjustment_amount numeric,
  updated_at timestamptz,
  transaction_id uuid,
  transaction_category text,
  transaction_description text,
  transaction_created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_previous_balance numeric(14, 2);
  v_current_balance numeric(14, 2);
  v_balance numeric(14, 2);
  v_adjustment numeric(14, 2);
  v_updated_at timestamptz := now();
  v_transaction_id uuid;
  v_transaction_category text;
  v_transaction_description text;
  v_transaction_created_at timestamptz;
begin
  if p_user_id is null
    or p_expected_balance is null or p_expected_balance < 0 or p_expected_balance > 999999999999.99
    or p_balance is null or p_balance < 0 or p_balance > 999999999999.99 then
    raise exception 'Enter a wallet balance between 0 and 999999999999.99.';
  end if;

  v_previous_balance := round(p_expected_balance, 2);
  v_balance := round(p_balance, 2);
  select wallet.balance
    into v_current_balance
    from public.wallets as wallet
    where wallet.user_id = p_user_id
    for update;

  if not found then raise exception 'Wallet not found for this account.'; end if;
  if v_current_balance <> v_previous_balance then
    raise exception 'This wallet changed since you loaded it. Refresh the dashboard and try again.';
  end if;

  v_previous_balance := v_current_balance;
  v_adjustment := v_balance - v_previous_balance;
  update public.wallets
    set balance = v_balance, updated_at = v_updated_at
    where public.wallets.user_id = p_user_id;

  if v_adjustment <> 0 then
    v_transaction_category := case when v_adjustment > 0 then 'deposit' else 'withdraw' end;
    v_transaction_description := case
      when v_adjustment > 0 then 'Admin balance adjustment (credit)'
      else 'Admin balance adjustment (debit)'
    end;
    insert into public.wallet_transactions (
      user_id, category, description, amount
    ) values (
      p_user_id, v_transaction_category, v_transaction_description, v_adjustment
    )
    returning id, created_at into v_transaction_id, v_transaction_created_at;
  end if;

  return query select
    p_user_id,
    v_previous_balance,
    v_balance,
    v_adjustment,
    v_updated_at,
    v_transaction_id,
    v_transaction_category,
    v_transaction_description,
    v_transaction_created_at;
end;
$$;

revoke all on function public.admin_set_wallet_balance(uuid, numeric, numeric) from public, anon, authenticated;
grant execute on function public.admin_set_wallet_balance(uuid, numeric, numeric) to service_role;
