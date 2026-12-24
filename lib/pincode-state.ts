/**
 * States served by an Indian PIN code, from its leading digits. A few prefixes
 * cross a state border, so the answer is a list. Used to stop a buyer avoiding
 * a state rule by typing another state; it is not an address validator.
 */
const STATES_BY_PREFIX: ReadonlyArray<[RegExp, readonly string[]]> = [
  [/^11/, ['Delhi']],
  [/^1[23]/, ['Haryana']],
  [/^160/, ['Chandigarh', 'Punjab', 'Haryana']],
  [/^1[456]/, ['Punjab']],
  [/^17/, ['Himachal Pradesh']],
  [/^194/, ['Ladakh']],
  [/^1[89]/, ['Jammu and Kashmir']],
  [/^2[46]/, ['Uttar Pradesh', 'Uttarakhand']],
  [/^2/, ['Uttar Pradesh']],
  [/^3[0-4]/, ['Rajasthan']],
  [/^(396|362)/, ['Gujarat', 'Dadra and Nagar Haveli and Daman and Diu']],
  [/^3[6-9]/, ['Gujarat']],
  [/^403/, ['Goa']],
  [/^4[0-4]/, ['Maharashtra']],
  [/^4[5-8]/, ['Madhya Pradesh']],
  [/^49/, ['Chhattisgarh']],
  [/^50/, ['Telangana']],
  [/^533/, ['Andhra Pradesh', 'Puducherry']],
  [/^5[1-3]/, ['Andhra Pradesh']],
  [/^5[6-9]/, ['Karnataka']],
  [/^60[579]/, ['Tamil Nadu', 'Puducherry']],
  [/^6[0-4]/, ['Tamil Nadu']],
  [/^673/, ['Kerala', 'Puducherry']],
  [/^682/, ['Kerala', 'Lakshadweep']],
  [/^6[7-9]/, ['Kerala']],
  [/^737/, ['Sikkim']],
  [/^744/, ['Andaman and Nicobar Islands']],
  [/^7[0-4]/, ['West Bengal']],
  [/^7[5-7]/, ['Odisha']],
  [/^78/, ['Assam']],
  [/^79[0-2]/, ['Arunachal Pradesh']],
  [/^79[34]/, ['Meghalaya']],
  [/^795/, ['Manipur']],
  [/^796/, ['Mizoram']],
  [/^79[78]/, ['Nagaland']],
  [/^799/, ['Tripura']],
  [/^8[1-3]/, ['Bihar', 'Jharkhand']],
  [/^8[045]/, ['Bihar']],
]

const STATE_ALIASES: Record<string, string> = {
  'new delhi': 'delhi',
  orissa: 'odisha',
  pondicherry: 'puducherry',
  uttaranchal: 'uttarakhand',
}

/** Comparable form of a state name: case, '&', spacing and old names removed. */
export function normalizeStateName(state: string): string {
  const name = state.toLowerCase().replace(/&/g, ' and ').replace(/\s+/g, ' ').trim()
  return STATE_ALIASES[name] ?? name
}

/** Normalised names of the possible states; empty when the prefix is unknown. */
export function statesForPincode(pincode: string): string[] {
  const match = STATES_BY_PREFIX.find(([prefix]) => prefix.test(pincode))
  return match ? match[1].map(normalizeStateName) : []
}
