import type { Call } from '@telnyx/react-voice-commons-sdk';
import { API_URL } from '../constants/Config';

export function formatPhoneForDisplay(number: string): string {
  const digits = number.replace(/\D/g, '');
  const national = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits.length === 10 ? digits : null;
  if (!national) return number;
  return `+1 (${national.slice(0, 3)}) ${national.slice(3, 6)}-${national.slice(6)}`;
}

export function customerNumberOf(call: Call): string | null {
  const header = call.inviteCustomHeaders?.find((h) => h.name.toLowerCase() === 'x-customer-number');
  return header?.value || call.callerNumber || null;
}

export async function findCustomerName(number: string, authToken: string): Promise<string | null> {
  try {
    const response = await fetch(`${API_URL}/customers?search=${encodeURIComponent(number)}`, {
      headers: { Authorization: `Bearer ${authToken}`, Accept: 'application/json' },
    });
    if (!response.ok) return null;

    const body = await response.json();
    const customer = (body?.data ?? body ?? [])[0];
    if (!customer) return null;

    const name = customer.name || `${customer.first_name ?? ''} ${customer.last_name ?? ''}`.trim();
    return name || null;
  } catch (e) {
    console.warn('[voip-android] Caller lookup failed', e);
    return null;
  }
}
