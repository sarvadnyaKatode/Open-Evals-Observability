import { redirect } from "next/navigation";

export default function HomePage() {
  redirect("/projects/proj_seed_default/traces");
}
