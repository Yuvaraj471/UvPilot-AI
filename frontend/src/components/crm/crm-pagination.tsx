"use client";

import { Pagination } from "@/components/ui/pagination";

interface CrmPaginationProps {
  total: number;
  page: number; // 1-indexed
  pageSize: number;
  label: string;
  disabled?: boolean;
  onPageChange: (nextPage: number) => void;
}

export function CrmPagination(props: CrmPaginationProps) {
  return <Pagination {...props} />;
}
