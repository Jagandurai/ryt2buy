import { Suspense } from "react";
import { Listing } from "@/components/store/listing";

export default function Search() {
  return <Suspense><Listing search /></Suspense>;
}
