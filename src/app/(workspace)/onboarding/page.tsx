import { locale, optionalWorkspace } from "@/modules/identity/session";
import { Tour } from "./tour";
export default async function Onboarding() {
  const { profile } = await optionalWorkspace();
  return <Tour lang={await locale()} signedIn={!!profile} />;
}
