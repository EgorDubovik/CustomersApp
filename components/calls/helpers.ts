import { formatDate } from '@/components/scheduler/utils/TimeHelper';
import { CompanyPhone } from '@/context/AuthContext';
import { CallAiStatus, ICall, IConversation, ISmsMessage } from './types';

export const formatPhoneNumber = (phone: string | null | undefined): string => {
  if (!phone) return '';
  const cleaned = String(phone).replace(/\D/g, '');
  const ten = cleaned.length === 10 ? cleaned : cleaned.length > 10 ? cleaned.slice(-10) : null;
  if (!ten) return String(phone);
  return `(${ten.slice(0, 3)}) ${ten.slice(3, 6)}-${ten.slice(6)}`;
};

/** "1:05 sec"-style duration used across the calls UI on the web */
export const formatCallDuration = (seconds: number): string => {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
};

/** m:ss, or h:mm:ss after an hour — for the live-call timer and the player */
export const formatClock = (totalSeconds: number): string => {
  const sec = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const mmss = `${h > 0 ? String(m).padStart(2, '0') : m}:${String(s).padStart(2, '0')}`;
  return h > 0 ? `${h}:${mmss}` : mmss;
};

export const getCustomerPhoneFromCall = (call: ICall | null | undefined) =>
  !call ? '' : call.direction === 'incoming' ? call.from_number : call.to_number;

export const getBusinessNumberFromCall = (call: ICall | null | undefined) =>
  !call ? '' : call.direction === 'incoming' ? call.to_number : call.from_number;

export const getCustomerPhone = (conv: IConversation | null | undefined) => {
  if (!conv) return '';
  if (conv.customer_phone) return conv.customer_phone;
  return getCustomerPhoneFromCall(conv.calls?.[0] ?? conv.last_call);
};

export const getCompanyPhone = (conv: IConversation | null | undefined) => {
  if (!conv) return '';
  return conv.company_phone || getBusinessNumberFromCall(conv.calls?.[0]) || getBusinessNumberFromCall(conv.last_call);
};

export const getMatchedCompanyPhone = (raw: string, companyPhones: CompanyPhone[]): CompanyPhone | null => {
  if (!raw) return null;
  const clean = raw.replace(/\D/g, '');
  return companyPhones.find((p) => {
    const pc = (p.phone || '').replace(/\D/g, '');
    return pc === clean || pc.slice(-10) === clean.slice(-10);
  }) ?? null;
};

/**
 * Сотрудник, которому принадлежит номер. Через номера компании диспетчер говорит
 * и с техниками — такого собеседника показываем по имени сотрудника, а не как клиента.
 * Сравниваем последние 10 цифр, как и номера компании.
 */
export const getEmployeeByPhone = <T extends { phone?: string | null }>(phone: string | null | undefined, employees: T[]): T | null => {
  const clean = (phone ?? '').replace(/\D/g, '').slice(-10);
  if (clean.length < 10) return null;
  return employees.find((e) => (e.phone ?? '').replace(/\D/g, '').slice(-10) === clean) ?? null;
};

/** The conversation may have ended with a text rather than a call — then the row shows the text */
export const getLastSmsIfNewer = (conv: IConversation | null | undefined): ISmsMessage | null => {
  const lastMessage = conv?.last_message;
  if (!lastMessage) return null;
  const lastCall = conv?.last_call;
  if (!lastCall) return lastMessage;
  return new Date(lastMessage.created_at) > new Date(lastCall.created_at) ? lastMessage : null;
};

/** Today: "10:30 AM" · yesterday: "Yesterday 10:30 AM" · this year: "Sep 26" · else "Sep 26, 2025" */
export const formatConversationDate = (input: string | null | undefined): string => {
  if (!input) return '';
  const date = new Date(input);
  if (isNaN(date.getTime())) return '';
  const now = new Date();
  const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  if (sameDay(date, now)) return formatDate(date, 'hh:mm A');
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (sameDay(date, yesterday)) return `Yesterday ${formatDate(date, 'hh:mm A')}`;
  if (date.getFullYear() === now.getFullYear()) return formatDate(date, 'MMM DD');
  return formatDate(date, 'MMM DD, YYYY');
};

export const isSameDay = (a: string, b: string) => {
  const d1 = new Date(a);
  const d2 = new Date(b);
  return d1.getDate() === d2.getDate() && d1.getMonth() === d2.getMonth() && d1.getFullYear() === d2.getFullYear();
};

/**
 * Unread call = finished and never picked up. Same rule as the backend (calls/unread-call.ts):
 * an incoming call has no read_at while it is still ringing, and that is not "unread".
 */
export const isCallUnread = (call: Pick<ICall, 'read_at' | 'status' | 'completed_at' | 'voicemail_url'>) =>
  !call.read_at && (Boolean(call.completed_at) || call.status === 'no-answer' || call.status === 'completed' || Boolean(call.voicemail_url));

export const isMessageUnread = (m: Pick<ISmsMessage, 'read_at'>) => !m.read_at;

