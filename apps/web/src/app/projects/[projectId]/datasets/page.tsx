import { DatasetsClient } from "@/components/DatasetsClient";
import { listDatasetsAsync, listExperimentsAsync } from "@/lib/evals-repo";

export const dynamic = "force-dynamic";

export default async function DatasetsPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  const [datasets, experiments] = await Promise.all([
    listDatasetsAsync(projectId),
    listExperimentsAsync(projectId),
  ]);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold text-white">Datasets &amp; Experiments</h1>
        <p className="text-xs text-slate-400">
          Offline evaluation datasets, versioned experiment runs, and pass@k / pass^k comparison matrix.
        </p>
      </div>
      <DatasetsClient
        projectId={projectId}
        initialDatasets={datasets}
        initialExperiments={experiments}
      />
    </div>
  );
}
