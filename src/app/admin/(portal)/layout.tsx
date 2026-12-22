"use client";
import { Suspense } from "react";
import { Shell } from "@/components/admin/shell";
import { Skeleton } from "@/components/admin/ui";

export default function PortalLayout({ children }: { children: React.ReactNode }) {
  return (
    <Shell>
      <Suspense fallback={<Skeleton />}>{children}</Suspense>
    </Shell>
  );
}
