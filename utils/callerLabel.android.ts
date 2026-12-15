import { TelnyxCallState, type Call } from '@telnyx/react-voice-commons-sdk';
import { NativeModules } from 'react-native';
import { API_URL } from '../constants/Config';
import { getEmployeeByPhone } from '../components/calls/helpers';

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

async function applyNotificationLabel(call: Call, displayName: string, formattedNumber: string): Promise<void> {
  const bridge = NativeModules.VoicePnBridge;
  if (!bridge) return;
  const st = call.currentState;
  if (st === TelnyxCallState.RINGING || st === TelnyxCallState.CONNECTING) {
    await bridge.updateIncomingCallNotification?.(displayName, formattedNumber, call.callId).catch(() => false);
  } else if (st === TelnyxCallState.ACTIVE) {
    await bridge.updateOngoingCallNotification?.(displayName, formattedNumber, call.callId).catch(() => false);
  }
}

/**
 * Updates the Android system incoming/ongoing call notification in-place:
 * 1. Formats phone number immediately as `+1 (XXX) XXX-XXXX`.
 * 2. Checks in-memory company employees FIRST (no DB call if a technician is calling).
 * 3. Otherwise queries CRM `/customers?search=...` and updates the notification in-place.
 */
export async function labelIncomingCall(
  call: Call,
  authToken: string | null,
  employees: { name: string; phone?: string | null }[] = [],
): Promise<void> {
  const number = customerNumberOf(call);
  if (!number) return;

  const formatted = formatPhoneForDisplay(number);

  const employee = getEmployeeByPhone(number, employees);
  if (employee) {
    await applyNotificationLabel(call, `${employee.name} (tech)`, formatted);
    return;
  }

  await applyNotificationLabel(call, formatted, formatted);

  if (!authToken) return;

  const name = await findCustomerName(number, authToken);
  if (name && (call.currentState === TelnyxCallState.RINGING || call.currentState === TelnyxCallState.CONNECTING || call.currentState === TelnyxCallState.ACTIVE)) {
    await applyNotificationLabel(call, name, formatted);
  }
}
