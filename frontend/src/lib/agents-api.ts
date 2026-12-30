import { backendApi } from "@/lib/api-client";
import type {
  FinanceAgentRequest,
  LeadAgentRequest,
  LeadAgentResponse,
  OperationsAgentRequest,
  ProjectAgentRequest,
  SpecializedAgentResponse,
} from "@/types/agents";

export function runLeadAgent(
  organizationId: string,
  payload: LeadAgentRequest,
  signal?: AbortSignal
): Promise<LeadAgentResponse> {
  return backendApi<LeadAgentResponse>("/agents/lead", {
    method: "POST",
    organizationId,
    body: payload,
    signal,
  });
}

export function runProjectAgent(
  organizationId: string,
  payload: ProjectAgentRequest,
  signal?: AbortSignal
): Promise<SpecializedAgentResponse> {
  return backendApi<SpecializedAgentResponse>("/agents/project", {
    method: "POST",
    organizationId,
    body: payload,
    signal,
  });
}

export function runFinanceAgent(
  organizationId: string,
  payload: FinanceAgentRequest,
  signal?: AbortSignal
): Promise<SpecializedAgentResponse> {
  return backendApi<SpecializedAgentResponse>("/agents/finance", {
    method: "POST",
    organizationId,
    body: payload,
    signal,
  });
}

export function runOperationsAgent(
  organizationId: string,
  payload: OperationsAgentRequest,
  signal?: AbortSignal
): Promise<SpecializedAgentResponse> {
  return backendApi<SpecializedAgentResponse>("/agents/operations", {
    method: "POST",
    organizationId,
    body: payload,
    signal,
  });
}
