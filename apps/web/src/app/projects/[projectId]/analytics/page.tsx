import { AnalyticsView } from "@/components/AnalyticsView";
import { getAnalytics } from "@/lib/telemetry-repo";

export const dynamic = "force-dynamic";

export default async function AnalyticsPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  const summary = await getAnalytics(projectId);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold text-white">Analytics</h1>
        <p className="text-xs text-slate-400">
          Cost, latency, token throughput, and evaluation quality metrics (source:{" "}
          {summary.dataSource})
        </p>
      </div>
      <AnalyticsView summary={summary} />
    </div>
  );
}
