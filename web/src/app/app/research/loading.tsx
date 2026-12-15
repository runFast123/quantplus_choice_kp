import { SkeletonCards, SkeletonHeader, SkeletonPage } from "@/components/ui/skeleton";

/** QuantsPulse Value: the notes or the value list. */
export default function Loading() {
  return (
    <SkeletonPage label="Loading QuantsPulse Value">
      <SkeletonHeader />
      <SkeletonCards count={6} />
    </SkeletonPage>
  );
}
