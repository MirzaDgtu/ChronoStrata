import { OfferPage } from "@/features/offers";
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return <OfferPage staff {...await params} />;
}
