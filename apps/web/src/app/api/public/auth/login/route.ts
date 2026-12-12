import { NextResponse } from "next/server";
import {
  authenticateWithPassword,
  findMemberByEmail,
  SESSION_COOKIE_NAME,
  signSessionToken,
} from "@/lib/rbac-repo";
import { ROLE_PERMISSIONS } from "@/lib/rbac";

export async function POST(request: Request) {
  const body = (await request.json()) as {
    email?: string;
    password?: string;
    demoRoleSwitch?: boolean;
  };

  if (!body.email) {
    return NextResponse.json({ error: "email is required" }, { status: 400 });
  }

  let user = null;
  if (body.demoRoleSwitch && process.env.NODE_ENV !== "production") {
    user = findMemberByEmail(body.email);
  } else {
    if (!body.password) {
      return NextResponse.json({ error: "password is required" }, { status: 400 });
    }
    user = authenticateWithPassword(body.email, body.password);
  }

  if (!user) {
    return NextResponse.json({ error: "Invalid email or password" }, { status: 401 });
  }

  const token = signSessionToken(user.id);
  const res = NextResponse.json({
    user: {
      ...user,
      permissions: ROLE_PERMISSIONS[user.role],
      authMode: "cookie",
    },
  });

  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
  return res;
}
