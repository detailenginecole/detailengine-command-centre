import type { Metadata } from "next";
import { SalesStartPage } from "./SalesStartPage";

export const metadata: Metadata = {
  title: "Start a client | DetailEngine",
  description: "Create a secure DetailEngine setup checkout during a sales call.",
};

export default async function StartPage({searchParams}:{searchParams: Promise<Record<string,string|string[]|undefined>>}) {
  const q = await searchParams;
  return <SalesStartPage proposal={q} />;
}
