insert into public.auctions (id, title, image_url, starting_bid, bid_target, prize_value) values
  ('boxer-150', 'Win a Boxer 150 Motorbike', 'https://images.unsplash.com/photo-1558981806-ec527fa84c39?w=1200&q=85', 100, 50, 240000),
  ('toyota-vitz', 'Win a Toyota Vitz', 'https://images.unsplash.com/photo-1549317661-bd32c8ce0db2?w=1200&q=85', 700, 50, 1000000),
  ('cash-500k', 'Win KSh 500,000 Cash', 'https://images.unsplash.com/photo-1579621970563-ebec7560ff3e?w=1200&q=85', 80, 50, 500000),
  ('vr-headset', 'Win a VR Headset', 'https://images.unsplash.com/photo-1622979135225-d2ba269cf1ac?w=1200&q=85', 100, 50, 75000),
  ('mombasa-vacation', 'Win a Vacation to Mombasa', 'https://images.unsplash.com/photo-1500375592092-40eb2168fd21?w=1200&q=85', 200, 50, 80000),
  ('jbl-home-speaker', 'Win a JBL Home Speaker', 'https://images.unsplash.com/photo-1608043152269-423dbba4e7e1?w=1200&q=85', 100, 50, 45000)
on conflict (id) do nothing;

insert into public.auction_rounds (auction_id, round_number)
select id, 1
from public.auctions
where id in ('boxer-150', 'toyota-vitz', 'cash-500k', 'vr-headset', 'mombasa-vacation', 'jbl-home-speaker')
on conflict (auction_id, round_number) do nothing;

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
  v_auction public.auctions%rowtype;
  v_remaining numeric(14, 2);
  v_after integer;
  v_min numeric(14, 2);
  v_max numeric(14, 2);
  v_hash numeric;
begin
  select * into v_auction from public.auctions a where a.id = p_auction_id;
  if not found then raise exception 'Auction is unavailable.'; end if;
  if v_auction.prize_value is null or v_auction.starting_bid > 0 then
    return v_auction.starting_bid + p_count + 1;
  end if;
  v_remaining := v_auction.prize_value - p_total;
  v_after := v_auction.bid_target - p_count - 1;
  v_min := greatest(50, v_remaining - (199 * v_after));
  v_max := least(199, v_remaining - (50 * v_after));
  if p_count >= v_auction.bid_target or v_min > v_max then
    raise exception 'Auction entry pricing is misconfigured.';
  end if;
  v_hash := abs(hashtextextended(p_auction_id || '-' || p_round || '-' || p_count, 0)::numeric);
  return v_min + mod(v_hash, v_max - v_min + 1);
end;
$$;
revoke all on function public.auction_next_entry_amount(text, integer, integer, numeric) from public, anon, authenticated;
