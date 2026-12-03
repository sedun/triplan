import { Suspense } from "react";
import type { Metadata } from "next";
import { TripView } from "@/components/TripView";

export const metadata: Metadata = {
  title: "Triplan — 여행 일정",
  robots: { index: false, follow: false },
};

export default async function TripPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <Suspense>
      <TripView token={token} />
    </Suspense>
  );
}
