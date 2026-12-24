import * as storage from './storage';

const KEY = 'last_taxable_setting';

// One value for services and materials. Kept in memory too, so a form opened right after
// the other one changed it already starts from the new choice.
let lastTaxable = true;

storage
  .getItem(KEY)
  .then((value) => {
    if (value !== null) lastTaxable = value === 'true';
  })
  .catch((e) => console.error('Failed to load default taxable setting', e));

/** Taxable for a new service or material: whatever was chosen last time. */
export const getLastTaxable = () => lastTaxable;

export function rememberTaxable(value: boolean) {
  lastTaxable = value;
  storage.setItem(KEY, String(value)).catch((e) => console.error('Failed to save taxable setting', e));
}
