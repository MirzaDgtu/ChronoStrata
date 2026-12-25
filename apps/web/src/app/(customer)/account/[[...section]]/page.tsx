import { notFound } from "next/navigation";
import { Registry } from "@/features/registry";

export default async function Page({
  params,
}: {
  params: Promise<{ section?: string[] }>;
}) {
  const name = (await params).section?.join("/") ?? "overview";
  if (
    name !== "overview" &&
    name !== "orders" &&
    name !== "quotes" &&
    name !== "notifications" &&
    name !== "settings" &&
    name !== "drafts"
  )
    notFound();
  return <Registry section={name} />;
}
