import { Request } from "@/features/request";
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return <Request {...await params} />;
}