export const unreadDelta = <T,>(previous: T | null | undefined, next: T, isUnread: (item: T) => boolean): number => {
  const was = previous ? isUnread(previous) : false;
  const now = isUnread(next);
  if (was === now) return 0;
  return now ? 1 : -1;
};

export const applyConversationRead = (conv: IConversation, readAt: string): IConversation => ({
  ...conv,
  unread_count: 0,
  calls: conv.calls?.map((c) => (c.read_at ? c : { ...c, read_at: readAt })),
  messages: conv.messages?.map((m) => (m.read_at ? m : { ...m, read_at: readAt })),
  last_call: conv.last_call && !conv.last_call.read_at ? { ...conv.last_call, read_at: readAt } : conv.last_call,
  last_message: conv.last_message && !conv.last_message.read_at ? { ...conv.last_message, read_at: readAt } : conv.last_message,
});

/** Merge a socket `call.updated` payload into a conversation (list row or open conversation) */
export const mergeCallIntoConversation = (conv: IConversation, call: ICall): IConversation => {
  const inCalls = conv.calls?.some((c) => c.id === call.id) ?? false;
  const previous = conv.calls?.find((c) => c.id === call.id) ?? (conv.last_call?.id === call.id ? conv.last_call : null);
  const isNew = !inCalls && conv.last_call?.id !== call.id;
  const calls = conv.calls
    ? inCalls
      ? conv.calls.map((c) =>
          c.id === call.id
            ? { ...c, ...call, user: call.user ?? c.user, hung_up_by: call.hung_up_by ?? c.hung_up_by }
            : c,
        )
      : [...conv.calls, call]
    : conv.calls;
  const lastCall = conv.last_call && new Date(conv.last_call.created_at) > new Date(call.created_at) ? conv.last_call : call;
  return {
    ...conv,
    calls,
    last_call: lastCall,
    calls_count: isNew ? (conv.calls_count ?? 0) + 1 : conv.calls_count,
    unread_count: Math.max(0, (conv.unread_count ?? 0) + unreadDelta(previous, call, isCallUnread)),
    last_call_at: new Date(call.created_at) > new Date(conv.last_call_at || 0) ? call.created_at : conv.last_call_at,
  };
};

export const mergeSmsIntoConversation = (conv: IConversation, message: ISmsMessage): IConversation => {
  const already = conv.messages?.some((m) => m.id === message.id);
  const previous = conv.messages?.find((m) => m.id === message.id) ?? (conv.last_message?.id === message.id ? conv.last_message : null);
  const messages = conv.messages
    ? already
      ? conv.messages.map((m) => (m.id === message.id ? { ...m, ...message, user: message.user ?? m.user } : m))
      : [...conv.messages, message]
    : conv.messages;
  return {
    ...conv,
    messages,
    last_message: message,
    unread_count: Math.max(0, (conv.unread_count ?? 0) + unreadDelta(previous, message, isMessageUnread)),
    last_call_at: new Date(message.created_at) > new Date(conv.last_call_at || 0) ? message.created_at : conv.last_call_at,
  };
};

/** Update a client-only optimistic SMS bubble in place (e.g. sending -> failed, or failed -> sending on retry). */
export const updateOptimisticSms = (conv: IConversation, tempId: string, patch: Partial<ISmsMessage>): IConversation => ({
  ...conv,
  messages: conv.messages?.map((m) => (m.id === tempId ? { ...m, ...patch } : m)),
  last_message: conv.last_message?.id === tempId ? { ...conv.last_message, ...patch } : conv.last_message,
});

/** Swap an optimistic SMS bubble for the real server record without duplicating if socket already delivered it. */
export const replaceOptimisticSms = (conv: IConversation, tempId: string, serverMessage: ISmsMessage): IConversation => {
  const withoutTemp: IConversation = {
    ...conv,
    messages: conv.messages?.filter((m) => m.id !== tempId),
    last_message: conv.last_message?.id === tempId ? null : conv.last_message,
  };
  return mergeSmsIntoConversation(withoutTemp, serverMessage);
};

export interface VoicemailTranscribedEvent {
  callId: string;
  conversationId: string;
  companyId?: number;
  voicemail_transcription: string | null;
}

export const applyVoicemailTranscription = (conv: IConversation, event: VoicemailTranscribedEvent): IConversation => {
  if (event.conversationId && conv.id !== event.conversationId) return conv;
  const inCalls = conv.calls?.some((c) => c.id === event.callId) ?? false;
  const inLastCall = conv.last_call?.id === event.callId;
  if (!inCalls && !inLastCall) return conv;
  const text = event.voicemail_transcription;
  return {
    ...conv,
    calls: inCalls ? conv.calls?.map((c) => (c.id === event.callId ? { ...c, voicemail_transcription: text } : c)) : conv.calls,
    last_call: inLastCall && conv.last_call ? { ...conv.last_call, voicemail_transcription: text } : conv.last_call,
  };
};

