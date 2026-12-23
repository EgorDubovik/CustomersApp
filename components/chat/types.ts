/** Internal staff chat API shapes — mirror of nestjs/src/chat/chat.views.ts and frontend/src/pages/Chat/types.ts. */

export type ChatConversationType = 'direct' | 'group';
export type ChatMessageType = 'text' | 'entity' | 'system';
export type ChatEntityType = 'customer' | 'appointment';
export type ChatTaskStatus = 'open' | 'in_progress' | 'done';

/** Codes of the standard reactions; their emoji are in reactions.ts. */
export type ChatReactionCode = 'like' | 'dislike' | 'heart' | 'laugh' | 'wow' | 'sad' | 'clap' | 'fire';

export interface ChatReaction {
  user_id: number;
  reaction: ChatReactionCode;
}

/** All reactions of one message: the API reply and the `chat:reactions_updated` event. */
export interface ChatReactionsUpdate {
  conversation_id: number;
  message_id: number;
  reactions: ChatReaction[];
}

export interface ChatTaskLog {
  id: number;
  message_id: number;
  user_id: number | null;
  user_name: string;
  text: string;
  is_system: boolean;
  created_at: string;
}

export interface ChatTaskItem {
  id: number;
  conversation_id: number;
  creator_id: number | null;
  creator_name: string;
  creator_color: string | null;
  assignee_id: number;
  body: string | null;
  entity: ChatEntityRef | null;
  attachments_count: number;
  task_status: ChatTaskStatus;
  created_at: string;
  completed_at: string | null;
  recent_logs: ChatTaskLog[];
}

export interface ChatEntityRef {
  type: ChatEntityType;
  id: number;
}

export interface ChatMember {
  id: number;
  name: string;
  color: string | null;
  active: boolean;
  role: 'owner' | 'member';
  last_read_message_id: number | null;
}

export interface ChatAttachment {
  id: number;
  url: string;
  width: number | null;
  height: number | null;
}

export interface ChatReply {
  id: number;
  sender_id: number | null;
  type: ChatMessageType;
  body: string | null;
  entity: ChatEntityRef | null;
  attachments_count: number;
  deleted: boolean;
}

/** Состояние отправки — только у своих сообщений, которые ещё не подтвердил сервер. */
export type ChatSendStatus = 'sending' | 'failed';

export interface ChatMessage {
  /** У неподтверждённого своего сообщения — отрицательный временный id. */
  id: number;
  conversation_id: number;
  sender_id: number | null;
  type: ChatMessageType;
  body: string | null;
  entity: ChatEntityRef | null;
  attachments: ChatAttachment[];
  reply_to: ChatReply | null;
  client_id: string | null;
  created_at: string;
  edited_at: string | null;
  deleted: boolean;
  is_task: boolean;
  task_status: ChatTaskStatus | null;
  assignee_id: number | null;
  completed_at: string | null;
  task_logs: ChatTaskLog[];
  /** Missing when the server is older than the app. */
  reactions?: ChatReaction[];
  send_status?: ChatSendStatus;
}

export interface ChatConversation {
  id: number;
  type: ChatConversationType;
  title: string | null;
  created_by: number;
  created_at: string;
  last_message_at: string | null;
  last_message: ChatMessage | null;
  unread_count: number;
  muted: boolean;
  pinned_task: ChatTaskItem | null;
  members: ChatMember[];
}

/** То же, что приходит в `chat:conversation_updated`: без личных полей получателя. */
export type ChatConversationShared = Omit<ChatConversation, 'unread_count' | 'muted' | 'pinned_task'> &
  Partial<Pick<ChatConversation, 'unread_count' | 'muted' | 'pinned_task'>>;

export interface ChatMention {
  conversation: ChatConversation;
  last_message_id: number;
  mentions_count: number;
  last_mentioned_at: string;
}

export type ChatSystemEvent =
  | { action: 'group_created'; actor_id: number }
  | { action: 'group_renamed'; actor_id: number; title: string }
  | { action: 'members_added' | 'member_removed' | 'member_left'; actor_id: number; user_ids: number[] };

export interface SendMessagePayload {
  body?: string;
  entity?: ChatEntityRef;
  attachment_ids?: number[];
  reply_to_id?: number;
  client_id: string;
}

// ─── Живые карточки ─────────────────────────────────────────────────────────

export interface ChatCardAddress {
  line1: string;
  line2: string | null;
  city: string;
  state: string;
  zip: string;
}

export interface ChatCustomerCard {
  id: number;
  name: string;
  phone: string | null;
  email: string | null;
  address: ChatCardAddress | null;
}

/** status: 0 — запланирован, 1 — техник в пути, 2 — выполнен (AppointmentStatus на бэкенде). */
export interface ChatAppointmentCard {
  id: number;
  job_id: number;
  status: number;
  start: string;
  end: string;
  customer: { id: number; name: string; phone: string | null } | null;
  address: ChatCardAddress | null;
  techs: { id: number; name: string; color: string | null }[];
}

export interface ChatCardsResponse {
  customers: Record<number, ChatCustomerCard>;
  appointments: Record<number, ChatAppointmentCard>;
}

export interface ChatEntitySearchResult {
  customers: ChatCustomerCard[];
  appointments: ChatAppointmentCard[];
}
