import { Footer, Header } from "../../components/site";
import { Workspace } from "../../components/workspace";

export const metadata = { title: "Workspace" };

export default function WorkspacePage() {
  return <><Header workspace /><Workspace /><Footer /></>;
}
