import { NextResponse } from "next/server";
import {
  getDefaultDevOwner,
  getSessionUserFromCookieHeader,
} from "@/lib/rbac-repo";

export async function GET(request: Request) {
  const sessionUser = getSessionUserFromCookieHeader(request.headers.get("cookie"));
  if (sessionUser) {
    return NextResponse.json({ user: sessionUser, authenticated: true });
  }

  if (process.env.REA_ENFORCE_AUTH === "true") {
    return NextResponse.json({ user: null, authenticated: false }, { status: 401 });
  }

  return NextResponse.json({
    user: getDefaultDevOwner(),
    authenticated: true,
  });
}
