import { Details } from "@/features/orders";
export default async function Page({
  params,
}: {
  params: Promise<{ id: string; job: string }>;
}) {
  return <Details mode="job" {...await params} />;
}
