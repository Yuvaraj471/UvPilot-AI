/**
 * Exact TypeScript mirrors of FastAPI CRM Pydantic schemas.
 * Source of truth:
 *   - E:\UvPilot-AI\app\schemas\lead.py
 *   - E:\UvPilot-AI\app\schemas\client.py
 */

export type LeadStatus = "new" | "contacted" | "qualified" | "lost" | "converted";
export type LeadEditableStatus = "new" | "contacted" | "qualified" | "lost";

export const LEAD_EDITABLE_STATUSES: readonly LeadEditableStatus[] = [
  "new",
  "contacted",
  "qualified",
  "lost",
];

export const LEAD_ALL_STATUSES: readonly LeadStatus[] = [
  "new",
  "contacted",
  "qualified",
  "lost",
  "converted",
];

export interface LeadCreate {
  name: string;
  email?: string | null;
  phone?: string | null;
  company?: string | null;
  source?: string | null;
  status?: LeadEditableStatus;
  notes?: string | null;
  assigned_to?: string | null;
}

export interface LeadUpdate {
  name?: string;
  email?: string | null;
  phone?: string | null;
  company?: string | null;
  source?: string | null;
  status?: LeadEditableStatus;
  notes?: string | null;
  assigned_to?: string | null;
}

export interface LeadResponse {
  id: string;
  organization_id: string;
  name: string;
  email: string | null;
  phone: string | null;
  company: string | null;
  source: string | null;
  status: LeadStatus;
  notes: string | null;
  created_by: string;
  assigned_to: string | null;
  converted_client_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface LeadListResponse {
  items: LeadResponse[];
  total: number;
  skip: number;
  limit: number;
}

export interface ClientCreate {
  name: string;
  email?: string | null;
  phone?: string | null;
  company?: string | null;
  address?: string | null;
  notes?: string | null;
  assigned_to?: string | null;
}

export interface ClientUpdate {
  name?: string;
  email?: string | null;
  phone?: string | null;
  company?: string | null;
  address?: string | null;
  notes?: string | null;
  assigned_to?: string | null;
}

export interface ClientResponse {
  id: string;
  organization_id: string;
  name: string;
  email: string | null;
  phone: string | null;
  company: string | null;
  address: string | null;
  notes: string | null;
  created_by: string;
  assigned_to: string | null;
  created_at: string;
  updated_at: string;
}

export interface ClientListResponse {
  items: ClientResponse[];
  total: number;
  skip: number;
  limit: number;
}
