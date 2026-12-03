update public.auctions
set bid_target = round(prize_value / starting_bid)::integer
where id in ('boxer-150', 'toyota-vitz', 'cash-500k', 'vr-headset', 'mombasa-vacation', 'jbl-home-speaker')
  and starting_bid > 0
  and prize_value is not null;

create or replace function public.auction_next_entry_amount(
  p_auction_id text,
  p_round integer,
  p_count integer,
  p_total numeric
)
returns numeric
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_starting_bid numeric(14, 2);
  v_prize_value numeric(14, 2);
  v_bid_target integer;
  v_remaining numeric(14, 2);
  v_after integer;
  v_min numeric(14, 2);
  v_max numeric(14, 2);
  v_hash numeric;
begin
  select a.starting_bid, a.prize_value, a.bid_target
  into v_starting_bid, v_prize_value, v_bid_target
  from public.auctions a
  where a.id = p_auction_id;
  if not found then raise exception 'Auction is unavailable.'; end if;
  if v_prize_value is null then
    return v_starting_bid + p_count + 1;
  end if;
  if v_starting_bid > 0 then
    return v_starting_bid;
  end if;
  v_remaining := v_prize_value - p_total;
  v_after := v_bid_target - p_count - 1;
  v_min := greatest(50, v_remaining - (199 * v_after));
  v_max := least(199, v_remaining - (50 * v_after));
  if p_count >= v_bid_target or v_min > v_max then
    raise exception 'Auction entry pricing is misconfigured.';
  end if;
  v_hash := abs(hashtextextended(p_auction_id || '-' || p_round || '-' || p_count, 0)::numeric);
  return v_min + mod(v_hash, v_max - v_min + 1);
end;
$$;
revoke all on function public.auction_next_entry_amount(text, integer, integer, numeric) from public, anon, authenticated;
