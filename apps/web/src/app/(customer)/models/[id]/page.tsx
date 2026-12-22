import Config from "@/features/config";
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return <Config id={(await params).id} />;
}
