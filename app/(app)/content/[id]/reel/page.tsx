import type { Metadata } from "next"
import { ReelStudio } from "@/components/reel/reel-studio"

export const metadata: Metadata = { title: "클립(숏폼) 만들기" }

export default async function ReelPage({ params }: PageProps<"/content/[id]/reel">) {
  const { id } = await params
  return <ReelStudio contentId={id} />
}
