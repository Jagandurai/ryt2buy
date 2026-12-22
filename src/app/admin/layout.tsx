import { UiProvider } from "@/components/admin/ui";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <UiProvider>{children}</UiProvider>;
}
