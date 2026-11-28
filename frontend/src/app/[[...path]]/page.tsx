"use client";

import dynamic from "next/dynamic";

const RetailApplication = dynamic(
  () => import("../../App"),
  {
    ssr: false,
    loading: () => (
      <main className="flex min-h-screen items-center justify-center">
        <p className="text-sm text-slate-500">Loading RETAIL_WEB...</p>
      </main>
    ),
  }
);

export default function Page() {
  return <RetailApplication />;
}