// ─── Call summary (AI transcription) ─────────────────────────────────────────
// Mirrors frontend/src/pages/Calls/helpres/callAiStatus.ts

/** How long we wait for the transcription worker; longer means it died silently. Same value on the backend. */
export const CALL_AI_PENDING_TIMEOUT_MS = 15 * 60 * 1000;

/** Body of the `call.ai.status` socket event */
export interface CallAiStatusEvent {
  callId: string;
  conversationId: string;
  companyId?: number;
  ai_status: CallAiStatus;
  ai_requested_at: string | null;
}

/**
 * What to show under the call where "Call summary" lives:
 * ready — the summary; pending — loading bar; failed — error + "Request call summary";
 * requestable — a recording nobody summarized, "Request call summary"; none — no recording.
 */
export type CallSummaryState = 'ready' | 'pending' | 'failed' | 'requestable' | 'none';

/** Time left to wait for the worker; without a timestamp — the whole timeout */
export const pendingTimeLeftMs = (call: Pick<ICall, 'ai_requested_at'>, now = Date.now()): number => {
  if (!call.ai_requested_at) return CALL_AI_PENDING_TIMEOUT_MS;
  const requestedAt = new Date(call.ai_requested_at).getTime();
  if (Number.isNaN(requestedAt)) return CALL_AI_PENDING_TIMEOUT_MS;
  return requestedAt + CALL_AI_PENDING_TIMEOUT_MS - now;
};

export const getCallSummaryState = (call: Pick<ICall, 'recording_url' | 'ai_status' | 'ai_requested_at' | 'ai_details'>, now = Date.now()): CallSummaryState => {
  if (call.ai_details?.summary) return 'ready';
  if (!call.recording_url) return 'none';
  if (call.ai_status === 'pending') return pendingTimeLeftMs(call, now) > 0 ? 'pending' : 'failed';
  if (call.ai_status === 'failed') return 'failed';
  return 'requestable';
};

/** Put a transcription status into the matching call — in the open feed and in the list preview */
export const applyCallAiStatus = (conv: IConversation, event: Pick<CallAiStatusEvent, 'callId' | 'conversationId' | 'ai_status' | 'ai_requested_at'>): IConversation => {
  if (event.conversationId && conv.id !== event.conversationId) return conv;
  const inCalls = conv.calls?.some((c) => c.id === event.callId) ?? false;
  const inLastCall = conv.last_call?.id === event.callId;
  if (!inCalls && !inLastCall) return conv;
  const patch = (c: ICall): ICall => ({ ...c, ai_status: event.ai_status, ai_requested_at: event.ai_requested_at ?? c.ai_requested_at ?? null });
  return {
    ...conv,
    calls: inCalls ? conv.calls?.map((c) => (c.id === event.callId ? patch(c) : c)) : conv.calls,
    last_call: inLastCall && conv.last_call ? patch(conv.last_call) : conv.last_call,
  };
};

export interface CallAttribution {
  actorLabel: string | null;
  actorColor: string | null;
  hangupLabel: string | null;
}

export const getCallAttribution = (
  call: Pick<ICall, 'direction' | 'status' | 'answered_at' | 'hung_up_by' | 'user' | 'voicemail_url'>,
): CallAttribution => {
  const wasAnswered = Boolean(call.answered_at) || call.status === 'completed';
  const actorName = call.user?.name?.trim() || null;
  const actorColor = call.user?.color ?? null;

  if (call.direction === 'outgoing') {
    const actorLabel = actorName ? `Called by ${actorName}` : null;
    let hangupLabel: string | null = null;
    if (call.hung_up_by === 'customer') {
      hangupLabel = 'Ended by customer';
    } else if (call.hung_up_by === 'dispatcher') {
      hangupLabel = wasAnswered ? 'Ended by dispatcher' : 'Cancelled';
    } else if (call.hung_up_by === 'system') {
      hangupLabel = 'Ended by system';
    }
    return { actorLabel, actorColor, hangupLabel };
  }

  let actorLabel: string | null = null;
  if (actorName) {
    if (wasAnswered) {
      actorLabel = `Answered by ${actorName}`;
    } else if (call.hung_up_by === 'dispatcher') {
      actorLabel = `Declined by ${actorName}`;
    }
  }

  let hangupLabel: string | null = null;
  if (call.hung_up_by === 'caller') {
    hangupLabel = wasAnswered ? 'Ended by caller' : 'Caller hung up';
  } else if (call.hung_up_by === 'dispatcher') {
    if (wasAnswered) {
      hangupLabel = 'Ended by dispatcher';
    } else if (!actorName) {
      hangupLabel = 'Declined by dispatcher';
    }
  } else if (call.hung_up_by === 'system' && !call.voicemail_url) {
    hangupLabel = 'Ended by system';
  }

  return { actorLabel, actorColor, hangupLabel };
};

export const sortByActivity = (list: IConversation[]) =>
  [...list].sort((a, b) => new Date(b.last_call_at).getTime() - new Date(a.last_call_at).getTime());
