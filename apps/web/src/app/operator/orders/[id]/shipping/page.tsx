import { Details } from "@/features/orders";
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return <Details mode="shipping" {...await params} />;
}
