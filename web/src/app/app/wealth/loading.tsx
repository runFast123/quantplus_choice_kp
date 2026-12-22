import { Bone, SkeletonHeader, SkeletonPage, SkeletonPanel } from "@/components/ui/skeleton";

/** Wealth Creation: the plan, then the answer and its chart. */
export default function Loading() {
  return (
    <SkeletonPage label="Loading Wealth Creation">
      <SkeletonHeader lines={2} />
      <SkeletonPanel>
        <div className="flex flex-col gap-3">
          <Bone className="h-10 w-full bg-foreground/[0.05]" />
          <div className="flex flex-wrap gap-3">
            <Bone className="h-10 w-full bg-foreground/[0.05] sm:w-44" />
            <Bone className="h-10 w-full bg-foreground/[0.05] sm:w-40" />
            <Bone className="h-10 w-full bg-foreground/[0.05] sm:w-40" />
          </div>
          <Bone className="h-10 w-28 bg-foreground/[0.08]" />
        </div>
      </SkeletonPanel>
      <SkeletonPanel title={false}>
        <Bone className="h-5 w-full max-w-xl bg-foreground/[0.08]" />
        <Bone className="mt-4 h-[280px] w-full bg-foreground/[0.04]" />
      </SkeletonPanel>
    </SkeletonPage>
  );
}
