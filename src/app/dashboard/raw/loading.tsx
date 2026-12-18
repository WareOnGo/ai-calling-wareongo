"use client";
import { usePathname } from "next/navigation";
import { GridLoading } from "../GridLoading";
import { LeadLoading } from "./[id]/LeadLoading";

export default function Loading() {
  return usePathname().startsWith("/dashboard/raw/") ? <LeadLoading /> : <GridLoading view="raw" />;
}
