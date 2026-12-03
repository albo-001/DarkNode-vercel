import assert from 'node:assert/strict'
import test from 'node:test'
import { auctions, getNextAuctionBid } from '../data.ts'

const fixedPriceAuctions = auctions.filter((auction) => auction.fixedBidAmount !== undefined)

test('fixed-price auction bid counts are the nearest whole count to the prize estimate', () => {
  for (const auction of fixedPriceAuctions) {
    assert.ok(auction.prizeValue !== undefined)
    assert.equal(auction.bidTarget, Math.round(auction.prizeValue / auction.fixedBidAmount))
    assert.ok(Math.abs(auction.bidTarget * auction.fixedBidAmount - auction.prizeValue) <= auction.fixedBidAmount / 2)
  }
})

test('fixed-price auctions charge the same amount for each bid', () => {
  for (const auction of fixedPriceAuctions) {
    assert.equal(getNextAuctionBid(auction, [{ amount: auction.fixedBidAmount }], 1), auction.fixedBidAmount)
  }
})
