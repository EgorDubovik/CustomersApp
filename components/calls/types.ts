// Mirrors frontend/src/pages/Calls/types.ts — keep the two in sync when the API changes.

/** Internal staff comment on a call or an SMS; text may carry @[Name](user:ID) mentions */
export interface ICallComment {
  id: string;
  call_id?: string;
  message_id?: string;
  user_id: string | number;
  comment: string;
  created_at: string;
  user: { id: string | number; name: string; color?: string };
}

export type CallHungUpBy = 'caller' | 'dispatcher' | 'customer' | 'system';

/** Where the recording's AI transcription is: pending — at the worker, failed — didn't work, completed — summary arrived; null — never sent */
export type CallAiStatus = 'pending' | 'failed' | 'completed';

export interface ITimelineUser {
  id: number | string;
  name: string;
  color?: string | null;
}

export interface ICallExtractedData {
  action_type: 'new_booking' | 'recall' | 'cancelation' | 'not_booked' | null;
  appointment_time: string | null;
  client: {
    name: string | null;
    address: string | null;
    phone: string | null;
  } | null;
  service_details: string | null;
  customer_sentiment: string | null;
  cancel_or_refusal_reason: string | null;
}

export type SmsBookingActionType = 'create_customer' | 'add_address_and_book' | 'create_appointment';

export interface ISmsBookingAction {
  type: SmsBookingActionType;
  customer_id: number | null;
  matched_address_id: number | null;
  name: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  appointment_time: string | null;
  service_details: string | null;
}

export interface ICustomerAddress {
  id: number;
  full?: string;
  line1?: string;
  line2?: string;
  city?: string;
  state?: string;
  zip?: string;
  label?: string | null;
}

export interface ICall {
  id: string;
  from_number: string;
  to_number: string;
  direction: 'incoming' | 'outgoing' | string;
  conversation_id: string;
  user_id?: string | null;
  user?: ITimelineUser | null;
  hung_up_by?: CallHungUpBy | null;
  duration_seconds: number;
  status: string;
  is_missed_call: boolean;
  recording_url: string | null;
  /** true — recording was on and the file is coming; false — off; null — unknown (legacy / OpenPhone) */
  recording_expected: boolean | null;
  ai_status?: CallAiStatus | null;
  /** When the recording was last sent for transcription (ISO) */
  ai_requested_at?: string | null;
  voicemail_url: string | null;
  voicemail_duration: number | null;
  voicemail_transcription?: string | null;
  answered_at: string | null;
  completed_at: string | null;
  read_at: string | null;
  created_at: string;
  comments: ICallComment[];
  ai_details: { summary: string | null; transcription: string | null; extracted_data?: ICallExtractedData | null } | null;
}

export interface ISmsMedia {
  url: string;
  content_type: string;
}

export interface ISmsMessage {
  id: string;
  conversation_id: string;
  user_id?: number | null;
  user?: ITimelineUser | null;
  direction: 'inbound' | 'outbound';
  from_number: string;
  to_number: string;
  /** An MMS made of a single picture may have no caption */
  text: string | null;
  media?: ISmsMedia[] | null;
  /** Outbound goes queued (handed to the carrier) → sent → delivered */
  status: 'received' | 'queued' | 'sent' | 'delivered' | 'failed';
  read_at: string | null;
  created_at: string;
  /** Internal staff comments; absent in socket events */
  comments?: ICallComment[];
  /** Client-only optimistic state while POST /telephony/sms/send is in flight or failed */
  _optimistic?: 'sending' | 'failed';
  _error?: string;
}

export interface IConversationNote {
  id: string;
  note: string;
  created_at: string;
  user: { id: string | number; name: string; color?: string };
}

/** The same customer number's conversation on another company number (GET /calls/conversation/related) */
export interface IRelatedConversation {
  id: string;
  company_phone: string;
  last_call_at: string | null;
  calls_count: number;
}

export interface IConversation {
  id: string;
  customer_name: string;
  customer_phone?: string;
  company_phone?: string;
  last_call_at: string;
  last_call: ICall | null;
  last_message: ISmsMessage | null;
  calls_count: number;
  unread_count: number;
  /** Populated only after the conversation is opened */
  calls?: ICall[];
  messages?: ISmsMessage[];
  conversation_notes?: IConversationNote[];
  customer?: { id: number; name: string; phone?: string; email?: string; addresses?: ICustomerAddress[] } | null;
}

export type TimelineItem =
  | { type: 'call'; data: ICall; created_at: string }
  | { type: 'sms'; data: ISmsMessage; created_at: string }
  | { type: 'note'; data: IConversationNote; created_at: string };
