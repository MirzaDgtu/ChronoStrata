"use client";
import { usePathname } from "next/navigation";
import { Title } from "@/shared/ui";
export default function Missing() {
  return (
    <Title back={usePathname().startsWith("/operator") ? "/operator" : "/"}>
      404 · Страница не найдена
    </Title>
  );
}
