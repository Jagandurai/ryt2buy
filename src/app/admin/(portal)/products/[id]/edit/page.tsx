"use client";
import { useParams } from "next/navigation";
import { useApi } from "@/components/admin/api";
import { ProductForm } from "@/components/admin/product-form";
import { ErrorNote, Skeleton } from "@/components/admin/ui";

export default function EditProduct() {
  const { id } = useParams<{ id: string }>();
  const { data, error, reload } = useApi(`/admin/products/${id}`);
  if (!data) return error ? <ErrorNote message={error} /> : <Skeleton rows={8} />;
  return <ProductForm key={data.updatedAt} product={data} reload={reload} />;
}
