import type { CompanyPhone } from '@/context/AuthContext';
import { getMatchedCompanyPhone } from './helpers';
import type { ICallExtractedData, IConversation, ICustomerAddress, ISmsBookingAction } from './types';

export interface ParsedAddressFields {
  line1: string;
  line2: string;
  city: string;
  state: string;
  zip: string;
}

function formatAddressLine(address: ICustomerAddress): string {
  return (
    address.full ||
    [address.line1, address.line2, address.city, [address.state, address.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ')
  );
}

function normalizeForCompare(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function findMatchingCustomerAddress(extractedAddress: string, addresses: ICustomerAddress[] = []): ICustomerAddress | null {
  const normalizedExtracted = normalizeForCompare(extractedAddress);
  if (!normalizedExtracted) return null;

  for (const address of addresses) {
    const rawLine1 = address.line1 || (address.full ? address.full.split(',')[0] : '');
    const normLine1 = normalizeForCompare(rawLine1);
    const normFull = normalizeForCompare(formatAddressLine(address));
    if (!normLine1 && !normFull) continue;

    if (normFull && (normalizedExtracted === normFull || normalizedExtracted.includes(normFull) || normFull.includes(normalizedExtracted))) {
      return address;
    }
    if (normLine1 && normLine1.length >= 5 && normalizedExtracted.includes(normLine1)) {
      return address;
    }
  }

  return null;
}

/**
 * Разбор US-адреса из одной строки ("123 Main St, Apt 4, Austin, TX 78701") в поля формы.
 * Если строка нестандартная — целиком кладётся в line1, чтобы диспетчер ничего не потерял.
 */
export function parseUsAddressString(raw: string): ParsedAddressFields {
  const value = (raw || '').trim();
  if (!value) return { line1: '', line2: '', city: '', state: '', zip: '' };

  const parts = value
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  if (parts.length === 1) {
    return { line1: parts[0], line2: '', city: '', state: '', zip: '' };
  }

  if (parts.length === 2) {
    const stateZip = parts[1].match(/^([A-Za-z]{2})\s+(\d{5}(?:-\d{4})?)$/);
    if (stateZip) {
      return { line1: parts[0], line2: '', city: '', state: stateZip[1].toUpperCase(), zip: stateZip[2] };
    }
    return { line1: parts[0], line2: '', city: parts[1], state: '', zip: '' };
  }

  const last = parts[parts.length - 1];
  const stateZip = last.match(/^([A-Za-z]{2})(?:\s+(\d{5}(?:-\d{4})?))?$/);
  const state = stateZip?.[1] ? stateZip[1].toUpperCase() : '';
  const zip = stateZip?.[2] ?? '';

  if (state) {
    const city = parts[parts.length - 2] || '';
    const line1 = parts[0] || '';
    const line2 = parts.slice(1, -2).join(', ');
    return { line1, line2, city, state, zip };
  }

  return {
    line1: parts[0] || value,
    line2: parts.slice(1, -1).join(', '),
    city: parts[parts.length - 1] || '',
    state: '',
    zip: '',
  };
}

/**
 * Определяет действие под саммари звонка по extracted_data и текущему клиенту диалога:
 * - новый клиент → create_customer
 * - существующий клиент + новый адрес → add_address_and_book
 * - существующий клиент + старый адрес (или адрес не назывался) → create_appointment
 */
export function buildCallBookingAction(
  extractedData: ICallExtractedData | null | undefined,
  options: {
    customer?: IConversation['customer'];
    fallbackPhone: string;
    companyPhones: CompanyPhone[];
  },
): ISmsBookingAction | null {
  if (extractedData?.action_type !== 'new_booking') return null;

  const { customer, fallbackPhone, companyPhones } = options;

  const extractedPhone = extractedData.client?.phone || '';
  const isCompanyPhone = !!extractedPhone && !!getMatchedCompanyPhone(extractedPhone, companyPhones);
  const phone = (isCompanyPhone ? '' : extractedPhone) || fallbackPhone || customer?.phone || null;

  const extractedAddress = extractedData.client?.address?.trim() || null;
  const extractedName = extractedData.client?.name?.trim() || null;
  const appointmentTime = extractedData.appointment_time || null;
  const serviceDetails = extractedData.service_details?.trim() || null;

  if (!customer?.id) {
    return {
      type: 'create_customer',
      customer_id: null,
      matched_address_id: null,
      name: extractedName,
      email: null,
      phone,
      address: extractedAddress,
      appointment_time: appointmentTime,
      service_details: serviceDetails,
    };
  }

  const addresses = customer.addresses ?? [];
  const matchedAddress = extractedAddress ? findMatchingCustomerAddress(extractedAddress, addresses) : null;

  if (extractedAddress && !matchedAddress) {
    return {
      type: 'add_address_and_book',
      customer_id: customer.id,
      matched_address_id: null,
      name: customer.name || extractedName,
      email: customer.email || null,
      phone,
      address: extractedAddress,
      appointment_time: appointmentTime,
      service_details: serviceDetails,
    };
  }

  return {
    type: 'create_appointment',
    customer_id: customer.id,
    matched_address_id: matchedAddress?.id ?? null,
    name: customer.name || extractedName,
    email: customer.email || null,
    phone,
    address: extractedAddress,
    appointment_time: appointmentTime,
    service_details: serviceDetails,
  };
}
