import { Suspense } from "react";
import { Listing } from "@/components/store/listing";

export default function Products() {
  return <Suspense><Listing /></Suspense>;
}
