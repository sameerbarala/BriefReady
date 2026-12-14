import { Footer, Header } from "../../components/site";
import { Workspace } from "../../components/workspace";

import { providerDisplayName } from "../../lib/server/provider-config";

export const dynamic = "force-dynamic";
export const metadata = { title: "Workspace" };

export default async function WorkspacePage({ searchParams }: { searchParams: Promise<{ example?: string }> }) {
  const { example } = await searchParams;
  return <><Header workspace /><Workspace provider={providerDisplayName()} startWithSample={example === "travel"} /><Footer /></>;
}
