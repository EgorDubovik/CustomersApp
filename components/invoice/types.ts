export interface IInvoiceAddress {
  id: number;
  full: string;
  line1?: string;
  city?: string;
  state?: string;
  zip?: string;
}

export interface IInvoicePhoto {
  id: number;
  path: string;
}

export interface IInvoicePreviewService {
  id?: number;
  title?: string;
  name?: string;
  description?: string;
  price: number | string;
  is_active?: boolean;
}

export interface IInvoicePreviewMaterial {
  id?: number;
  title: string;
  quantity: number;
  price: number | string;
}

export interface IInvoicePreviewPayment {
  id?: number;
  amount: number | string;
  type_text?: string;
  created_at: string;
}

export interface IInvoicePreviewResponse {
  id: string;
  job: {
    id: number;
    totalAmount: number;
    subTotal: number;
    taxTotal?: number;
    discountAmount?: number;
    totalPaid?: number;
    remainingBalance: number;
    discount?: {
      type: 'amount' | 'percentage';
      amount: number | string;
    } | null;
    customer?: {
      id?: number;
      name?: string;
      email?: string;
      phone?: string;
    } | null;
    address?: IInvoiceAddress | null;
    services?: IInvoicePreviewService[];
    materials?: IInvoicePreviewMaterial[];
    payments?: IInvoicePreviewPayment[];
    images?: IInvoicePhoto[];
  };
  bill_to_address: IInvoiceAddress | null;
  bill_to_address_id: number | null;
  job_address: IInvoiceAddress | null;
  customer_addresses: IInvoiceAddress[];
  payment_link: string | null;
  square_connected?: boolean;
  square_payment_link_id?: string | null;
  square_order_id?: string | null;
  square_payment_link_amount_cents?: number | null;
  email: string | null;
  recipients: string[];
  invoice_comment?: string | null;
  terms_url?: string | null;
}
