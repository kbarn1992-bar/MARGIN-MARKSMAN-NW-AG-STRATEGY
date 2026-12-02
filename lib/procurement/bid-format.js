// THE BID FORMAT, carried over from the AIO "Prices & bids" module (BidPortal.jsx,
// PlanningBidRounds.jsx, functions/bidLinks.js) so every client gets the same bid process:
//
//   Bid list     one line per product for the season: name, class, active ingredient,
//                volume needed, on hand, volume unit, optional commit override.
//   Bid round    title vendors see, prices-due date, message, which lines, open/closed,
//                awards published or not.
//   Vendor link  one private no-login link per vendor (random code, can be turned off).
//                The vendor sees only the round's products, the forecast volume
//                (need - on hand) and the unit, never other vendors or prices.
//   Quote        per product: price, the vendor's own unit, optional discount %, note,
//                alternative product. Editable until the round closes or the due date passes.
//   Awards       one seller per product; once published, each vendor's link shows only
//                what was awarded to them, at the committed volume
//                (commit, else (need - on hand) x 95%).

export const BID_FORMAT_VERSION = 'aio-1';

export const CLASSES = [
  'Herbicide',
  'Fungicide',
  'Insecticide',
  'Nematicide',
  'Seed Treat',
  'Adjuvant',
  'Growth Regulator',
  'Rodenticide',
  'Dry Fert',
  'Liquid Fert',
  'Fumigant',
  'Seed',
  'Custom operation',
  'Other',
];

// Units a vendor can price in. "floz" is a liquid ounce, "oz" a dry ounce.
export const UNITS = ['gal', 'qt', 'pt', 'floz', 'lb', 'oz', 'ton', 'each', 'acre'];

export const UNIT_LABEL = { gal: 'gal', qt: 'qt', pt: 'pt', floz: 'fl oz', lb: 'lb', oz: 'oz', ton: 'ton', each: 'each', acre: 'acre' };

// Share of the forecast volume committed when awarding, unless a line has its own number.
export const COMMIT_FACTOR = 0.95;

export const DEFAULT_ROUND_MESSAGE = 'Please quote your best price for the products below. Volumes are our forecast for the season.';
