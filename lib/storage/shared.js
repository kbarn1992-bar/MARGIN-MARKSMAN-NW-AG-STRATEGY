export const COLLECTIONS = ['fields', 'farmPoints', 'bidLines', 'bidRounds', 'bidLinks', 'quotes', 'pivots', 'schedules', 'activity'];

export function matches(record, where = {}) {
  return Object.entries(where).every(([key, value]) => record[key] === value);
}

export function assertCollection(name) {
  if (!COLLECTIONS.includes(name)) throw new Error(`Unknown collection "${name}"`);
}
